import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import { createScriptDocumentSaveSession, createScriptDocumentSnapshot, createCodeTextPrimitives } from '@anh/compat-core/script-document';
import { AnhScriptController } from '../src/anh/scriptController';
import { ScriptSandbox } from '../src/anh/scriptSandbox';
import type { ScriptOperation, ScriptRequestOptions, ScriptSource } from '../src/anh/scriptProtocol';

const original = readFileSync(new URL('../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/07-save-document-processor.js', import.meta.url), 'utf8');
let module: QuickJSWASMModule;
const controllers: AnhScriptController[] = [];
beforeAll(async () => { module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC); });
afterEach(() => { controllers.splice(0).forEach(controller => controller.dispose()); });

function documentFixture() {
  const state = { text: '手机灵感😀\r\n正文', path: '/book/正文.md', version: 7, dirty: true, closed: false };
  const save = vi.fn(() => { state.dirty = false; return Promise.resolve(true); });
  const document = {
    get uri() { return { scheme: 'file', authority: '', path: state.path, query: '', fragment: '', fsPath: state.path, toString: () => 'file://' + state.path }; },
    get fileName() { return state.path; }, languageId: 'markdown',
    get version() { return state.version; }, get isDirty() { return state.dirty; }, get isClosed() { return state.closed; },
    get lineCount() { return state.text.split(/\r\n|\n/).length; },
    eol: 2, isUntitled: false, encoding: 'utf8', getText: () => state.text, save,
  } as unknown as vscode.TextDocument;
  return { state, document, save };
}

function controllerFixture(sources: ScriptSource[] = [{ path: 'save.js', code: original }]) {
  let valid = true;
  const controller = new AnhScriptController({
    valid: () => valid, readSources: () => Promise.resolve(sources), context: () => ({}), output: () => {}, warning: () => {},
    defaultProcessor: () => 'sample.save.document', defaultRenderer: () => 'internal',
  }, output => {
    let sandbox: ScriptSandbox | undefined, active: ScriptRequestOptions | undefined, live = true;
    return {
      async request<T>(operation: ScriptOperation, options?: ScriptRequestOptions): Promise<T> {
        if (!live) throw new Error('runtime disposed');
        active = options;
        if (operation.type === 'init') {
          sandbox = new ScriptSandbox(module, operation.sources, output, 1000, undefined, handle => {
            const capability = active?.documentSave;
            if (!capability || handle !== capability.handle) throw new Error('save capability expired');
            const owner = active;
            return capability.save({ session: owner!, assertCurrent: () => { if (!live || owner !== active) throw new Error('request expired'); } });
          });
          return undefined as T;
        }
        try { return await sandbox!.executeAsync(operation) as T; } finally { active = undefined; }
      },
      dispose() { live = false; sandbox?.dispose(); },
    };
  });
  controllers.push(controller);
  return { controller, invalidate: () => { valid = false; } };
}

describe('Code document save capabilities', () => {
  it('runs the same original processor in native Code registry and isolated Lite, with matching save/read results', async () => {
    const native = documentFixture(), lite = documentFixture();
    const { ScriptExtensionRegistry, createScriptExtensionApi } = await import('@anh/compat-core');
    const registry = new ScriptExtensionRegistry({ buildContext: () => Promise.resolve({ ctx: {}, disconnect: () => Promise.resolve() }), output: () => ({ appendLine: () => {} }) });
    const nativeModule = await import('data:text/javascript;base64,' + Buffer.from(original).toString('base64')) as { activate(context: unknown): void };
    nativeModule.activate(createScriptExtensionApi(registry));
    const expected = await registry.getPlainTextProcessor('sample.save.document')!.handler({ doc: native.document } as never, {});
    const { controller } = controllerFixture(); await controller.reload();
    const actual = await controller.renderPlainTextWithProcessor(lite.document, 'fallback');
    expect(actual).toBe((expected as { text: string }).text);
    expect(JSON.parse(actual)).toEqual({ saved: true, before: true, dirty: false, text: lite.state.text, lines: 2, version: 7 });
    expect(lite.save).toHaveBeenCalledOnce();
  });

  it('refreshes UTF-16 reads, URI values, lines and lifecycle fields after a real save participant edits the document', async () => {
    const f = documentFixture();
    f.save.mockImplementation(() => { f.state.text = '😀\n已排版'; f.state.version++; f.state.dirty = false; return Promise.resolve(true); });
    const session = createScriptDocumentSaveSession(f.document, () => {});
    const snapshot = createScriptDocumentSnapshot(session.data, createCodeTextPrimitives(), () => session.save(() => {}));
    const oldUri = snapshot.uri;
    expect(await snapshot.save()).toBe(true);
    expect(snapshot.getText()).toBe('😀\n已排版'); expect(snapshot.lineAt(1).text).toBe('已排版');
    expect(snapshot.offsetAt({ line: 1, character: 1 })).toBe(4); expect(snapshot.positionAt(3)).toMatchObject({ line: 1, character: 0 });
    expect(snapshot.isDirty).toBe(false); expect(snapshot.version).toBe(8); expect(Object.isFrozen(snapshot)).toBe(true);
    expect(oldUri.toString()).toBe('file:///book/正文.md');
    expect(await snapshot.save()).toBe(true); expect(f.save).toHaveBeenCalledTimes(2);
  });

  it.each(['revision', 'rename', 'closed'] as const)('refuses a stale %s snapshot before invoking the real save', async change => {
    const f = documentFixture(), session = createScriptDocumentSaveSession(f.document, () => {});
    if (change === 'revision') f.state.version++;
    if (change === 'rename') f.state.path = '/book/移动.md';
    if (change === 'closed') f.state.closed = true;
    await expect(session.save(() => {})).rejects.toThrow(/document changed/); expect(f.save).not.toHaveBeenCalled();
  });

  it('rechecks ownership and revision at a deferred physical write and retires pending work on unload', async () => {
    const f = documentFixture(); let release!: () => void, valid = true;
    const write = vi.fn();
    const session = createScriptDocumentSaveSession(f.document, () => { if (!valid) throw new Error('workspace expired'); }, async (_doc, current) => {
      await new Promise<void>(resolve => { release = resolve; }); current(); write(); return true;
    });
    const saving = session.save(() => {}), rejected = expect(saving).rejects.toThrow(/expired/);
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); valid = false; release(); await rejected;
    expect(write).not.toHaveBeenCalled();
    await expect(session.save(() => {})).rejects.toThrow(/expired/);
  });

  it('preserves false save results and rejects a retained document capability during a later invocation', async () => {
    const f = documentFixture(); f.save.mockResolvedValue(false);
    const host = controllerFixture([{ path: 'save.js', code: `let old;
      export function activate(ctx) { ctx.processors.registerPlainText({id:'sample.save.document'}, async ({doc}) => {
        if (old) { try { await old.save(); } catch(error) { return {text:error.message}; } }
        old = doc; return {text:JSON.stringify({saved:await doc.save(),dirty:doc.isDirty})};
      }); }` }]);
    await host.controller.reload();
    expect(JSON.parse(await host.controller.renderPlainTextWithProcessor(f.document, ''))).toEqual({ saved: false, dirty: true });
    expect(await host.controller.renderPlainTextWithProcessor(documentFixture().document, '')).toContain('capability expired');
    expect(f.save).toHaveBeenCalledOnce();
  });

  it('rejects late save results after workspace retirement', async () => {
    const f = documentFixture(), host = controllerFixture(); let release!: (value: boolean) => void;
    f.save.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    await host.controller.reload();
    const work = host.controller.renderPlainTextWithProcessor(f.document, ''), rejected = expect(work).rejects.toThrow(/workspace changed/);
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); host.invalidate(); release(true); await rejected;
  });
});
