import assert from 'node:assert/strict';
import * as nativeFs from 'node:fs/promises';
import { readdir, readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const assets = new URL('../dist/spa/assets/', import.meta.url);
const files = await readdir(assets);
const bundles = files.filter(name => /^script\.worker-.*\.js$/.test(name));
assert.equal(bundles.length, 1, 'Build the SPA before checking its browser worker');
assert.equal(files.filter(name => /^emscripten-module-.*\.wasm$/.test(name)).length, 1, 'Only the release sync QuickJS WASM should be emitted');
const bundle = pathToFileURL(fileURLToPath(new URL(bundles[0], assets))).href;
// Execute the actual browser worker and browser Emscripten module. Fetch is backed
// by the exact built WASM, with no access to source modules or remote downloads.
const worker = new Worker(`
const { parentPort } = require('node:worker_threads');
const { readFile } = require('node:fs/promises');
const { basename } = require('node:path');
globalThis.self = globalThis;
globalThis.postMessage = message => parentPort.postMessage(message);
globalThis.fetch = async input => {
  const name = basename(new URL(String(input), 'http://fixture.local').pathname);
  if (!/^emscripten-module-[a-zA-Z0-9_-]+\\.wasm$/.test(name)) throw new Error('Unexpected worker fetch: ' + input);
  return new Response(await readFile(new URL(name, ${JSON.stringify(assets.href)})), {headers:{'Content-Type':'application/wasm'}});
};
const pending = [];
parentPort.on('message', message => {
  if (typeof self.onmessage === 'function') self.onmessage({data:message});
  else pending.push(message);
});
(async () => { await import(${JSON.stringify(bundle)}); for (const message of pending) self.onmessage({data:message}); })().catch(error => { throw error; });
`, { eval: true });
const outputs = [], pending = new Map();
const temporary = await mkdtemp(join(tmpdir(), 'anh-built-script-fs-'));
const browserFile = join(temporary, 'browser.md');
const hostCalls = [];
let serial = 0;
worker.on('message', message => {
  if (message.type === 'output') { outputs.push(message.output); return; }
  if (message.type === 'saveDocument') {
    const owner = pending.get(message.requestId);
    if (!owner) return;
    void (async () => {
      assert.ok(owner.documentSave && owner.documentSave.handle === message.handle, 'Built worker used an expired document capability');
      return owner.documentSave.save(() => assert.equal(pending.get(message.requestId), owner));
    })().then(result => worker.postMessage({type:'hostResult',id:message.id,result}), error =>
      worker.postMessage({type:'hostResult',id:message.id,error:{message:error.message,code:error.code}}));
    return;
  }
  if (message.type === 'hostCall') {
    const owner = pending.get(message.requestId);
    if (!owner) return;
    const {method,args} = message.call;
    void (async () => {
      assert.ok(['readFile','writeFile','appendFile','readdir','stat','mkdir','access','rename','copyFile','cp','unlink','rm','rmdir'].includes(method), `Unexpected filesystem method: ${method}`);
      for (const path of ['rename','copyFile','cp'].includes(method) ? args.slice(0,2) : args.slice(0,1)) {
        assert.equal(typeof path, 'string');
        const child = relative(temporary, path);
        assert.ok(child && child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child), 'Built worker requested a path outside its disposable workspace');
        assert.ok(path === browserFile || path === join(temporary, 'missing.md') || child === 'transactions-worker' || child.startsWith('transactions-worker' + sep), 'Built worker requested an unexpected path');
      }
      assert.equal(pending.get(message.requestId), owner);
      hostCalls.push(method);
      const actual = [...args];
      if (['writeFile','appendFile'].includes(method) && Array.isArray(actual[1])) actual[1] = new Uint8Array(actual[1]);
      const result = await nativeFs[method](...actual);
      if (method === 'readFile' && Buffer.isBuffer(result)) return Array.from(result);
      if (method === 'stat') return {type:result.isDirectory()?2:1,size:result.size,mtimeMs:result.mtimeMs,ctimeMs:result.ctimeMs};
      if (method === 'readdir' && actual[1]?.withFileTypes) return result.map(entry => ({name:entry.name,type:entry.isDirectory()?2:entry.isSymbolicLink()?64:1}));
      return result;
    })().then(result => worker.postMessage({type:'hostResult',id:message.id,result}), error =>
      worker.postMessage({type:'hostResult',id:message.id,error:{message:error.message,code:error.code}}));
    return;
  }
  const task = pending.get(message.id);
  if (!task) return;
  pending.delete(message.id); clearTimeout(task.timer);
  if (message.error) task.reject(new Error(message.error)); else task.resolve(message.result);
});
worker.on('error', error => { for (const task of pending.values()) { clearTimeout(task.timer); task.reject(error); } pending.clear(); });
const request = (operation, documentSave) => new Promise((resolve, reject) => {
  const id = ++serial;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('Built script worker timed out')); }, 10000);
  pending.set(id, {resolve,reject,timer,documentSave}); worker.postMessage({id,operation});
});
try {
  const names = ['01-runnable-basic.js','02-hook-extension.js','03-plain-text-processor.js','04-hybrid-typst-renderer.js','05-async-file-edit.js','06-file-transactions.js','07-save-document-processor.js'];
  const sources = await Promise.all(names.map(async path => ({ path, code: await readFile(new URL(`../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/${path}`, import.meta.url), 'utf8') })));
  // Additional behavior checks run through the same production worker/guest bridge.
  sources.push({path:'dynamic.js',code:`let count=0;
    export function run(ctx) {
      const current=++count;
      ctx.processors.registerPlainText({id:'dynamic.doc'}, async ({doc}, fresh) => {
        fresh.renderers.registerTypst({id:'dynamic.typst',templateMode:'none'},()=> '= registered from callback');
        const line=doc.lineAt(1);
        let readonly=false; try {await doc.save();} catch(error) {readonly=error.message.includes('read-only');}
        return {text:JSON.stringify({count:current,text:doc.getText(line.range),uri:doc.uri.toString(),
          position:doc.positionAt(6),offset:doc.offsetAt({line:1,character:2}),readonly})};
      });
      return current;
    }`});
  sources.push({path:'fs-error.js',code:`export async function run(ctx,args){try{await ctx.fs.promises.readFile(args.path,'utf8');}catch(error){return error.code;}}`});
  await request({ type:'init', sources });
  const result = await request({ type:'run', path:names[0], args:{device:'mobile'}, context:{activeDoc:{name:'正文.md'}} });
  assert.equal(result.value.fileName, '正文.md'); assert.equal(result.value.hasMcp, false); assert.deepEqual(result.value.args, {device:'mobile'});
  const hook = await request({type:'load',path:names[1],context:{}});
  await request({type:'invoke',callback:hook.registrations[0].callback,input:{fileName:'正文.md'},context:{}});
  assert.ok(outputs.some(value => value.text.includes('documentSaved: 正文.md')));
  const processor = await request({type:'load',path:names[2],context:{}});
  assert.deepEqual((await request({type:'invoke',callback:processor.registrations[0].callback,input:{fallbackText:'  hello\n\n\nworld  '},context:{}})).value, {text:'HELLO\n\nWORLD'});
  const renderer = await request({type:'load',path:names[3],context:{}});
  const typst = await request({type:'invoke',callback:renderer.registrations[0].callback,input:{renderContext:{project:{name:'小说'}}},context:{}});
  assert.ok(typst.value.typContent.startsWith('= 小说\n'));
  assert.equal((await request({type:'run',path:'dynamic.js',args:{},context:{}})).value, 1);
  const dynamic = await request({type:'run',path:'dynamic.js',args:{},context:{}});
  assert.equal(dynamic.value, 2);
  assert.equal(dynamic.registrations[0].scriptPath, 'dynamic.js');
  const snapshot = await request({type:'invoke',callback:dynamic.registrations[0].callback,context:{},input:{doc:{text:'😀a\r\n  正文',uri:{value:'file:///book/a.md',scheme:'file',path:'/book/a.md'}}}});
  assert.equal(snapshot.error, undefined);
  assert.deepEqual(JSON.parse(snapshot.value.text),{count:2,text:'  正文',uri:'file:///book/a.md',position:{line:1,character:1},offset:7,readonly:true});
  assert.equal(snapshot.registrations[0].meta.id, 'dynamic.typst');
  assert.equal(snapshot.registrations[0].scriptPath, 'dynamic.js');
  const original = '\ufeff# 灵感\r\n手机记录😀', addition = '\r\n回家在 Code 继续。';
  const nativeFile = join(temporary, 'native.md');
  await writeFile(nativeFile, original); await writeFile(browserFile, original);
  const {createScriptFileSystemApi} = await import(new URL('../../andrea-novel-helper/src/compat-core/dist/preview/scripts/scriptFileSystem.js', import.meta.url));
  const facade = createScriptFileSystemApi((method,args) => Reflect.apply(nativeFs[method],nativeFs,args));
  const unmodified = await import('data:text/javascript;base64,' + Buffer.from(sources[4].code).toString('base64'));
  const expected = await unmodified.run({fs:{...nativeFs,promises:facade.promises},activeDoc:{fullPath:nativeFile,name:'正文.md'}},{text:addition});
  const edited = await request({type:'run',path:names[4],context:{activeDoc:{fullPath:browserFile,name:'正文.md'}},args:{text:addition}});
  assert.equal(edited.error, undefined);
  assert.deepEqual(edited.value,expected);
  assert.equal(await readFile(browserFile,'utf8'),original+addition);
  assert.deepEqual(hostCalls,['readFile','writeFile','readFile']);
  assert.equal((await request({type:'run',path:'fs-error.js',context:{},args:{path:join(temporary,'missing.md')}})).value,'ENOENT');
  const transactionNative = join(temporary,'transactions-native'), transactionWorker = join(temporary,'transactions-worker');
  const originalTransactions = await import('data:text/javascript;base64,' + Buffer.from(sources[5].code).toString('base64'));
  const expectedTransactions = await originalTransactions.run({fs:{...nativeFs,constants,promises:nativeFs}},{directory:transactionNative});
  const transactions = await request({type:'run',path:names[5],context:{},args:{directory:transactionWorker}});
  assert.equal(transactions.error, undefined);
  assert.deepEqual(transactions.value, expectedTransactions);
  for (const path of ['novel.md','merged/asset.bin','merged/keep.txt']) assert.deepEqual(await readFile(join(transactionWorker,path)),await readFile(join(transactionNative,path)));
  for (const method of ['rename','copyFile','cp','unlink','rm','rmdir']) assert.ok(hostCalls.includes(method), `Missing actual ${method} RPC`);
  const {createScriptDocumentSaveSession} = await import(new URL('../../andrea-novel-helper/src/compat-core/dist/preview/scripts/scriptDocumentSnapshot.js', import.meta.url));
  const savedText = '手机灵感😀\r\n回家 Code 继续';
  const doc = path => {
    let dirty = true;
    return {uri:{scheme:'file',authority:'',path,fsPath:path,query:'',fragment:'',toString:()=> 'file://' + path},fileName:path,
      languageId:'markdown',version:9,eol:2,isUntitled:false,isClosed:false,encoding:'utf8',lineCount:2,
      get isDirty(){return dirty;},getText:()=>savedText,save:async()=>{await writeFile(path,savedText);dirty=false;return true;}};
  };
  const actualDoc = doc(browserFile), nativeDoc = doc(nativeFile);
  let nativeProcessor;
  const originalSave = await import('data:text/javascript;base64,' + Buffer.from(sources[6].code).toString('base64'));
  originalSave.activate({processors:{registerPlainText:(_meta,handler)=>{nativeProcessor=handler;}}});
  const expectedSave = await nativeProcessor({doc:nativeDoc});
  const saveRegistration = await request({type:'load',path:names[6],context:{}});
  const session = createScriptDocumentSaveSession(actualDoc,()=>{});
  const saved = await request({type:'invoke',callback:saveRegistration.registrations[0].callback,
    input:{doc:session.data},context:{},documentSaveHandle:'production-document'}, {handle:'production-document',save:session.save});
  assert.equal(saved.error,undefined); assert.deepEqual(saved.value,expectedSave);
  assert.deepEqual(await readFile(browserFile),await readFile(nativeFile));
  console.log('Built script worker + emitted WASM: original samples 01–07, module state, registrations, document read/save and async filesystem/resource operations match native Node outputs and exact bytes.');
} finally { for (const task of pending.values()) clearTimeout(task.timer); await worker.terminate(); await rm(temporary,{recursive:true,force:true}); }
