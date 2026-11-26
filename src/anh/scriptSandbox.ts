/** JSON-only QuickJS guest. Browser/Node objects never cross into the script realm. */
import type { QuickJSContext, QuickJSHandle, QuickJSWASMModule } from 'quickjs-emscripten-core';
import type {
  ScriptCallResult,
  ScriptOperation,
  ScriptOutput,
  ScriptSource,
} from './scriptProtocol';
import {
  createScriptDocumentSnapshot,
  createCodeTextPrimitives,
  type ScriptDocumentSaveResult,
} from '@anh/compat-core/script-document';
import {
  createScriptFileSystemApi,
  type ScriptFileSystemCall,
} from '@anh/compat-core/script-filesystem';

const bootstrap = `
(() => {
  const textPrimitives = (${createCodeTextPrimitives.toString()})();
  const documentSnapshot = (data, handle) => (${createScriptDocumentSnapshot.toString()})(data, textPrimitives, handle ? async () => {
    const reply = JSON.parse(await __anhSaveDocument(handle));
    if (reply.error) { const error = new Error(reply.error.message); error.code = reply.error.code; throw error; }
    return reply.result;
  } : undefined);
  const fs = (${createScriptFileSystemApi.toString()})(async (method, args) => {
    const reply = JSON.parse(await __anhHostCall(JSON.stringify({method,args})));
    if (reply.error) { const error = new Error(reply.error.message); error.code = reply.error.code; throw error; }
    return reply.result;
  }, true);
  const modules = new Map(), callbacks = new Map();
  let serial = 0, collecting = null;
  const output = Object.freeze(Object.fromEntries(['append','appendLine','clear','show'].map(operation =>
    [operation, (text = '') => __anhOutput(operation, String(text))])));
  globalThis.console = Object.freeze(Object.fromEntries(['log','info','warn','error'].map(level =>
    [level, (...values) => output.appendLine('[' + level + '] ' + values.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join(' '))])));
  const context = (value, path) => Object.assign({}, value, { output, fs,
    hooks: { on: (name, handler) => register(path, 'hook', {name}, handler) },
    processors: {
      registerPlainText: (meta, handler) => register(path, 'plaintext', meta, handler),
      registerTypst: (meta, handler) => register(path, 'typst', {id:meta.id,label:meta.label,description:meta.description}, handler)
    },
    renderers: { registerTypst: (meta, handler) => register(path, 'typst', meta, handler) }
  });
  const register = (path, kind, meta, handler) => {
    if (!collecting) throw new Error('Register contributions during a script call');
    if (typeof handler !== 'function') throw new Error('Script handler must be a function');
    if (collecting.length >= 512 || callbacks.size >= 4096) throw new Error('Script contribution limit exceeded; reload script extensions');
    if (kind !== 'hook' && (!meta || typeof meta.id !== 'string' || !meta.id)) throw new Error('Script contribution requires id');
    for (const key of ['label','description','extension']) {
      if (meta[key] !== undefined && typeof meta[key] !== 'string') throw new Error('Invalid script metadata: ' + key);
    }
    if (meta.templateMode !== undefined && !['post-process','source','none'].includes(meta.templateMode)) throw new Error('Invalid templateMode');
    if (kind === 'hook' && !['extensionActivated','documentSaved','beforePlainTextExport','afterPlainTextExport','beforeTypstRender','afterTypstRender'].includes(meta.name)) throw new Error('Unknown hook');
    const callback = ++serial;
    callbacks.set(callback, {handler, path});
    collecting.push({kind, meta: JSON.parse(JSON.stringify(meta)), callback, scriptPath:path});
  };
  globalThis.__anhModules = modules;
  globalThis.__anhCall = async request => {
    collecting = [];
    try {
      let result, activated;
      if (request.type === 'invoke') {
        const entry = callbacks.get(request.callback);
        if (!entry) throw new Error('Script callback has been released');
        const ctx = context(request.context, entry.path);
        const input = request.input;
        if (input && input.doc) input.doc = documentSnapshot(input.doc, request.documentSaveHandle);
        result = await entry.handler(input, ctx);
      } else {
        const mod = modules.get(request.path);
        if (!mod) throw new Error('Script module is unavailable');
        const ctx = context(request.context, request.path);
        if (request.type === 'run') {
          const run = mod.default || mod.run;
          if (typeof run !== 'function') throw new Error('Script must export run or a default function');
          result = await run(ctx, request.args);
        } else {
          const activate = mod.activate || mod.register;
          activated = typeof activate === 'function';
          if (activated) await activate(ctx);
        }
      }
      return JSON.stringify({value:result, activated, registrations:collecting});
    } catch (error) {
      if (request.type === 'load') {
        for (const item of collecting) callbacks.delete(item.callback);
        throw error;
      }
      // Code registrations take effect even if run/a callback subsequently throws.
      return JSON.stringify({error:String(error && error.message || error), registrations:collecting});
    } finally { collecting = null; }
  };
})();
`;

export class ScriptSandbox {
  private readonly vm: QuickJSContext;
  private deadline = 0;
  private disposed = false;
  private loaded = new Set<string>();
  private outputBytes = 0;
  private callRevision = 0;
  private executing = false;
  private hostTasks = new Map<ReturnType<QuickJSContext['newPromise']>, Promise<void>>();
  constructor(
    module: QuickJSWASMModule,
    sources: ScriptSource[],
    private output: (event: ScriptOutput) => void,
    private timeout = 1500,
    private hostCall?: (call: ScriptFileSystemCall) => Promise<unknown>,
    private saveDocument?: (handle: string) => Promise<ScriptDocumentSaveResult>,
  ) {
    const runtime = module.newRuntime();
    runtime.setMemoryLimit(32 * 1024 * 1024);
    runtime.setMaxStackSize(512 * 1024);
    runtime.setInterruptHandler(() => Date.now() > this.deadline);
    const files = new Map(sources.map((source) => [source.path, source.code]));
    runtime.setModuleLoader(
      (name) => {
        const code = files.get(name);
        if (code === undefined)
          throw new Error(
            `Unsupported script import: ${name} (Node/MCP and external modules are unavailable)`,
          );
        return code;
      },
      (base, name) => {
        if (!name.startsWith('.')) {
          if (files.has(name)) return name;
          throw new Error(`Unsupported script import: ${name}`);
        }
        const parts = base.split('/').slice(0, -1);
        for (const part of name.split('/')) {
          if (part === '..') {
            if (!parts.length) throw new Error('Script import escapes scripts root');
            parts.pop();
          } else if (part !== '.' && part) parts.push(part);
        }
        return parts.join('/');
      },
    );
    this.vm = runtime.newContext();
    this.deadline = Date.now() + timeout;
    const bridge = this.vm.newFunction('__anhOutput', (operation, value) => {
      const text = this.vm.getString(value);
      this.outputBytes += text.length + 32;
      if (this.outputBytes > 256 * 1024)
        return { error: this.vm.newError('Script output limit exceeded') };
      this.output({ operation: this.vm.getString(operation) as ScriptOutput['operation'], text });
    });
    this.vm.setProp(this.vm.global, '__anhOutput', bridge);
    bridge.dispose();
    const bridgeCall = (name: string, dispatch: (payload: string) => Promise<unknown>) => this.vm.newFunction(name, (payload) => {
      const json = this.vm.getString(payload),
        revision = this.callRevision;
      if (json.length > 8 * 1024 * 1024 || this.hostTasks.size >= 64)
        return { error: this.vm.newError('Script host request limit exceeded') };
      const deferred = this.vm.newPromise();
      const task = Promise.resolve()
        .then(() => {
          if (this.disposed || revision !== this.callRevision)
            throw new Error('Script host request expired');
          return dispatch(json);
        })
        .then(
          (result) => JSON.stringify({ result }),
          (reason: unknown) =>
            JSON.stringify({
              error: {
                message: reason instanceof Error ? reason.message : String(reason),
                ...(reason instanceof Error && 'code' in reason && typeof reason.code === 'string'
                  ? { code: reason.code }
                  : {}),
              },
            }),
        )
        .then((reply) => {
          if (this.disposed || revision !== this.callRevision) return;
          this.deadline = Date.now() + this.timeout;
          const value = this.vm.newString(reply);
          try {
            deferred.resolve(value);
          } finally {
            value.dispose();
          }
        })
        .finally(() => {
          this.hostTasks.delete(deferred);
          if (deferred.alive) deferred.dispose();
        });
      this.hostTasks.set(deferred, task);
      return deferred.handle;
    });
    const hostBridge = bridgeCall('__anhHostCall', (json) => {
      if (!this.hostCall) throw new Error('Script filesystem is unavailable in this host');
      return this.hostCall(JSON.parse(json) as ScriptFileSystemCall);
    });
    this.vm.setProp(this.vm.global, '__anhHostCall', hostBridge); hostBridge.dispose();
    const saveBridge = bridgeCall('__anhSaveDocument', (handle) => {
      if (!this.saveDocument) throw new Error('Script document save is unavailable in this host');
      return this.saveDocument(handle);
    });
    this.vm.setProp(this.vm.global, '__anhSaveDocument', saveBridge); saveBridge.dispose();
    this.evaluate(bootstrap, 'anh-bootstrap.js');
  }
  private settle(handle: QuickJSHandle): unknown {
    const vm = this.vm;
    try {
      for (;;) {
        if (Date.now() > this.deadline) throw new Error('Script execution timed out');
        const state = vm.getPromiseState(handle);
        if (state.type === 'rejected') {
          try {
            throw new Error(String(vm.dump(state.error)?.message ?? vm.dump(state.error)));
          } finally {
            state.error.dispose();
          }
        }
        if (state.type === 'fulfilled') {
          try {
            return vm.dump(state.value);
          } finally {
            if (!state.notAPromise) state.value.dispose();
          }
        }
        if (!vm.runtime.hasPendingJob())
          throw new Error('Script awaits an unsupported external operation');
        const jobs = vm.runtime.executePendingJobs(50);
        if (jobs.error) {
          try {
            throw new Error(String(vm.dump(jobs.error)?.message ?? vm.dump(jobs.error)));
          } finally {
            jobs.error.dispose();
          }
        }
      }
    } finally {
      handle.dispose();
    }
  }
  private evaluate(code: string, filename: string, module = false): unknown {
    return this.settle(
      this.vm.unwrapResult(
        this.vm.evalCode(code, filename, { type: module ? 'module' : 'global' }),
      ),
    );
  }
  private begin(request: Exclude<ScriptOperation, { type: 'init' }>) {
    if (this.disposed) throw new Error('Script sandbox disposed');
    if (this.executing) throw new Error('Script sandbox already executing');
    this.executing = true;
    try {
      this.deadline = Date.now() + this.timeout;
      this.outputBytes = 0;
      this.callRevision++;
      if (request.type !== 'invoke' && !this.loaded.has(request.path)) {
        const path = JSON.stringify(request.path);
        this.evaluate(
          `import * as mod from ${path}; globalThis.__anhModules.set(${path}, mod);`,
          `${request.path}#entry`,
          true,
        );
        this.loaded.add(request.path);
      }
      return this.vm.unwrapResult(
        this.vm.evalCode(`__anhCall(${JSON.stringify(request)})`, 'anh-invoke.js'),
      );
    } catch (error) {
      this.retireCall();
      throw error;
    }
  }
  private result(json: unknown): ScriptCallResult {
    if (typeof json !== 'string') throw new Error('Invalid script result');
    return JSON.parse(json) as ScriptCallResult;
  }
  execute(request: Exclude<ScriptOperation, { type: 'init' }>): ScriptCallResult {
    const handle = this.begin(request);
    try {
      return this.result(this.settle(handle));
    } finally {
      this.retireCall();
    }
  }
  private retireCall() {
    this.executing = false;
    this.callRevision++;
    for (const deferred of this.hostTasks.keys()) if (deferred.alive) deferred.dispose();
    this.hostTasks.clear();
  }
  async executeAsync(
    request: Exclude<ScriptOperation, { type: 'init' }>,
  ): Promise<ScriptCallResult> {
    const handle = this.begin(request),
      vm = this.vm;
    try {
      for (;;) {
        if (this.disposed) throw new Error('Script sandbox disposed');
        if (Date.now() > this.deadline) throw new Error('Script execution timed out');
        const state = vm.getPromiseState(handle);
        if (state.type === 'rejected') {
          try {
            throw new Error(String(vm.dump(state.error)?.message ?? vm.dump(state.error)));
          } finally {
            state.error.dispose();
          }
        }
        if (state.type === 'fulfilled') {
          try {
            return this.result(vm.dump(state.value));
          } finally {
            if (!state.notAPromise) state.value.dispose();
          }
        }
        if (vm.runtime.hasPendingJob()) {
          const jobs = vm.runtime.executePendingJobs(50);
          if (jobs.error) {
            try {
              throw new Error(String(vm.dump(jobs.error)?.message ?? vm.dump(jobs.error)));
            } finally {
              jobs.error.dispose();
            }
          }
        } else {
          if (!this.hostTasks.size)
            throw new Error('Script awaits an unsupported external operation');
          await Promise.race(this.hostTasks.values());
          this.deadline = Date.now() + this.timeout;
        }
      }
    } finally {
      if (handle.alive) handle.dispose();
      this.retireCall();
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.retireCall();
    const runtime = this.vm.runtime;
    this.vm.dispose();
    runtime.dispose();
  }
}
