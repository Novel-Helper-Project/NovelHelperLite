/** Execute original package resource naming and management through the public browser ESM. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Disposable, EventEmitter, mergeResourceKeywords } from '@anh/compat-core';

const shim = '\0package-management-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'package-management-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,EventEmitter,Uri,FileType,TreeItem,TreeItemCollapsibleState,ThemeIcon,WorkspaceEdit}=globalThis.__packageManagementHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/package-management')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output)); const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/\bprocess\s*\.|\brequire\s*\(|\bBuffer\s*\.|__vite-browser-external|(?:from\s*|import\s*\()\s*['"]node:/.test(chunks[0].code));
const previous = globalThis.__packageManagementHost, commands = new Map(), folders = new Set(), errors = [], input = [];
const files = new Map([['/book', 2], ['/book/novel-helper', 2], ['/book/novel-helper/原名_专用角色.JSON5', 1], ['/book/novel-helper/角色%2F #.ojson5', 1]]);
const host = {
  root: URI.file('/book'), isCurrent: () => true, externalRoots: () => [], keywords: () => mergeResourceKeywords({ characterFileKeywords: ['专用角色'] }), refresh() {},
  async publish(change, check) {
    check();
    if (change.kind === 'create') files.set(change.uri.path, 2);
    else { const type = files.get(change.uri.path); files.delete(change.uri.path); if (change.kind === 'rename') files.set(change.target.path, type); }
  },
};
globalThis.__packageManagementHost = { Disposable, EventEmitter, Uri: URI, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
  TreeItem: class {}, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, ThemeIcon: class {}, WorkspaceEdit: class { constructor() { throw new Error('Native publisher was not injected'); } },
  commands: { registerCommand(id, action) { assert(!commands.has(id)); commands.set(id, action); return new Disposable(() => commands.delete(id)); } },
  workspace: {
    onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); }, getConfiguration: () => ({ get: () => true }),
    fs: { async stat(uri) { if (files.has(uri.path)) return { type: files.get(uri.path) }; throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); }, async readDirectory() { return []; } },
  }, window: { showInputBox: async () => input.shift(), showQuickPick: async () => '角色', showWarningMessage: async () => 'Yes', showErrorMessage: async message => errors.push(message) },
};
let registration;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  registration = api.registerPortablePackageManagement({ subscriptions: [] }, host); assert.equal(commands.size, 3);
  input.push('手机灵感'); await commands.get('AndreaNovelHelper.renamePackage')(URI.file('/book/novel-helper/原名_专用角色.JSON5'));
  assert(files.has('/book/novel-helper/手机灵感_专用角色.json5'));
  input.push('记录%2F #'); await commands.get('AndreaNovelHelper.renamePackage')(URI.file('/book/novel-helper/角色%2F #.ojson5')); assert(files.has('/book/novel-helper/记录%2F #.ojson5'));
  input.push('手机子包'); await commands.get('AndreaNovelHelper.createSubPackage')(URI.file('/book/novel-helper')); assert.equal(files.get('/book/novel-helper/手机子包'), 2);
  await commands.get('AndreaNovelHelper.deleteNode')(URI.file('/book/novel-helper/手机子包')); assert(!files.has('/book/novel-helper/手机子包'));
  assert.deepEqual(errors, []); registration.dispose(); assert.equal(commands.size, 0); assert.equal(folders.size, 0);
  console.log('Public Code package management ran as browser ESM: original three menus, custom keyword and uppercase extension naming, literal URI bytes, create/delete, disposal, zero Node/external/dynamic imports.');
} finally { registration?.dispose(); if (previous === undefined) delete globalThis.__packageManagementHost; else globalThis.__packageManagementHost = previous; }
