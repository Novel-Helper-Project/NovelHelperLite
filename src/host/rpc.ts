import {
  deserializeHostError,
  serializeHostError,
  type HostRpcEnvelope,
  type HostTransport,
} from './protocol';

export interface HostCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  transfer?: Transferable[];
  generation?: number;
}

export interface HostRequestContext {
  signal: AbortSignal;
  generation: number | undefined;
  transfer(items: Transferable[]): void;
}

type RequestHandler = (payload: unknown, ctx: HostRequestContext) => unknown;
type NotificationHandler = (payload: unknown) => void;

interface PendingCall {
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  cleanup(): void;
}

/**
 * Bidirectional typed RPC endpoint shared identically by MainThread and ExtHost Worker.
 * Supports cancellation propagation, Transferable payloads, and clean failure teardown.
 */
export class HostRpcEndpoint {
  private sequence = 0;
  private disposed = false;
  private readonly pending = new Map<number, PendingCall>();
  private readonly handlers = new Map<string, RequestHandler>();
  private readonly notifications = new Map<string, Set<NotificationHandler>>();
  private readonly incomingControllers = new Map<number, AbortController>();
  private readonly detachMessage: () => void;
  private readonly detachError?: () => void;
  onTransportFailure?: (error: unknown) => void;

  constructor(private readonly transport: HostTransport) {
    this.detachMessage = transport.onMessage((envelope) => {
      this.handleEnvelope(envelope);
    });
    if (transport.onError) {
      this.detachError = transport.onError((error) => {
        this.failAllPending(error instanceof Error ? error : new Error(String(error)));
        this.onTransportFailure?.(error);
      });
    }
  }

  register<P, R>(method: string, handler: (payload: P, ctx: HostRequestContext) => R | Promise<R>): () => void {
    this.handlers.set(method, handler as RequestHandler);
    return () => {
      if (this.handlers.get(method) === handler) this.handlers.delete(method);
    };
  }

  onNotification<P>(method: string, listener: (payload: P) => void): () => void {
    const set = this.notifications.get(method) ?? new Set<NotificationHandler>();
    set.add(listener as NotificationHandler);
    this.notifications.set(method, set);
    return () => {
      set.delete(listener as NotificationHandler);
      if (!set.size) this.notifications.delete(method);
    };
  }

  notify<P>(method: string, payload: P, transfer?: Transferable[]): void {
    if (this.disposed) return;
    this.transport.postMessage({ kind: 'notification', method, payload }, transfer);
  }

  call<P, R>(method: string, payload: P, options: HostCallOptions = {}): Promise<R> {
    if (this.disposed) return Promise.reject(new Error('Extension Host RPC endpoint has been disposed'));
    if (options.signal?.aborted) {
      return Promise.reject(
        options.signal.reason instanceof Error ? options.signal.reason : new Error('操作已取消'),
      );
    }
    const id = ++this.sequence;
    return new Promise<R>((resolve, reject) => {
      const onAbort = () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        entry.cleanup();
        if (!this.disposed) {
          this.transport.postMessage({ kind: 'cancel', id });
        }
        reject(options.signal?.reason instanceof Error ? options.signal.reason : new Error('操作已取消'));
      };
      const timeout = options.timeoutMs
        ? setTimeout(() => {
            const entry = this.pending.get(id);
            if (!entry) return;
            this.pending.delete(id);
            entry.cleanup();
            if (!this.disposed) {
              this.transport.postMessage({ kind: 'cancel', id });
            }
            reject(new Error(`Extension Host 请求超时：${method}`));
          }, options.timeoutMs)
        : undefined;
      options.signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        cleanup: () => {
          if (timeout !== undefined) clearTimeout(timeout);
          options.signal?.removeEventListener('abort', onAbort);
        },
      });
      try {
        this.transport.postMessage(
          {
            kind: 'request',
            id,
            method,
            payload,
            ...(options.generation !== undefined ? { generation: options.generation } : {}),
          },
          options.transfer,
        );
      } catch (error) {
        const entry = this.pending.get(id);
        if (entry) {
          this.pending.delete(id);
          entry.cleanup();
        }
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private handleEnvelope(envelope: HostRpcEnvelope): void {
    if (this.disposed) return;
    if (envelope.kind === 'notification') {
      const listeners = this.notifications.get(envelope.method);
      if (listeners) {
        for (const listener of [...listeners]) {
          try {
            listener(envelope.payload);
          } catch (error) {
            console.error(`Extension Host notification handler failed: ${envelope.method}`, error);
          }
        }
      }
      return;
    }
    if (envelope.kind === 'cancel') {
      const controller = this.incomingControllers.get(envelope.id);
      controller?.abort(new Error('操作已取消'));
      return;
    }
    if (envelope.kind === 'response') {
      const entry = this.pending.get(envelope.id);
      if (!entry) return;
      this.pending.delete(envelope.id);
      entry.cleanup();
      if (envelope.ok) entry.resolve(envelope.result);
      else entry.reject(deserializeHostError(envelope.error));
      return;
    }
    if (envelope.kind === 'request') {
      const handler = this.handlers.get(envelope.method);
      if (!handler) {
        this.transport.postMessage({
          kind: 'response',
          id: envelope.id,
          ok: false,
          error: { name: 'Error', message: `Unknown Extension Host method: ${envelope.method}` },
        });
        return;
      }
      const controller = new AbortController();
      this.incomingControllers.set(envelope.id, controller);
      const transfers: Transferable[] = [];
      const ctx: HostRequestContext = {
        signal: controller.signal,
        generation: envelope.generation,
        transfer: (items) => {
          transfers.push(...items);
        },
      };
      let execution: Promise<unknown>;
      try {
        execution = Promise.resolve(handler(envelope.payload, ctx));
      } catch (error) {
        execution = Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
      execution.then(
        (result) => {
          this.incomingControllers.delete(envelope.id);
          if (this.disposed) return;
          this.transport.postMessage(
            { kind: 'response', id: envelope.id, ok: true, result },
            transfers.length ? transfers : undefined,
          );
        },
        (error) => {
          this.incomingControllers.delete(envelope.id);
          if (this.disposed) return;
          this.transport.postMessage({
            kind: 'response',
            id: envelope.id,
            ok: false,
            error: serializeHostError(error),
          });
        },
      );
    }
  }

  private failAllPending(error: Error): void {
    for (const entry of this.pending.values()) {
      entry.cleanup();
      entry.reject(error);
    }
    this.pending.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachMessage();
    this.detachError?.();
    for (const controller of this.incomingControllers.values()) {
      controller.abort(new Error('Extension Host 已关闭'));
    }
    this.incomingControllers.clear();
    this.failAllPending(new Error('Extension Host 已关闭'));
    this.handlers.clear();
    this.notifications.clear();
    this.transport.dispose();
  }
}

/** Browser Worker transport (MainThread side). */
export function createWorkerHostTransport(worker: Worker): HostTransport {
  return {
    postMessage(message, transfer) {
      if (transfer?.length) worker.postMessage(message, transfer);
      else worker.postMessage(message);
    },
    onMessage(listener) {
      const handler = (event: MessageEvent<HostRpcEnvelope>) => listener(event.data);
      worker.addEventListener('message', handler);
      return () => worker.removeEventListener('message', handler);
    },
    onError(listener) {
      const handler = (event: Event) =>
        listener('message' in event ? new Error(String((event as ErrorEvent).message)) : new Error('Extension Host Worker 错误'));
      worker.addEventListener('error', handler);
      worker.addEventListener('messageerror', handler);
      return () => {
        worker.removeEventListener('error', handler);
        worker.removeEventListener('messageerror', handler);
      };
    },
    dispose() {
      worker.terminate();
    },
  };
}

/** Browser Worker self transport (ExtHost Worker side). */
export function createWorkerSelfTransport(): HostTransport {
  const scope = globalThis as unknown as {
    postMessage(message: HostRpcEnvelope, transfer?: Transferable[]): void;
    addEventListener(type: string, listener: (event: MessageEvent<HostRpcEnvelope>) => void): void;
    removeEventListener(type: string, listener: (event: MessageEvent<HostRpcEnvelope>) => void): void;
  };
  return {
    postMessage(message, transfer) {
      if (transfer?.length) scope.postMessage(message, transfer);
      else scope.postMessage(message);
    },
    onMessage(listener) {
      const handler = (event: MessageEvent<HostRpcEnvelope>) => listener(event.data);
      scope.addEventListener('message', handler);
      return () => scope.removeEventListener('message', handler);
    },
    dispose() {
      // Worker lifetime is owned by the MainThread host.
    },
  };
}

/**
 * Paired in-memory transport for Vitest & Node fallback.
 * Optionally enforces structuredClone so RPC tests verify real message-boundary serializability.
 */
export function createInMemoryHostTransportPair(options: { clone?: boolean } = {}): [HostTransport, HostTransport] {
  const listenersA = new Set<(message: HostRpcEnvelope) => void>();
  const listenersB = new Set<(message: HostRpcEnvelope) => void>();
  let closed = false;
  const deliver = (targets: Set<(message: HostRpcEnvelope) => void>, message: HostRpcEnvelope) => {
    if (closed) return;
    const payload = options.clone ? structuredClone(message) : message;
    queueMicrotask(() => {
      if (closed) return;
      for (const listener of [...targets]) listener(payload);
    });
  };
  const make = (
    own: Set<(message: HostRpcEnvelope) => void>,
    peer: Set<(message: HostRpcEnvelope) => void>,
  ): HostTransport => ({
    postMessage(message) {
      deliver(peer, message);
    },
    onMessage(listener) {
      own.add(listener);
      return () => own.delete(listener);
    },
    dispose() {
      closed = true;
      own.clear();
      peer.clear();
    },
  });
  return [make(listenersA, listenersB), make(listenersB, listenersA)];
}
