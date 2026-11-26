import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { PortableOutlineFSProvider, outlineAliasUri, outlineDirectUri } from '../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider';
import { followingOutlineTargets } from '../../andrea-novel-helper/src/commands/portableOutlineCommands';

const api = vi.hoisted(() => ({ language: 'zh-cn', documents: [] as vscode.TextDocument[], changed: undefined as ((document: vscode.TextDocument) => void) | undefined }));
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable } = await import('@anh/compat-core');
  const { URI: Uri } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const changes = new EventEmitter<{ document: vscode.TextDocument }>();
  api.changed = document => changes.fire({ document });
  return {
    Uri, EventEmitter, Disposable, env: { get language() { return api.language; } }, FileType: { File: 1, Directory: 2 }, FileChangeType: { Changed: 1 },
    FileSystemError: {
      Unavailable: (value: unknown) => new Error(`Unavailable: ${String(value)}`),
      NoPermissions: (value: unknown) => new Error(`NoPermissions: ${String(value)}`),
      FileNotFound: (value: unknown) => new Error(`FileNotFound: ${String(value)}`),
      FileExists: (value: unknown) => new Error(`FileExists: ${String(value)}`),
    },
    workspace: { get textDocuments() { return api.documents; }, onDidChangeTextDocument: changes.event },
  };
});
const owned: PortableOutlineFSProvider[] = [];
function setup() {
  const files = new Map([['old_outline.md', 'old'], ['new_outline.md', 'new']]);
  let live = true;
  const host = {
    isCurrent: () => live,
    read: vi.fn((relative: string) => Promise.resolve(files.get(relative) ?? null)),
    write: vi.fn((relative: string, text: string, expected: string | null, check: () => void) => {
      check();
      if ((files.get(relative) ?? null) !== expected) return Promise.reject(new Error('external conflict'));
      files.set(relative, text); return Promise.resolve();
    }),
  };
  const provider = new PortableOutlineFSProvider(host); owned.push(provider);
  return { files, host, provider, retire: () => { live = false; } };
}
afterEach(() => { for (const provider of owned.splice(0)) provider.dispose(); api.documents = []; api.language = 'zh-cn'; });

describe('original Code outline alias target safety', () => {
  it('blocks an old buffer edited between retarget and reload, then accepts edits after the new content is observed', async () => {
    const { provider, files } = setup(), uri = outlineAliasUri('file');
    let text = 'old', dirty = false;
    const document = { uri, getText: () => text, get isDirty() { return dirty; } } as vscode.TextDocument;
    api.documents = [document];
    await provider.follow('old_outline.md');
    await provider.follow('new_outline.md');
    text = 'old with edits'; dirty = true; api.changed!(document);
    await expect(provider.writeFile(uri, new TextEncoder().encode(text))).rejects.toThrow('正在切换');
    expect(files.get('old_outline.md')).toBe('old'); expect(files.get('new_outline.md')).toBe('new');
    text = 'new'; dirty = false; api.changed!(document);
    text = 'new with edits'; dirty = true; api.changed!(document);
    await provider.writeFile(uri, new TextEncoder().encode(text));
    expect(files.get('new_outline.md')).toBe('new with edits'); expect(files.get('old_outline.md')).toBe('old');
  });
  it('rejects a write captured before a pending retarget instead of sending it to the new target', async () => {
    const { provider, host, files } = setup(), uri = outlineAliasUri('file');
    await provider.follow('old_outline.md');
    let release!: () => void;
    host.read.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); return 'new'; });
    const changing = provider.follow('new_outline.md');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const saving = expect(provider.writeFile(uri, new TextEncoder().encode('wrong target'))).rejects.toThrow('目标已切换');
    release(); await changing; await saving;
    expect(files.get('old_outline.md')).toBe('old'); expect(files.get('new_outline.md')).toBe('new');
  });
  it('checks retirement again inside an asynchronous physical write', async () => {
    const { provider, host, retire, files } = setup(), uri = outlineAliasUri('file');
    await provider.follow('old_outline.md');
    let release!: () => void;
    host.write.mockImplementationOnce(async (relative, text, _expected, check) => {
      await new Promise<void>(resolve => { release = resolve; }); check(); files.set(relative, text);
    });
    const saving = expect(provider.writeFile(uri, new TextEncoder().encode('stale'))).rejects.toThrow('会话已结束');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    retire(); release(); await saving;
    expect(files.get('old_outline.md')).toBe('old');
  });
  it('keeps literal URI characters, enforces create/overwrite flags and validates traversal segments', async () => {
    const { provider, files } = setup(), relative = '字面%2F=|.md', uri = outlineDirectUri(relative);
    files.set(relative, 'literal');
    expect(new TextDecoder().decode(await provider.readFile(uri))).toBe('literal');
    await expect(provider.writeFile(uri, new TextEncoder().encode('overwrite'), { create: true, overwrite: false })).rejects.toThrow('FileExists');
    await expect(provider.writeFile(outlineDirectUri('missing.md'), new Uint8Array(), { create: false, overwrite: true })).rejects.toThrow('FileNotFound');
    expect(() => outlineDirectUri('../escape.md')).toThrow();
    const query = uri.with({ path: '/', query: `rel=${encodeURIComponent(relative)}` });
    expect(new TextDecoder().decode(await provider.readFile(query))).toBe('literal');
    expect((await provider.stat(query)).type).toBe(1);
  });
  it('preserves Code command naming for root, nested and plaintext documents', () => {
    expect(followingOutlineTargets('chapter.md')).toMatchObject({ dir: 'root_dir_outline.md', file: 'chapter_outline.md' });
    expect(followingOutlineTargets('卷/scene.txt')).toMatchObject({ dir: '卷/卷_dir_outline.md', file: '卷/scene.txt_outline.md' });
    expect(followingOutlineTargets('卷/scene_dir.md').file).toBe('卷/scene_dir_outline.md');
  });
  it('keeps the original English and Chinese alias names on the same physical targets', async () => {
    const { provider } = setup();
    await provider.follow('old_outline.md');
    expect(outlineAliasUri('file').path).toBe('/文件大纲.md');
    api.language = 'en';
    expect(outlineAliasUri('file').path).toBe('/outline_file.md');
    expect(new TextDecoder().decode(await provider.readFile(outlineAliasUri('file')))).toBe('old');
  });
  it('publishes fixed-document reload events on a physical change without writing the file', async () => {
    const { provider, files, host } = setup(), target = outlineDirectUri('old_outline.md');
    await provider.readFile(target);
    const legacy = target.with({ path: '/', query: 'rel=old_outline.md' });
    api.documents = [{ uri: legacy, getText: () => 'old', isDirty: false } as vscode.TextDocument];
    const received: string[] = [];
    const subscription = provider.onDidChangeFile(events => received.push(...events.map(event => event.uri.toString())));
    files.set('old_outline.md', 'updated externally'); provider.notifyPhysicalChange('old_outline.md');
    expect(received).toContain(target.toString());
    expect(received).toContain(legacy.toString());
    expect(new TextDecoder().decode(await provider.readFile(target))).toBe('updated externally');
    expect(host.write).not.toHaveBeenCalled(); subscription.dispose();
  });
});
