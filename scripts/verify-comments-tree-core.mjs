/** Exercise the public Code-owned tree and migration plan as standalone browser ESM. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const shim = '\0comments-tree-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'comments-tree-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,EventEmitter,TreeItem,TreeItemCollapsibleState,ThemeIcon,ThemeColor}=globalThis.__commentsTreeHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: { tree: fileURLToPath(import.meta.resolve('@anh/compat-core/comments-tree')), transfer: fileURLToPath(import.meta.resolve('@anh/compat-core/comments-transfer')) },
    preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output));
const chunks = output.output.filter(item => item.type === 'chunk');
for (const chunk of chunks) {
  assert.equal(chunk.imports.length, 0); assert.equal(chunk.dynamicImports.length, 0);
  assert(!/node:|process\.|require\(|Buffer\./.test(chunk.code));
}
const previous = globalThis.__commentsTreeHost, commands = new Map(), folders = new Set(), errors = [];
class Disposable { constructor(close) { this.close = close; } dispose() { const close = this.close; this.close = undefined; close?.(); } }
class EventEmitter {
  listeners = new Set();
  event = listener => { this.listeners.add(listener); return new Disposable(() => this.listeners.delete(listener)); };
  fire(value) { for (const listener of this.listeners) listener(value); }
  dispose() { this.listeners.clear(); }
}
let pick = async () => [{ path: '/book/target.md' }], migrated = 0, jumped;
globalThis.__commentsTreeHost = { Disposable, EventEmitter,
  TreeItem: class { constructor(label, collapsibleState) { Object.assign(this, { label, collapsibleState }); } },
  ThemeIcon: class { constructor(id, color) { Object.assign(this, { id, color }); } }, ThemeColor: class { constructor(id) { this.id = id; } },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
  commands: { registerCommand(id, run) { assert(!commands.has(id)); commands.set(id, run); return new Disposable(() => commands.delete(id)); } },
  workspace: { onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); } },
  window: { createTreeView: () => new Disposable(() => {}), showInputBox: async () => '灵感', showOpenDialog: options => pick(options),
    showQuickPick: async () => ({ value: 'resolved' }), showInformationMessage: async () => undefined, showErrorMessage: message => errors.push(message) },
};
let registration;
try {
  const api = {};
  for (const chunk of chunks) Object.assign(api, await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`));
  const rows = [{ id: 'thread', docUuid: 'old', filePath: '正文.md', relativePath: '正文.md', line: 1, status: 'open', tags: [], createdAt: 1, updatedAt: 2,
    messages: [{ id: 'message', author: '作者', body: '手机灵感', createdAt: 1 }] }];
  const context = { subscriptions: [] };
  registration = api.registerPortableCommentsTree(context, () => ({ assertCurrent() {}, read: async check => { check(); return rows; }, uri: () => ({ path: '/book/正文.md' }),
    change: async (row, change, check) => { check(); Object.assign(rows.find(value => value.id === row.id), change); },
    jump: async (row, check) => { check(); jumped = row; }, open: async () => {}, rebind: async (selected, _target, check) => { check(); migrated += selected.length; return { moved: selected.length }; },
  }));
  const run = (id, item) => commands.get('andrea.commentsExplorer.' + id)(item);
  assert.equal(commands.size, 7);
  await run('search');
  const provider = registration.provider;
  let file = (await provider.getChildren()).find(item => item.kind === 'commentFile'); assert(file.label.includes('正文.md'));
  const thread = (await provider.getChildren(file))[0], message = (await provider.getChildren(thread))[0];
  await run('openComment', message); assert.equal(jumped.id, 'thread'); assert.equal(jumped.line, 1);
  await run('toggleStatus', thread); assert.equal(rows[0].status, 'resolved');
  await run('filterByStatus'); file = (await provider.getChildren()).find(item => item.kind === 'commentFile');
  await run('rebindFileToDocument', file); assert.equal(migrated, 1);
  file = (await provider.getChildren()).find(item => item.kind === 'commentFile');
  pick = async () => { for (const listener of folders) listener(); return [{ path: '/book/late.md' }]; };
  await run('rebindFileToDocument', file); assert.equal(migrated, 1); assert.deepEqual(errors, []);

  const base = 'novel-helper/comments', source = '## 注解线程 thread\r\n\r\n手机 **灵感**\r\n\r\n';
  const files = new Map([
    [`${base}/old.json`, JSON.stringify({ version: '2.0', docUuid: 'old', threadIds: ['thread'], future: true })],
    [`${base}/data/thread.json`, JSON.stringify({ id: 'thread', docUuid: 'old', updatedAt: 2, messages: [], anchor: { future: true }, future: 7 })],
    [`${base}/content/old.md`, '# 前言\r\n' + source + '## 自定义\r\n保留'],
  ]);
  const plan = await api.prepareCommentTransfer('old', 'new', async path => files.get(path) ?? null, () => {}, [{ id: 'thread', updatedAt: 2 }], 100);
  assert.equal(plan.moved, 1); assert.equal(plan.changes.get(`${base}/content/new.md`), source);
  assert.equal(plan.changes.get(`${base}/content/old.md`), '# 前言\r\n## 自定义\r\n保留');
  assert.equal(JSON.parse(plan.changes.get(`${base}/data/thread.json`)).future, 7);
  registration.dispose(); assert.equal(commands.size, 0); assert.equal(folders.size, 0);
  console.log('Public Code comments tree and transfer ran as browser ESM: seven original commands, hierarchy/search/status/navigation, canonical storage plan, retirement, zero Node imports.');
} finally { registration?.dispose(); globalThis.__commentsTreeHost = previous; }
