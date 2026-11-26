/** Public Code-owned overview must run as browser ESM without native imports. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const shim = '\0comments-manager-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'comments-manager-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,ViewColumn}=globalThis.__commentsManagerHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/comments-manager')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output));
const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(|Buffer\./.test(chunks[0].code));
const previous = globalThis.__commentsManagerHost;
globalThis.__commentsManagerHost = {};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const rows = [{ id: 'thread', docUuid: 'doc', filePath: '正文.md', relativePath: '正文.md', line: 3, status: 'open', createdAt: 1, updatedAt: 2, tags: [], messages: [{ id: 'm', author: '作者', body: '手机灵感', createdAt: 1 }] }];
  const sent = [], jumped = [];
  let current = true;
  const session = api.createCommentsManagerSession({
    assertCurrent() { assert(current); }, async read() { return rows.map(row => ({ ...row })); },
    async change(row, change, check) { check(); Object.assign(rows.find(item => item.id === row.id), change, { updatedAt: row.updatedAt + 1 }); },
    async jump(row, check) { check(); jumped.push(row); },
  }, async message => { sent.push(message); return true; });
  await session.receive({ command: 'commentsManager.ready' }); assert.equal(sent.at(-1).comments[0].messages[0].body, '手机灵感');
  await session.receive({ command: 'commentsManager.updateTags', threadId: 'thread', tags: [' 灵感 ', '灵感'] }); assert.deepEqual(rows[0].tags, ['灵感']);
  await session.receive({ command: 'commentsManager.updateStatus', threadId: 'thread', status: 'resolved' }); assert.equal(rows[0].status, 'resolved');
  await session.receive({ command: 'commentsManager.jumpToComment', threadId: 'thread', docUuid: 'forged', line: 999 }); assert.equal(jumped[0].docUuid, 'doc'); assert.equal(jumped[0].line, 3);
  assert(api.commentsManagerHtml({ cspSource: 'https://host.invalid' }).includes('搜索批注、文件或标签'));
  const before = sent.length; current = false; await session.refresh(); assert.equal(sent.length, before); session.dispose();
  console.log('Public Code comments overview ran as browser ESM: original HTML/protocol, tags/status, canonical navigation, retirement, zero Node imports.');
} finally { globalThis.__commentsManagerHost = previous; }
