/* eslint-disable @typescript-eslint/require-await -- Async standard-host fixtures. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { PortablePackageManagerProvider, PortableRoleTreeDataProvider, PACKAGE_ROLE_RENDER_OPTIONS, registerPortablePackageNavigation, type PackageManagerNode } from '@anh/compat-core/package-tree';
import type { Role } from '@anh/compat-core';

const control = vi.hoisted(() => ({ settings: new Map<string, unknown>(), files: new Map<string, number>(),
  commands: new Map<string, (...args: unknown[]) => Promise<unknown>>(), folders: new Set<() => void>(), execute: vi.fn(), warning: vi.fn(), open: vi.fn(), show: vi.fn(),
  beforeStat: undefined as ((uri: vscode.Uri) => Promise<void>) | undefined, beforeList: undefined as ((uri: vscode.Uri) => Promise<void>) | undefined }));
vi.mock('vscode', async () => {
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  class ThemeIcon { static File = new ThemeIcon('file'); constructor(public id: string) {} }
  return { Disposable, EventEmitter, Uri: URI, ThemeIcon, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    TreeItem: class { constructor(public label: string | vscode.Uri, public collapsibleState: number) {} }, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    commands: { registerCommand(id: string, action: (...args: unknown[]) => Promise<unknown>) { if (control.commands.has(id)) throw new Error('collision'); control.commands.set(id, action); return new Disposable(() => control.commands.delete(id)); }, executeCommand: control.execute },
    workspace: {
      getConfiguration: (section: string) => ({ get: (key: string, fallback: unknown) => control.settings.get(section ? `${section}.${key}` : key) ?? fallback }),
      onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); },
      openTextDocument: control.open,
      fs: { async stat(uri: vscode.Uri) { await control.beforeStat?.(uri); const type = control.files.get(uri.path); if (type === undefined) throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); return { type }; },
        async readDirectory(uri: vscode.Uri) { await control.beforeList?.(uri); return [...control.files].filter(([path]) => path.startsWith(uri.path + '/') && !path.slice(uri.path.length + 1).includes('/')).map(([path, type]) => [path.slice(uri.path.length + 1), type]); } },
    }, window: { showWarningMessage: control.warning, showTextDocument: control.show },
  };
});
const owned: { dispose(): void }[] = [];
function fixture() {
  let current = true;
  const root = URI.file('/book'), values = new Map<string, unknown>(), update = vi.fn(async (key: string, value: unknown) => { values.set(key, value); });
  const state = { get: (key: string, fallback: unknown) => values.get(key) ?? fallback, update } as unknown as vscode.Memento;
  const context = { subscriptions: owned, workspaceState: state } as unknown as vscode.ExtensionContext;
  const roles: Role[] = [{ name: '手机角色', type: '角色', sourcePath: '/book/novel-helper/角色%2F #.ojson5', description: '完整人物设定', future: { list: ['灵感', { detail: '保留扩展字段' }] } }];
  const external = [URI.file('/outside')];
  const roleTree = new PortableRoleTreeDataProvider({ getRoles: () => roles, roleTooltip: role => role.name, labelForRoleKey: key => key, iconForRoleKey: () => ({ id: 'symbol-field' }) as vscode.ThemeIcon, resolveRoleIcon: () => root, expanded: new Set() }, PACKAGE_ROLE_RENDER_OPTIONS); owned.push(roleTree);
  const host = { isCurrent: () => current, getRoles: () => roles, roleTree, externalRoots: () => external, prepare: vi.fn(async check => check()) };
  const provider = new PortablePackageManagerProvider(root, state, host); owned.push(provider);
  const reveal = vi.fn(async () => {}), view = { reveal } as unknown as vscode.TreeView<PackageManagerNode>;
  const isRoleResource = vi.fn(async () => true);
  return { root, state, values, update, context, host, roles, external, provider, reveal, isRoleResource,
    retire: () => { current = false; }, register: () => registerPortablePackageNavigation(context, provider, view, { isCurrent: host.isCurrent, isRoleResource }),
    run: (name: string, ...args: unknown[]) => control.commands.get('AndreaNovelHelper.' + name)!(...args),
    async book() { return (await provider.getChildren()).find(node => 'contextValue' in node && node.contextValue === 'package')!; },
  };
}
const item = (nodes: PackageManagerNode[], context: string) => nodes.find(node => 'contextValue' in node && node.contextValue === context)!;
beforeEach(() => {
  vi.clearAllMocks(); control.files.clear(); control.settings.clear(); control.beforeStat = control.beforeList = undefined;
  for (const dir of ['/book', '/book/novel-helper', '/outside']) control.files.set(dir, 2);
  control.execute.mockResolvedValue(undefined); control.open.mockImplementation(async uri => ({ uri }));
});
afterEach(() => { owned.splice(0).reverse().forEach(value => value.dispose()); control.commands.clear(); expect(control.folders.size).toBe(0); });

describe('shared original package tree', () => {
  it('keeps the original roots, fourteen features, settings filenames and stable parent identities', async () => {
    const f = fixture(), roots = await f.provider.getChildren();
    expect(roots.map(node => 'contextValue' in node && node.contextValue)).toEqual(['commonFeaturesRoot', 'projectSettingsFilesRoot', 'externalRoleFolder', 'package']);
    const features = await f.provider.getChildren(roots[0]); expect(features).toHaveLength(14);
    expect(features.map(node => f.provider.getTreeItem(node).command?.command)).toContain('AndreaNovelHelper.projectInitWizard.graphical');
    for (const feature of features) expect(f.provider.getParent(feature)).toBe(roots[0]);
    let configs = await f.provider.getChildren(roots[1]); expect(configs.map(node => f.provider.getTreeItem(node).label)).toEqual(['anhproject.md', 'project-config.json5']);
    expect(f.provider.getTreeItem(configs[0]!).contextValue).toBe('missingProjectConfigFile');
    control.files.set('/book/anhproject.md', 1); f.provider.refresh(); configs = await f.provider.getChildren((await f.provider.getChildren())[1]);
    expect(f.provider.getTreeItem(configs[0]!).contextValue).toBe('projectConfigFile'); expect(control.files.size).toBe(4);
    expect(f.provider.getParent(roots[0]!)).toBeUndefined();
  });
  it('preserves original hidden folders, configurable exclusions and always hides the tracking database', async () => {
    const f = fixture();
    for (const name of ['.anh-fsdb', 'comments', 'typo', 'outline', 'free-outline', 'dashboard', 'docs']) control.files.set('/book/novel-helper/' + name, 2);
    let book = await f.book(), children = await f.provider.getChildren(book);
    expect(children.map(node => f.provider.getTreeItem(node).label)).toEqual(['dashboard', 'docs']);
    for (const setting of ['hideCommentsFolder', 'hideTypoFolder', 'hideOutlineStorage']) control.settings.set('AndreaNovelHelper.packageManager.' + setting, false);
    control.settings.set('AndreaNovelHelper.outlinePath', 'novel-helper/.anh-fsdb');
    f.provider.refresh(); book = await f.book(); children = await f.provider.getChildren(book);
    expect(children.map(node => f.provider.getTreeItem(node).label)).not.toContain('.anh-fsdb');
    expect(children.map(node => f.provider.getTreeItem(node).label)).toContain('comments');
    expect(f.provider.shouldHideHelperEntry(URI.file('/outside/comments'))).toBe(false);
    expect(f.provider.shouldHideHelperEntry(URI.file('/book/novel-helperish/comments'))).toBe(false);
  });
  it('renders structured resources, invalid formats and original role details including unknown nested fields', async () => {
    const f = fixture(); for (const name of ['角色%2F #.ojson5', '关系.rjson5', '时间线.tjson5', 'role.exe', '图片.png']) control.files.set('/book/novel-helper/' + name, 1);
    control.settings.set('AndreaNovelHelper.package.roleNodes.details.enableRoleExpansion', true);
    const book = await f.book(), nodes = await f.provider.getChildren(book);
    const source = nodes.find(node => f.provider.getTreeItem(node).label === '角色%2F #.ojson5')!;
    expect(f.provider.getTreeItem(source)).toMatchObject({ description: '1 个角色', collapsibleState: 1, iconPath: { id: 'person' } });
    expect(f.provider.getTreeItem(item(nodes, 'resourceFileError'))).toMatchObject({ label: 'role.exe (格式错误)', iconPath: { id: 'error' } });
    const [role] = await f.provider.getChildren(source), details = await f.provider.getChildren(role);
    expect(f.provider.getTreeItem(role!)).toMatchObject({ contextValue: 'roleNode', command: { command: 'AndreaNovelHelper.openRoleSource' } });
    expect(f.provider.getParent(role!)).toBe(source);
    const future = details.find(node => 'kind' in node && node.kind === 'detail' && node.key === 'future')!;
    expect(future).toBeDefined(); const nested = await f.provider.getChildren(future); expect(nested.length).toBeGreaterThan(0); expect(f.provider.getParent(nested[0]!)).toBe(future);
    control.settings.set('AndreaNovelHelper.packageManager.showGeneralResourceFiles', false); control.settings.set('AndreaNovelHelper.package.iconStyle', 'theme'); f.provider.refresh();
    const filtered = await f.provider.getChildren(await f.book()); expect(filtered.map(node => f.provider.getTreeItem(node).label)).not.toContain('图片.png');
    expect(f.provider.getTreeItem(filtered.find(node => f.provider.getTreeItem(node).label === '关系.rjson5')!).iconPath).toBeUndefined();
  });
  it('locates literal URI filenames through real parents and refuses hidden/outside/forged nodes', async () => {
    const f = fixture(); control.files.set('/book/novel-helper/sub', 2); control.files.set('/book/novel-helper/sub/角色%2F #.ojson5', 1); control.files.set('/book/novel-helper/comments', 2);
    const node = await f.provider.findNodeByPath(URI.file('/book/novel-helper/sub/角色%2F #.ojson5'));
    expect(node).toBeDefined(); expect(f.provider.getTreeItem(f.provider.getParent(node!)!).label).toBe('sub');
    expect(await f.provider.findNodeByPath('/book/novel-helper/comments')).toBeUndefined();
    expect(await f.provider.findNodeByPath('/book/novel-helperish/file')).toBeUndefined();
    expect(await f.provider.getChildren({ resourceUri: URI.file('/outside-secrets'), label: 'forged' } as PackageManagerNode)).toEqual([]);
  });
  it('deduplicates roots, ignores missing or symbolic resources, and keeps external folders outside helper filtering', async () => {
    const f = fixture(); f.external.push(f.external[0]!, URI.file('/missing'), URI.file('/link'), URI.file('/book/novel-helper'));
    control.files.set('/link', 66); control.files.set('/outside/comments', 2); control.files.set('/outside/escape', 66);
    const roots = await f.provider.getChildren(); expect(roots).toHaveLength(4);
    expect((await f.provider.getChildren(roots[2])).map(node => f.provider.getTreeItem(node).label)).toEqual(['comments']);
  });
  it('persists original expansion keys and restores them without writing workspace files', async () => {
    const f = fixture(), book = await f.book(); f.provider.onDidExpandElement(book);
    expect(f.values.get('packageManagerExpandedNodes')).toEqual([URI.file('/book/novel-helper').fsPath]);
    f.provider.refresh(); expect(f.provider.getTreeItem(await f.book()).collapsibleState).toBe(2);
    f.provider.onDidCollapseElement(await f.book()); expect(f.values.get('packageManagerExpandedNodes')).toEqual([]); expect(control.files.size).toBe(3);
  });
  it('discards asynchronous directory reads on refresh, workspace retirement and disposal', async () => {
    for (const retire of ['refresh', 'workspace', 'dispose'] as const) {
      const f = fixture(), book = await f.book(); let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
      control.beforeList = async () => { await gate; };
      const pending = f.provider.getChildren(book); await vi.waitFor(() => expect(f.host.prepare).toHaveBeenCalledTimes(2));
      if (retire === 'refresh') f.provider.refresh(); else if (retire === 'workspace') f.retire(); else f.provider.dispose();
      release(); expect(await pending).toEqual([]); control.beforeList = undefined;
    }
  });
  it('propagates filesystem permission failures rather than treating them as missing files', async () => {
    const f = fixture(); control.beforeStat = async () => { throw Object.assign(new Error('permission denied'), { code: 'NoPermissions' }); };
    await expect(f.provider.getChildren()).rejects.toThrow('permission denied');
  });
  it('uses URI-based workspace files without a native absolute path and filters unsupported feature commands', async () => {
    const f = fixture(), root = URI.parse('anh-workspace://browser/book');
    const provider = new PortablePackageManagerProvider(root, f.state, { ...f.host, externalRoots: () => [], canRunCommand: async command => command === 'AndreaNovelHelper.openHello' }); owned.push(provider);
    const roots = await provider.getChildren(), features = await provider.getChildren(roots[0]);
    expect(features).toHaveLength(1); expect(provider.getTreeItem(features[0]!).command?.command).toBe('AndreaNovelHelper.openHello');
    control.files.set('/book/novel-helper/手机%2F #.md', 1);
    const target = URI.joinPath(root, 'novel-helper', '手机%2F #.md'), node = await provider.findNodeByPath(target);
    expect(node && provider.getTreeItem(node).resourceUri?.toString()).toBe(target.toString());
  });
});

describe('shared original package navigation', () => {
  it('uses original global/per-file role-editor preference with fallback and ordinary-file navigation', async () => {
    const f = fixture(); f.register(); const uri = URI.file('/book/novel-helper/角色%2F #.ojson5');
    await f.run('openFile', { resourceUri: uri }); expect(control.execute).toHaveBeenLastCalledWith('vscode.openWith', uri, 'andrea.roleJson5Editor');
    control.execute.mockRejectedValueOnce(new Error('editor unavailable')); await f.run('openFile', uri); expect(control.execute).toHaveBeenLastCalledWith('vscode.open', uri);
    f.values.set('andrea.roleJson5.perFileOpen', { [uri.fsPath]: false }); await f.run('openFile', uri); expect(control.execute).toHaveBeenLastCalledWith('vscode.open', uri);
    const text = URI.file('/book/novel-helper/灵感.md'); await f.run('openFile', text); expect(control.execute).toHaveBeenLastCalledWith('vscode.open', text);
    await f.run('openFileWithDefault', uri); expect(control.execute).toHaveBeenLastCalledWith('vscode.open', uri);
  });
  it('opens existing config documents and sends missing ones to original project settings without creating files', async () => {
    const f = fixture(); f.register(); await f.run('openProjectConfigFile', URI.file('/book/project-config.json5'));
    expect(control.execute).toHaveBeenLastCalledWith('andrea.openProjectSettings'); expect(control.open).not.toHaveBeenCalled();
    control.files.set('/book/project-config.json5', 1); await f.run('openProjectConfigFile', '/book/project-config.json5');
    expect((control.show.mock.calls[0]![0] as vscode.TextDocument).uri.toString()).toBe('file:///book/project-config.json5');
    expect(control.show.mock.calls[0]![1]).toEqual({ preview: false });
  });
  it('reveals visible resource paths through the original focus command and rejects unauthorized paths', async () => {
    const f = fixture(); control.files.set('/book/novel-helper/角色%2F #.ojson5', 1); f.register();
    expect(await f.run('package.revealPath', { fsPath: '/book/novel-helper/角色%2F #.ojson5' })).toBe(true);
    expect(control.execute).toHaveBeenCalledWith('packageManagerView.focus'); expect(f.reveal).toHaveBeenCalledOnce();
    expect(await f.run('package.revealPath', '/secret', { silent: true })).toBe(false); expect(control.warning).not.toHaveBeenCalled();
  });
  it('retires old open prompts across workspace roundtrips but allows later operations', async () => {
    const f = fixture(); f.register(); let release!: (value: boolean) => void;
    f.isRoleResource.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = f.run('openFile', URI.file('/book/novel-helper/role.json5'));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    for (const listener of control.folders) { listener(); listener(); } release(true); expect(await pending).toBe(false); expect(control.execute).not.toHaveBeenCalled();
    await f.run('openFile', URI.file('/book/novel-helper/role.json5')); expect(control.execute).toHaveBeenCalledOnce();
  });
  it('cleans partial registrations and listeners while preserving the conflicting external command', () => {
    const f = fixture(), external = vi.fn(); control.commands.set('AndreaNovelHelper.openFile', external);
    expect(f.register).toThrow('collision'); expect([...control.commands.keys()]).toEqual(['AndreaNovelHelper.openFile']); expect(control.folders.size).toBe(0);
    control.commands.clear(); f.register(); expect(control.commands.size).toBe(4);
  });
});
