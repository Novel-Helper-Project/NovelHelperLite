/** Execute the public Code relationship controller as a browser ESM bundle. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { GlobalRelationshipManager } from '@anh/compat-core';

const shim = '\0relationship-command-host';
const bundle = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'relationship-browser-host', resolveId(id) { if (id === 'vscode') return shim; }, load(id) {
    if (id === shim) return 'export const {window,workspace,commands,Uri,Disposable,CancellationTokenSource}=globalThis.__relationshipCommandHost;';
  } }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(import.meta.resolve('@anh/compat-core/relationship-commands')), preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(bundle));
const chunks = bundle.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|process\.|require\(|Buffer\./.test(chunks[0].code));
class Disposable { constructor(run) { this.run = run; } dispose() { this.run?.(); this.run = undefined; } }
class CancellationTokenSource { token = { isCancellationRequested: false }; cancel() { this.token.isCancellationRequested = true; } dispose() {} }
const commands = new Map(), subscriptions = [], texts = [], files = new Map();
const uri = path => ({ path, fsPath: path });
const manager = new GlobalRelationshipManager(); manager.setRoleMapping('anna', '安娜'); manager.setRoleMapping('bella', '贝拉');
const previous = globalThis.__relationshipCommandHost;
globalThis.__relationshipCommandHost = {
  Disposable, CancellationTokenSource, Uri: { joinPath: (base, path) => uri(`${base.path}/${path}`) },
  commands: { registerCommand(id, action) { commands.set(id, action); return new Disposable(() => commands.delete(id)); } },
  workspace: { workspaceFolders: [{ uri: uri('/book') }], onDidChangeWorkspaceFolders() { return new Disposable(); },
    async openTextDocument({ content }) { texts.push(content); return {}; }, fs: { async readFile(target) { return files.get(target.path); } } },
  window: { async showTextDocument() {}, async showInputBox() { return '安娜'; }, async showWarningMessage() { return '确定'; },
    async showSaveDialog() { return uri('/book/export.json'); }, async showOpenDialog() { return [uri('/book/export.json')]; },
    showInformationMessage() {}, showErrorMessage(message) { throw new Error(message); } },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  const source = { uri: uri('/book/source.rjson5'), version: 1, isClosed: false, getText: () => '[{from:"anna",to:"bella",type:"朋友",strength:0,isDirectional:false}]' };
  api.registerPortableRelationshipCommands({ subscriptions }, { assertCurrent() {}, readManager: async () => manager, sourceDocument: () => source,
    async exportFile(target, text, check) { check(); files.set(target.path, new TextEncoder().encode(text)); } });
  assert.equal(commands.size, 6);
  const run = name => commands.get(`andrea.${name}`)();
  await run('parseCurrentFileRelationships'); await run('showRelationshipTable'); await run('queryRelationshipsByRole'); await run('exportRelationships');
  assert.equal(manager.getAllRelationships()[0].sourceRole, '安娜'); assert(texts.every(text => text.includes('贝拉')));
  const exported = JSON.parse(new TextDecoder().decode(files.get('/book/export.json'))); assert.equal(exported.relationships[0][1].metadata.strength, 0);
  await run('clearRelationshipTable'); assert.equal(manager.getAllRelationships().length, 0);
  await run('importRelationships'); assert.equal(manager.getAllRelationships().length, 1); assert.equal(manager.getRoleNameByUuid('anna'), '安娜');
  for (const item of subscriptions.splice(0).reverse()) item.dispose(); assert.equal(commands.size, 0);
  console.log('Public Code relationship commands ran as browser ESM without Node imports: all six actions, original JSON roundtrip, UUID mapping and cleanup.');
} finally { for (const item of subscriptions) item.dispose(); globalThis.__relationshipCommandHost = previous; }
