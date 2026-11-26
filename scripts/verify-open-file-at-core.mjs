/** Build and execute the original Code navigation commands as browser ESM. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI as Uri } from 'monaco-editor/esm/vs/base/common/uri.js';

const source = fileURLToPath(new URL('../../andrea-novel-helper/src/commands/openFileAt.ts', import.meta.url));
const roleSource = fileURLToPath(new URL('../../andrea-novel-helper/src/commands/openRoleSource.ts', import.meta.url));
const definitionSource = fileURLToPath(new URL('../../andrea-novel-helper/src/compat-core/roleDefinition.ts', import.meta.url));
const entry = '\0file-navigation-entry';
const shim = '\0open-file-at-vscode';
const bundle = await build({
  configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'open-file-at-browser-host',
    resolveId(id) { if (id === 'file-navigation-entry') return entry; if (id === 'vscode') return shim; },
    load(id) {
      if (id === entry) return `export {ensureRegisterOpenFileAt} from ${JSON.stringify(source)}; export {registerOpenRoleSource,registerRoleTreeSourceCommand} from ${JSON.stringify(roleSource)}; export {roleDefinitionOffset} from ${JSON.stringify(definitionSource)};`;
      if (id === shim) return 'export const {Uri,window,workspace,commands,Position,Range,Selection,Location,CancellationTokenSource,Disposable,TextEditorRevealType}=globalThis.__openFileAtHost;';
    },
  }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: 'file-navigation-entry', preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(bundle));
const chunks = bundle.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1); assert.equal(chunks[0].imports.length, 0); assert.equal(chunks[0].dynamicImports.length, 0);
assert(!/node:|\bprocess\.|\brequire\s*\(/.test(chunks[0].code));
class Disposable {
  constructor(run) { this.run = run; }
  dispose() { this.run?.(); this.run = undefined; }
}
class CancellationTokenSource {
  token = { isCancellationRequested: false };
  cancel() { this.token.isCancellationRequested = true; }
  dispose() {}
}
class Position { constructor(line, character) { this.line = line; this.character = character; } }
class Range { constructor(start, end) { this.start = start; this.end = end; } }
class Selection extends Range { constructor(start, end) { super(start, end); this.active = end; } }
class Location { constructor(uri, at) { this.uri = uri; this.range = new Range(at, at); } }
const registered = new Map(), changed = new Set(), subscriptions = [], opened = [], revealed = [], errors = [];
const cardTargets = [], roleText = '// {name:"安娜"}\n[{description:"安娜",name:"安娜"}]';
let read, manager = false;
const previous = globalThis.__openFileAtHost;
globalThis.__openFileAtHost = {
  Uri, Position, Range, Selection, Location, CancellationTokenSource, Disposable, TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
  commands: {
    getCommands: async () => [...registered.keys()], registerCommand: (id, callback) => {
      registered.set(id, callback); return new Disposable(() => registered.delete(id));
    },
    executeCommand: async (id, target) => { assert.equal(id, 'andrea.roleJson5Editor.def'); cardTargets.push(target); },
  },
  workspace: {
    onDidChangeWorkspaceFolders: listener => { changed.add(listener); return new Disposable(() => changed.delete(listener)); },
    getConfiguration: () => ({ get: (key, fallback) => key === 'roleJson5.openWithRoleManager' ? manager : fallback }),
    openTextDocument: async uri => read ? read(uri) : ({ uri, version: 1, isClosed: false, validatePosition: at => at,
      getText: () => roleText,
      positionAt: offset => { const lines = roleText.slice(0, offset).split('\n'); return new Position(lines.length - 1, lines.at(-1).length); },
    }),
  },
  window: {
    showErrorMessage: async message => { errors.push(message); },
    showTextDocument: async (document, options) => {
      opened.push({ document, options }); return { revealRange: (...args) => revealed.push(args) };
    },
  },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);
  for (const [extension, marked] of [
    ['ojson5', '// 📝\r\n{父:{name:"父",metadata:{name:"安娜"},children:{"§安娜":{future:7}}}}'],
    ['json5', '{roles:[{name:"父",metadata:{name:"安娜"},子角色:[{name:"§安娜"}]}]}'],
    ['json5', '// 📝\r\n[{na\\u006de:"§安娜",future:.5,default:1.}]'],
    ['csv', 'description,name\r\n安娜,其他\r\n"跨\r\n行", "  §安娜  "\r\n'],
    ['tsv', '简介\t词条\r\n安娜\t其他\r\n其他\t§安娜\r\n'],
  ]) {
    assert.equal(api.roleDefinitionOffset('安娜', `roles.${extension}`, marked.replace('§', '')), marked.indexOf('§'));
  }
  assert.equal(api.roleDefinitionOffset('安娜', 'roles.json5', '[{name:"父",metadata:{name:"安娜"}}]'), undefined);
  const quotedName = '// 📝\r\n[{name:\'安"娜\'}]';
  assert.equal(api.roleDefinitionOffset('安"娜', 'roles.json5', quotedName), quotedName.indexOf('安"娜'));
  const separatorName = '// 📝\r\n[{name:"安\\u2028娜"}]';
  assert.equal(api.roleDefinitionOffset('安\u2028娜', 'roles.json5', separatorName), separatorName.indexOf('安'));
  assert.equal(api.roleDefinitionOffset('安娜', 'roles.json5', '[{name:"安娜"}'), undefined);
  await api.ensureRegisterOpenFileAt({ subscriptions });
  const run = registered.get('andrea.openFileAt'); assert.equal(typeof run, 'function');
  await run('/Book/角色 %2F.json5', 2, 4);
  await run(JSON.stringify(['/Book/角色 %2F.json5', 2, 4]));
  assert.equal(opened.length, 2); assert.equal(opened[0].document.uri.path, '/Book/角色 %2F.json5');
  assert.deepEqual(opened[0].options.selection.start, new Position(2, 4)); assert.equal(revealed[0][1], 2);
  await run(['/Book/角色.json5', -1, 0]); assert.equal(opened.length, 2); assert.equal(errors.length, 1);
  api.registerOpenRoleSource({ subscriptions }); api.registerRoleTreeSourceCommand({ subscriptions });
  await registered.get('andrea.openRoleSource')(JSON.stringify(['安娜', '/Book/角色 %2F.json5']));
  assert.equal(opened.length, 3); assert.equal(opened.at(-1).options.preview, false);
  assert.deepEqual(revealed.at(-1)[0].start, opened.at(-1).document.positionAt(roleText.lastIndexOf('安娜')));
  manager = true;
  await registered.get('AndreaNovelHelper.openRoleSource')({ name: '安娜', sourcePath: '/Book/角色 %2F.json5' });
  assert.equal(opened.length, 3); assert.deepEqual(cardTargets, [{ name: '安娜', path: Uri.file('/Book/角色 %2F.json5').fsPath }]);
  manager = false;
  await registered.get('AndreaNovelHelper.openRoleSource')({ name: '安娜', sourcePath: '/Book/角色 %2F.json5' });
  assert.equal(opened.length, 4); assert.equal(opened.at(-1).options.preview, true);
  let release; read = () => new Promise(resolve => { release = resolve; });
  const pending = run('/Book/stale.json5'); changed.forEach(listener => listener());
  release({ uri: Uri.file('/Book/stale.json5'), version: 1, isClosed: false }); await pending;
  assert.equal(opened.length, 4); assert.equal(changed.size, 0);
  subscriptions.reverse().forEach(item => item.dispose()); assert.equal(registered.size, 0);
  console.log('Actual Code file / role-source commands bundled and executed as browser ESM; legacy links, definition positions, tree editor preference, cancellation and disposal verified.');
} finally {
  subscriptions.forEach(item => item.dispose()); globalThis.__openFileAtHost = previous;
}
