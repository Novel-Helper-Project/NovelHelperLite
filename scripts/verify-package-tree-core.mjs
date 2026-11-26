/** Execute the shared original package tree/navigation through their public browser ESM entry. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Disposable, EventEmitter } from '@anh/compat-core';

const shim = '\0package-tree-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'package-tree-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,EventEmitter,Uri,FileType,WorkspaceEdit,TreeItem,TreeItemCollapsibleState,ThemeIcon}=globalThis.__packageTreeHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/package-tree')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output)); const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
// Original role tree IDs contain the literal `node:`; inspect module/runtime syntax instead.
const forbidden = /\bprocess\s*\.|\brequire\s*\(|\bBuffer\s*\.|__vite-browser-external|(?:from\s*|import\s*\()\s*['"]node:/.exec(chunks[0].code);
assert(!forbidden, forbidden ? chunks[0].code.slice(Math.max(0, forbidden.index - 90), forbidden.index + 140) : undefined);
const previous = globalThis.__packageTreeHost, commands = new Map(), folders = new Set(), opened = [], warnings = [];
const files = new Map([['/book', 2], ['/book/novel-helper', 2], ['/book/novel-helper/角色%2F #.ojson5', 1], ['/book/novel-helper/comments', 2], ['/book/novel-helper/.anh-fsdb', 2], ['/book/project-config.json5', 1]]);
class ThemeIcon { static File = new ThemeIcon('file'); constructor(id) { this.id = id; } }
globalThis.__packageTreeHost = { Disposable, EventEmitter, Uri: URI, FileType: { File: 1, Directory: 2, SymbolicLink: 64 }, ThemeIcon,
  WorkspaceEdit: class { constructor() { throw new Error('Unexpected WorkspaceEdit in tree host'); } },
  TreeItem: class { constructor(label, collapsibleState) { this.label = label; this.collapsibleState = collapsibleState; } }, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  commands: {
    registerCommand(id, action) { assert(!commands.has(id)); commands.set(id, action); return new Disposable(() => commands.delete(id)); },
    async executeCommand(...args) { opened.push(args); },
  },
  workspace: {
    onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); },
    getConfiguration: () => ({ get: (_key, fallback) => fallback }), openTextDocument: async uri => ({ uri }),
    fs: { async stat(uri) { if (files.has(uri.path)) return { type: files.get(uri.path) }; throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); },
      async readDirectory(uri) { return [...files].filter(([path]) => path.startsWith(uri.path + '/') && !path.slice(uri.path.length + 1).includes('/')).map(([path, type]) => [path.slice(uri.path.length + 1), type]); } },
  },
  window: { showWarningMessage: async message => warnings.push(message), showTextDocument: async document => opened.push(['show', document.uri.toString()]) },
};
let provider, roleTree, registration;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`), state = new Map();
  const context = { subscriptions: [], workspaceState: { get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => { state.set(key, value); } } };
  const roles = [{ name: '手机人物', sourcePath: '/book/novel-helper/角色%2F #.ojson5', future: { keep: true } }];
  roleTree = new api.PortableRoleTreeDataProvider({ getRoles: () => roles, roleTooltip: role => role.name, labelForRoleKey: key => key, iconForRoleKey: () => new ThemeIcon('symbol-field'), resolveRoleIcon: () => URI.file('/book'), expanded: new Set() }, api.PACKAGE_ROLE_RENDER_OPTIONS);
  provider = new api.PortablePackageManagerProvider(URI.file('/book'), context.workspaceState, { isCurrent: () => true, getRoles: () => roles, roleTree, externalRoots: () => [] });
  const roots = await provider.getChildren(); assert.equal(roots.length, 3); assert.equal((await provider.getChildren(roots[0])).length, 14);
  const configs = await provider.getChildren(roots[1]); assert.equal(configs[0].contextValue, 'missingProjectConfigFile'); assert.equal(configs[1].contextValue, 'projectConfigFile');
  const resources = await provider.getChildren(roots[2]); assert.equal(resources.length, 1); assert.equal(resources[0].description, '1 个角色');
  const children = await provider.getChildren(resources[0]); assert.equal(children[0].role.future.keep, true); assert.equal(provider.getParent(children[0]), resources[0]);
  let revealed = 0;
  registration = api.registerPortablePackageNavigation(context, provider, { reveal: async () => { revealed++; } }, { isCurrent: () => true, isRoleResource: () => true });
  assert.equal(commands.size, 4); const source = URI.file('/book/novel-helper/角色%2F #.ojson5');
  await commands.get('AndreaNovelHelper.openFile')(source); assert.equal(opened.at(-1)[0], 'vscode.openWith');
  assert.equal(await commands.get('AndreaNovelHelper.package.revealPath')(source), true); assert.equal(revealed, 1);
  await commands.get('AndreaNovelHelper.openProjectConfigFile')(URI.file('/book/project-config.json5')); assert.equal(opened.at(-1)[0], 'show');
  assert.deepEqual(warnings, []); registration.dispose(); assert.equal(commands.size, 0); assert.equal(folders.size, 0);
  provider.dispose(); assert.deepEqual(await provider.getChildren(), []);
  console.log('Public Code package tree/navigation ran as browser ESM: original roots/features/configs/roles, literal filenames, four commands, disposal, zero Node/external/dynamic imports.');
} finally { registration?.dispose(); provider?.dispose(); roleTree?.dispose(); globalThis.__packageTreeHost = previous; }
