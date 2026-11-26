/** Verify the actual Vite-bundled Code docs and binary resources without a dev server or full SPA. */
import assert from 'node:assert/strict';
import { readFile, readdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const code = resolve(root, '../andrea-novel-helper');
const bundled = await build({
  configFile: false, root, base: './', logLevel: 'warn',
  build: { write: false, copyPublicDir: false, minify: false, assetsInlineLimit: 0,
    rollupOptions: { input: resolve(root, 'src/anh/guideAssets.ts'), preserveEntrySignatures: 'strict',
      output: { format: 'es', entryFileNames: 'guide-assets.mjs' } },
  },
});
assert(!Array.isArray(bundled));
const entry = bundled.output.find(item => item.type === 'chunk' && item.isEntry);
assert(entry?.type === 'chunk');
const assets = new Map(bundled.output.filter(item => item.type === 'asset').map(item => [item.fileName, item.source]));
const fetchBefore = globalThis.fetch;
const temporary = await mkdtemp(resolve(tmpdir(), 'anh-guide-bundle-'));
try {
  globalThis.fetch = async url => {
    const name = String(url).startsWith('file:') ? relative(temporary, fileURLToPath(String(url))).replace(/\\/g, '/') : String(url).replace(/^\.\//, '');
    const source = assets.get(name);
    return new Response(source ?? null, { status: source === undefined ? 404 : 200 });
  };
  const modulePath = resolve(temporary, 'guide-assets.mjs');
  await writeFile(modulePath, entry.code);
  const api = await import(pathToFileURL(modulePath).href);
  async function originalFiles(directory) {
    const result = [];
    for (const entry of await readdir(resolve(code, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) result.push(...await originalFiles(path));
      else if (entry.isFile()) result.push(path);
    }
    return result.sort();
  }
  for (const directory of ['media/docs', 'images', 'media/hello-icons']) {
    const expected = await originalFiles(directory);
    assert.deepEqual((await api.listAnhGuideFiles(directory)).sort(), expected);
    for (const path of expected) {
      const bundledAsset = await api.readAnhGuideAsset(`/${path}`);
      assert(bundledAsset, path);
      assert.deepEqual(Buffer.from(bundledAsset.bytes), await readFile(resolve(code, path)), path);
    }
    console.log(`Verified ${expected.length} original ${directory} files from the Vite output`);
  }
  for (const path of ['media/guide.html', 'media/guide.js', 'media/doc-viewer.html', 'media/doc-viewer.js', 'media/wizard.html', 'media/wizard.js', 'media/hello.html', 'media/hello.js', 'media/recommended-extensions.json']) {
    assert.equal(await api.readAnhGuideText(path), await readFile(resolve(code, path), 'utf8'));
  }
  assert.equal(await api.readAnhGuideAsset('/missing.html'), undefined);
  await assert.rejects(api.readAnhGuideText('../package.json'));
  console.log('Verified original guide templates, scripts, docs and binary images; no server or project build output');
} finally {
  globalThis.fetch = fetchBefore;
  await rm(temporary, { recursive: true, force: true });
}
