/** Verify the Code-owned export commands through their public browser ESM entry. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const shim = '\0comments-export-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'comments-export-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable}=globalThis.__commentsExportHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/comments-export')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output));
const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(|Buffer\./.test(chunks[0].code));
const previous = globalThis.__commentsExportHost;
const commands = new Map(), folders = new Set(), writes = [], errors = [];
class Disposable { constructor(close) { this.close = close; } dispose() { const close = this.close; this.close = undefined; close?.(); } }
const uri = name => ({ path: '/book/' + name, fsPath: '/book/' + name });
let save = async () => uri('report.json');
globalThis.__commentsExportHost = { Disposable,
  commands: { registerCommand(id, run) { assert(!commands.has(id)); commands.set(id, run); return new Disposable(() => commands.delete(id)); } },
  workspace: { onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); } },
  window: { showQuickPick: async () => ({ value: 'txt' }), showSaveDialog: options => save(options), showInformationMessage: async () => undefined,
    showWarningMessage() { throw new Error('Unexpected empty export'); }, showErrorMessage: message => errors.push(message) },
};
let registration;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const anchor = { ranges: [{ start: { line: 2, ch: 1 }, end: { line: 3, ch: 4 } }], selTexts: ['正文'] };
  const rows = [{ fileInfo: { docUuid: 'doc' }, threadId: 'thread', filePath: '正文.md', absolutePath: '',
    thread: { status: 'resolved', createdAt: 1, anchor, future: true, messages: [{ id: 'm', author: '作者', body: '手机灵感', createdAt: 1 }] } }];
  const context = { subscriptions: [] };
  registration = api.registerPortableCommentsExport(context, () => ({ assertCurrent() {}, read: async () => rows, defaultUri: uri,
    prepare: async () => ({ write: async (text, check) => { check(); writes.push(text); } }), reveal: async () => {} }));
  assert.equal(commands.size, 3); assert.equal(context.subscriptions[0], registration);
  await commands.get('andrea.commentsExplorer.exportToJson')();
  const report = JSON.parse(writes[0]);
  assert.equal(report.comments[0].thread.isResolved, true); assert.deepEqual(report.comments[0].thread.anchor, anchor); assert(report.comments[0].thread.future);
  await commands.get('andrea.commentsExplorer.exportToMarkdown')(); assert(writes[1].includes('第 3 行')); assert(writes[1].includes('手机灵感'));
  await commands.get('andrea.commentsExplorer.exportComments')(); assert(writes[2].startsWith('批注导出报告\n'));
  save = async () => { for (const listener of folders) { listener(); listener(); } return uri('late.json'); };
  await commands.get('andrea.commentsExplorer.exportToJson')(); assert.equal(writes.length, 3); assert.deepEqual(errors, []);
  registration.dispose(); assert.equal(commands.size, 0); assert.equal(folders.size, 0);
  console.log('Public Code comments export ran as browser ESM: original three commands/formats, canonical status/anchors, workspace retirement, zero Node imports.');
} finally { registration?.dispose(); globalThis.__commentsExportHost = previous; }
