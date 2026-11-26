import {
  ScriptExtensionRegistry,
  createScriptExtensionApi,
  normalizePlainTextProcessorResult,
  normalizeTypstRendererResult,
  type PlainTextProcessorInput,
  type ScriptHookName,
  type TypstRendererInput,
} from '@anh/compat-core';
import { ScriptRuntime } from './scriptRuntime';
import { createScriptDocumentSaveSession } from '@anh/compat-core/script-document';
import type {
  ScriptCallResult,
  ScriptLoadResult,
  ScriptOperation,
  ScriptOutput,
  ScriptRegistration,
  ScriptSource,
  ScriptRequestOptions,
} from './scriptProtocol';
import type { ScriptFileSystemHandler } from '@anh/compat-core/script-filesystem';

export interface ScriptControllerPlatform {
  valid(): boolean;
  readSources(): Promise<ScriptSource[]>;
  context(): unknown;
  output(event: ScriptOutput): void;
  warning(message: string): void;
  defaultProcessor(): string;
  defaultRenderer(): string;
  rootDir?(): string;
  hostCall?: ScriptFileSystemHandler;
  saveDocument?: (document: PlainTextProcessorInput['doc'], assertCurrent: () => void) => PromiseLike<boolean>;
}
type Runtime = Pick<ScriptRuntime, 'request' | 'dispose'>;
export class ScriptSessionExpiredError extends Error {
  constructor() {
    super('Script workspace changed or extension was disposed');
  }
}
export class AnhScriptController {
  readonly registry: ScriptExtensionRegistry;
  private runtime: Runtime | undefined;
  private generation = 0;
  private disposed = false;
  private documentSerial = 0;
  private ready: Promise<void> = Promise.resolve();
  private sources: Map<string, string> | undefined;
  constructor(
    private platform: ScriptControllerPlatform,
    private createRuntime: (
      output: (event: ScriptOutput) => void,
      hostCall?: ScriptFileSystemHandler,
    ) => Runtime = (output, hostCall) => new ScriptRuntime(output, undefined, undefined, hostCall),
  ) {
    this.registry = new ScriptExtensionRegistry({
      buildContext: () => {
        this.assertCurrent();
        return Promise.resolve({ ctx: platform.context(), disconnect: () => Promise.resolve() });
      },
      output: () => ({ appendLine: (text) => this.log(text) }),
    });
  }
  private assertCurrent(generation = this.generation) {
    if (this.disposed || !this.platform.valid() || generation !== this.generation)
      throw new ScriptSessionExpiredError();
  }
  private log(text: string) {
    if (!this.disposed && this.platform.valid())
      this.platform.output({ operation: 'appendLine', text });
  }
  async whenReady() {
    await this.ready;
    this.assertCurrent();
  }
  private async request<T>(
    runtime: Runtime,
    generation: number,
    operation: ScriptOperation,
    options?: ScriptRequestOptions,
  ): Promise<T> {
    try {
      const result = await runtime.request<T>(operation, options);
      this.assertCurrent(generation);
      if (
        result &&
        typeof result === 'object' &&
        'error' in result &&
        typeof result.error === 'string' &&
        /timed out|interrupted|out of memory/i.test(result.error)
      )
        throw new Error(result.error);
      return result;
    } catch (error) {
      if (
        generation === this.generation &&
        /timed out|interrupted|out of memory|runtime disposed/i.test(String(error))
      ) {
        runtime.dispose();
        this.runtime = undefined;
        this.registry.clearScriptContributions();
        this.log('[script] 运行器已终止，请重新加载脚本扩展。');
      }
      throw error;
    }
  }
  reload(): Promise<void> {
    return this.startReload();
  }
  /** Read saved files without invalidating unchanged module state or contributions. */
  async refreshSources(): Promise<void> {
    const generation = this.generation;
    await this.ready;
    this.assertCurrent(generation);
    const sources = await this.platform.readSources();
    this.assertCurrent(generation);
    if (
      !this.sources ||
      this.sources.size !== sources.length ||
      sources.some((source) => this.sources!.get(source.path) !== source.code) ||
      (sources.length > 0 && !this.runtime)
    )
      await this.startReload(sources);
  }
  private startReload(sources?: ScriptSource[]): Promise<void> {
    const generation = ++this.generation;
    this.runtime?.dispose();
    this.runtime = undefined;
    this.registry.clearScriptContributions();
    this.sources = undefined;
    const task = this.load(generation, sources);
    // Loading errors are reported to the caller; built-in export must remain usable.
    this.ready = task.catch(() => undefined);
    return task;
  }
  private bind(registrations: ScriptRegistration[], runtime: Runtime, generation: number) {
    this.assertCurrent(generation);
    for (const registration of registrations) {
      const api = createScriptExtensionApi(this.registry, registration.scriptPath);
      const invoke = async (input: unknown, context: unknown, options?: ScriptRequestOptions) => {
        this.assertCurrent(generation);
        const result = await this.request<ScriptCallResult>(runtime, generation, {
          type: 'invoke',
          callback: registration.callback,
          input,
          context,
          ...(options?.documentSave ? { documentSaveHandle: options.documentSave.handle } : {}),
        }, options);
        return this.finishCall(result, runtime, generation);
      };
      const meta = registration.meta;
      if (registration.kind === 'hook') api.hooks.on(meta.name as ScriptHookName, invoke);
      else if (registration.kind === 'plaintext')
        api.processors.registerPlainText({ ...meta, id: meta.id! }, async (input, context) => {
          const doc = input.doc;
          const session = createScriptDocumentSaveSession(doc, () => this.assertCurrent(generation), this.platform.saveDocument);
          const handle = `${generation}:${++this.documentSerial}`;
          return (await invoke({ ...input, doc: session.data }, context, { documentSave: {
            handle, save: owner => session.save(() => owner.assertCurrent()),
          } })) as
            | string
            | { text: string };
        });
      else
        api.renderers.registerTypst(
          { ...meta, id: meta.id! },
          invoke as Parameters<typeof api.renderers.registerTypst>[1],
        );
    }
  }
  private finishCall(result: ScriptCallResult, runtime: Runtime, generation: number) {
    this.assertCurrent(generation);
    this.bind(result.registrations, runtime, generation);
    if (result.error !== undefined) throw new Error(result.error);
    return result.value;
  }
  private async load(generation: number, savedSources?: ScriptSource[]) {
    this.assertCurrent(generation);
    const sources = savedSources ?? (await this.platform.readSources());
    this.assertCurrent(generation);
    if (!sources.length) {
      this.sources = new Map();
      this.log('[script-extension] loaded 0 script extension(s)');
      return;
    }
    const runtime = this.createRuntime(
      (event) => {
        if (!this.disposed && this.platform.valid() && generation === this.generation)
          this.platform.output(event);
      },
      async (call, context) => {
        const assertCurrent = () => {
          context.assertCurrent();
          this.assertCurrent(generation);
        };
        assertCurrent();
        if (!this.platform.hostCall)
          throw new Error('Script filesystem is unavailable in this host');
        const result = await this.platform.hostCall(call, {
          session: context.session,
          assertCurrent,
        });
        assertCurrent();
        return result;
      },
    );
    this.runtime = runtime;
    try {
      await this.request(runtime, generation, { type: 'init', sources });
    } catch (error) {
      runtime.dispose();
      if (generation === this.generation) {
        this.runtime = undefined;
        this.registry.clearScriptContributions();
      }
      throw error;
    }
    this.assertCurrent(generation);
    this.sources = new Map(sources.map((source) => [source.path, source.code]));
    let count = 0;
    for (const source of sources) {
      this.assertCurrent(generation);
      try {
        const loaded = await this.request<ScriptLoadResult>(runtime, generation, {
          type: 'load',
          path: source.path,
          context: this.platform.context(),
        });
        this.assertCurrent(generation);
        this.bind(loaded.registrations, runtime, generation);
        if (loaded.activated) count++;
      } catch (error) {
        this.assertCurrent(generation);
        this.log(`[script-extension] load failed ${source.path}: ${String(error)}`);
        if (!this.runtime) throw error;
      }
    }
    this.log(`[script-extension] loaded ${count} script extension(s)`);
    await this.registry.emit('extensionActivated', {
      rootDir: this.platform.rootDir?.() ?? '',
      count,
    });
    this.assertCurrent(generation);
  }
  async run(path: string, args: unknown = {}) {
    const generation = this.generation;
    await this.ready;
    this.assertCurrent(generation);
    if (!this.runtime) throw new Error('没有已加载的脚本，请重新加载脚本扩展');
    const runtime = this.runtime;
    const result = await this.request<ScriptCallResult>(runtime, generation, {
      type: 'run',
      path,
      context: this.platform.context(),
      args,
    });
    return this.finishCall(result, runtime, generation);
  }
  async emit(name: ScriptHookName, payload: unknown) {
    const generation = this.generation;
    await this.ready;
    this.assertCurrent(generation);
    const result = await this.registry.emit(name, payload);
    this.assertCurrent(generation);
    return result;
  }
  async renderPlainTextWithProcessor(
    doc: PlainTextProcessorInput['doc'],
    fallbackText: string,
    processorId?: string,
  ) {
    const generation = this.generation;
    await this.ready;
    this.assertCurrent(generation);
    const id = processorId || this.platform.defaultProcessor();
    if (!id || id === 'internal') return fallbackText;
    const processor = this.registry.getPlainTextProcessor(id);
    if (!processor) {
      this.platform.warning(`未找到纯文本处理器：${id}，已使用内置导出。`);
      return fallbackText;
    }
    const result = await processor.handler(
      {
        raw: doc.getText(),
        fallbackText,
        languageId: doc.languageId,
        fileName: doc.fileName,
        uri: doc.uri.toString(),
        doc,
      },
      this.platform.context(),
    );
    this.assertCurrent(generation);
    return normalizePlainTextProcessorResult(result, fallbackText);
  }
  async renderTypst(input: TypstRendererInput, rendererId?: string) {
    const generation = this.generation;
    await this.ready;
    this.assertCurrent(generation);
    const id = rendererId || this.platform.defaultRenderer();
    if (!id || id === 'internal' || id === 'liquid') return undefined;
    const renderer = this.registry.getTypstRenderer(id);
    if (!renderer) {
      this.platform.warning(`未找到 Typst 渲染器：${id}，已使用内置 Liquid 模板渲染。`);
      return undefined;
    }
    const result = await renderer.handler(input, this.platform.context());
    this.assertCurrent(generation);
    return normalizeTypstRendererResult(result);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.runtime?.dispose();
    this.runtime = undefined;
    this.registry.clearScriptContributions();
  }
}
