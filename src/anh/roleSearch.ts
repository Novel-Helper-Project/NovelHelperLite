import {
  RoleSearchIndex,
  collectRoleHighlightCandidates,
  RoleSearchWorkerClient,
  RoleSearchWorkerError,
  type Role,
  type RoleSearchOptions,
  type RoleHighlightCandidate,
  type RoleSearchWorkerResponse,
} from '@anh/compat-core';

/** ANH search transport; Lite Editor does not own role matching or its worker. */
export class AnhRoleSearch {
  private client: RoleSearchWorkerClient | undefined;
  private index: RoleSearchIndex | undefined;
  private disposed = false;
  constructor(
    private roles: readonly Role[],
    private options: RoleSearchOptions,
  ) {
    if (typeof Worker === 'undefined') return;
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL('./roleSearch.worker.ts', import.meta.url), {
        type: 'module',
        name: 'ANH role search',
      });
      const target = worker;
      this.client = new RoleSearchWorkerClient({
        postMessage: (message) => target.postMessage(message),
        onMessage: (listener) => {
          const receive = (event: MessageEvent<RoleSearchWorkerResponse>) => listener(event.data);
          target.addEventListener('message', receive);
          return { dispose: () => target.removeEventListener('message', receive) };
        },
        onError: (listener) => {
          const receive = (event: Event) =>
            listener('message' in event ? event.message : 'Role worker message failed');
          target.addEventListener('error', receive);
          target.addEventListener('messageerror', receive);
          return {
            dispose() {
              target.removeEventListener('error', receive);
              target.removeEventListener('messageerror', receive);
            },
          };
        },
        dispose: () => target.terminate(),
      });
      this.client.build(roles, options);
    } catch {
      this.client?.dispose();
      this.client = undefined;
      worker?.terminate();
    }
  }
  /** Rebuilds the search index inside the existing Worker without terminating/respawning it. */
  update(roles: readonly Role[], options: RoleSearchOptions): void {
    if (this.disposed) return;
    this.roles = roles;
    this.options = options;
    this.index = undefined;
    if (this.client) {
      try {
        this.client.build(roles, options);
      } catch {
        this.client.dispose();
        this.client = undefined;
      }
    }
  }
  async search(text: string, signal?: AbortSignal): Promise<RoleHighlightCandidate[]> {
    if (this.disposed) throw new RoleSearchWorkerError('disposed', 'Role search disposed');
    if (signal?.aborted) throw new RoleSearchWorkerError('aborted', 'Role search canceled');
    const client = this.client;
    if (client) {
      try {
        const result = await client.search(text, true, signal);
        return (result.candidates ?? []).map(({ roleIndex, ...candidate }) => ({
          ...candidate,
          role: this.roles[roleIndex]!,
        }));
      } catch (error) {
        if (!(error instanceof RoleSearchWorkerError) || error.code !== 'unavailable') throw error;
        // Split editors can observe the same startup failure together. Each request owns
        // the captured client; only its current owner detaches it from this searcher.
        if (this.client === client) {
          client.dispose();
          this.client = undefined;
        }
      }
    }
    if (this.disposed) throw new RoleSearchWorkerError('disposed', 'Role search disposed');
    if (signal?.aborted) throw new RoleSearchWorkerError('aborted', 'Role search canceled');
    this.index ??= new RoleSearchIndex(this.roles, this.options);
    return collectRoleHighlightCandidates(text, this.roles, this.options, this.index);
  }
  dispose() {
    this.disposed = true;
    this.client?.dispose();
    this.client = undefined;
    this.index = undefined;
  }
}
