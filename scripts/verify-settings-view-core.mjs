/** Run the public Code settings sidebar as browser ESM, without a native runtime. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const shim = '\0settings-view-browser-host';
const output = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'settings-view-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Disposable,ConfigurationTarget,ViewColumn,env}=globalThis.__settingsViewHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/settings-view')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(output));
const chunks = output.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(|Buffer\./.test(chunks[0].code));

class Disposable {
  constructor(close) { this.close = close; }
  dispose() { const close = this.close; this.close = undefined; close?.(); }
}
function emitter() {
  const listeners = new Set();
  return { listeners, event(listener) { listeners.add(listener); return new Disposable(() => listeners.delete(listener)); } };
}
const folders = emitter(), messages = emitter(), closed = emitter();
const sent = [], writes = [], jumped = [], workspaceValues = new Map(), globalValues = new Map();
let registration, removed = false, current = true;
const previous = globalThis.__settingsViewHost;
globalThis.__settingsViewHost = {
  Disposable, ConfigurationTarget: { Global: 1, Workspace: 2 }, ViewColumn: { Active: -1 }, env: { language: 'zh-cn' },
  commands: { async executeCommand(...args) { jumped.push(args); } },
  workspace: {
    onDidChangeWorkspaceFolders: folders.event,
    getConfiguration: () => ({
      inspect: key => ({ workspaceValue: workspaceValues.get(key), globalValue: globalValues.get(key) }),
      async update(key, value, target) { writes.push({ key, value, target }); (target === 2 ? workspaceValues : globalValues).set(key, value); },
    }),
  },
  window: { registerWebviewViewProvider(id, provider, options) { registration = { id, provider, options }; return new Disposable(() => { removed = true; }); } },
};
let controller;
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const context = { extensionUri: { scheme: 'anh-extension', path: '/settings' }, subscriptions: [], extension: { packageJSON: { contributes: { configuration: {
    properties: { 'andrea.typeset.pairs': { type: 'array', default: [], description: '自动排版配对字符' } },
  } } } } };
  controller = api.registerPortableSettingsView(context, {
    assertCurrent() { assert(current); }, buildHtml: () => '<main data-page="settings">原设置页面</main>',
  });
  assert.equal(registration.id, 'andrea.settingsView');
  assert.deepEqual(registration.options, { webviewOptions: { retainContextWhenHidden: true } });
  assert.equal(context.subscriptions[0], controller);
  const view = { onDidDispose: closed.event, webview: {
    options: {}, html: '', onDidReceiveMessage: messages.event, async postMessage(message) { sent.push(message); return true; },
  } };
  registration.provider.resolveWebviewView(view);
  assert(view.webview.html.includes('data-page="settings"'));
  assert.equal(view.webview.options.localResourceRoots[0], context.extensionUri);
  const receive = async message => { for (const listener of [...messages.listeners]) await listener(message); };
  await receive({ command: 'getSettings', requestId: 'initial' });
  assert.equal(sent.at(-1).command, 'settingsData');
  assert(sent.at(-1).data.configItems.some(item => item.id === 'andrea.typeset.pairs'));
  await receive({ command: 'saveSettings', scope: 'workspace', settings: { 'andrea.typeset.pairs': [['「', '」']] } });
  assert.deepEqual(workspaceValues.get('andrea.typeset.pairs'), [['「', '」']]);
  assert.equal(sent.at(-1).command, 'settingsSaved');
  await receive({ command: 'updateSetting', scope: 'global', key: 'editor.fontSize', value: 23 });
  assert.equal(globalValues.get('editor.fontSize'), 23); assert.equal(workspaceValues.has('editor.fontSize'), false);
  await receive({ command: 'openEditorSettings' });
  assert.deepEqual(jumped.at(-1), ['andrea.openEditorSettingsEnhanced']);
  const beforeWrites = writes.length, beforeSent = sent.length;
  current = false;
  await receive({ command: 'saveSettings', settings: { 'editor.fontSize': 28 } });
  assert.equal(writes.length, beforeWrites); assert.equal(sent.length, beforeSent);
  controller.dispose();
  assert(removed); assert.equal(folders.listeners.size, 0); assert.equal(messages.listeners.size, 0); assert.equal(closed.listeners.size, 0);
  console.log('Public Code settings sidebar ran as browser ESM: original view/protocol, nested settings, workspace/global scope, retirement/disposal, zero Node imports.');
} finally { controller?.dispose(); globalThis.__settingsViewHost = previous; }
