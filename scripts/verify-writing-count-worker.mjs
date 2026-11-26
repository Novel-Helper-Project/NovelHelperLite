import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import core from '@anh/compat-core';

const assets = new URL('../dist/spa/assets/', import.meta.url);
const bundles = (await readdir(assets)).filter(name => /^writingCount\.worker-.*\.js$/.test(name));
assert.equal(bundles.length, 1, 'Build the SPA before checking its browser worker');
const bundle = pathToFileURL(fileURLToPath(new URL(bundles[0], assets))).href;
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
try {
  const inputs = ['尚未保存的手机灵感😀 hello_world，𠮷', '中𰀀 long_ascii_word 123\r\n😀，！'.repeat(10000), '']
    .map(text => ({ text, expected: core.analyzeText(text) }));
  inputs.push({ text: '[{name:"小明",description:"来自远方",uuid:"excluded",color:"#123456"}]', roleFileName: '人物.ojson5', expected: core.analyzeText('小明\n来自远方') });
  inputs.push({ text: '[broken role text', roleFileName: '人物.ojson5', expected: core.analyzeText('[broken role text') });
  for (const [id, { text, roleFileName, expected }] of inputs.entries()) {
    const result = await new Promise((resolve, reject) => {
      const clear = () => { clearTimeout(timeout); worker.off('message', receive); worker.off('error', fail); };
      const receive = message => { clear(); resolve(message); };
      const fail = error => { clear(); reject(error); };
      const timeout = setTimeout(() => fail(new Error('Writing count worker timed out')), 10000);
      worker.once('message', receive); worker.once('error', fail);
      worker.postMessage({ id, text, roleFileName });
    });
    assert.deepEqual(result, { id, stats: expected });
  }
  console.log('Built browser writing worker: unsaved buffers, full Han, long documents, ASCII words, punctuation, empty text, Code role prose and invalid-role fallback passed.');
} finally { await worker.terminate(); }
