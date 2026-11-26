import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import { ScriptSandbox } from '../src/anh/scriptSandbox';
import type { ScriptLoadResult, ScriptOperation, ScriptOutput } from '../src/anh/scriptProtocol';
import { serializeScriptDocument } from '@anh/compat-core/script-document';
import type * as vscode from 'vscode';
let module: QuickJSWASMModule;
const sandboxes: ScriptSandbox[] = [];
beforeAll(async () => {
  module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
});
afterEach(() => {
  sandboxes.splice(0).forEach((vm) => vm.dispose());
});
const sample = (name: string) => ({
  path: name,
  code: readFileSync(
    new URL(
      `../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/${name}`,
      import.meta.url,
    ),
    'utf8',
  ),
});
function fixture(
  sources = [
    sample('01-runnable-basic.js'),
    sample('02-hook-extension.js'),
    sample('03-plain-text-processor.js'),
    sample('04-hybrid-typst-renderer.js'),
  ],
  timeout = 500,
) {
  const output: ScriptOutput[] = [];
  const sandbox = new ScriptSandbox(module, sources, (value) => output.push(value), timeout);
  sandboxes.push(sandbox);
  const vm = {
    execute(request: Exclude<ScriptOperation, { type: 'init' }>) {
      const result = sandbox.execute(request);
      if (result.error) throw new Error(result.error);
      return request.type === 'load' ? result : result.value;
    },
    dispose: () => sandbox.dispose(),
  };
  return { vm, sandbox, output };
}
describe('Code scripts in isolated QuickJS', () => {
  it('awaits actual asynchronous host calls, preserves error codes, and resumes guest jobs after I/O', async () => {
    let release: ((text: string) => void) | undefined;
    const sandbox = new ScriptSandbox(
      module,
      [
        {
          path: 'async-fs.js',
          code: `export async function run(ctx) {
      const text = await ctx.fs.promises.readFile('a.md','utf8');
      try { await ctx.fs.promises.readFile('missing','utf8'); } catch(error) { return {text,code:error.code}; }
    }`,
        },
      ],
      () => {},
      100,
      (call) =>
        call.args[0] === 'missing'
          ? Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }))
          : new Promise((resolve) => {
              release = resolve as (text: string) => void;
            }),
    );
    sandboxes.push(sandbox);
    const work = sandbox.executeAsync({ type: 'run', path: 'async-fs.js', context: {}, args: {} });
    await Promise.resolve();
    await Promise.resolve();
    expect(release).toBeTypeOf('function');
    release!('disk text');
    expect(await work).toMatchObject({ value: { text: 'disk text', code: 'ENOENT' } });
  });
  it('does not dispatch abandoned unawaited I/O after a call finishes and keeps unavailable hosts explicit', async () => {
    let calls = 0;
    const sandbox = new ScriptSandbox(
      module,
      [
        {
          path: 'abandoned.js',
          code: `export function run(ctx){void ctx.fs.promises.writeFile('late','x');return 'done';}`,
        },
      ],
      () => {},
      100,
      () => {
        calls++;
        return Promise.resolve();
      },
    );
    sandboxes.push(sandbox);
    expect(
      await sandbox.executeAsync({ type: 'run', path: 'abandoned.js', context: {}, args: {} }),
    ).toMatchObject({ value: 'done' });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(0);
    const missing = new ScriptSandbox(
      module,
      [
        {
          path: 'fs.js',
          code: `export async function run(ctx){await ctx.fs.promises.readFile('a.md','utf8');}`,
        },
      ],
      () => {},
    );
    sandboxes.push(missing);
    expect(
      (await missing.executeAsync({ type: 'run', path: 'fs.js', context: {}, args: {} })).error,
    ).toMatch(/unavailable/);
  });
  it('runs the unmodified Code sample with active document and arguments', () => {
    const { vm, output } = fixture();
    const result = vm.execute({
      type: 'run',
      path: '01-runnable-basic.js',
      context: { activeDoc: { name: '第一章.md', raw: '灵感' } },
      args: { foo: 123 },
    });
    expect(result).toMatchObject({
      ok: true,
      fileName: '第一章.md',
      hasMcp: false,
      args: { foo: 123 },
    });
    expect(output[0]?.text).toContain('running');
  });
  it('registers and invokes the original hooks, processor, and renderer', () => {
    const { vm, output } = fixture();
    const load = (path: string) =>
      vm.execute({ type: 'load', path, context: {} }) as ScriptLoadResult;
    const hooks = load('02-hook-extension.js');
    expect(hooks.registrations.map((item) => item.meta.name)).toEqual([
      'documentSaved',
      'extensionActivated',
    ]);
    vm.execute({
      type: 'invoke',
      callback: hooks.registrations[0]!.callback,
      input: { fileName: '第一章.md' },
      context: {},
    });
    expect(output.at(-1)?.text).toContain('documentSaved: 第一章.md');
    const processor = load('03-plain-text-processor.js').registrations[0]!;
    expect(processor.meta.id).toBe('sample.uppercase.clean');
    expect(
      vm.execute({
        type: 'invoke',
        callback: processor.callback,
        input: { fallbackText: '  hi\r\n\n\nthere  ' },
        context: {},
      }),
    ).toEqual({ text: 'HI\n\nTHERE' });
    const renderer = load('04-hybrid-typst-renderer.js').registrations[0]!;
    expect(
      vm.execute({
        type: 'invoke',
        callback: renderer.callback,
        input: { renderContext: { project: { name: '书名' } } },
        context: {},
      }),
    ).toMatchObject({ typContent: expect.stringContaining('= 书名') });
    expect(
      vm.execute({ type: 'run', path: '04-hybrid-typst-renderer.js', context: {}, args: {} }),
    ).toMatchObject({ ok: true });
  });
  it('supports root-contained ESM imports and rejects native imports', () => {
    const { vm } = fixture([
      {
        path: 'tools/main.js',
        code: "import {title} from '../shared.js'; export const run = () => title;",
      },
      { path: 'shared.js', code: "export const title = 'shared';" },
      { path: 'node.js', code: "import fs from 'node:fs'; export const run = () => fs;" },
    ]);
    expect(vm.execute({ type: 'run', path: 'tools/main.js', context: {}, args: {} })).toBe(
      'shared',
    );
    expect(() => vm.execute({ type: 'run', path: 'node.js', context: {}, args: {} })).toThrow(
      /Unsupported script import/,
    );
  });
  it('has no browser or Node authority and reconstructs only a document snapshot', () => {
    const { vm } = fixture([
      {
        path: 'check.js',
        code: "export function activate(ctx) { ctx.processors.registerPlainText({id:'doc'}, input => ({text:input.doc.getText()})); } export function run() { return [typeof fetch,typeof window,typeof self,typeof process,typeof require]; }",
      },
    ]);
    expect(vm.execute({ type: 'run', path: 'check.js', context: {}, args: {} })).toEqual([
      'undefined',
      'undefined',
      'undefined',
      'undefined',
      'undefined',
    ]);
    const loaded = vm.execute({ type: 'load', path: 'check.js', context: {} }) as ScriptLoadResult;
    expect(
      vm.execute({
        type: 'invoke',
        callback: loaded.registrations[0]!.callback,
        context: {},
        input: { doc: { text: '正文' } },
      }),
    ).toEqual({ text: '正文' });
  });
  it('bounds synchronous and asynchronous loops, rejects external waits, and can be disposed', () => {
    const { vm } = fixture(
      [
        { path: 'loop.js', code: 'export function run(){while(true){}}' },
        { path: 'async.js', code: 'export async function run(){for(;;) await Promise.resolve();}' },
        { path: 'wait.js', code: 'export async function run(){await new Promise(()=>{});}' },
      ],
      30,
    );
    expect(() => vm.execute({ type: 'run', path: 'loop.js', context: {}, args: {} })).toThrow();
    expect(() => vm.execute({ type: 'run', path: 'async.js', context: {}, args: {} })).toThrow();
    const wait = fixture([
      { path: 'wait.js', code: 'export async function run(){await new Promise(()=>{});}' },
    ]).vm;
    expect(() => wait.execute({ type: 'run', path: 'wait.js', context: {}, args: {} })).toThrow(
      /unsupported external/,
    );
    vm.dispose();
    expect(() => vm.execute({ type: 'run', path: 'wait.js', context: {}, args: {} })).toThrow(
      /disposed/,
    );
  });
  it('isolates activation failures and enforces output and memory limits', () => {
    const { vm } = fixture([
      {
        path: 'bad.js',
        code: "export function activate(ctx){ctx.hooks.on('documentSaved',()=>123);throw new Error('broken');}",
      },
      {
        path: 'log.js',
        code: "export function run(ctx){ctx.output.appendLine('x'.repeat(300000));}",
      },
      { path: 'memory.js', code: "export function run(){return new Array(20000000).fill('abc');}" },
      sample('03-plain-text-processor.js'),
    ]);
    expect(() => vm.execute({ type: 'load', path: 'bad.js', context: {} })).toThrow(/broken/);
    expect(() => vm.execute({ type: 'invoke', callback: 1, input: {}, context: {} })).toThrow(
      /released/,
    );
    expect(() => vm.execute({ type: 'run', path: 'log.js', args: {}, context: {} })).toThrow(
      /output limit/,
    );
    expect(() => vm.execute({ type: 'run', path: 'memory.js', args: {}, context: {} })).toThrow();
    expect(
      vm.execute({ type: 'load', path: '03-plain-text-processor.js', context: {} }),
    ).toMatchObject({ activated: true });
  });
  it('reconstructs document read APIs inside the guest with UTF-16 ranges and CRLF offsets', () => {
    const { sandbox } = fixture([
      {
        path: 'doc.js',
        code: `
      export function activate(ctx) { ctx.processors.registerPlainText({id:'doc'}, input => {
        const d=input.doc, line=d.lineAt(1), end=d.positionAt(8), range=line.range;
        return {text: JSON.stringify({uri:d.uri.toString(),scheme:d.uri.scheme,path:d.uri.path,
          text:d.getText({start:{line:0,character:2},end:{line:1,character:4}}),
          lineCount:d.lineCount,eol:d.eol,dirty:d.isDirty,word:d.getText(d.getWordRangeAtPosition({line:1,character:4})),
          line:line.text,blank:d.lineAt(2).isEmptyOrWhitespace,first:line.firstNonWhitespaceCharacterIndex,
          offset:d.offsetAt({line:1,character:4}),end,clamped:d.positionAt(999),
          valid:d.validatePosition({line:99,character:99}),contains:range.contains(end),
          breakEnd:line.rangeIncludingLineBreak.end,
          translated:end.translate({characterDelta:1}),same:end.isEqual(d.positionAt(8)),
          encoding:d.encoding})};
      }); }`,
      },
    ]);
    const loaded = sandbox.execute({
      type: 'load',
      path: 'doc.js',
      context: {},
    }) as ScriptLoadResult;
    const doc = {
      getText: () => '😀a\r\n  hello\r\n',
      uri: {
        toString: () => 'file:///book/a.md',
        scheme: 'file',
        authority: '',
        path: '/book/a.md',
        query: '',
        fragment: '',
        fsPath: '/book/a.md',
      },
      fileName: '/book/a.md',
      languageId: 'markdown',
      version: 3,
      eol: 2,
      isDirty: true,
      isUntitled: false,
      isClosed: false,
      encoding: 'utf8',
    } as vscode.TextDocument;
    const result = sandbox.execute({
      type: 'invoke',
      callback: loaded.registrations[0]!.callback,
      context: {},
      input: { doc: serializeScriptDocument(doc) },
    });
    expect(result.error).toBeUndefined();
    expect(JSON.parse((result.value as { text: string }).text)).toMatchObject({
      uri: 'file:///book/a.md',
      scheme: 'file',
      path: '/book/a.md',
      text: 'a\r\n  he',
      lineCount: 3,
      eol: 2,
      dirty: true,
      word: 'hello',
      line: '  hello',
      blank: true,
      first: 2,
      offset: 9,
      end: { line: 1, character: 3 },
      clamped: { line: 2, character: 0 },
      valid: { line: 2, character: 0 },
      contains: true,
      breakEnd: { line: 2, character: 0 },
      translated: { line: 1, character: 4 },
      same: true,
      encoding: 'utf8',
    });
  });
  it('reports read-only save and invalid document accesses, and bounds dynamic registrations', () => {
    const { sandbox } = fixture([
      {
        path: 'doc.js',
        code: `export function activate(ctx){ctx.processors.registerPlainText({id:'doc'},async input=>{
      try { input.doc.lineAt(-1); } catch(error) { if(!/line number/.test(error.message)) throw error; }
      await input.doc.save(); return 'not saved'; });}
      export function run(ctx){for(let i=0;i<513;i++)ctx.hooks.on('documentSaved',()=>i);}`,
      },
    ]);
    const loaded = sandbox.execute({
      type: 'load',
      path: 'doc.js',
      context: {},
    }) as ScriptLoadResult;
    expect(
      sandbox.execute({
        type: 'invoke',
        callback: loaded.registrations[0]!.callback,
        context: {},
        input: { doc: { text: '' } },
      }).error,
    ).toMatch(/read-only/);
    const run = sandbox.execute({ type: 'run', path: 'doc.js', context: {}, args: {} });
    expect(run.error).toMatch(/contribution limit/);
    expect(run.registrations).toHaveLength(512);
    expect(run.registrations.every((registration) => registration.scriptPath === 'doc.js')).toBe(
      true,
    );
  });
});
