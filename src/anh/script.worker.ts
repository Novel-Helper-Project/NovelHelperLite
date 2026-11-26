import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { ScriptSandbox } from './scriptSandbox';
import type { ScriptWorkerInput, ScriptWorkerResponse } from './scriptProtocol';
import type { ScriptDocumentSaveResult } from '@anh/compat-core/script-document';

const reply = (message: ScriptWorkerResponse) => self.postMessage(message);
let sandbox: ScriptSandbox | undefined;
let queue = Promise.resolve();
let serial = 0;
let activeRequest = 0;
const hostRequests = new Map<
  number,
  { resolve(value: unknown): void; reject(error: Error): void }
>();
self.onmessage = (event: MessageEvent<ScriptWorkerInput>) => {
  if ('type' in event.data) {
    const response = event.data,
      pending = hostRequests.get(response.id);
    if (!pending) return;
    hostRequests.delete(response.id);
    if (response.error)
      pending.reject(
        Object.assign(new Error(response.error.message), { code: response.error.code }),
      );
    else pending.resolve(response.result);
    return;
  }
  const { id, operation } = event.data;
  queue = queue.then(async () => {
    activeRequest = id;
    try {
      let result: unknown;
      if (operation.type === 'init') {
        sandbox?.dispose();
        sandbox = undefined;
        const module = await newQuickJSWASMModuleFromVariant(
          newVariant(RELEASE_SYNC, { wasmLocation: wasmUrl }),
        );
        sandbox = new ScriptSandbox(
          module,
          operation.sources,
          (output) => reply({ type: 'output', output }),
          undefined,
          (call) =>
            new Promise((resolve, reject) => {
              const callId = ++serial;
              hostRequests.set(callId, { resolve, reject });
              reply({ type: 'hostCall', id: callId, requestId: activeRequest, call });
            }),
          (handle) => new Promise<ScriptDocumentSaveResult>((resolve, reject) => {
            const callId = ++serial;
            hostRequests.set(callId, { resolve: value => resolve(value as ScriptDocumentSaveResult), reject });
            reply({ type: 'saveDocument', id: callId, requestId: activeRequest, handle });
          }),
        );
      } else {
        if (!sandbox) throw new Error('Script runtime is unavailable');
        result = await sandbox.executeAsync(operation);
      }
      reply({ type: 'result', id, result });
    } catch (error) {
      reply({ type: 'result', id, error: error instanceof Error ? error.message : String(error) });
    } finally {
      activeRequest = 0;
      for (const pending of hostRequests.values())
        pending.reject(new Error('Script host request expired'));
      hostRequests.clear();
    }
  });
};
