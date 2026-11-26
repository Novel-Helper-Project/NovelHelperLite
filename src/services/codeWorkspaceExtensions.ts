import { watch } from 'vue';
import { useWorkspaceStore } from 'src/stores/workspace';
import {
  registerPortableExtension,
  deactivatePortableExtension,
  extensions,
  type PortableExtensionDescriptor,
} from './codeExtensions';

/** Serialize workspace-scoped activations; an old reload must never reopen a retired workspace. */
export function registerWorkspaceExtension(descriptor: PortableExtensionDescriptor) {
  const store = useWorkspaceStore();
  const registration = registerPortableExtension(descriptor);
  let lifecycle = Promise.resolve(), generation = 0, disposed = false;
  let disposal: Promise<void> | undefined;
  const reload = () => {
    if (disposed) return Promise.reject(new Error('Extension has been unregistered'));
    const captured = ++generation;
    const task = lifecycle.then(async () => {
      if (disposed || generation !== captured) return;
      await deactivatePortableExtension(descriptor.id);
      if (disposed || generation !== captured) return;
      const extension = extensions.getExtension(descriptor.id);
      if (!extension) throw new Error(`Extension has been unregistered: ${descriptor.id}`);
      await extension.activate();
    });
    // Keep later reloads usable after a failed activation; callers still receive the failure.
    lifecycle = task.catch(() => undefined);
    return task;
  };
  const stopWatching = watch(
    [() => store.state.rootEntry, () => store.state.workspaceId],
    () => {
      if (disposed) return;
      const requested = ++generation;
      // Coalesce same-tick rootEntry + workspaceId updates into one activation while keeping
      // the generation bump synchronous so any in-flight activation retires immediately.
      queueMicrotask(() => {
        if (disposed || generation !== requested) return;
        const task = lifecycle.then(async () => {
          if (disposed || generation !== requested) return;
          await deactivatePortableExtension(descriptor.id);
          if (disposed || generation !== requested) return;
          const extension = extensions.getExtension(descriptor.id);
          if (!extension) throw new Error(`Extension has been unregistered: ${descriptor.id}`);
          await extension.activate();
        });
        lifecycle = task.catch(() => undefined);
        void task.catch(error => {
          if (!disposed && generation === requested) {
            if (controller.onError) controller.onError(error);
            else console.error('Workspace extension reload failed', error);
          }
        });
      });
    },
    { flush: 'sync' },
  );
  const controller = {
    reload,
    hasStarted: () => generation > 0,
    onError: undefined as ((error: unknown) => void) | undefined,
    dispose() {
      if (disposal) return disposal;
      disposed = true;
      ++generation;
      stopWatching();
      // Hide declarative contributions immediately, and let the registry await
      // any activation before disposing its resources exactly once.
      registration.dispose();
      disposal = lifecycle.then(() => deactivatePortableExtension(descriptor.id));
      return disposal;
    },
  };
  return controller;
}
