/** Execute original package reference maintenance and external resource management through the public browser ESM. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Disposable, EventEmitter } from '@anh/compat-core';

const shim = '\0package-maintenance-browser-host';
const output = await build({
  configFile: false,
  root: fileURLToPath(new URL('../', import.meta.url)),
  logLevel: 'warn',
  plugins: [{
    name: 'package-maintenance-browser-host',
    resolveId(id) { if (id === 'vscode') return shim; },
    load(id) {
      if (id === shim) {
        return 'export const {window,workspace,commands,Disposable,EventEmitter,Uri,FileType,ProgressLocation,TreeItem,TreeItemCollapsibleState,ThemeIcon,WorkspaceEdit}=globalThis.__packageMaintenanceHost;';
      }
    },
  }],
  build: {
    write: false,
    copyPublicDir: false,
    minify: false,
    rollupOptions: {
      input: fileURLToPath(import.meta.resolve('@anh/compat-core/package-maintenance')),
      preserveEntrySignatures: 'strict',
      output: { format: 'es' },
      onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
    },
  },
});

assert(!Array.isArray(output));
const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1);
assert.equal(chunks[0].imports.length, 0);
assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/\bprocess\s*\.|\brequire\s*\(|\bBuffer\s*\.|__vite-browser-external|(?:from\s*|import\s*\()\s*['"]node:/.test(chunks[0].code));

const previous = globalThis.__packageMaintenanceHost;
const registered = new Map(), folders = new Set(), executed = [], errors = [], openedDocs = [], picks = [];
const files = new Map([['/book', 2], ['/book/novel-helper', 2], ['/book/novel-helper/角色.ojson5', 1], ['/book/资料库', 2], ['/book/资料库/词条.md', 1]]);
let configText = '\uFEFF{\r\n  // 保留工程注释\r\n  future: { keep: true },\r\n  includes: [],\r\n}\r\n';
let includes = [];
const makeReport = () => ({
  generatedAt: '2026-11-24T10:00:00.000Z',
  workspaceRoots: ['/book'],
  ignoredDirectories: ['node_modules'],
  markerKeywords: ['角色'],
  legacyInitEnabled: true,
  totalCandidateFiles: 2,
  matchedLegacyInitFiles: 0,
  matchedMarkerFiles: includes.length,
  externalFolderCount: includes.length,
  externalFolders: includes.map(item => `/book/${item.path}`),
  sampleMatchedFiles: includes.map(item => `/book/${item.path}/词条.md`),
  durationMs: 4,
});

globalThis.__packageMaintenanceHost = {
  Disposable,
  EventEmitter,
  Uri: URI,
  FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
  ProgressLocation: { SourceControl: 1, Window: 10, Notification: 15 },
  TreeItem: class {},
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class {},
  WorkspaceEdit: class {},
  commands: {
    registerCommand(id, action) {
      assert(!registered.has(id));
      registered.set(id, action);
      return new Disposable(() => registered.delete(id));
    },
    async executeCommand(id, ...args) {
      executed.push(id);
      if (registered.has(id)) return registered.get(id)(...args);
      if (id === 'AndreaNovelHelper.circlePacking.getRoleReferenceData') return { items: [{ count: 4 }] };
      return undefined;
    },
  },
  workspace: {
    onDidChangeWorkspaceFolders(listener) { folders.add(listener); return new Disposable(() => folders.delete(listener)); },
    getConfiguration: () => ({ get: (_k, fallback) => fallback }),
    async openTextDocument(options) { openedDocs.push(options); return options; },
    fs: {
      async stat(uri) {
        if (files.has(uri.path)) return { type: files.get(uri.path) };
        throw Object.assign(new Error('missing'), { code: 'FileNotFound' });
      },
      async readDirectory(uri) {
        const prefix = uri.path.replace(/\/$/, '') + '/';
        return [...files].filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).map(([p, t]) => [p.slice(prefix.length), t]);
      },
    },
  },
  window: {
    showQuickPick: async items => picks.shift()(items),
    showOpenDialog: async () => [URI.file('/book/资料库')],
    showInformationMessage: async () => {},
    showWarningMessage: async () => {},
    showErrorMessage: async message => errors.push(message),
    setStatusBarMessage: () => new Disposable(() => {}),
    showTextDocument: async () => {},
    withProgress: async (_opts, task) => task({ report() {} }, { isCancellationRequested: false, onCancellationRequested: () => new Disposable(() => {}) }),
  },
};

let registration;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  registration = api.registerPortablePackageMaintenance({ subscriptions: [] }, {
    root: URI.file('/book'),
    isCurrent: () => true,
    getExternalScanReport: () => makeReport(),
    rescanExternalFolders: () => makeReport(),
    refreshAfterRescan: () => {},
    getRelationshipStatistics: () => ({ totalRoles: 2, totalRelationships: 1, relationshipsByType: new Map([['同伴', 1]]) }),
    readIncludes: () => [...includes],
    updateIncludes(updater) {
      const updated = api.updateProjectJson5IncludesText(configText, updater);
      configText = updated.text;
      includes = updated.includes;
    },
    revealResource() {},
  });
  assert.equal(registered.size, 4);

  picks.push(items => items[1]); // rebuildIndex
  await registered.get('AndreaNovelHelper.showReferenceMaintenance')();
  assert(executed.includes('AndreaNovelHelper.roleUsage.rebuildIndex'));

  picks.push(items => items[1], items => items[0]); // add -> role
  await registered.get('AndreaNovelHelper.showExternalResourceManage')();
  assert.equal(includes.length, 1);
  assert.equal(includes[0].path, '资料库');
  assert.equal(includes[0].recursive, true);
  assert(configText.startsWith('\uFEFF') && configText.includes('// 保留工程注释') && configText.includes('\r\n'));

  await registered.get('AndreaNovelHelper.package.showExternalScanReport')();
  assert.equal(openedDocs.length, 1);
  assert(openedDocs[0].content.includes('- 已加载角色数: 2') && openedDocs[0].content.includes('- 外部资源目录数: 1'));

  picks.push(items => items[2], items => items[0], items => items[1]); // list -> entry -> remove
  await registered.get('AndreaNovelHelper.showExternalResourceManage')();
  assert.equal(includes.length, 0);

  assert.deepEqual(errors, []);
  registration.dispose();
  assert.equal(registered.size, 0);
  assert.equal(folders.size, 0);
  console.log('Public Code package maintenance ran as browser ESM: original four commands, lossless BOM/CRLF/comment JSON5 updates, scan report Markdown, disposal, zero Node/external/dynamic imports.');
} finally {
  registration?.dispose();
  if (previous === undefined) delete globalThis.__packageMaintenanceHost;
  else globalThis.__packageMaintenanceHost = previous;
}
