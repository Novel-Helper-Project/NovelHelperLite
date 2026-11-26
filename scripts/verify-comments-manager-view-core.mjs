/** Execute the actual public sidebar provider as browser ESM, with the standard Code API. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
const shim = '\0comments-view-browser-host';
const bundle = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'comments-view-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,ViewColumn}=globalThis.__commentsViewHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/comments-manager-view')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(bundle)); const chunks = bundle.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(|Buffer\./.test(chunks[0].code));
class Disposable { constructor(run) { this.run = run; } dispose() { this.run?.(); this.run = undefined; } }
function emitter() { const listeners = new Set(); return { listeners, event(listener) { listeners.add(listener); return new Disposable(() => listeners.delete(listener)); }, fire(value) { for (const listener of listeners) listener(value); } }; }
const folders = emitter(), visibility = emitter(), disposed = emitter(), messages = emitter(), sent = [], subscriptions = [];
let provider;
const previous = globalThis.__commentsViewHost;
globalThis.__commentsViewHost = {
  Disposable, workspace: { onDidChangeWorkspaceFolders: folders.event }, window: { registerWebviewViewProvider(id, value) {
    assert.equal(id, 'andrea.commentsManagerView'); provider = value; return new Disposable(() => { provider = undefined; });
  } },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const row = { id: 'thread', docUuid: 'doc', filePath: '正文.md', relativePath: '正文.md', line: 2, status: 'open', createdAt: 1, updatedAt: 2, tags: [], messages: [] };
  api.registerPortableCommentsManagerView({ subscriptions }, () => ({ assertCurrent() {}, async read() { return [{ ...row }]; }, async change(_row, change, check) { check(); Object.assign(row, change); }, async jump() {} }));
  const view = { visible: true, webview: { cspSource: 'https://host.invalid', options: {}, html: '', onDidReceiveMessage: messages.event, async postMessage(value) { sent.push(value); return true; } }, onDidDispose: disposed.event, onDidChangeVisibility: visibility.event };
  provider.resolveWebviewView(view); assert(view.webview.html.includes('搜索批注、文件或标签'));
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  messages.fire({ command: 'commentsManager.ready' }); await settle(); assert.equal(sent.at(-1).comments[0].docUuid, 'doc');
  messages.fire({ command: 'commentsManager.updateStatus', threadId: 'thread', status: 'resolved' }); await settle(); assert.equal(row.status, 'resolved');
  row.tags = ['手机灵感']; visibility.fire(); await settle(); assert.deepEqual(sent.at(-1).comments[0].tags, ['手机灵感']);
  subscriptions.splice(0).reverse().forEach(value => value.dispose()); assert.equal(provider, undefined); assert.equal(messages.listeners.size, 0); assert.equal(folders.listeners.size, 0); assert.equal(visibility.listeners.size, 0);
  console.log('Public original Code comments sidebar ran as browser ESM: standard provider, original HTML/protocol, status/tags, visibility refresh, disposal; zero Node imports.');
} finally { subscriptions.splice(0).reverse().forEach(value => value.dispose()); globalThis.__commentsViewHost = previous; }
