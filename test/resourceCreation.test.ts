/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Async platform fixtures and method assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import JSON5 from 'json5';
import { registerPortableResourceCreation, type RESOURCE_CREATION_COMMANDS, type ResourceCreationHost } from '@anh/compat-core/resource-creation';
import * as templates from '../../andrea-novel-helper/src/compat-core/templateGenerators';
import { createNativeResourceCreationHost } from '../../andrea-novel-helper/src/commands/nativeResourceCreation';
import * as fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const control = vi.hoisted(() => ({ commands: new Map<string, (node?: unknown) => Promise<vscode.Uri | undefined>>(), folders: new Set<() => void>(), input: vi.fn(), pick: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn(), show: vi.fn(), auto: true, files: new Map<string, string>(), documents: [] as { isDirty: boolean; uri: vscode.Uri }[] }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Disposable, Uri: URI, FileType: { File: 1, Directory: 2 },
    commands: { registerCommand(id: string, action: (node?: unknown) => Promise<vscode.Uri | undefined>) { if (control.commands.has(id)) throw new Error('collision'); control.commands.set(id, action); return new Disposable(() => control.commands.delete(id)); } },
    workspace: {
      get textDocuments() { return control.documents; },
      fs: { async stat(uri: vscode.Uri) { if (['/book', '/book/novel-helper', '/book/novel-helper/.anh-fsdb', '/outside'].includes(uri.path)) return { type: 2 }; if (control.files.has(uri.path)) return { type: 1 }; throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); } },
      getConfiguration: () => ({ get: () => control.auto }), openTextDocument: async (uri: vscode.Uri) => ({ uri }),
      onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); },
    },
    window: { showInputBox: control.input, showQuickPick: control.pick, showInformationMessage: control.info, showWarningMessage: control.warning, showErrorMessage: control.error, showTextDocument: control.show },
  };
});
const owned: vscode.Disposable[] = [];
function fixture() {
  const host: ResourceCreationHost = {
    root: URI.file('/book'), isCurrent: () => true, uuid: vi.fn(() => '019b0000-0000-7000-8000-000000000001'),
    publish: vi.fn(async (uri, text, check) => { check(); if (control.files.has(uri.path)) throw new Error('exists'); control.files.set(uri.path, text); }),
    refresh: vi.fn(async check => { check(); }),
  };
  const registration = registerPortableResourceCreation({ subscriptions: owned } as unknown as vscode.ExtensionContext, host);
  return { host, registration, run: (name: typeof RESOURCE_CREATION_COMMANDS[number], node?: unknown) => control.commands.get('AndreaNovelHelper.' + name)!(node) };
}
beforeEach(() => { vi.clearAllMocks(); control.files.clear(); control.documents = []; control.auto = true; control.input.mockResolvedValue('手机灵感'); control.pick.mockResolvedValue('json5'); control.show.mockResolvedValue({}); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); control.commands.clear(); expect(control.folders.size).toBe(0); });
describe('original package resource creation commands', () => {
  it.each(['json5', 'txt', 'md', 'csv', 'toml'] as const)('creates all three original library kinds as %s and uses the original templates/names', async extension => {
    const f = fixture(); control.pick.mockResolvedValue(extension);
    const kinds = [['createCharacterGallery', 'role', templates.generateCharacterGalleryJson5, templates.generateMarkdownRoleTemplate, templates.generateCharacterGalleryToml],
      ['createSensitiveWords', 'sensitive', templates.generateSensitiveWordsJson5, templates.generateMarkdownSensitiveTemplate, templates.generateSensitiveWordsToml],
      ['createVocabulary', 'vocab', templates.generateVocabularyJson5, templates.generateMarkdownVocabularyTemplate, templates.generateVocabularyToml]] as const;
    for (const [command, keyword, json, md, toml] of kinds) {
      const uri = await f.run(command); expect(uri!.path).toBe(`/book/novel-helper/手机灵感_${keyword}.${extension}`);
      const text = control.files.get(uri!.path)!;
      const generate = { json5: json, md, toml };
      if (extension in generate) { const expected = generate[extension as keyof typeof generate](); expect(text).toBe(expected + (expected.endsWith('\n') ? '' : '\n')); }
      else if (extension === 'txt') expect(text).toMatch(/^# 一行一个/);
      else expect(text).toContain('lookupKeys_pinyin');
    }
    expect(f.host.publish).toHaveBeenCalledTimes(3); expect(f.host.refresh).toHaveBeenCalledTimes(3); expect(control.error).not.toHaveBeenCalled();
  });
  it('preserves original structured role, relationship and timeline schemas with real UUID-v7 injection', async () => {
    const f = fixture();
    for (const [command, ext] of [['createRoleFile', 'ojson5'], ['createRelationshipFile', 'rjson5'], ['createTimelineFile', 'tjson5']] as const) {
      const uri = await f.run(command, { resourceUri: URI.file('/book') }); expect(uri!.path).toBe(`/book/手机灵感.${ext}`);
      const value: unknown = JSON5.parse(control.files.get(uri!.path)!);
      if (ext === 'ojson5') expect(value).toMatchObject([{ uuid: '019b0000-0000-7000-8000-000000000001', name: '示例角色' }]);
      else if (ext === 'rjson5') expect(value).toMatchObject({ relationships: [{ sourceRoleUuid: '019b0000-0000-7000-8000-000000000001', relationshipType: '朋友' }] });
      else expect(value).toEqual({ events: [], connections: [] });
    }
    expect(f.host.uuid).toHaveBeenCalledTimes(3);
  });
  it('uses explicitly authorized native external resource directories through the same original command', async () => {
    const f = fixture(); f.host.additionalRoots = () => [URI.file('/outside')];
    const uri = await f.run('createCharacterGallery', { resourceUri: URI.file('/outside') });
    expect(uri!.path).toBe('/outside/手机灵感_role.json5'); expect(control.error).not.toHaveBeenCalled();
  });
  it.each(['md', 'json5'] as const)('creates the exact original %s regex template and treats cancel as cancel', async format => {
    const f = fixture(); control.pick.mockResolvedValue(format); control.input.mockResolvedValueOnce(undefined);
    expect(await f.run('createRegexPatterns')).toBeUndefined(); expect(f.host.publish).not.toHaveBeenCalled();
    control.input.mockResolvedValueOnce(''); const uri = await f.run('createRegexPatterns');
    expect(uri!.path).toBe('/book/novel-helper/regex-patterns.' + format);
    expect(control.files.get(uri!.path)).toBe(format === 'md' ? templates.generateMarkdownRegexPatternsTemplate() : templates.generateRegexPatternsTemplate());
  });
  it('preserves existing files, uses timestamp suffixes, and respects the original auto-keyword setting', async () => {
    const f = fixture(); control.files.set('/book/novel-helper/手机灵感_role.json5', '原角色');
    const uri = await f.run('createCharacterGallery'); expect(uri!.path).toMatch(/手机灵感_role_\d{8}_\d{6}\.json5$/); expect(control.files.get('/book/novel-helper/手机灵感_role.json5')).toBe('原角色');
    control.auto = false; control.input.mockResolvedValueOnce('');
    expect((await f.run('createVocabulary'))!.path).toBe('/book/novel-helper/vocabulary.json5');
    control.input.mockResolvedValueOnce('old.ojson5'); control.files.set('/book/novel-helper/old.ojson5', '旧内容');
    expect(await f.run('createRoleFile')).toBeUndefined(); expect(control.files.get('/book/novel-helper/old.ojson5')).toBe('旧内容');
  });
  it('rejects path traversal, cross-workspace targets and internal database directories', async () => {
    const f = fixture();
    for (const value of ['../覆盖', 'C:\\覆盖', '坏/名称', 'CON', 'NUL.md']) { control.input.mockResolvedValueOnce(value); await f.run('createRoleFile'); }
    await f.run('createRoleFile', URI.file('/outside')); await f.run('createRoleFile', { path: '/book' });
    await f.run('createRoleFile', URI.file('/book/novel-helper/.anh-fsdb'));
    expect(f.host.publish).not.toHaveBeenCalled(); expect(control.error).toHaveBeenCalledTimes(8); expect(control.error.mock.calls.at(-1)?.[0]).toContain('数据库');
  });
  it('serializes prompts, retires old prompts on a workspace roundtrip and releases registration conflicts', async () => {
    const f = fixture(); let release!: (value: string) => void;
    control.input.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = f.run('createRoleFile'); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await f.run('createVocabulary'); expect(control.input).toHaveBeenCalledOnce();
    control.folders.forEach(listener => { listener(); listener(); }); release('late'); await pending;
    expect(f.host.publish).not.toHaveBeenCalled(); expect(control.error).not.toHaveBeenCalled();
    expect(await f.run('createRoleFile')).toBeDefined(); expect(f.host.publish).toHaveBeenCalledOnce();
    f.registration.dispose(); control.commands.set('AndreaNovelHelper.createTimelineFile', async () => undefined);
    expect(fixture).toThrow('collision'); expect([...control.commands.keys()]).toEqual(['AndreaNovelHelper.createTimelineFile']); expect(control.folders.size).toBe(0);
  });
});

describe('original native resource publication adapter', () => {
  let directory: string;
  beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-resource-native-')); });
  afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });
  it('publishes exclusive complete template bytes and keeps an existing or dirty target unchanged', async () => {
    const root = URI.file(directory), uri = URI.joinPath(root, '角色.ojson5');
    const host = createNativeResourceCreationHost(root, () => true, () => {});
    const uuid = host.uuid(); expect(uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    await host.publish(uri, '原格式\r\n', () => {});
    await expect(host.publish(uri, '覆盖', () => {})).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await fs.readFile(uri.fsPath, 'utf8')).toBe('原格式\r\n');
    const dirty = URI.joinPath(root, '草稿.ojson5'); control.documents = [{ uri: dirty, isDirty: true }];
    await expect(host.publish(dirty, '覆盖', () => {})).rejects.toThrow('未保存'); expect(existsSync(dirty.fsPath)).toBe(false);
  });
  it('removes its new file when the owning operation retires after its write and preserves other files', async () => {
    const root = URI.file(directory), uri = URI.joinPath(root, '迟到.ojson5');
    const host = createNativeResourceCreationHost(root, () => true, () => {});
    await fs.writeFile(path.join(directory, '无关.txt'), '原内容');
    await expect(host.publish(uri, '新文件', () => { if (existsSync(uri.fsPath) && readFileSync(uri.fsPath, 'utf8') === '新文件') throw new Error('retired'); })).rejects.toThrow('retired');
    expect(existsSync(uri.fsPath)).toBe(false); expect(await fs.readFile(path.join(directory, '无关.txt'), 'utf8')).toBe('原内容');
  });
  it('retains explicit native external-resource roots while refusing unapproved paths and symbolic-link parents', async () => {
    const book = path.join(directory, 'book'), external = path.join(directory, 'external'), other = path.join(directory, 'other');
    await Promise.all([fs.mkdir(book), fs.mkdir(external), fs.mkdir(other)]);
    const host = createNativeResourceCreationHost(URI.file(book), () => true, () => {}, () => [URI.file(external)]);
    await host.publish(URI.file(path.join(external, '角色.ojson5')), '原模板', () => {});
    await expect(host.publish(URI.file(path.join(other, '角色.ojson5')), '覆盖', () => {})).rejects.toThrow('授权');
    await fs.symlink(external, path.join(book, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    await expect(host.publish(URI.file(path.join(book, 'link/新文件.ojson5')), '覆盖', () => {})).rejects.toThrow('符号链接');
    expect(existsSync(path.join(external, '新文件.ojson5'))).toBe(false);
  });
});
