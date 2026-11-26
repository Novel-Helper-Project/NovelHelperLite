import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import Fs, { type FsEntry } from './filesystem';
import { resolveNativeWorkspacePath } from './nativeWorkspacePath';

interface NativeWatchPlugin {
  start(options: { path: string; id: string }): Promise<void>;
  stop(options: { id: string }): Promise<void>;
  addListener(name: 'change', listener: (event: { id: string; path?: string }) => void): Promise<PluginListenerHandle>;
}
const native = registerPlugin<NativeWatchPlugin>('NativeWorkspaceWatch');
let sequence = 0;
export interface WorkspaceWatchSignal { native: boolean; dispose(): void }

/** Signals only trigger reconciliation: no native callback is trusted as a disk snapshot. */
export async function openWorkspaceWatchSignal(root: FsEntry, hint: (path?: string) => void): Promise<WorkspaceWatchSignal> {
  if (Fs.getPlatform() === 'node') {
    const { watch } = await import('node:fs');
    const watcher = watch(root.path!, { recursive: true }, (_event, name) => hint(name?.toString().replace(/\\/g, '/')));
    watcher.on('error', () => hint());
    return { native: true, dispose: () => watcher.close() };
  }
  if (Fs.getPlatform() === 'capacitor' && Capacitor.getPlatform() === 'android') {
    const path = await resolveNativeWorkspacePath(root), id = `workspace-${++sequence}`;
    const listener = await native.addListener('change', event => { if (event.id === id) hint(event.path); });
    try { await native.start({ path, id }); }
    catch (error) { await listener.remove(); throw error; }
    let disposed = false;
    return { native: true, dispose() {
      if (disposed) return;
      disposed = true;
      void listener.remove().catch(() => undefined); void native.stop({ id }).catch(() => undefined);
    } };
  }
  return { native: false, dispose() {} };
}
