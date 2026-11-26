export type WorkspaceMutationToken = { readonly id: symbol };
let queue: Promise<unknown> = Promise.resolve();
let active: WorkspaceMutationToken | undefined;

/** A single gate for Git, database, comments, saves and moves in this app. */
export function withWorkspaceMutation<T>(task: (token: WorkspaceMutationToken) => Promise<T>, token?: WorkspaceMutationToken): Promise<T> {
  if (token && token === active) return task(token);
  const run = async () => {
    const current = { id: Symbol('workspace-write') };
    active = current;
    try { return await task(current); }
    finally { active = undefined; }
  };
  const locked = async (): Promise<T> => typeof navigator !== 'undefined' && navigator.locks
    ? await navigator.locks.request('anh-workspace-mutations', run)
    : await run();
  const result = queue.then(locked, locked);
  queue = result.then(() => undefined, () => undefined);
  return result;
}
