/** Run Code's public package clipboard entry as a self-contained browser ESM module. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Disposable, EventEmitter, DataTransfer, DataTransferItem } from '@anh/compat-core';

const shim = '\0package-clipboard-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'package-clipboard-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,EventEmitter,DataTransferItem,Uri,FileType,WorkspaceEdit,TreeItem,TreeItemCollapsibleState,ThemeIcon}=globalThis.__packageClipboardHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/package-clipboard')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output)); const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/\bprocess\s*\.|\brequire\s*\(|\bBuffer\s*\.|__vite-browser-external|(?:from\s*|import\s*\()\s*['"]node:/.test(chunks[0].code));
const previous = globalThis.__packageClipboardHost, commands = new Map(), folders = new Set(), errors = [], published = [];
const files = new Map([['/book', 2], ['/book/novel-helper', 2], ['/book/novel-helper/目标', 2], ['/book/novel-helper/角色%2F #.ojson5', 1]]);
globalThis.__packageClipboardHost = { Disposable, EventEmitter, DataTransferItem, Uri: URI, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
  TreeItem: class {}, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, ThemeIcon: class {},
  WorkspaceEdit: class { constructor() { throw new Error('Native publication must be injected in a browser'); } },
  commands: { registerCommand(id, action) { assert(!commands.has(id)); commands.set(id, action); return new Disposable(() => commands.delete(id)); } },
  workspace: {
    onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); },
    getConfiguration: () => ({ get: () => 'copy' }),
    fs: { async stat(uri) { if (files.has(uri.path)) return { type: files.get(uri.path) }; throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); }, async readDirectory() { return []; } },
  }, window: { showErrorMessage: async message => errors.push(message), setStatusBarMessage() {} },
};
let registration;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  registration = api.registerPortablePackageClipboard({ subscriptions: [] }, {
    root: URI.file('/book'), externalRoots: () => [], isCurrent: () => true, selection: () => [], refresh() {},
    async paste(source, target, cut, check) { check(); files.set(target.path, files.get(source.path)); if (cut) files.delete(source.path); published.push([source.path, target.path, cut]); },
  });
  assert.equal(commands.size, 3); const source = URI.file('/book/novel-helper/角色%2F #.ojson5');
  await commands.get('AndreaNovelHelper.package.copy')(source); await commands.get('AndreaNovelHelper.package.paste')();
  assert(files.has('/book/novel-helper/角色%2F # (1).ojson5'));
  const drag = new DataTransfer(); drag.set('text/uri-list', new DataTransferItem(source.toString()));
  await registration.dragAndDropController.handleDrop(URI.file('/book/novel-helper/目标'), drag, { isCancellationRequested: false });
  assert(files.has('/book/novel-helper/目标/角色%2F #.ojson5')); assert(files.has(source.path));
  await commands.get('AndreaNovelHelper.package.cut')(source); await commands.get('AndreaNovelHelper.package.paste')(); await commands.get('AndreaNovelHelper.package.paste')();
  assert.equal(published.length, 3); assert(!files.has(source.path)); assert(files.has('/book/novel-helper/角色%2F # (2).ojson5'));
  assert.deepEqual(errors, []); registration.dispose(); assert.equal(commands.size, 0); assert.equal(folders.size, 0);
  console.log('Public Code package clipboard ran as browser ESM: original three commands, collision names, literal URI bytes, drag copy, consumed cut, disposal, zero Node/external/dynamic imports.');
} finally { registration?.dispose(); if (previous === undefined) delete globalThis.__packageClipboardHost; else globalThis.__packageClipboardHost = previous; }
