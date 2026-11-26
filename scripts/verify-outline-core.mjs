/** Build the actual Code outline modules for the browser without launching the SPA/checker workers. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { URI as Uri } from 'monaco-editor/esm/vs/base/common/uri.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const modules = ['../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider.ts',
  '../andrea-novel-helper/src/commands/portableOutlineCommands.ts'];
const entry = '\0outline-browser-entry', shim = '\0outline-vscode-shim';
const result = await build({
  configFile: false, root, logLevel: 'warn',
  plugins: [{ name: 'outline-browser-host',
    resolveId(id) { if (id === 'outline-browser-entry') return entry; if (id === 'vscode') return shim; },
    load(id) {
      if (id === entry) return modules.map(path => `export * from ${JSON.stringify(fileURLToPath(new URL(path, new URL('../', import.meta.url))))};`).join('\n');
      if (id === shim) return 'export const {Uri,EventEmitter,Disposable,env,FileType,FileChangeType,FileSystemError,workspace,window,commands,RelativePattern,ViewColumn,TabInputText}=globalThis.__outlineBrowserHost;';
    },
  }],
  build: { write: false, copyPublicDir: false, minify: false,
    rollupOptions: { input: 'outline-browser-entry', preserveEntrySignatures: 'strict', output: { format: 'es' } },
  },
});
assert(!Array.isArray(result));
const output = result.output.filter(item => item.type === 'chunk');
assert.equal(output.length, 1);
const chunk = output[0];
assert.equal(chunk.imports.length, 0);
assert.equal(chunk.dynamicImports.length, 0);
assert(!/node:|process\.|require\(/.test(chunk.code));

class EventEmitter {
  listeners = new Set();
  event = listener => { this.listeners.add(listener); return { dispose: () => this.listeners.delete(listener) }; };
  fire(value) { for (const listener of this.listeners) listener(value); }
  dispose() { this.listeners.clear(); }
}
const prior = globalThis.__outlineBrowserHost;
globalThis.__outlineBrowserHost = {
  Uri, EventEmitter, env: { language: 'zh-cn' }, FileType: { File: 1, Directory: 2 }, FileChangeType: { Changed: 1 },
  FileSystemError: Object.fromEntries(['Unavailable', 'NoPermissions', 'FileNotFound', 'FileExists'].map(name => [name, value => new Error(`${name}: ${value}`)])),
  workspace: { textDocuments: [], onDidChangeTextDocument: () => ({ dispose() {} }) },
};
try {
  const api = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`);
  const files = new Map([['卷/章节_outline.md', '桌面正文大纲']]);
  const provider = new api.PortableOutlineFSProvider({
    isCurrent: () => true, read: async path => files.get(path) ?? null,
    async write(path, text, expected, check) { check(); assert.equal(files.get(path) ?? null, expected); files.set(path, text); },
  });
  try {
    assert.equal(api.followingOutlineTargets('卷/章节.md').file, '卷/章节_outline.md');
    await provider.follow('卷/章节_outline.md', 'file');
    const uri = api.outlineAliasUri('file');
    assert.equal(new TextDecoder().decode(await provider.readFile(uri)), '桌面正文大纲');
    await provider.writeFile(uri, new TextEncoder().encode('手机记录的灵感'));
    assert.equal(files.get('卷/章节_outline.md'), '手机记录的灵感');
    const direct = api.outlineDirectUri('卷/章节_outline.md');
    assert.equal(new TextDecoder().decode(await provider.readFile(direct)), '手机记录的灵感');
    console.log('Browser ESM: actual Code outline provider/controller, no runtime imports or Node globals; original path read/write passed.');
  } finally { provider.dispose(); }
} finally {
  if (prior === undefined) delete globalThis.__outlineBrowserHost;
  else globalThis.__outlineBrowserHost = prior;
}
