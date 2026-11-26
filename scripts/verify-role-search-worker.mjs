import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import core from '@anh/compat-core';

const { RoleSearchWorkerClient } = core;
const assets = new URL('../dist/spa/assets/', import.meta.url);
const bundles = (await readdir(assets)).filter(name => /^roleSearch\.worker-.*\.js$/.test(name));
assert.equal(bundles.length, 1, 'Build the SPA before checking its browser worker');
const bundle = pathToFileURL(fileURLToPath(new URL(bundles[0], assets))).href;
// Execute the actual browser bundle in a thread with only the Web Worker message
// globals bridged. This verifies packaging; it does not emulate an Android WebView.
const worker = new Worker(`
const { parentPort } = require('node:worker_threads');
globalThis.self = globalThis;
globalThis.postMessage = message => parentPort.postMessage(message);
const pending = [];
parentPort.on('message', message => {
  if (typeof self.onmessage === 'function') self.onmessage({ data: message });
  else pending.push(message);
});
(async () => {
  await import(${JSON.stringify(bundle)});
  for (const message of pending) self.onmessage({ data: message });
})().catch(error => { throw error; });
`, { eval: true });
const exited = new Promise(resolve => worker.once('exit', resolve));
const client = new RoleSearchWorkerClient({
  postMessage: message => worker.postMessage(message),
  onMessage: listener => { worker.on('message', listener); return { dispose() { worker.off('message', listener); } }; },
  onError: listener => { worker.on('error', listener); return { dispose() { worker.off('error', listener); } }; },
  dispose() { void worker.terminate(); },
}, 10000);
try {
  client.build([
    { name: 'é', type: '角色', wordSegmentFilter: false },
    { name: '灯火', type: '角色', mykeys: ['烛光'], wordSegmentFilter: false },
    { name: '数字', type: '正则表达式', regex: '[0-9]+' },
  ], { extendedLookupKeyPrefixes: ['mykeys'] });
  const result = await client.search('e\u0301 烛光 123', true);
  assert.deepEqual(result.candidates.map(value => [value.start, value.end, value.roleIndex, value.matchSource]), [
    [0, 2, 0, 'name'], [3, 5, 1, 'lookup'], [6, 9, 2, 'regex'],
  ]);
  client.build([{ name: '林', type: '角色' }]);
  assert.deepEqual((await client.search('森林有林。', true)).candidates.map(value => [value.start, value.end]), [[3, 4]]);
  console.log('Built browser role worker: NFC ranges, extended keys, regex and rebuilt word filter passed.');
} finally { client.dispose(); await exited; }
