/** Coordinates initial persisted-workspace restoration with initial extension activation. */
let pendingRestore: Promise<void> | undefined;

export function runInitialWorkspaceRestore<T>(task: () => Promise<T>): Promise<T> {
  let done: (() => void) | undefined;
  const barrier = new Promise<void>((resolve) => {
    done = resolve;
  });
  pendingRestore = barrier;
  return task().finally(() => {
    done?.();
    if (pendingRestore === barrier) {
      pendingRestore = undefined;
    }
  });
}

export async function waitForInitialWorkspaceRestore(): Promise<void> {
  if (!pendingRestore) return;
  await pendingRestore;
}
