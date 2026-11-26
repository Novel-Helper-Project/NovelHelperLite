import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { watch } from 'vue';
import { EventEmitter } from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';
import { useWorkspaceStore } from 'src/stores/workspace';
import { WorkspaceWatchScanner } from './workspaceWatchScanner';
import { openWorkspaceWatchSignal, type WorkspaceWatchSignal } from './workspaceWatchSignals';

// Share one recursive OS subscription per actual workspace handle. Individual glob scanners
// remain independent so a failed or oversized scope cannot corrupt another baseline.
const signals = new Map<FsEntry, { listeners: Set<(path?: string) => void>; pending: Promise<WorkspaceWatchSignal> }>();
function acquireSignal(root: FsEntry, hint: (path?: string) => void) {
  let entry = signals.get(root);
  if (!entry) {
    const listeners = new Set<(path?: string) => void>();
    const pending = openWorkspaceWatchSignal(root, path => listeners.forEach(listener => listener(path)))
      .catch((): WorkspaceWatchSignal => ({ native: false, dispose() {} }));
    entry = { listeners, pending }; signals.set(root, entry);
  }
  const owned = entry;
  owned.listeners.add(hint);
  return { ready: owned.pending, dispose: () => {
    owned.listeners.delete(hint);
    if (!owned.listeners.size && signals.get(root) === owned) {
      signals.delete(root);
      void owned.pending.then(signal => signal.dispose());
    }
  } };
}

export function createWorkspaceFileWatcher(root: FsEntry | null, base: string[], pattern: string,
  ignoreCreate: boolean, ignoreChange: boolean, ignoreDelete: boolean): vscode.FileSystemWatcher {
  const store = useWorkspaceStore(), workspaceId = store.state.workspaceId;
  const created = new EventEmitter<vscode.Uri>(), changed = new EventEmitter<vscode.Uri>(), deleted = new EventEmitter<vscode.Uri>();
  let disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
  const current = () => !disposed && store.state.rootEntry === root && store.state.workspaceId === workspaceId;
  let lastError = '';
  const scanner = root ? new WorkspaceWatchScanner({ root, base, pattern, fs: Fs, current,
    emit(events) {
      const uri = monaco.Uri.file(root.path || root.name);
      for (const event of events) {
        if (!current()) return;
        const resource = monaco.Uri.joinPath(uri, ...base, event.path);
        if (event.type === 'created' && !ignoreCreate) created.fire(resource);
        else if (event.type === 'changed' && !ignoreChange) changed.fire(resource);
        else if (event.type === 'deleted' && !ignoreDelete) deleted.fire(resource);
      }
    },
    error(error) { const message = String(error); if (message !== lastError) { lastError = message; console.warn('[Lite Editor file watcher]', message); } },
  }) : undefined;
  const scan = () => { if (current()) void scanner?.scan(); };
  const schedule = (path?: string) => {
    if (!current()) return;
    scanner?.hint(path);
    if (timer) clearTimeout(timer);
    timer = setTimeout(scan, 80);
  };
  const signal = root ? acquireSignal(root, schedule) : undefined;
  // Reconcile even with a native subscription: event queues can overflow or suspend.
  let interval = setInterval(scan, 4000);
  if (signal) void signal.ready.then(transport => {
    if (!current()) return;
    clearInterval(interval);
    interval = setInterval(scan, transport.native ? 10_000 : 4000);
  });
  const localChanged = () => schedule();
  if (typeof window !== 'undefined') window.addEventListener('workspace-files-changed', localChanged);
  const watcher: vscode.FileSystemWatcher = { ignoreCreateEvents: ignoreCreate, ignoreChangeEvents: ignoreChange, ignoreDeleteEvents: ignoreDelete,
    onDidCreate: created.event, onDidChange: changed.event, onDidDelete: deleted.event,
    dispose() {
      if (disposed) return;
      disposed = true; clearInterval(interval); if (timer) clearTimeout(timer);
      scanner?.dispose(); signal?.dispose(); stop();
      if (typeof window !== 'undefined') window.removeEventListener('workspace-files-changed', localChanged);
      created.dispose(); changed.dispose(); deleted.dispose();
    },
  };
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => watcher.dispose(), { flush: 'sync' });
  scan();
  return watcher;
}
