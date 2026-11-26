import type {
  ScriptOperation,
  ScriptOutput,
  ScriptWorkerInput,
  ScriptWorkerResponse,
  ScriptRequestOptions,
} from './scriptProtocol';
import type { ScriptFileSystemHandler } from '@anh/compat-core/script-filesystem';

export interface ScriptWorkerPort {
  onmessage: ((event: MessageEvent<ScriptWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: ScriptWorkerInput): void;
  terminate(): void;
}

/** One extension/workspace owns one worker; all requests are ordered and terminated on disposal. */
export class ScriptRuntime {
  private worker: ScriptWorkerPort;
  private serial = 0;
  private disposed = false;
  private queue = Promise.resolve<unknown>(undefined);
  private pending:
    | {
        id: number;
        resolve(value: unknown): void;
        reject(error: Error): void;
        timer: ReturnType<typeof setTimeout>;
        options?: ScriptRequestOptions;
      }
    | undefined;
  constructor(
    output: (event: ScriptOutput) => void,
    createWorker: () => ScriptWorkerPort = () =>
      new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' }),
    private timeout = 5000,
    private hostCall?: ScriptFileSystemHandler,
  ) {
    this.worker = createWorker();
    this.worker.onmessage = ({ data }) => {
      if (this.disposed) return;
      if (data.type === 'output') {
        output(data.output);
        return;
      }
      const pending = this.pending;
      if (data.type === 'hostCall' || data.type === 'saveDocument') {
        if (!pending || data.requestId !== pending.id) return;
        const assertCurrent = () => {
          if (this.disposed || this.pending !== pending)
            throw new Error('Script host request expired');
        };
        void Promise.resolve()
          .then(() => {
            assertCurrent();
            const context = { session: pending, assertCurrent };
            if (data.type === 'saveDocument') {
              const capability = pending.options?.documentSave;
              if (!capability || data.handle !== capability.handle)
                throw new Error('Script document save capability is unavailable or expired');
              return capability.save(context);
            }
            if (!this.hostCall) throw new Error('Script filesystem is unavailable in this host');
            return this.hostCall(data.call, context);
          })
          .then(
            (result) => {
              if (!this.disposed && this.pending === pending)
                this.worker.postMessage({ type: 'hostResult', id: data.id, result });
            },
            (reason: unknown) => {
              if (!this.disposed && this.pending === pending) {
                const error = {
                  message: reason instanceof Error ? reason.message : String(reason),
                  ...(reason instanceof Error && 'code' in reason && typeof reason.code === 'string'
                    ? { code: reason.code }
                    : {}),
                };
                this.worker.postMessage({ type: 'hostResult', id: data.id, error });
              }
            },
          )
          .catch((error) =>
            this.dispose(error instanceof Error ? error : new Error(String(error))),
          );
        return;
      }
      if (!pending || data.id !== pending.id) return;
      this.pending = undefined;
      clearTimeout(pending.timer);
      const fatal =
        data.result &&
        typeof data.result === 'object' &&
        'error' in data.result &&
        typeof data.result.error === 'string' &&
        /timed out|interrupted|out of memory/i.test(data.result.error)
          ? data.result.error
          : undefined;
      if (data.error || fatal) {
        const error = data.error || fatal!;
        pending.reject(new Error(error));
        if (/timed out|interrupted|out of memory/i.test(error)) this.dispose(new Error(error));
      } else pending.resolve(data.result);
    };
    this.worker.onerror = (event) =>
      this.dispose(new Error(event.message || 'Script worker failed'));
  }
  request<T = unknown>(operation: ScriptOperation, options?: ScriptRequestOptions): Promise<T> {
    const task = this.queue.then(
      () =>
        new Promise<unknown>((resolve, reject) => {
          if (this.disposed) {
            reject(new Error('Script runtime disposed'));
            return;
          }
          const id = ++this.serial;
          const timer = setTimeout(
            () =>
              this.dispose(
                new Error('Script worker timed out; reload script extensions to restart'),
              ),
            operation.type === 'init' ? 30000 : this.timeout,
          );
          this.pending = { id, resolve, reject, timer, ...(options ? { options } : {}) };
          try {
            this.worker.postMessage({ id, operation });
          } catch (error) {
            this.dispose(error instanceof Error ? error : new Error(String(error)));
          }
        }),
    );
    this.queue = task.catch(() => undefined);
    return task as Promise<T>;
  }
  dispose(error = new Error('Script runtime disposed')) {
    if (this.disposed) return;
    this.disposed = true;
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(error);
      this.pending = undefined;
    }
  }
}
