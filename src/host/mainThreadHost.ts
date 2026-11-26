import { watch } from 'vue';
import { useWorkspaceStore } from 'src/stores/workspace';
import { getCodeColorTheme, onDidChangeCodeColorTheme } from 'src/services/codeColorTheme';
import {
  createInMemoryHostTransportPair,
  createWorkerHostTransport,
  HostRpcEndpoint,
  type HostCallOptions,
} from './rpc';
import { bindExtHostRuntime, type BoundExtHostRuntime } from './extHostRuntime';
import type {
  ExtHostMethod,
  ExtHostServiceMap,
  HostStateMirrorSnapshot,
  MainThreadServiceMap,
} from './protocol';
import { requestViaGitCompanion } from 'src/services/webGitCompanionBridge';

export interface MainThreadExtensionHostOptions {
  useWorker?: boolean;
  createWorker?: () => Worker;
  cloneInMemory?: boolean;
}

/**
 * Lite Editor's MainThread Extension Host Manager.
 * Owns ONE managed background Worker, mirrors Workbench state to it, and routes
 * backend service & extension RPC calls cleanly with crash recovery and fallback.
 */
export class MainThreadExtensionHost {
  private workerEndpoint: HostRpcEndpoint | undefined;
  private fallbackEndpoint: HostRpcEndpoint | undefined;
  private fallbackRuntime: BoundExtHostRuntime | undefined;
  private stopMirrorSync: (() => void) | undefined;
  private mirrorGeneration = 0;
  private workerUnavailable = false;
  private disposed = false;

  constructor(private readonly options: MainThreadExtensionHostOptions = {}) {}

  private canUseBrowserWorker(): boolean {
    if (this.options.useWorker === false || this.workerUnavailable) return false;
    return typeof Worker !== 'undefined';
  }

  private ensureWorkerEndpoint(): HostRpcEndpoint | undefined {
    if (this.disposed || !this.canUseBrowserWorker()) return undefined;
    if (this.workerEndpoint) return this.workerEndpoint;
    try {
      const worker =
        this.options.createWorker?.() ??
        new Worker(new URL('./extHost.worker.ts', import.meta.url), {
          type: 'module',
          name: 'Lite Editor Extension Host',
        });
      const endpoint = new HostRpcEndpoint(createWorkerHostTransport(worker));
      this.bindMainThreadServices(endpoint);
      endpoint.onTransportFailure = () => {
        if (this.workerEndpoint === endpoint) {
          this.workerEndpoint = undefined;
          endpoint.dispose();
        }
      };
      this.workerEndpoint = endpoint;
      this.pushMirror(endpoint);
      return endpoint;
    } catch {
      this.workerUnavailable = true;
      return undefined;
    }
  }

  private bindMainThreadServices(endpoint: HostRpcEndpoint): void {
    endpoint.register<
      MainThreadServiceMap['main.gitHttpRequest']['params'],
      MainThreadServiceMap['main.gitHttpRequest']['result']
    >('main.gitHttpRequest', (req) => requestViaGitCompanion(req));
    endpoint.register<
      MainThreadServiceMap['main.readSchema']['params'],
      MainThreadServiceMap['main.readSchema']['result']
    >('main.readSchema', async ({ uri }) => {
      const store = useWorkspaceStore();
      const root = store.state.rootEntry;
      if (!root) throw new Error(`Unable to resolve schema ${uri}: no active workspace`);
      const { readProjectText } = await import('src/services/projectCompatibility');
      const normalized = uri
        .replace(/^file:\/\//i, '')
        .replace(/^\/+/, '');
      const decoded = decodeURIComponent(normalized);
      const text = await readProjectText(root, decoded);
      if (text === null) throw new Error(`Unable to load schema from workspace: ${decoded}`);
      return text;
    });
  }

  private ensureFallbackEndpoint(): HostRpcEndpoint {
    if (this.fallbackEndpoint) return this.fallbackEndpoint;
    const [mainTransport, extTransport] = createInMemoryHostTransportPair({
      clone: this.options.cloneInMemory === true,
    });
    const extEndpoint = new HostRpcEndpoint(extTransport);
    this.fallbackRuntime = bindExtHostRuntime(extEndpoint);
    this.fallbackEndpoint = new HostRpcEndpoint(mainTransport);
    this.bindMainThreadServices(this.fallbackEndpoint);
    this.pushMirror(this.fallbackEndpoint);
    return this.fallbackEndpoint;
  }

  private captureMirrorSnapshot(): HostStateMirrorSnapshot {
    const store = useWorkspaceStore();
    const root = store.state.rootEntry;
    const activeGroup = store.state.editorGroups.groups[store.state.editorGroups.activeGroupId];
    const activeFile = activeGroup
      ? store.state.openFiles.find((file) => file.uid === activeGroup.activeFileUid)
      : store.state.currentFile;
    return {
      generation: ++this.mirrorGeneration,
      workspace: {
        workspaceId: store.state.workspaceId,
        name: root?.name ?? '',
        path: root?.path ?? '',
        hasWorkspace: !!root,
      },
      theme: { kind: getCodeColorTheme().kind },
      documents: store.state.openFiles
        .filter((file) => !file.webviewId)
        .map((file) => ({
          uri: file.path,
          languageId: file.name.endsWith('.md') ? 'markdown' : 'plaintext',
          version: 1,
          isDirty: file.content !== (file.savedContent ?? file.content),
        })),
      activeDocumentUri: activeFile && !activeFile.webviewId ? activeFile.path : null,
    };
  }

  private pushMirror(target?: HostRpcEndpoint): void {
    if (this.disposed) return;
    let snapshot: HostStateMirrorSnapshot;
    try {
      snapshot = this.captureMirrorSnapshot();
    } catch {
      return;
    }
    if (target) {
      target.notify('mirror.sync', snapshot);
      return;
    }
    this.workerEndpoint?.notify('mirror.sync', snapshot);
    this.fallbackEndpoint?.notify('mirror.sync', snapshot);
  }

  start(): void {
    if (this.disposed) return;
    if (!this.stopMirrorSync) {
      try {
        const store = useWorkspaceStore();
        const stopWatch = watch(
          () => [
            store.state.workspaceId,
            store.state.rootEntry,
            store.state.editorGroups.activeGroupId,
            store.state.openFiles.length,
          ],
          () => {
            this.pushMirror();
          },
          { flush: 'sync' },
        );
        const themeSub = onDidChangeCodeColorTheme(() => {
          this.pushMirror();
        });
        this.stopMirrorSync = () => {
          stopWatch();
          themeSub.dispose();
        };
      } catch {
        // Headless test contexts without Pinia can still invoke backend RPCs directly.
      }
    }
    this.ensureWorkerEndpoint();
  }

  /**
   * Call a framework-hosted background service inside the Extension Host Worker.
   * Non-cloneable test handles (e.g. Vitest in-memory mocks) automatically use the in-memory RPC channel.
   */
  call<M extends ExtHostMethod>(
    method: M,
    params: ExtHostServiceMap[M]['params'],
    options: HostCallOptions & { forceInMemory?: boolean } = {},
  ): Promise<ExtHostServiceMap[M]['result']> {
    if (this.disposed) return Promise.reject(new Error('MainThreadExtensionHost has been disposed'));
    const endpoint = options.forceInMemory
      ? this.ensureFallbackEndpoint()
      : (this.ensureWorkerEndpoint() ?? this.ensureFallbackEndpoint());
    return endpoint.call<ExtHostServiceMap[M]['params'], ExtHostServiceMap[M]['result']>(method, params, {
      ...options,
      generation: options.generation ?? this.mirrorGeneration,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopMirrorSync?.();
    this.stopMirrorSync = undefined;
    this.workerEndpoint?.dispose();
    this.workerEndpoint = undefined;
    this.fallbackRuntime?.dispose();
    this.fallbackRuntime = undefined;
    this.fallbackEndpoint?.dispose();
    this.fallbackEndpoint = undefined;
  }
}

let sharedHost: MainThreadExtensionHost | undefined;

export function getMainThreadExtensionHost(): MainThreadExtensionHost {
  sharedHost ??= new MainThreadExtensionHost();
  return sharedHost;
}

export function startMainThreadExtensionHost(): MainThreadExtensionHost {
  const host = getMainThreadExtensionHost();
  host.start();
  return host;
}

export function disposeMainThreadExtensionHost(): void {
  sharedHost?.dispose();
  sharedHost = undefined;
}

export function isStructuredCloneableDirectoryHandle(handle: unknown): handle is FileSystemDirectoryHandle {
  return typeof FileSystemDirectoryHandle !== 'undefined' && handle instanceof FileSystemDirectoryHandle;
}

export function isStructuredCloneableFileHandle(handle: unknown): boolean {
  return typeof FileSystemFileHandle !== 'undefined' && handle instanceof FileSystemFileHandle;
}

/**
 * Browser `requestPermission({ mode: 'readwrite' })` must run on MainThread before
 * posting a FileSystemDirectoryHandle to the Extension Host Worker for mutating Git ops.
 */
export async function ensureWebHandleWritePermission(handle: FileSystemDirectoryHandle): Promise<void> {
  const permissionable = handle as FileSystemDirectoryHandle & {
    queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
  };
  const current = (await permissionable.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
  if (current === 'granted') return;
  if ((await permissionable.requestPermission?.({ mode: 'readwrite' })) !== 'granted') {
    throw Object.assign(new Error('EACCES: workspace write permission was not granted'), { code: 'EACCES' });
  }
}

export function callExtHost<M extends ExtHostMethod>(
  method: M,
  params: ExtHostServiceMap[M]['params'],
  options?: HostCallOptions & { forceInMemory?: boolean },
): Promise<ExtHostServiceMap[M]['result']> {
  return getMainThreadExtensionHost().call(method, params, options);
}
