import { shallowRef, watch } from 'vue';
import { Disposable } from '@anh/compat-core';
import { codeTreeRevision, codeTreeViews } from './codeTreeViews';
import { codeWebviewViewRevision, codeWebviewViews } from './codeWebviewViews';
import { resolveCodeViewContainers, resolveCodeViewDefinition } from './codeMenus';

export const requestedCodeViewContainer = shallowRef<{ id: string; sequence: number }>();
let requestSequence = 0;
export function requestCodeViewContainer(id: string) {
  if (!registeredCodeSidebarViews().containers.some(container => container.id === id))
    throw new Error(`视图容器当前没有可用的视图：${id}`);
  requestedCodeViewContainer.value = { id, sequence: ++requestSequence };
}

/** Bind standard generated container commands to the one editor command registry. */
export function bindCodeViewContainerCommands(host: {
  registerCommand(id: string, action: () => unknown): { dispose(): unknown };
}, report: (error: unknown) => void = error => console.error('View container command registration failed', error)) {
  const owned = new Map<string, { dispose(): unknown }>();
  const ids = () => JSON.stringify(resolveCodeViewContainers().filter(container => container.location === 'activitybar').map(container => container.id));
  let syncing = false;
  const sync = () => {
    if (syncing) return;
    syncing = true;
    const source = ids();
    try {
      const desired = new Set<string>(JSON.parse(source) as string[]);
      for (const [id, registration] of owned) if (!desired.has(id)) { owned.delete(id); registration.dispose(); }
      const added: string[] = [];
      try {
        for (const id of desired) if (!owned.has(id)) {
          owned.set(id, host.registerCommand(`workbench.view.extension.${id}`, () => requestCodeViewContainer(id)));
          added.push(id);
        }
      } catch (error) {
        for (const id of added.reverse()) { owned.get(id)?.dispose(); owned.delete(id); }
        report(error);
      }
    } finally {
      syncing = false;
      // Command registration itself emits revisions. Only new container IDs need another pass.
      if (source !== ids()) sync();
    }
  };
  const stop = watch(ids, sync, { flush: 'sync' });
  sync();
  return new Disposable(() => { stop(); for (const item of owned.values()) item.dispose(); owned.clear(); });
}

/** Only expose containers with an installed provider; a manifest alone is not a working feature. */
export function registeredCodeSidebarViews(options: { dark?: boolean } = {}) {
  void codeTreeRevision.value; void codeWebviewViewRevision.value;
  const containers = resolveCodeViewContainers(options);
  const views = [...codeTreeViews.value, ...codeWebviewViews.value].map(view => {
    const definition = resolveCodeViewDefinition(view.id);
    const container = containers.find(item => item.id === definition?.containerId);
    return { id: view.id, containerId: definition?.containerId,
      visible: definition?.visible !== false && container?.visible !== false };
  }).filter(view => view.visible);
  return {
    views,
    containers: containers.filter(container => container.location === 'activitybar' && container.visible
      && views.some(view => view.containerId === container.id)),
  };
}

export function codeSidebarViewTarget(id: string) {
  const { views, containers } = registeredCodeSidebarViews();
  const view = views.find(view => view.id === id);
  if (!view) return undefined;
  return view.containerId === 'explorer' ? 'explorer'
    : containers.some(container => container.id === view.containerId) ? view.containerId : 'codeViews';
}
