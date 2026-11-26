import { vi } from 'vitest';
import { createRoleSearchWorkerHandler, type RoleSearchWorkerRequest, type RoleSearchWorkerResponse } from '@anh/compat-core';

/** Browser transport fixture; the native suite separately runs the real worker thread. */
export class RoleWorkerBridge extends EventTarget {
  static instances: RoleWorkerBridge[] = [];
  static hold = false;
  readonly requests: RoleSearchWorkerRequest[] = [];
  readonly responses: RoleSearchWorkerResponse[] = [];
  readonly terminate = vi.fn();
  private readonly handle = createRoleSearchWorkerHandler(response => {
    if (RoleWorkerBridge.hold) this.responses.push(response);
    else queueMicrotask(() => this.deliver(response));
  });
  constructor(readonly url: URL, readonly options: WorkerOptions) { super(); RoleWorkerBridge.instances.push(this); }
  postMessage(message: RoleSearchWorkerRequest) { this.requests.push(structuredClone(message)); this.handle(structuredClone(message)); }
  deliver(response: RoleSearchWorkerResponse) { this.dispatchEvent(new MessageEvent('message', { data: structuredClone(response) })); }
  release() { for (const response of this.responses.splice(0)) this.deliver(response); }
}
