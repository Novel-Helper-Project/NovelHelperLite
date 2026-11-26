/** Bundle the shipped original selection actions and execute all three without Node APIs. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const shim = '\0selection-role-vscode';
const bundle = await build({
  configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'selection-role-browser-host',
    resolveId(id) { if (id === 'vscode') return shim; },
    load(id) { if (id === shim) return 'export const {window,workspace,commands,Disposable,CancellationTokenSource}=globalThis.__selectionRoleHost;'; },
  }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/selection-role-creation')),
    preserveEntrySignatures: 'strict', output: { format: 'es' },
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
  cancel() { this.token.isCancellationRequested = true; for (const listener of this.listeners) listener(); }
  dispose() { this.listeners.clear(); }
}
const commands = new Map(), subscriptions = [], files = new Map([['project-config.json5', '{}']]);
const document = { version: 1, isClosed: false, getText: () => ' 手机记录 ' };
const selection = { isEqual: other => other === selection };
let reloaded = 0;
const previous = globalThis.__selectionRoleHost;
globalThis.__selectionRoleHost = {
  Disposable, CancellationTokenSource,
  commands: { registerCommand(id, callback) { commands.set(id, callback); return new Disposable(() => commands.delete(id)); } },
  workspace: {
    workspaceFolders: [{}], getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    onDidChangeWorkspaceFolders() { return new Disposable(); },
  },
  window: {
    activeTextEditor: { document, selection },
    async showQuickPick(items, options) { return options.placeHolder.includes('文件或创建') ? items.find(item => item.description.startsWith('默认')) : '主角'; },
    async showInputBox() { return ''; },
    showInformationMessage() {}, showErrorMessage(message) { throw new Error(message); },
  },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  api.registerPortableSelectionRoleCreation({ subscriptions }, {
    isCurrent: () => true, files: async () => [],
    read: async paths => new Map(paths.map(path => [path, files.get(path) ?? null])),
    commit: async (changes, expected) => {
      for (const [path, before] of expected) assert.equal(files.get(path) ?? null, before);
      for (const [path, text] of changes) files.set(path, text);
    },
    text: {
      appendRoleToText: (_before, _path, role) => JSON.stringify([role]),
      includeCreatedRoleFile: (_before, path, kind) => JSON.stringify({ includes: [{ path, kind }] }),
    },
    hashName: async () => 'original-name-hash', reload: async () => { reloaded++; },
  });
  assert.equal(commands.size, 3);
  for (const [command, label, type, kind] of [
    ['addRoleFromSelection', '角色', '主角', 'role'], ['addVocabulary', '词汇', '词汇', 'vocabulary'], ['addSensitiveWord', '敏感词', '敏感词', 'sensitive'],
  ]) {
    await commands.get(`AndreaNovelHelper.${command}`)();
    const path = `novel-helper/${label}库.json5`, role = JSON.parse(files.get(path))[0];
    assert.equal(role.name, '手机记录'); assert.equal(role.type, type); assert.equal(role.uuid, 'original-name-hash');
    if (kind === 'sensitive') assert.equal(role.color, '#FF0000');
    assert.deepEqual(JSON.parse(files.get('project-config.json5')).includes, [{ path, kind }]);
  }
  assert.equal(reloaded, 3); assert.equal(document.version, 1);
  for (const subscription of subscriptions.reverse()) subscription.dispose(); assert.equal(commands.size, 0);
  console.log('Shipped original selected-text commands executed as browser ESM without Node imports: three record kinds, typed includes, default color and cleanup.');
} finally {
  for (const subscription of subscriptions) subscription.dispose(); globalThis.__selectionRoleHost = previous;
}
