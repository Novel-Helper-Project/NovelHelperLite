import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import { AnhScriptController } from '../src/anh/scriptController';
import { ScriptSandbox } from '../src/anh/scriptSandbox';
import type { ScriptOperation, ScriptOutput, ScriptSource } from '../src/anh/scriptProtocol';
import { buildActiveScriptDocument } from '@anh/compat-core/plain-text';
let module: QuickJSWASMModule;
const controllers: AnhScriptController[] = [];
beforeAll(async () => {
  module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
});
afterEach(() => controllers.splice(0).forEach((controller) => controller.dispose()));
const names = ['02-hook-extension.js', '03-plain-text-processor.js', '04-hybrid-typst-renderer.js'];
const sources = names.map((path) => ({
  path,
  code: readFileSync(
    new URL(
      `../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/${path}`,
      import.meta.url,
    ),
    'utf8',
  ),
}));
function fixture(initial = sources) {
  let valid = true,
    scripts = initial;
  const events: ScriptOutput[] = [],
    warning = vi.fn();
  const runtimes: { disposed: boolean }[] = [];
  const controller = new AnhScriptController(
    {
      valid: () => valid,
      readSources: () => Promise.resolve(scripts),
      context: () => ({ activeDoc: { name: '正文.md' } }),
      output: (value) => events.push(value),
      warning,
      defaultProcessor: () => 'sample.uppercase.clean',
      defaultRenderer: () => 'sample.minimal.typst',
    },
    (output) => {
      let vm: ScriptSandbox | undefined;
      const runtime = {
        disposed: false,
        request<T>(operation: ScriptOperation): Promise<T> {
          if (runtime.disposed) return Promise.reject(new Error('disposed'));
          if (operation.type === 'init') {
            vm = new ScriptSandbox(module, operation.sources, output);
            return Promise.resolve(undefined as T);
          }
          try {
            return Promise.resolve(vm!.execute(operation) as T);
          } catch (error) {
            return Promise.reject(error instanceof Error ? error : new Error(String(error)));
          }
        },
        dispose() {
          runtime.disposed = true;
          vm?.dispose();
        },
      };
      runtimes.push(runtime);
      return runtime;
    },
  );
  controllers.push(controller);
  return {
    controller,
    events,
    warning,
    runtimes,
    invalidate: () => {
      valid = false;
    },
    setSources: (value: ScriptSource[]) => {
      scripts = value;
    },
  };
}
const document = {
  uri: { toString: () => 'file:///book/a.md' },
  fileName: '/book/a.md',
  languageId: 'markdown',
  version: 1,
  lineCount: 1,
  getText: () => 'raw',
} as vscode.TextDocument;
describe('shared Code registry and ANH Lite script lifecycle', () => {
  it('binds filesystem authority to the owning runtime generation and cancels an old write on reload', async () => {
    let finish: (() => void) | undefined;
    const mutation = vi.fn();
    const controller = new AnhScriptController(
      {
        valid: () => true,
        readSources: () => Promise.resolve([{ path: 'write.js', code: 'export const run=()=>{}' }]),
        context: () => ({}),
        output: vi.fn(),
        warning: vi.fn(),
        defaultProcessor: () => 'internal',
        defaultRenderer: () => 'internal',
        hostCall: async (_call, context) => {
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
          context.assertCurrent();
          mutation();
        },
      },
      (_output, hostCall) => ({
        dispose: vi.fn(),
        async request<T>(operation: ScriptOperation): Promise<T> {
          if (operation.type === 'run') {
            await hostCall!(
              { method: 'writeFile', args: ['a.md', 'late'] },
              { session: {}, assertCurrent: () => {} },
            );
            return { registrations: [], value: 'written' } as T;
          }
          return { registrations: [], activated: false } as T;
        },
      }),
    );
    controllers.push(controller);
    await controller.reload();
    const run = controller.run('write.js'),
      rejected = expect(run).rejects.toThrow(/workspace changed/);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    await controller.reload();
    finish!();
    await rejected;
    expect(mutation).not.toHaveBeenCalled();
  });
  it('uses original registrations for processors, renderers, and save hooks without accumulating reloads', async () => {
    const f = fixture();
    await f.controller.reload();
    expect(f.controller.registry.listPlainTextProcessors()).toMatchObject([
      { id: 'sample.uppercase.clean', extension: 'txt', scriptPath: '03-plain-text-processor.js' },
    ]);
    expect(await f.controller.renderPlainTextWithProcessor(document, '  hello\n\n\nworld ')).toBe(
      'HELLO\n\nWORLD',
    );
    expect(
      await f.controller.renderTypst({
        templateName: '',
        fallbackTemplatesDir: '',
        renderContext: { project: { name: '小说' } },
      }),
    ).toContain('= 小说');
    await f.controller.emit('documentSaved', { fileName: '正文.md' });
    expect(f.events.filter((value) => value.text.includes('documentSaved: 正文.md'))).toHaveLength(
      1,
    );
    await f.controller.reload();
    expect(f.runtimes[0]?.disposed).toBe(true);
    await f.controller.emit('documentSaved', { fileName: '正文.md' });
    expect(f.events.filter((value) => value.text.includes('documentSaved: 正文.md'))).toHaveLength(
      2,
    );
    expect(f.controller.registry.listPlainTextProcessors()).toHaveLength(1);
  });
  it('keeps working after a bad extension, uses Code fallback, and clears removed contributions', async () => {
    const f = fixture([
      { path: 'bad.js', code: "export function activate(){throw new Error('bad sample')}" },
      ...sources,
    ]);
    await f.controller.reload();
    expect(f.events.some((value) => value.text.includes('bad sample'))).toBe(true);
    expect(await f.controller.renderPlainTextWithProcessor(document, 'fallback', 'missing')).toBe(
      'fallback',
    );
    expect(f.warning).toHaveBeenCalledWith(expect.stringContaining('missing'));
    f.setSources([]);
    await f.controller.reload();
    expect(f.controller.registry.listPlainTextProcessors()).toEqual([]);
    expect(f.runtimes[0]?.disposed).toBe(true);
    expect(await f.controller.renderPlainTextWithProcessor(document, 'internal', 'internal')).toBe(
      'internal',
    );
  });
  it('emits export hooks and prevents stale callbacks after disposal or workspace switch', async () => {
    const f = fixture([
      {
        path: 'export.js',
        code: "export function activate(ctx){ctx.hooks.on('beforePlainTextExport',(payload,runtime)=>runtime.output.appendLine(payload.text));}",
      },
    ]);
    await f.controller.reload();
    await f.controller.emit('beforePlainTextExport', { text: '导出正文' });
    expect(f.events.at(-1)?.text).toBe('导出正文');
    f.invalidate();
    await expect(f.controller.run('export.js')).rejects.toThrow(/workspace changed/);
    f.controller.dispose();
    expect(f.runtimes[0]?.disposed).toBe(true);
    expect(f.controller.registry.listTypstRenderers()).toEqual([]);
    await expect(f.controller.emit('documentSaved', {})).rejects.toThrow(/disposed/);
  });
  it('discards a delayed source read when another reload or workspace wins', async () => {
    const resolvers: ((sources: ScriptSource[]) => void)[] = [];
    const create = vi.fn();
    const controller = new AnhScriptController(
      {
        valid: () => true,
        readSources: () => new Promise((resolve) => resolvers.push(resolve)),
        context: () => ({}),
        output: vi.fn(),
        warning: vi.fn(),
        defaultProcessor: () => 'internal',
        defaultRenderer: () => 'internal',
      },
      create,
    );
    controllers.push(controller);
    const first = controller.reload();
    const firstRejected = expect(first).rejects.toThrow(/workspace changed/);
    const second = controller.reload();
    resolvers[1]!([]);
    await second;
    resolvers[0]!(sources);
    await firstRejected;
    expect(create).not.toHaveBeenCalled();
    const third = controller.reload();
    const thirdRejected = expect(third).rejects.toThrow(/disposed/);
    controller.dispose();
    resolvers[2]!(sources);
    await thirdRejected;
  });
  it('rejects late execution results and clears callbacks when the guest must be terminated', async () => {
    let finish: ((value: unknown) => void) | undefined;
    let fail: ((error: Error) => void) | undefined;
    const dispose = vi.fn();
    const controller = new AnhScriptController(
      {
        valid: () => true,
        readSources: () => Promise.resolve(sources),
        context: () => ({}),
        output: vi.fn(),
        warning: vi.fn(),
        defaultProcessor: () => 'internal',
        defaultRenderer: () => 'internal',
      },
      () => ({
        dispose,
        request<T>(operation: ScriptOperation): Promise<T> {
          if (operation.type === 'init') return Promise.resolve(undefined as T);
          if (operation.type === 'load')
            return Promise.resolve({ activated: true, registrations: [] } as T);
          return new Promise<T>((resolve, reject) => {
            finish = resolve as (value: unknown) => void;
            fail = reject;
          });
        },
      }),
    );
    controllers.push(controller);
    await controller.reload();
    const late = controller.run('x.js');
    const rejected = expect(late).rejects.toThrow(/workspace changed/);
    await Promise.resolve();
    await controller.reload();
    finish!('stale');
    await rejected;
    const loop = controller.run('x.js');
    const timedOut = expect(loop).rejects.toThrow(/timed out/);
    await Promise.resolve();
    fail!(new Error('Script execution timed out'));
    await timedOut;
    expect(controller.registry.listPlainTextProcessors()).toEqual([]);
    await expect(controller.run('x.js')).rejects.toThrow(/重新加载/);
    expect(dispose).toHaveBeenCalled();
  });
  it('shares Code document selection, Markdown conversion and original activeDoc fields', () => {
    const script = {
      ...document,
      fileName: '/book/main.js',
      languageId: 'javascript',
      getText: () => 'console.log(1)',
      uri: { scheme: 'file', toString: () => 'file:///book/main.js' },
    } as vscode.TextDocument;
    const writing = {
      ...document,
      uri: { scheme: 'file', toString: () => 'file:///book/a.md' },
      getText: () => '# 标题\n\nhello **mobile**',
    } as vscode.TextDocument;
    expect(
      buildActiveScriptDocument(
        script,
        [{ document: writing }],
        (value) => value.split('/').at(-1)!,
      ),
    ).toMatchObject({
      name: 'a.md',
      title: 'a.md',
      path: '/book/a.md',
      fullPath: '/book/a.md',
      processed: '标题\n\nhello mobile',
    });
    expect(buildActiveScriptDocument(undefined, [], (value) => value)).toMatchObject({
      raw: '',
      processed: '',
      name: undefined,
    });
  });
  it('keeps built-in export working when worker/WASM initialization is unavailable', async () => {
    const dispose = vi.fn(),
      warning = vi.fn();
    const controller = new AnhScriptController(
      {
        valid: () => true,
        readSources: () => Promise.resolve(sources),
        context: () => ({}),
        output: vi.fn(),
        warning,
        defaultProcessor: () => 'internal',
        defaultRenderer: () => 'internal',
      },
      () => ({ dispose, request: () => Promise.reject(new Error('WASM unavailable')) }),
    );
    controllers.push(controller);
    await expect(controller.reload()).rejects.toThrow(/WASM unavailable/);
    expect(dispose).toHaveBeenCalledOnce();
    expect(await controller.renderPlainTextWithProcessor(document, '正文')).toBe('正文');
    expect(await controller.emit('beforePlainTextExport', {})).toEqual([]);
    expect(await controller.renderPlainTextWithProcessor(document, 'fallback', 'missing')).toBe(
      'fallback',
    );
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('missing'));
    await expect(controller.run('01-runnable-basic.js')).rejects.toThrow(/重新加载/);
  });
  it('retains module state and contributions for unchanged sources, and reloads changed dependencies or removed files', async () => {
    const main = {
      path: 'main.js',
      code: "import {prefix} from './shared.js'; let n=0; export function run(ctx){const value=prefix+(++n); ctx.processors.registerPlainText({id:'counter'},()=>value); return value;}",
    };
    const f = fixture([main, { path: 'shared.js', code: "export const prefix='old:'" }]);
    await f.controller.reload();
    expect(await f.controller.run('main.js')).toBe('old:1');
    await f.controller.refreshSources();
    expect(await f.controller.run('main.js')).toBe('old:2');
    expect(f.runtimes).toHaveLength(1);
    expect(f.controller.registry.listPlainTextProcessors()).toMatchObject([
      { id: 'counter', scriptPath: 'main.js' },
    ]);
    expect(await f.controller.renderPlainTextWithProcessor(document, '', 'counter')).toBe('old:2');
    f.setSources([{ path: 'shared.js', code: "export const prefix='new:'" }, main]);
    await f.controller.refreshSources();
    expect(f.runtimes[0]?.disposed).toBe(true);
    expect(f.controller.registry.listPlainTextProcessors()).toEqual([]);
    expect(await f.controller.run('main.js')).toBe('new:1');
    f.setSources([]);
    await f.controller.refreshSources();
    expect(f.runtimes[1]?.disposed).toBe(true);
    expect(f.controller.registry.listPlainTextProcessors()).toEqual([]);
  });
  it('supports async run registrations and callbacks registering further contributions with their original owner', async () => {
    const f = fixture([
      {
        path: 'dynamic.js',
        code: `
      export async function run(ctx) {
        await Promise.resolve();
        ctx.hooks.on('documentSaved', (_payload, fresh) => {
          fresh.processors.registerPlainText({id:'from-hook'}, input => input.doc.getText());
          ctx.renderers.registerTypst({id:'from-closure',templateMode:'none'}, () => ({typContent:'= Dynamic'}));
        });
        ctx.processors.registerPlainText({id:'from-run'}, () => 'run');
        return 42;
      }`,
      },
    ]);
    await f.controller.reload();
    expect(await f.controller.run('dynamic.js')).toBe(42);
    expect(await f.controller.renderPlainTextWithProcessor(document, '', 'from-run')).toBe('run');
    await f.controller.emit('documentSaved', {});
    expect(await f.controller.renderPlainTextWithProcessor(document, '', 'from-hook')).toBe('raw');
    expect(f.controller.registry.getPlainTextProcessor('from-hook')?.scriptPath).toBe('dynamic.js');
    expect(f.controller.registry.getTypstRenderer('from-closure')).toMatchObject({
      scriptPath: 'dynamic.js',
      templateMode: 'none',
    });
    expect(
      await f.controller.renderTypst(
        { templateName: '', fallbackTemplatesDir: '', renderContext: {} },
        'from-closure',
      ),
    ).toBe('= Dynamic');
  });
  it('preserves registrations made before run failure like Code, and isolates failed activation', async () => {
    const f = fixture([
      {
        path: 'fail.js',
        code: `
      export function activate(ctx){ctx.processors.registerPlainText({id:'bad-activate'},()=>'?'); throw new Error('activation failed');}
      export function run(ctx){ctx.processors.registerPlainText({id:'before-error'},()=> 'kept'); throw new Error('run failed');}`,
      },
    ]);
    await f.controller.reload();
    expect(f.controller.registry.getPlainTextProcessor('bad-activate')).toBeUndefined();
    await expect(f.controller.run('fail.js')).rejects.toThrow('run failed');
    expect(await f.controller.renderPlainTextWithProcessor(document, '', 'before-error')).toBe(
      'kept',
    );
    await f.controller.reload();
    expect(f.controller.registry.getPlainTextProcessor('before-error')).toBeUndefined();
  });
  it('rejects a late refresh after reload without installing old scripts', async () => {
    let finish: ((sources: ScriptSource[]) => void) | undefined;
    let delayed = false;
    const controller = new AnhScriptController(
      {
        valid: () => true,
        readSources: () =>
          delayed
            ? new Promise((resolve) => {
                finish = resolve;
              })
            : Promise.resolve([]),
        context: () => ({}),
        output: vi.fn(),
        warning: vi.fn(),
        defaultProcessor: () => 'internal',
        defaultRenderer: () => 'internal',
      },
      vi.fn(),
    );
    controllers.push(controller);
    await controller.reload();
    delayed = true;
    const late = controller.refreshSources();
    const rejected = expect(late).rejects.toThrow(/workspace changed/);
    await Promise.resolve();
    delayed = false;
    await controller.reload();
    finish!(sources);
    await rejected;
    expect(controller.registry.listPlainTextProcessors()).toEqual([]);
  });
  it('terminates timed out dynamic calls without binding their contributions, but leaves ordinary errors recoverable', async () => {
    const f = fixture([
      {
        path: 'failure.js',
        code: `
      export function run(ctx,args){ctx.hooks.on('documentSaved',()=>123); if(args.loop) while(true){}; throw new Error('ordinary error');}`,
      },
    ]);
    await f.controller.reload();
    await expect(f.controller.run('failure.js')).rejects.toThrow('ordinary error');
    expect(await f.controller.emit('documentSaved', {})).toEqual([123]);
    await expect(f.controller.run('failure.js', { loop: true })).rejects.toThrow(
      /interrupted|timed out/,
    );
    expect(f.runtimes[0]?.disposed).toBe(true);
    expect(await f.controller.emit('documentSaved', {})).toEqual([]);
    await expect(f.controller.run('failure.js')).rejects.toThrow(/重新加载/);
  });
});
