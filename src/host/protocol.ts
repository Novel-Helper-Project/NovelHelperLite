/**
 * Shared RPC & state-mirror protocol between Lite Editor MainThread (Workbench UI)
 * and the framework-managed Extension Host Worker.
 *
 * Aligns with VS Code Web's MainThread <-> ExtHost model so portable Code modules
 * and heavy backend services run off the UI thread under one managed host lifecycle.
 */
import type { RoleLibraryBuildInput, RoleLibraryBuildOutput } from 'src/services/roleLibraryCore';
import type { ObsidianScanResult } from 'src/services/obsidianScanCore';
import type { CompanionHttpRequest, CompanionHttpResponse } from 'src/services/webGitCompanionBridge';
import type { TextStats, TrackingSnapshot, TrackingSqlStatement } from '@anh/compat-core';
import type {
  PortableColor,
  PortableColorInformation,
  PortableColorPresentation,
  PortableCompletionList,
  PortableDiagnostic,
  PortableDocumentLanguageSettings,
  PortableDocumentSymbol,
  PortableFoldingRange,
  PortableHover,
  PortableJson5DocumentInput,
  PortableJson5FormatOptions,
  PortableJson5Settings,
  PortableJson5SortOptions,
  PortableJsonLanguageStatus,
  PortablePosition,
  PortableRange,
  PortableSelectionRange,
  PortableTextEdit,
} from 'better-json5/portable';
import type {
  WebFsTreeNode,
  WebFsWatchSnapshotArgs,
  WebFsWatchStamp,
} from 'src/services/webFsWorkerOps';
import type { CsvDelimiter, CsvDocument } from 'src/services/csvDocument';
import type {
  WebGitCheckoutArgs,
  WebGitCommitArgs,
  WebGitCommitFileDiffArgs,
  WebGitCommitFilesArgs,
  WebGitCommitFilesResult,
  WebGitCloneArgs,
  WebGitDiffArgs,
  WebGitDiffResult,
  WebGitDiscardArgs,
  WebGitFetchArgs,
  WebGitIdentityResult,
  WebGitPullArgs,
  WebGitPushArgs,
  WebGitStageArgs,
  WebGitStatusArgs,
  WebGitStatusResult,
  WebGitUnstageArgs,
  WebGitLocalIdentityArgs,
  WebGitInitialCommitArgs,
  WebGitInitArgs,
} from 'src/services/webGitOperations';

export interface HostWorkspaceMirror {
  workspaceId: string;
  name: string;
  path: string;
  hasWorkspace: boolean;
}

export interface HostThemeMirror {
  kind: number;
}

export interface HostDocumentMirror {
  uri: string;
  languageId: string;
  version: number;
  isDirty: boolean;
}

export interface HostStateMirrorSnapshot {
  generation: number;
  workspace: HostWorkspaceMirror;
  theme: HostThemeMirror;
  documents: HostDocumentMirror[];
  activeDocumentUri: string | null;
}

export interface SerializedHostError {
  name: string;
  message: string;
  code?: string;
  stack?: string;
}

export type HostRpcEnvelope =
  | {
      kind: 'request';
      id: number;
      method: string;
      payload: unknown;
      generation?: number;
    }
  | {
      kind: 'response';
      id: number;
      ok: true;
      result: unknown;
    }
  | {
      kind: 'response';
      id: number;
      ok: false;
      error: SerializedHostError;
    }
  | {
      kind: 'cancel';
      id: number;
    }
  | {
      kind: 'notification';
      method: string;
      payload: unknown;
    };

export interface HostTransport {
  postMessage(message: HostRpcEnvelope, transfer?: Transferable[]): void;
  onMessage(listener: (message: HostRpcEnvelope) => void): () => void;
  onError?(listener: (error: unknown) => void): () => void;
  dispose(): void;
}

/** Built-in framework backend service methods hosted inside the Extension Host Worker. */
export interface ExtHostServiceMap {
  'host.ping': { params: void; result: { ready: true; generation: number } };
  'obsidian.scan': { params: { content: string }; result: ObsidianScanResult };
  'roleLibrary.build': { params: RoleLibraryBuildInput; result: RoleLibraryBuildOutput };
  'sqlite.read': {
    params: { baseline: Uint8Array | null; wal?: Uint8Array | null; journal?: Uint8Array | null };
    result: { snapshot: TrackingSnapshot; recoveredFromWal: boolean };
  };
  'sqlite.commit': {
    params: { baseline: Uint8Array | null; statements: TrackingSqlStatement[] };
    result: { bytes: Uint8Array };
  };
  'sqlite.optimize': {
    params: { baseline: Uint8Array; expected: TrackingSnapshot };
    result: { bytes: Uint8Array };
  };
  'sqlite.checkpointWal': {
    params: { baseline: Uint8Array | null; wal?: Uint8Array | null; journal?: Uint8Array | null };
    result: { bytes: Uint8Array; snapshot: TrackingSnapshot };
  };
  'webGit.identity': { params: { handle: FileSystemDirectoryHandle }; result: WebGitIdentityResult };
  'webGit.init': { params: WebGitInitArgs; result: void };
  'webGit.configureLocalIdentity': { params: WebGitLocalIdentityArgs; result: void };
  'webGit.initialCommit': { params: WebGitInitialCommitArgs; result: void };
  'webGit.status': { params: WebGitStatusArgs; result: WebGitStatusResult };
  'webGit.changedPaths': { params: { handle: FileSystemDirectoryHandle }; result: string[] };
  'webGit.stage': { params: WebGitStageArgs; result: WebGitStatusResult };
  'webGit.unstage': { params: WebGitUnstageArgs; result: WebGitStatusResult };
  'webGit.discard': { params: WebGitDiscardArgs; result: WebGitStatusResult };
  'webGit.diff': { params: WebGitDiffArgs; result: WebGitDiffResult };
  'webGit.commitFiles': { params: WebGitCommitFilesArgs; result: WebGitCommitFilesResult };
  'webGit.commitFileDiff': { params: WebGitCommitFileDiffArgs; result: WebGitDiffResult };
  'webGit.checkout': { params: WebGitCheckoutArgs; result: WebGitStatusResult };
  'webGit.fetch': { params: WebGitFetchArgs; result: WebGitStatusResult };
  'webGit.commit': { params: WebGitCommitArgs; result: WebGitStatusResult };
  'webGit.pull': { params: WebGitPullArgs; result: WebGitStatusResult };
  'webGit.push': { params: WebGitPushArgs; result: WebGitStatusResult };
  'webGit.clone': { params: WebGitCloneArgs; result: WebGitStatusResult };
  'writingCount.analyze': { params: { text: string; roleFileName?: string }; result: TextStats };
  'writingCount.analyzeBytes': {
    params: { bytes: Uint8Array; roleFileName?: string };
    result: { stats: TextStats; hash: string };
  };
  'writingCount.analyzeHandle': {
    params: { handle: FileSystemFileHandle; roleFileName?: string };
    result: { stats: TextStats; hash: string; mtime: number; size: number };
  };
  'writingCount.hashHandle': {
    params: { handle: FileSystemFileHandle };
    result: { hash: string; mtimeMs: number; size: number };
  };
  'json5.configure': {
    params: PortableJson5Settings & { schemaDownloadEnable?: boolean };
    result: void;
  };
  'json5.resetSchema': { params: { uri: string }; result: boolean };
  'json5.validate': {
    params: PortableJson5DocumentInput & { settings?: PortableDocumentLanguageSettings };
    result: PortableDiagnostic[];
  };
  'json5.complete': {
    params: PortableJson5DocumentInput & { position: PortablePosition };
    result: PortableCompletionList | null;
  };
  'json5.hover': {
    params: PortableJson5DocumentInput & { position: PortablePosition };
    result: PortableHover | null;
  };
  'json5.format': {
    params: PortableJson5DocumentInput & {
      range?: PortableRange;
      options?: PortableJson5FormatOptions;
    };
    result: PortableTextEdit[];
  };
  'json5.sort': {
    params: PortableJson5DocumentInput & { options?: PortableJson5SortOptions };
    result: PortableTextEdit[];
  };
  'json5.symbols': {
    params: PortableJson5DocumentInput & { resultLimit?: number };
    result: PortableDocumentSymbol[];
  };
  'json5.folding': {
    params: PortableJson5DocumentInput & { rangeLimit?: number };
    result: PortableFoldingRange[];
  };
  'json5.colors': {
    params: PortableJson5DocumentInput & { resultLimit?: number };
    result: PortableColorInformation[];
  };
  'json5.colorPresentations': {
    params: PortableJson5DocumentInput & { color: PortableColor; range: PortableRange };
    result: PortableColorPresentation[];
  };
  'json5.selectionRanges': {
    params: PortableJson5DocumentInput & { positions: PortablePosition[] };
    result: PortableSelectionRange[];
  };
  'json5.languageStatus': {
    params: PortableJson5DocumentInput;
    result: PortableJsonLanguageStatus;
  };
  'webFs.readText': { params: { handle: FileSystemFileHandle }; result: string };
  'webFs.readBytes': { params: { handle: FileSystemFileHandle }; result: Uint8Array };
  'webFs.writeText': {
    params: { dirHandle: FileSystemDirectoryHandle; name: string; content: string };
    result: { handle: FileSystemFileHandle };
  };
  'webFs.writeFileHandle': {
    params: { handle: FileSystemFileHandle; content: string };
    result: void;
  };
  'webFs.writeBinary': {
    params: { dirHandle: FileSystemDirectoryHandle; name: string; content: Uint8Array };
    result: { handle: FileSystemFileHandle };
  };
  'webFs.copy': {
    params: {
      sourceHandle: FileSystemHandle;
      sourceKind: 'file' | 'directory';
      destDirHandle: FileSystemDirectoryHandle;
      targetName: string;
    };
    result: { handle: FileSystemHandle };
  };
  'webFs.buildTree': {
    params: { dirHandle: FileSystemDirectoryHandle; basePath: string };
    result: WebFsTreeNode[];
  };
  'webFs.watchSnapshot': {
    params: WebFsWatchSnapshotArgs;
    result: Array<[string, WebFsWatchStamp]>;
  };
  'csv.parse': {
    params: { content: string; delimiter?: CsvDelimiter; fileName?: string; hasHeader?: boolean };
    result: CsvDocument;
  };
  'csv.serialize': {
    params: Pick<CsvDocument, 'rows' | 'delimiter' | 'hasBom' | 'eol'>;
    result: string;
  };
}

export type ExtHostMethod = keyof ExtHostServiceMap;

/** MainThread-hosted services invoked from the Extension Host Worker over bidirectional RPC. */
export interface MainThreadServiceMap {
  'main.gitHttpRequest': { params: CompanionHttpRequest; result: CompanionHttpResponse };
  'main.readSchema': { params: { uri: string }; result: string };
}

export interface HostNotificationMap {
  'mirror.sync': HostStateMirrorSnapshot;
}

export function serializeHostError(error: unknown): SerializedHostError {
  if (error instanceof Error) {
    const rawCode = (error as Error & { code?: unknown }).code;
    const code = typeof rawCode === 'string' ? rawCode : undefined;
    return {
      name: error.name || 'Error',
      message: error.message || String(error),
      ...(code ? { code } : {}),
      ...(error.stack ? { stack: error.stack } : {}),
    };
  }
  return { name: 'Error', message: String(error) };
}

export function deserializeHostError(serialized: SerializedHostError): Error & { code?: string } {
  const err = new Error(serialized.message) as Error & { code?: string };
  err.name = serialized.name || 'Error';
  if (serialized.code) err.code = serialized.code;
  return err;
}
