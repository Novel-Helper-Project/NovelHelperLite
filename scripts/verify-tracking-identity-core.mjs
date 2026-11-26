/** Build the actual Code identity rules for a browser and execute the emitted ESM. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const result = await build({
  configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: fileURLToPath(new URL('../../andrea-novel-helper/src/compat-core/trackingDocumentIdentity.ts', import.meta.url)),
    preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(result));
const chunks = result.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1);
assert.deepEqual(chunks[0].imports, []); assert.deepEqual(chunks[0].dynamicImports, []);
assert(!/node:|\brequire\s*\(/.test(chunks[0].code));
const { planTrackingIdentityPathAdoption, resolveTrackingDocumentIdentity } = await import(`data:text/javascript;base64,${Buffer.from(chunks[0].code).toString('base64')}`);

const old = 'C:/CodeBook/Chapter/Idea.md', alias = 'D:/Mirror/Chapter/Idea.md', path = 'Chapter/Idea.md';
const snapshot = { pathMappings: { [old]: 'original-doc', [alias]: 'original-doc' },
  files: { 'original-doc': { uuid: 'original-doc', filePath: old } },
  index: { futureRoot: true, entries: [{ p: old, u: 'original-doc', d: 0, futureA: 7 }, { p: alias, u: 'original-doc', d: 0, futureB: ['保留'] }] },
  projectSummary: null, fileSummaries: {},
};
const host = { resolve: input => Promise.resolve([old, alias, path].includes(input) ? path : undefined) };
const before = JSON.stringify(snapshot);
const plan = await planTrackingIdentityPathAdoption(snapshot, ['Chapter'], host);
assert.deepEqual(plan.pathMappings, { [path]: 'original-doc' });
assert.deepEqual(plan.index.entries, [{ futureA: 7, futureB: ['保留'], p: path, u: 'original-doc', d: 0 }]);
assert.equal(JSON.stringify(snapshot), before);
assert.equal((await resolveTrackingDocumentIdentity(snapshot, path, host)).uuid, 'original-doc');
snapshot.files.other = { uuid: 'other', filePath: old };
snapshot.pathMappings['E:/Another/Idea.md'] = 'other';
await assert.rejects(planTrackingIdentityPathAdoption(snapshot, ['Chapter'], host), /多个文档身份/);
console.log('Code identity rules built and executed as standalone browser ESM: original UUID, alias fields, read-only plan, conflicting identity rejection; zero external or Node imports.');
