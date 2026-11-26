/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Async host fixtures and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { DataTransfer, DataTransferItem } from '@anh/compat-core';
import { registerPortablePackageClipboard, pastePackageResource, type PackageClipboardHost } from '@anh/compat-core/package-clipboard';
import { PackageNode } from '@anh/compat-core/package-tree';
import { registerPortablePackageManagement, publishPackageManagement, type PackageManagementHost } from '@anh/compat-core/package-management';
import { mergeResourceKeywords } from '@anh/compat-core';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const control = vi.hoisted(() => ({ commands: new Map<string, (node?: unknown) => Promise<void>>(), folders: new Set<() => void>(), files: new Map<string, number>(),
  beforeStat: undefined as ((uri: vscode.Uri) => Promise<void>) | undefined, pick: vi.fn(), input: vi.fn(), warning: vi.fn(), error: vi.fn(), status: vi.fn(), copy: vi.fn(), apply: vi.fn(), settings: 'move', auto: true, native: false }));
vi.mock('vscode', async () => {
  const { Disposable, EventEmitter, DataTransferItem } = await import('@anh/compat-core'); const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Disposable, EventEmitter, DataTransferItem, Uri: URI, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    TreeItem: class { constructor(public label: unknown, public collapsibleState: number) {} }, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, ThemeIcon: class { constructor(public id: string) {} },
    WorkspaceEdit: class { source?: vscode.Uri; target?: vscode.Uri; options?: unknown; kind = 'rename'; renameFile(source: vscode.Uri, target: vscode.Uri, options: unknown) { this.source = source; this.target = target; this.options = options; } deleteFile(source: vscode.Uri, options: unknown) { this.kind = 'delete'; this.source = source; this.options = options; } },
    commands: { registerCommand(id: string, run: (node?: unknown) => Promise<void>) { if (control.commands.has(id)) throw new Error('collision'); control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    workspace: {
      onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); },
      getConfiguration: () => ({ get: (name: string) => name === 'dragDefaultAction' ? control.settings : control.auto }), applyEdit: control.apply,
      fs: {
        async stat(uri: vscode.Uri) {
          await control.beforeStat?.(uri);
          if (control.native) { try { const value = await fs.lstat(uri.fsPath); return { type: value.isSymbolicLink() ? 64 : value.isDirectory() ? 2 : 1 }; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); throw error; } }
          const type = control.files.get(uri.path); if (type === undefined) throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); return { type };
        },
        async readDirectory(uri: vscode.Uri) {
          if (control.native) return (await fs.readdir(uri.fsPath, { withFileTypes: true })).map(entry => [entry.name, entry.isDirectory() ? 2 : 1]);
          return [...control.files].filter(([path]) => path.startsWith(uri.path + '/') && !path.slice(uri.path.length + 1).includes('/')).map(([path, type]) => [path.slice(uri.path.length + 1), type]);
        }, copy: control.copy,
      },
    }, window: { showQuickPick: control.pick, showInputBox: control.input, showWarningMessage: control.warning, showErrorMessage: control.error, setStatusBarMessage: control.status },
  };
});
const owned: vscode.Disposable[] = [];
function fixture() {
  let current = true, selected: unknown[] = [];
  const host: PackageClipboardHost = { root: URI.file('/book'), externalRoots: () => [URI.file('/outside')], isCurrent: () => current, selection: () => selected,
    paste: vi.fn(async (source, target, cut, check) => {
      check(); if (control.files.has(target.path)) throw new Error('overwrite');
      for (const [path, type] of [...control.files]) if (path === source.path || path.startsWith(source.path + '/')) { control.files.set(target.path + path.slice(source.path.length), type); if (cut) control.files.delete(path); }
    }), refresh: vi.fn(),
  };
  const context = { subscriptions: owned } as unknown as vscode.ExtensionContext, controller = registerPortablePackageClipboard(context, host);
  return { host, context, controller, setSelection: (values: unknown[]) => { selected = values; }, retire: () => { current = false; },
    run: (name: 'copy' | 'cut' | 'paste', node?: unknown) => control.commands.get('AndreaNovelHelper.package.' + name)!(node) };
}
const uri = (name: string) => URI.file('/book/novel-helper/' + name);
beforeEach(() => {
  vi.clearAllMocks(); control.files.clear(); control.native = false; control.settings = 'move'; control.auto = true; control.beforeStat = undefined;
  for (const dir of ['/book', '/book/novel-helper', '/book/novel-helper/sub', '/outside']) control.files.set(dir, 2);
  for (const name of ['角色%2F #.ojson5', '正文.md', '.secret']) control.files.set(uri(name).path, 1);
  control.apply.mockResolvedValue(true); control.pick.mockResolvedValue(undefined); control.input.mockResolvedValue(undefined); control.warning.mockResolvedValue(undefined);
});
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); control.commands.clear(); expect(control.folders.size).toBe(0); });

describe('original shared package clipboard and drag', () => {
  it('retains original collision names including dotfiles and keeps file-target paste at the helper root', async () => {
    const f = fixture(); await f.run('copy', uri('角色%2F #.ojson5')); await f.run('paste', uri('正文.md')); await f.run('paste');
    expect(control.files.has(uri('角色%2F # (1).ojson5').path)).toBe(true); expect(control.files.has(uri('角色%2F # (2).ojson5').path)).toBe(true);
    await f.run('copy', uri('.secret')); await f.run('paste'); expect(control.files.has(uri('.secret (1)').path)).toBe(true); expect(control.error).not.toHaveBeenCalled();
  });
  it('captures original selection precedence, explicit arrays and parent deduplication before queued execution', async () => {
    const f = fixture(); f.setSelection([uri('正文.md')]); await f.run('copy', uri('角色%2F #.ojson5')); await f.run('paste', uri('sub'));
    expect(control.files.has(uri('sub/正文.md').path)).toBe(true); expect(control.files.has(uri('sub/角色%2F #.ojson5').path)).toBe(false);
    control.files.set(uri('sub/inside.md').path, 1); await f.run('copy', [uri('sub'), uri('sub/inside.md'), uri('sub')]); await f.run('paste');
    expect(f.host.paste).toHaveBeenCalledTimes(2); expect(control.files.has(uri('sub (1)/inside.md').path)).toBe(true);
  });
  it('preserves only failed cuts for retry and never repeats successful moves', async () => {
    const f = fixture(), publish = f.host.paste; let fail = true;
    vi.mocked(f.host.paste).mockImplementation(async (...args) => { if (args[0].path.endsWith('正文.md') && fail) throw new Error('temporary'); return publishImpl(...args); });
    async function publishImpl(source: vscode.Uri, target: vscode.Uri, cut: boolean, check: () => void) { check(); control.files.set(target.path, control.files.get(source.path)!); if (cut) control.files.delete(source.path); }
    await f.run('cut', [uri('角色%2F #.ojson5'), uri('正文.md')]); await f.run('paste', uri('sub'));
    expect(control.files.has(uri('角色%2F #.ojson5').path)).toBe(false); expect(control.files.has(uri('正文.md').path)).toBe(true);
    fail = false; await f.run('paste', uri('sub')); await f.run('paste', uri('sub'));
    expect(publish).toHaveBeenCalledTimes(3); expect(control.files.has(uri('sub/角色%2F # (1).ojson5').path)).toBe(false);
  });
  it('rejects self/descendant targets, protected database ancestry and unauthorized resources', async () => {
    const f = fixture(); control.files.set(uri('sub/deeper').path, 2); await f.run('copy', uri('sub')); await f.run('paste', uri('sub/deeper'));
    await f.run('copy', URI.file('/secret')); await f.run('copy', URI.file('/book/novel-helper'));
    expect(f.host.paste).not.toHaveBeenCalled(); expect(control.error).toHaveBeenCalledTimes(3);
  });
  it('checks symbolic parents, nested source links and target links before publishing', async () => {
    const f = fixture(); control.files.set(uri('linked').path, 66); control.files.set(uri('linked/file').path, 1);
    await f.run('copy', uri('linked/file')); expect(control.error.mock.calls.at(-1)?.[0]).toContain('符号链接');
    control.files.set(uri('sub/escape').path, 65); await f.run('copy', uri('sub')); await f.run('paste');
    await f.run('copy', uri('正文.md')); await f.run('paste', uri('linked'));
    expect(f.host.paste).not.toHaveBeenCalled(); expect(control.error).toHaveBeenCalledTimes(3);
  });
  it('keeps an applied cut consumed even when the later refresh fails', async () => {
    const f = fixture(); vi.mocked(f.host.refresh).mockRejectedValueOnce(new Error('refresh failed'));
    await f.run('cut', uri('正文.md')); await f.run('paste', uri('sub')); await f.run('paste', uri('sub'));
    expect(f.host.paste).toHaveBeenCalledOnce(); expect(control.files.has(uri('sub/正文.md').path)).toBe(true);
  });
  it('retires pending reads and clears clipboard on workspace roundtrips, then accepts fresh operations', async () => {
    const f = fixture(); let release!: () => void, entered = false; const gate = new Promise<void>(resolve => { release = resolve; });
    control.beforeStat = async resource => { if (resource.path === uri('正文.md').path) { entered = true; await gate; } };
    const pending = f.run('cut', uri('正文.md')); await vi.waitFor(() => expect(entered).toBe(true));
    for (const listener of control.folders) { listener(); listener(); } release(); await pending; await f.run('paste', uri('sub'));
    expect(f.host.paste).not.toHaveBeenCalled(); expect(control.error).not.toHaveBeenCalled();
    control.beforeStat = undefined; await f.run('copy', uri('正文.md')); await f.run('paste', uri('sub')); expect(f.host.paste).toHaveBeenCalledOnce();
  });
  it('uses explicit authorized external roots while retaining source bytes on copy', async () => {
    const f = fixture(); control.files.set('/outside/role.ojson5', 1); await f.run('copy', URI.file('/outside/role.ojson5')); await f.run('paste');
    expect(control.files.has('/outside/role.ojson5')).toBe(true); expect(control.files.has(uri('role.ojson5').path)).toBe(true);
  });
  it('filters feature nodes from drags, preserves original MIME and performs an explicit copy drop', async () => {
    const f = fixture(), drag = new DataTransfer(), source = new PackageNode(uri('正文.md'), 0, false), token = { isCancellationRequested: false } as vscode.CancellationToken;
    await f.controller.dragAndDropController.handleDrag([{ resourceUri: URI.file('/book') }, source], drag);
    expect(await drag.get('text/uri-list')!.asString()).toBe(uri('正文.md').toString());
    control.settings = 'copy'; await f.controller.dragAndDropController.handleDrop(new PackageNode(uri('sub'), 1, true), drag, token);
    expect(control.files.has(uri('正文.md').path)).toBe(true); expect(control.files.has(uri('sub/正文.md').path)).toBe(true);
  });
  it('cancels the original ask dialog and rejects an accepted drop after its workspace retired', async () => {
    const f = fixture(), data = new DataTransfer(), token = { isCancellationRequested: false } as vscode.CancellationToken;
    data.set('text/uri-list', new DataTransferItem('# file list\n' + uri('正文.md').toString())); control.settings = 'ask';
    await f.controller.dragAndDropController.handleDrop(undefined, data, token); expect(f.host.paste).not.toHaveBeenCalled();
    control.pick.mockImplementationOnce(async () => { for (const listener of control.folders) { listener(); listener(); } return { action: 'move' }; });
    await f.controller.dragAndDropController.handleDrop(undefined, data, token); expect(f.host.paste).not.toHaveBeenCalled(); expect(control.error).not.toHaveBeenCalled();
  });
  it('reports rejected drag data without leaking rejected promises and suppresses stale drag failures', async () => {
    const f = fixture(), data = new DataTransfer(), token = { isCancellationRequested: false } as vscode.CancellationToken;
    const item = new DataTransferItem(''); vi.spyOn(item, 'asString').mockRejectedValue(new Error('drag read refused')); data.set('text/uri-list', item);
    await expect(f.controller.dragAndDropController.handleDrop(undefined, data, token)).resolves.toBeUndefined();
    expect(control.error.mock.calls.at(-1)?.[0]).toContain('drag read refused'); control.error.mockClear();
    vi.mocked(item.asString).mockImplementationOnce(async () => { for (const listener of control.folders) listener(); throw new Error('retired'); });
    await f.controller.dragAndDropController.handleDrop(undefined, data, token); expect(control.error).not.toHaveBeenCalled(); expect(f.host.paste).not.toHaveBeenCalled();
  });
  it('cleans partial command registration without disturbing the external conflict', () => {
    control.commands.set('AndreaNovelHelper.package.cut', vi.fn()); const baseline = [...control.commands.keys()];
    expect(() => fixture()).toThrow('collision'); expect([...control.commands.keys()]).toEqual(baseline); expect(control.folders.size).toBe(0);
    control.commands.clear(); const f = fixture(); f.controller.dispose(); expect(control.commands.size).toBe(0);
  });
});

function management() {
  const host: PackageManagementHost = { root: URI.file('/book'), externalRoots: () => [URI.file('/outside')], isCurrent: () => true,
    keywords: () => mergeResourceKeywords({ characterFileKeywords: ['我的自定义角色'] }), refresh: vi.fn(),
    publish: vi.fn(async (change, check) => {
      check();
      if (change.kind === 'create') { if (control.files.has(change.uri.path)) throw new Error('exists'); control.files.set(change.uri.path, 2); return; }
      for (const [path, type] of [...control.files]) if (path === change.uri.path || path.startsWith(change.uri.path + '/')) {
        control.files.delete(path); if (change.kind === 'rename') control.files.set(change.target.path + path.slice(change.uri.path.length), type);
      }
    }),
  };
  const registration = registerPortablePackageManagement({ subscriptions: owned } as unknown as vscode.ExtensionContext, host);
  return { host, registration, run: (name: 'renamePackage' | 'createSubPackage' | 'deleteNode', node?: unknown) => control.commands.get('AndreaNovelHelper.' + name)!(node) };
}
describe('original shared package management', () => {
  it.each(['json5', 'txt', 'csv', 'md', 'toml'])('preserves a custom project keyword and original name prompt in %s', async extension => {
    const f = management(), source = uri('原名_我的自定义角色.' + extension); control.files.set(source.path, 1);
    control.pick.mockResolvedValueOnce('角色'); control.input.mockResolvedValueOnce('手机 灵感'); await f.run('renamePackage', source);
    expect(control.files.has(uri('手机-灵感_我的自定义角色.' + extension).path)).toBe(true);
    expect(control.input.mock.calls[0]![0]).toMatchObject({ value: '原名' }); expect(control.error).not.toHaveBeenCalled();
  });
  it('keeps original fixed type conversion and legacy non-Markdown suffixes', async () => {
    const f = management(); control.pick.mockResolvedValueOnce('敏感词'); control.input.mockResolvedValueOnce('禁用'); await f.run('renamePackage', uri('正文.md'));
    expect(control.files.has(uri('禁用_sensitive.md').path)).toBe(true);
    control.files.set(uri('原角色.JSON5').path, 1); control.pick.mockResolvedValueOnce('角色'); control.input.mockResolvedValueOnce('新名'); await f.run('renamePackage', uri('原角色.JSON5'));
    expect(control.files.has(uri('新名_role.json5').path)).toBe(true);
    control.auto = false; control.files.set(uri('old.txt').path, 1); control.pick.mockResolvedValueOnce('词汇'); control.input.mockResolvedValueOnce('世界观'); await f.run('renamePackage', uri('old.txt'));
    expect(control.files.has(uri('世界观_vocabulary.txt').path)).toBe(true);
  });
  it('retains original Markdown legacy sanitizing/defaults while making Cancel non-destructive', async () => {
    const f = management(); control.auto = false;
    control.pick.mockResolvedValueOnce('角色'); control.input.mockResolvedValueOnce(''); await f.run('renamePackage', uri('正文.md'));
    expect(control.files.has(uri('character-gallery.md').path)).toBe(true);
    control.pick.mockResolvedValueOnce('敏感词'); control.input.mockResolvedValueOnce('灵感 ?名称'); await f.run('renamePackage', uri('character-gallery.md'));
    expect(control.files.has(uri('灵感_名称_sensitive.md').path)).toBe(true);
    control.pick.mockResolvedValueOnce('词汇'); await f.run('renamePackage', uri('灵感_名称_sensitive.md')); expect(f.host.publish).toHaveBeenCalledTimes(2);
  });
  it('uses original generic basename prompts, creates only directories and confirms recursive deletion', async () => {
    const f = management(); control.input.mockResolvedValueOnce('手机%2F #'); await f.run('renamePackage', uri('角色%2F #.ojson5'));
    expect(control.files.has(uri('手机%2F #.ojson5').path)).toBe(true);
    control.input.mockResolvedValueOnce('子包'); await f.run('createSubPackage', URI.file('/book/novel-helper')); expect(control.files.get(uri('子包').path)).toBe(2);
    control.files.set(uri('子包/file').path, 1); control.warning.mockResolvedValueOnce('Yes'); await f.run('deleteNode', uri('子包'));
    expect(control.files.has(uri('子包/file').path)).toBe(false); expect(control.warning.mock.calls[0]![0]).toBe('Delete 子包?'); expect(control.error).not.toHaveBeenCalled();
  });
  it('protects roots, databases, links, synthetic nodes and invalid cross-platform names', async () => {
    const f = management();
    for (const value of [URI.file('/book'), URI.file('/outside'), URI.file('/secret'), URI.file('/book/novel-helper'), { resourceUri: uri('正文.md') }]) await f.run('deleteNode', value);
    for (const name of ['../escape', 'CON.txt', 'bad/child', 'trailing.']) { control.input.mockResolvedValueOnce(name); await f.run('createSubPackage', uri('sub')); }
    control.files.set(uri('sub/link').path, 65); control.warning.mockResolvedValueOnce('Yes'); await f.run('deleteNode', uri('sub'));
    expect(f.host.publish).not.toHaveBeenCalled(); expect(control.error).toHaveBeenCalledTimes(10);
  });
  it('refuses existing destinations and existing subpackages without overwriting them', async () => {
    const f = management(); control.input.mockResolvedValueOnce('sub'); await f.run('createSubPackage', URI.file('/book/novel-helper'));
    control.files.set(uri('角色.ojson5').path, 1); control.input.mockResolvedValueOnce('角色'); await f.run('renamePackage', uri('角色%2F #.ojson5'));
    expect(f.host.publish).not.toHaveBeenCalled(); expect(control.warning).toHaveBeenCalledWith('Sub-package already exists'); expect(control.error.mock.calls.at(-1)?.[0]).toContain('已存在');
  });
  it('retires an accepted rename dialog after an engineering workspace roundtrip and permits a fresh call', async () => {
    const f = management(); let release!: (name: string) => void;
    control.input.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); const pending = f.run('renamePackage', uri('角色%2F #.ojson5'));
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); for (const listener of control.folders) { listener(); listener(); } release('过期'); await pending;
    expect(f.host.publish).not.toHaveBeenCalled(); expect(control.error).not.toHaveBeenCalled();
    control.input.mockResolvedValueOnce('新鲜'); await f.run('renamePackage', uri('角色%2F #.ojson5')); expect(control.files.has(uri('新鲜.ojson5').path)).toBe(true);
  });
  it('cleans partial management registration on a later conflict and permits retry', () => {
    control.commands.set('AndreaNovelHelper.renamePackage', vi.fn()); expect(() => management()).toThrow('collision');
    expect([...control.commands.keys()]).toEqual(['AndreaNovelHelper.renamePackage']); expect(control.folders.size).toBe(0);
    control.commands.clear(); const f = management(); f.registration.dispose(); expect(control.commands.size).toBe(0);
  });
  it('publishes native rename/deletion through standard editor edits and rejects an unsuccessful application', async () => {
    const check = vi.fn(); await publishPackageManagement({ kind: 'delete', uri: uri('sub'), directory: true }, check);
    expect(control.apply.mock.calls[0]![0]).toMatchObject({ kind: 'delete', options: { recursive: true, ignoreIfNotExists: false } });
    await publishPackageManagement({ kind: 'rename', uri: uri('正文.md'), target: uri('new.md') }, check);
    expect(control.apply.mock.calls[1]![0]).toMatchObject({ options: { overwrite: false } });
    control.apply.mockResolvedValueOnce(false); await expect(publishPackageManagement({ kind: 'delete', uri: uri('正文.md'), directory: false }, check)).rejects.toThrow('文件编辑未完成');
  });
});

describe('native Code package publication through standard file APIs', () => {
  it('runs original native management against real directories and unchanged resource bytes', async () => {
    control.native = true; const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-package-management-')), root = URI.file(directory), helper = URI.joinPath(root, 'novel-helper');
    await fs.mkdir(helper.fsPath); const original = '// Code\r\n[{name:"角色",future:true}]\r\n', source = URI.joinPath(helper, '角色%2F #.ojson5'); await fs.writeFile(source.fsPath, original);
    control.apply.mockImplementation(async (edit: { kind: string; source: vscode.Uri; target: vscode.Uri; options: { recursive: boolean; overwrite: boolean } }) => {
      if (edit.kind === 'delete') await fs.rm(edit.source.fsPath, { recursive: edit.options.recursive });
      else { expect(edit.options.overwrite).toBe(false); await fs.rename(edit.source.fsPath, edit.target.fsPath); } return true;
    });
    const registration = registerPortablePackageManagement({ subscriptions: owned } as unknown as vscode.ExtensionContext, { root, externalRoots: () => [], isCurrent: () => true, keywords: () => mergeResourceKeywords(), refresh() {},
      async publish(change, check) { check(); if (change.kind === 'create') { await fs.mkdir(change.uri.fsPath); check(); } else await publishPackageManagement(change, check); },
    });
    try {
      control.input.mockResolvedValueOnce('子包'); await control.commands.get('AndreaNovelHelper.createSubPackage')!(helper);
      expect((await fs.stat(URI.joinPath(helper, '子包').fsPath)).isDirectory()).toBe(true);
      control.input.mockResolvedValueOnce('手机人物'); await control.commands.get('AndreaNovelHelper.renamePackage')!(source);
      expect(await fs.readFile(URI.joinPath(helper, '手机人物.ojson5').fsPath, 'utf8')).toBe(original);
      await fs.writeFile(URI.joinPath(helper, '子包', '嵌套.ojson5').fsPath, original); control.warning.mockResolvedValueOnce('Yes');
      await control.commands.get('AndreaNovelHelper.deleteNode')!(URI.joinPath(helper, '子包'));
      expect(await fs.stat(URI.joinPath(helper, '子包').fsPath).catch(() => null)).toBeNull(); expect(control.error).not.toHaveBeenCalled();
    } finally { registration.dispose(); control.native = false; await fs.rm(directory, { recursive: true, force: true }); }
  });
  it('copies and cuts real nested files with original collision names and exclusive targets', async () => {
    control.native = true; const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-package-native-'));
    const root = URI.file(directory), helper = URI.joinPath(root, 'novel-helper');
    await fs.mkdir(helper.fsPath); await fs.mkdir(URI.joinPath(helper, '资料.v1').fsPath); await fs.writeFile(URI.joinPath(helper, '资料.v1', '角色%2F #.ojson5').fsPath, '// 原 Code\r\n[{name:"原角色",future:true}]\r\n');
    control.copy.mockImplementation(async (source: vscode.Uri, target: vscode.Uri, options: { overwrite: boolean }) => { expect(options.overwrite).toBe(false); await fs.cp(source.fsPath, target.fsPath, { recursive: true, force: false, errorOnExist: true }); });
    control.apply.mockImplementation(async (edit: { source: vscode.Uri; target: vscode.Uri; options: { overwrite: boolean } }) => { expect(edit.options.overwrite).toBe(false); await fs.rename(edit.source.fsPath, edit.target.fsPath); return true; });
    const controller = registerPortablePackageClipboard({ subscriptions: owned } as unknown as vscode.ExtensionContext, { root, externalRoots: () => [], isCurrent: () => true, selection: () => [], paste: pastePackageResource, refresh() {} });
    try {
      await controller.copy(URI.joinPath(helper, '资料.v1')); await controller.paste();
      expect(await fs.readFile(URI.joinPath(helper, '资料 (1).v1', '角色%2F #.ojson5').fsPath, 'utf8')).toBe('// 原 Code\r\n[{name:"原角色",future:true}]\r\n');
      await fs.mkdir(URI.joinPath(helper, '目标').fsPath); await controller.copy(URI.joinPath(helper, '资料 (1).v1'), true); await controller.paste(URI.joinPath(helper, '目标'));
      expect(await fs.readFile(URI.joinPath(helper, '目标', '资料 (1).v1', '角色%2F #.ojson5').fsPath, 'utf8')).toContain('future:true');
      expect(control.copy).toHaveBeenCalledOnce(); expect(control.apply).toHaveBeenCalledOnce(); expect(control.error).not.toHaveBeenCalled();
    } finally { controller.dispose(); control.native = false; await fs.rm(directory, { recursive: true, force: true }); }
  });
  it('reports a native rename refused by the workspace instead of claiming success', async () => {
    control.apply.mockResolvedValue(false);
    await expect(pastePackageResource(uri('正文.md'), uri('sub/正文.md'), true, () => {})).rejects.toThrow('无法移动');
  });
});
