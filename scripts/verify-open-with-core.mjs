/** Bundle and execute the actual Code command without Node runtime imports. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI as Uri } from 'monaco-editor/esm/vs/base/common/uri.js';

const source = fileURLToPath(new URL('../../andrea-novel-helper/src/commands/openWith.ts', import.meta.url));
const shim = '\0open-with-vscode';
const bundle = await build({
  configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'open-with-browser-host',
    resolveId(id) { if (id === 'vscode') return shim; },
    load(id) {
      if (id === shim) return 'export const {Uri,window,workspace,commands,CancellationTokenSource,Disposable,FileSystemError,ViewColumn,env}=globalThis.__openWithHost;';
    },
  }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: source, preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(bundle));
const chunks = bundle.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(/.test(chunks[0].code));
class Disposable {
  constructor(run) { this.run = run; }
  dispose() { this.run?.(); this.run = undefined; }
}
class CancellationTokenSource {
  listeners = new Set();
  token = { isCancellationRequested: false, onCancellationRequested: listener => {
    this.listeners.add(listener); return new Disposable(() => this.listeners.delete(listener));
  } };
  cancel() { if (this.token.isCancellationRequested) return; this.token.isCancellationRequested = true; for (const listener of this.listeners) listener(); }
  dispose() { this.listeners.clear(); }
}
const registered = new Map(), calls = [], subscriptions = [];
const resource = Uri.file('/Book/章节 %2F.md');
let fallback = false;
const previous = globalThis.__openWithHost;
globalThis.__openWithHost = {
  Uri, Disposable, CancellationTokenSource, FileSystemError: class extends Error {}, ViewColumn: { Beside: -2 }, env: {},
  workspace: { onDidChangeWorkspaceFolders: () => new Disposable(() => {}) },
  window: {
    tabGroups: { activeTabGroup: { activeTab: { input: { uri: resource } } } },
    showQuickPick: async items => items[1],
  },
  commands: {
    getCommands: async () => [...registered.keys()],
    registerCommand: (id, callback) => { registered.set(id, callback); return new Disposable(() => registered.delete(id)); },
    executeCommand: async (id, ...args) => {
      if (registered.has(id)) return registered.get(id)(...args);
      if (id === 'explorer.openWith' && fallback) throw new Error('command not found');
      calls.push([id, ...args]);
    },
  },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  await api.ensureRegisterOpenWith({ subscriptions });
  const command = registered.get('AndreaNovelHelper.openWith');
  assert.equal(typeof command, 'function');
  await command({ resourceUri: resource });
  assert.equal(calls[0][0], 'explorer.openWith'); assert.equal(calls[0][1].path, '/Book/章节 %2F.md');
  fallback = true;
  await command();
  assert.deepEqual(calls.at(-1), ['vscode.openWith', resource, 'default', -2]);
  for (const subscription of subscriptions.reverse()) subscription.dispose();
  assert.equal(registered.size, 0);
  console.log('Actual Code open-with source bundled and executed as browser ESM; native fallback and active custom tab verified.');
} finally { for (const subscription of subscriptions) subscription.dispose(); globalThis.__openWithHost = previous; }
