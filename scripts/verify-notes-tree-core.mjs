/** Exercise actual Code tree/action source in a browser-targeted bundle without SPA checker workers. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI as Uri } from 'monaco-editor/esm/vs/base/common/uri.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const entry = '\0notes-entry', shim = '\0notes-vscode';
const modules = ['../andrea-novel-helper/src/Provider/view/portableNotesTree.ts', '../andrea-novel-helper/src/commands/portableNotesActions.ts', '../andrea-novel-helper/src/Provider/view/trackedOutlineTooltip.ts', '../andrea-novel-helper/src/commands/trackedOutlineActions.ts'];
const bundle = await build({
  configFile: false, root, logLevel: 'warn',
  plugins: [{ name: 'notes-browser-host',
    resolveId(id) { if (id === 'notes-browser-entry') return entry; if (id === 'vscode') return shim; },
    load(id) {
      if (id === entry) return modules.map(path => `export * from ${JSON.stringify(fileURLToPath(new URL(path, new URL('../', import.meta.url))))};`).join('\n');
      if (id === shim) return 'export const {Uri,TreeItem,ThemeIcon,EventEmitter,TreeItemCollapsibleState,FileType,FileSystemError,workspace,window,ViewColumn,MarkdownString,commands,env,FileChangeType,Disposable}=globalThis.__notesBrowserHost;';
    },
  }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: 'notes-browser-entry', preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(bundle));
const chunks = bundle.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1);
assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(/.test(chunks[0].code));
class EventEmitter {
  listeners = new Set();
  event = listener => { this.listeners.add(listener); return { dispose: () => this.listeners.delete(listener) }; };
  fire(value) { for (const listener of this.listeners) listener(value); }
  dispose() { this.listeners.clear(); }
}
const files = new Map([['/Book/2026-11-21.md', 'date: 2025-01-01'], ['/Book/自定义.md', '---\ndate: 2024-02-03\n---']]);
class FileSystemError extends Error {
  code = 'FileNotFound';
}
const opened = [], followed = [];
let confirmation;
const prior = globalThis.__notesBrowserHost;
globalThis.__notesBrowserHost = {
  Uri, EventEmitter, FileSystemError,
  env: { language: 'zh-CN' }, FileChangeType: { Changed: 1, Created: 2, Deleted: 3 },
  Disposable: class { constructor(run) { this.run = run; } dispose() { this.run?.(); this.run = undefined; } },
  commands: { executeCommand: async (...args) => { opened.push(args); } },
  window: { showWarningMessage: async () => confirmation },
  TreeItem: class { constructor(label, state) { this.label = label; this.collapsibleState = state; } },
  ThemeIcon: class { constructor(id) { this.id = id; } },
  MarkdownString: class {
    value = '';
    appendMarkdown(value) { this.value += value; return this; }
    appendText(value) { this.value += value.replace(/[\\`*_{}[\]()#+\-.!<>|]/g, '\\$&'); return this; }
  },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1 }, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
  workspace: {
    textDocuments: [], getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    fs: {
      readDirectory: async () => [...files.keys()].map(path => [path.split('/').at(-1), 1]),
      readFile: async uri => new TextEncoder().encode(files.get(uri.path)),
      stat: async uri => { if (!files.has(uri.path)) throw new FileSystemError(); return { type: 1, mtime: 1, size: files.get(uri.path).length }; },
    },
  },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const tree = new api.NotesTreeProvider({ viewId: 'andrea.notesDailyPlanTree', label: '每日计划', kind: 'dailyPlan', ensureRoot: false, resolveRootPath: () => '/Book' });
  try {
    const groups = await tree.getChildren();
    assert.deepEqual(groups.map(group => group.label), ['2026年11月', '2024年02月']);
    const children = await tree.getChildren(groups[0]);
    assert.equal(children[0].command.command, 'andrea.notes.open');
    assert.equal((await tree.getParent(children[0])).id, groups[0].id);
    assert.equal(api.parseDailyPlanDateText('2026年11月21日.md', 'date: 2024-01-01').year, '2026');
    const tooltip = api.buildTrackedOutlineTooltip({ sourcePath: '/Book/source.md', sourceMeta: {
      uuid: 'original', size: 12, mtime: 1000, wordCountStats: { total: 123, nonWSChars: 124, nonWSNoPunct: 122 },
    } });
    assert(tooltip.value.includes('**源 UUID**: original'));
    assert(tooltip.value.includes('**字数（词计）**: 123'));
    const tracked = new api.NotesTreeProvider({ viewId: 'andrea.notesOutlineTree', label: '跟随目录大纲', kind: 'outline', ensureRoot: false,
      resolveRootPath: () => '/Book', tracked: { rules: () => [], outlineRelativeRoot: () => 'novel-helper/outline', tooltip: async () => tooltip } });
    try {
      const item = (await tracked.getChildren())[0];
      assert.equal((await tracked.getTreeItem(item)).tooltip, tooltip);
    } finally { tracked.dispose(); }
    files.set('/Book/百分%25.md', '# Source');
    const host = { root: Uri.file('/Book'), outlineRoot: Uri.file('/Book/novel-helper/outline'), isCurrent: () => true,
      ensure: async (relative, text) => { files.set('/Book/novel-helper/outline/' + relative, text); }, follow: relative => { followed.push(relative); } };
    assert.equal(await api.openTrackedOutline(host, { resourceUri: Uri.file('/Book/百分%25.md') }, true), undefined);
    assert.equal(opened.length, 0);
    confirmation = '创建并打开';
    const openedUri = await api.openTrackedOutline(host, { entry: { path: '/Book/百分%25.md' } }, true);
    assert.equal(openedUri.path, '/direct/百分%25_outline.md');
    assert.equal(files.get('/Book/novel-helper/outline/百分%25_outline.md'), '# 📄文件大纲\n> 文件：百分%25.md\n');
    assert.deepEqual(opened[0], ['vscode.open', openedUri, { preview: false }]);
    assert.deepEqual(followed, ['百分%25_outline.md']);
    console.log('Browser ESM: actual Code notes trees/actions/metadata/tracked workflows; no Node globals/runtime imports; original daily-plan, async tooltip, creation confirmation, template and canonical URI passed.');
  } finally { tree.dispose(); }
} finally {
  if (prior === undefined) delete globalThis.__notesBrowserHost;
  else globalThis.__notesBrowserHost = prior;
}
