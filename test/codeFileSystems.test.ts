import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { EventEmitter } from '@anh/compat-core';
import { FileType, FileChangeType, FilePermission, FileSystemError, registerCodeFileSystemProvider, providerFilesystem as fs, isProviderWritable, watchProvider } from '../src/services/codeFileSystems';

vi.mock('monaco-editor', async () => ({ Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI }));
vi.mock('vscode', async () => ({ ...(await import('@anh/compat-core')), ...(await import('../src/services/codeFileSystems')), Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI, window: {} }));
import { TypstMemoryProvider } from '../../andrea-novel-helper/src/typst/portableMemoryProvider';

const subscriptions: { dispose(): void }[] = [];
afterEach(() => { subscriptions.splice(0).reverse().forEach(item => item.dispose()); });
const uri = (path: string, scheme = 'test-memory') => URI.from({ scheme, path });
const encoder = new TextEncoder();
function fixture(scheme = 'test-memory', options?: { isReadonly?: boolean }) {
  const events = new EventEmitter<vscode.FileChangeEvent[]>();
  const entries = new Map<string, Uint8Array | null>([['/', null]]);
  const get = (resource: vscode.Uri) => { if (!entries.has(resource.path)) throw FileSystemError.FileNotFound(resource); return entries.get(resource.path)!; };
  const provider = {
    onDidChangeFile: events.event,
    stat: vi.fn((resource: vscode.Uri) => ({ type: get(resource) === null ? FileType.Directory : FileType.File, size: get(resource)?.length ?? 0, ctime: 1, mtime: 1 })),
    readDirectory: vi.fn((resource: vscode.Uri): [string, vscode.FileType][] => { get(resource); const prefix = resource.path === '/' ? '/' : resource.path + '/'; return [...entries].filter(([path]) => path.startsWith(prefix) && path !== prefix && !path.slice(prefix.length).includes('/')).map(([path, bytes]) => [path.slice(prefix.length), bytes === null ? FileType.Directory : FileType.File]); }),
    readFile: vi.fn((resource: vscode.Uri) => { const bytes = get(resource); if (bytes === null) throw FileSystemError.FileIsADirectory(resource); return bytes; }),
    writeFile: vi.fn((resource: vscode.Uri, bytes: Uint8Array, options: { create: boolean; overwrite: boolean }) => {
      if (entries.has(resource.path) && !options.overwrite) throw FileSystemError.FileExists(resource);
      if (!entries.has(resource.path) && !options.create) throw FileSystemError.FileNotFound(resource);
      entries.set(resource.path, bytes);
    }),
    createDirectory: vi.fn((resource: vscode.Uri) => { entries.set(resource.path, null); }),
    delete: vi.fn((resource: vscode.Uri) => { get(resource); entries.delete(resource.path); }),
    rename: vi.fn((source: vscode.Uri, target: vscode.Uri) => { entries.set(target.path, get(source)); entries.delete(source.path); }),
    watch: vi.fn(() => ({ dispose: vi.fn() })),
  };
  const registration = registerCodeFileSystemProvider(scheme, provider, { isCaseSensitive: true, ...options });
  subscriptions.push(events, registration);
  return { events, entries, provider, registration };
}

describe('standard extension FileSystemProvider host', () => {
  it('routes operations, creates parents and protects binary buffer ownership', async () => {
    const { provider } = fixture();
    await fs.createDirectory(uri('/nested/deep'));
    expect(await fs.readDirectory(uri('/nested'))).toEqual([['deep', FileType.Directory]]);
    const bytes = Buffer.from([1, 255, 0]);
    const writing = fs.writeFile(uri('/nested/deep/data.bin'), bytes); bytes[0] = 99; await writing;
    expect(provider.writeFile).toHaveBeenCalledWith(uri('/nested/deep/data.bin'), new Uint8Array([1, 255, 0]), { create: true, overwrite: true });
    const read = await fs.readFile(uri('/nested/deep/data.bin')); read[0] = 88;
    expect(await fs.readFile(uri('/nested/deep/data.bin'))).toEqual(new Uint8Array([1, 255, 0]));
    await fs.rename(uri('/nested/deep/data.bin'), uri('/nested/deep/renamed.bin'));
    await fs.delete(uri('/nested/deep/renamed.bin'), { recursive: true });
    await expect(fs.stat(uri('/nested/deep/renamed.bin'))).rejects.toMatchObject({ code: 'FileNotFound' });
    await expect(fs.delete(uri('/nested'), { useTrash: true })).rejects.toMatchObject({ code: 'Unavailable' });
  });
  it('copies trees across providers, validates overwrite and refuses self-copy', async () => {
    fixture(); fixture('destination');
    await fs.createDirectory(uri('/source/sub')); await fs.writeFile(uri('/source/sub/a'), encoder.encode('chapter'));
    await fs.copy(uri('/source'), uri('/copy', 'destination'));
    expect(new TextDecoder().decode(await fs.readFile(uri('/copy/sub/a', 'destination')))).toBe('chapter');
    await expect(fs.copy(uri('/source'), uri('/copy', 'destination'))).rejects.toMatchObject({ code: 'FileExists' });
    await fs.copy(uri('/source'), uri('/copy', 'destination'), { overwrite: true });
    await expect(fs.copy(uri('/source'), uri('/source/recursive'))).rejects.toMatchObject({ code: 'NoPermissions' });
    await expect(fs.rename(uri('/source'), uri('/source', 'destination'))).rejects.toMatchObject({ code: 'Unavailable' });
  });
  it('enforces provider permissions and retires watches and stale reads', async () => {
    const { provider, registration } = fixture();
    const watch = watchProvider(uri('/'), { recursive: true, excludes: ['**/skip'] });
    expect(provider.watch).toHaveBeenCalledWith(uri('/'), { recursive: true, excludes: ['**/skip'] });
    let finish!: (bytes: Uint8Array) => void;
    provider.readFile.mockImplementationOnce(() => new Promise<Uint8Array>(resolve => { finish = resolve; }) as unknown as Uint8Array);
    const reading = fs.readFile(uri('/slow')), rejected = expect(reading).rejects.toMatchObject({ code: 'Unavailable' });
    registration.dispose(); fixture(); finish(encoder.encode('stale')); await rejected;
    expect(provider.watch.mock.results[0]!.value.dispose).toHaveBeenCalledOnce(); watch.dispose();
    expect(provider.watch.mock.results[0]!.value.dispose).toHaveBeenCalledOnce();
    fixture('readonly', { isReadonly: true });
    expect(isProviderWritable('readonly')).toBe(false); expect(isProviderWritable('missing')).toBeUndefined();
    expect((await fs.stat(uri('/', 'readonly'))).permissions).toBe(FilePermission.Readonly);
    await expect(fs.writeFile(uri('/file', 'readonly'), encoder.encode('no'))).rejects.toMatchObject({ code: 'NoPermissions' });
    expect(() => registerCodeFileSystemProvider('file', provider)).toThrow(/不可注册/);
    expect(() => registerCodeFileSystemProvider('test-memory', provider)).toThrow(/已注册/);
  });
});

describe('Code-owned portable Typst memory drive', () => {
  it('isolates same-name chapters and preserves Unicode and literal percent names', () => {
    const memory = new TypstMemoryProvider(); subscriptions.push(memory);
    const a = URI.file('/book/a/章节%20.md'), b = URI.file('/book/b/章节%20.md');
    const first = memory.mapDocumentToMemory(a, '= 第一章'), second = memory.mapDocumentToMemory(b, '= 第二章');
    expect(first.path).toBe('/typst/current/章节%20.typ'); expect(second.path).toBe('/typst/current/章节%20-2.typ');
    expect(memory.getCurrentMemoryUri(a)).toBe(first); expect(memory.getCurrentMemoryUri(b)).toBe(second);
    expect(memory.mapDocumentToMemory(a, '= 更新')).toBe(first);
    expect(new TextDecoder().decode(memory.readFile(URI.parse(first.toString())))).toBe('= 更新');
    expect(memory.readDirectory(uri('/typst/current', 'andrea-typst'))).toHaveLength(2);
  });
  it('implements bytes, standard errors, changes, clear and disposal without Node dependencies', async () => {
    const memory = new TypstMemoryProvider(); subscriptions.push(memory);
    const changes = vi.fn(); subscriptions.push(memory.onDidChangeFile(changes));
    subscriptions.push(registerCodeFileSystemProvider('andrea-typst', memory, { isCaseSensitive: true }));
    const resource = uri('/typst/current/raw.typ', 'andrea-typst'), bytes = Buffer.from([0, 255]);
    memory.writeFile(resource, bytes, { create: true, overwrite: false }); bytes[0] = 33;
    const copy = await fs.readFile(resource); copy[0] = 44; expect(await fs.readFile(resource)).toEqual(new Uint8Array([0, 255]));
    expect(changes.mock.calls[0]![0]).toEqual([{ type: FileChangeType.Created, uri: resource }]);
    expect(() => memory.writeFile(resource, bytes, { create: true, overwrite: false })).toThrow(expect.objectContaining({ code: 'FileExists' }));
    await fs.writeFile(resource, encoder.encode('= 内容')); expect(changes.mock.calls[1]![0][0].type).toBe(FileChangeType.Changed);
    expect(() => memory.readFile(uri('/typst', 'andrea-typst'))).toThrow(expect.objectContaining({ code: 'FileIsADirectory' }));
    expect(() => memory.readFile(URI.from({ scheme: 'andrea-typst', authority: 'other', path: resource.path }))).toThrow(expect.objectContaining({ code: 'NoPermissions' }));
    memory.clearAll(); expect(changes.mock.calls.at(-1)![0].map((event: vscode.FileChangeEvent) => [event.type, event.uri.toString()])).toEqual([[FileChangeType.Deleted, resource.toString()]]);
    await expect(fs.stat(resource)).rejects.toMatchObject({ code: 'FileNotFound' });
    memory.dispose(); expect(() => memory.stat(resource)).toThrow(expect.objectContaining({ code: 'Unavailable' }));
  });
});
