/** Execute the original package creation commands through their public browser ESM entry. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';

const shim = '\0resource-creation-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'resource-creation-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,Uri,FileType,WorkspaceEdit}=globalThis.__resourceCreationHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/resource-creation')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output));
const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(|Buffer\./.test(chunks[0].code));
const previous = globalThis.__resourceCreationHost, commands = new Map(), folders = new Set(), files = new Map(), errors = [];
class Disposable { constructor(close) { this.close = close; } dispose() { const close = this.close; this.close = undefined; close?.(); } }
let input = async () => '手机灵感', pick = 'json5', opened = 0;
globalThis.__resourceCreationHost = { Disposable, Uri: URI, FileType: { File: 1, Directory: 2 },
  WorkspaceEdit: class { constructor() { throw new Error('Unexpected WorkspaceEdit in creation host'); } },
  commands: { registerCommand(id, run) { assert(!commands.has(id)); commands.set(id, run); return new Disposable(() => commands.delete(id)); } },
  workspace: {
    onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); },
    fs: { async stat(uri) { if (uri.path === '/book' || uri.path === '/book/novel-helper') return { type: 2 }; if (files.has(uri.path)) return { type: 1 }; throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); } },
    getConfiguration: () => ({ get: () => true }), openTextDocument: async uri => ({ uri }),
  },
  window: { showInputBox: () => input(), showQuickPick: async () => pick, showTextDocument: async () => { opened++; },
    showInformationMessage: async () => undefined, showWarningMessage: async message => errors.push(message), showErrorMessage: async message => errors.push(message) },
};
let registration;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const uuid = api.formatUuidV7(1, new Uint8Array(10));
  const context = { subscriptions: [] };
  registration = api.registerPortableResourceCreation(context, { root: URI.file('/book'), isCurrent: () => true, uuid: () => uuid,
    publish: async (uri, text, check) => { check(); assert(!files.has(uri.path)); files.set(uri.path, text); }, refresh: async check => { check(); },
  });
  assert.equal(commands.size, 7); assert.equal(context.subscriptions[0], registration);
  for (const command of api.RESOURCE_CREATION_COMMANDS) {
    if (command === 'createRegexPatterns') pick = 'md';
    const uri = await commands.get('AndreaNovelHelper.' + command)(); assert(uri); assert(files.has(uri.path));
  }
  assert.equal(files.size, 7); assert.equal(opened, 7); assert(files.get('/book/novel-helper/手机灵感.ojson5').includes(uuid));
  assert(files.get('/book/novel-helper/手机灵感.rjson5').includes('sourceRoleUuid')); assert(files.get('/book/novel-helper/手机灵感.tjson5').includes('connections'));
  assert(files.get('/book/novel-helper/手机灵感_regex-patterns.md').includes('#'));
  input = async () => { for (const listener of folders) { listener(); listener(); } return '迟到'; };
  await commands.get('AndreaNovelHelper.createRoleFile')(); assert.equal(files.size, 7); assert.deepEqual(errors, []);
  registration.dispose(); assert.equal(commands.size, 0); assert.equal(folders.size, 0);
  console.log('Public Code resource creation ran as browser ESM: seven original commands/templates, UUID v7, workspace retirement, zero Node/external/dynamic imports.');
} finally { registration?.dispose(); globalThis.__resourceCreationHost = previous; }
