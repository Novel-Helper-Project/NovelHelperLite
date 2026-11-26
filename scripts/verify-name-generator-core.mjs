/** Execute the shipped command entry as a standalone browser ESM bundle. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const source = fileURLToPath(import.meta.resolve('@anh/compat-core/name-generator-commands'));
const shim = '\0name-generator-vscode';
const bundle = await build({
  configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'name-generator-browser-host',
    resolveId(id) { if (id === 'vscode') return shim; },
    load(id) {
      if (id === shim) return 'export const {window,workspace,commands,Disposable,CancellationTokenSource,ProgressLocation,ViewColumn,env}=globalThis.__nameGeneratorHost;';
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
const registered = new Map(), subscriptions = [], copied = [], panels = [];
let generated = 0;
const previous = globalThis.__nameGeneratorHost;
globalThis.__nameGeneratorHost = {
  Disposable, CancellationTokenSource, ProgressLocation: { Notification: 15 }, ViewColumn: { One: 1 },
  env: { clipboard: { async writeText(value) { copied.push(value); } } },
  commands: { registerCommand(id, callback) { registered.set(id, callback); return new Disposable(() => registered.delete(id)); } },
  workspace: { onDidChangeWorkspaceFolders() { return new Disposable(); } },
  window: {
    async showQuickPick(items, options) { return options.canPickMany ? items.slice(0, 2) : items.find(item => item.value === 'clipboard'); },
    showInformationMessage() {},
    showErrorMessage(message) { throw new Error(message); },
    createWebviewPanel() {
      const listeners = new Set();
      const panel = { webview: { html: '' }, disposed: false,
        onDidDispose(listener) { listeners.add(listener); return new Disposable(() => listeners.delete(listener)); },
        dispose() { this.disposed = true; for (const listener of listeners) listener(); },
      };
      panels.push(panel); return panel;
    },
  },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  api.registerPortableNameGenerator({ subscriptions }, {
    isCurrent: () => true,
    service: {
      async generateNames(options) {
        generated += options.count;
        return Array.from({ length: options.count }, (_, index) => ({ fullName: `手机灵感${index}`, firstName: `灵感${index}`, culture: 'zh_CN', gender: 'neutral', style: 'modern', origin: 'browser' }));
      },
      getStats() { return { totalGenerated: generated, byCulture: { zh_CN: generated }, byGender: { neutral: generated }, byStyle: { modern: generated } }; },
    },
    setPanelIcon() {},
  });
  assert.equal(registered.size, 5);
  await registered.get('andrea-novel-helper.quickGenerateName')();
  assert.deepEqual(copied, ['手机灵感0\n手机灵感1']); assert.equal(generated, 5);
  await registered.get('andrea-novel-helper.showNameGeneratorStats')();
  assert.equal(panels.length, 1); assert(panels[0].webview.html.includes('总生成次数:'));
  for (const subscription of subscriptions.reverse()) subscription.dispose();
  assert.equal(registered.size, 0); assert(panels[0].disposed);
  console.log('Shipped Code name-generator command entry bundled without Node imports; five commands, clipboard, statistics and cleanup executed as browser ESM.');
} finally {
  for (const subscription of subscriptions) subscription.dispose();
  globalThis.__nameGeneratorHost = previous;
}
