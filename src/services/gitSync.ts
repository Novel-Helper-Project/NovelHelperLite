import { toRaw } from 'vue';
import type { FsEntry } from 'src/services/filesystem';
import Fs from 'src/services/filesystem';
import { storage } from 'src/services/storage';
import {
  isNativeAndroidGit,
  nativeGitCheckout,
  nativeGitClone,
  nativeGitCommit,
  nativeGitCommitFileDiff,
  nativeGitCommitFiles,
  nativeGitDiff,
  nativeGitDiscard,
  nativeGitFetch,
  nativeGitInit,
  nativeGitPull,
  nativeGitPush,
  nativeGitStage,
  nativeGitStatus,
  nativeGitUnstage,
  resolveNativeWorkspacePath,
} from './nativeGit';
import { resolveProjectEntry } from './projectCompatibility';
import { withWorkspaceMutation } from './workspaceMutation';
import { checkpointTrackingDatabase } from './trackingDatabase';
import { readGitWorkspaceIdentity } from './gitWorkspaceSetup';
import {
  countWebGitAheadBehind,
  type GitCommitSummary,
  type GitFileChange,
  type GitRemoteInfo,
  type WebGitCommitFilesResult,
  type WebGitDiffResult,
  type WebGitRemoteConfig,
} from './webGitOperations';
import { probeGitCompanionExtension } from './webGitCompanionBridge';
import {
  callExtHost,
  ensureWebHandleWritePermission,
  isStructuredCloneableDirectoryHandle,
} from 'src/host/mainThreadHost';

export type { GitCommitSummary, GitFileChange, GitRemoteInfo, WebGitCommitFilesResult, WebGitDiffResult };

export type GitSyncConfig = {
  remoteUrl: string;
  branch?: string;
  token?: string;
  corsProxy?: string;
};

export type GitSyncStatus = {
  configured: boolean;
  branch?: string;
  ahead: number;
  behind: number;
  changed: number;
  lastSync?: number;
  message?: string;
  error?: string;
  clean?: boolean;
  files?: string[];
  staged?: GitFileChange[];
  unstaged?: GitFileChange[];
  conflicts?: string[];
  branches?: string[];
  remotes?: GitRemoteInfo[];
  recentCommits?: GitCommitSummary[];
  hasHead?: boolean;
  repository?: boolean;
  diverged?: boolean;
  configShadowed?: boolean;
};

let workspaceRoot: FsEntry | null = null;
let workspaceKey = '';

export function setGitWorkspaceRoot(root: FsEntry | null, key?: string): void {
  workspaceRoot = root ? toRaw(root) : null;
  workspaceKey = key || workspaceRoot?.path || '';
}

export function getGitWorkspaceRoot(): FsEntry | null {
  return workspaceRoot;
}

function plainConfig(config: GitSyncConfig): GitSyncConfig {
  const raw = toRaw(config);
  return {
    remoteUrl: raw.remoteUrl || '',
    ...(raw.branch !== undefined ? { branch: raw.branch } : {}),
    ...(raw.token !== undefined ? { token: raw.token } : {}),
    ...(raw.corsProxy !== undefined ? { corsProxy: raw.corsProxy } : {}),
  };
}

async function remoteConfigWithTransport(config: GitSyncConfig): Promise<WebGitRemoteConfig> {
  const base = plainConfig(config);
  const companion = await probeGitCompanionExtension(180);
  return {
    ...base,
    ...(companion.available ? { useCompanion: true } : {}),
  };
}

/** Fast non-blocking probe checking whether the workspace root already contains a `.git` entry. */
export async function probeWorkspaceHasDotGit(root: FsEntry | null): Promise<boolean> {
  if (!root) return false;
  const raw = toRaw(root);
  const handle = toRaw(raw.webHandle) as FileSystemDirectoryHandle | undefined;
  if (handle?.kind === 'directory') {
    const direct = await handle
      .getDirectoryHandle('.git')
      .then(() => true)
      .catch(() =>
        handle
          .getFileHandle('.git')
          .then(() => true)
          .catch(() => false),
      );
    if (direct) return true;
  }
  return Boolean(await resolveProjectEntry(raw, '.git').catch(() => null));
}

function configKey(key = workspaceKey): string {
  return `git-sync-config:${encodeURIComponent(key || 'default')}`;
}

function withLock<T>(task: (root: FsEntry, key: string) => Promise<T>, checkpoint = true): Promise<T> {
  const root = requireWorkspace();
  const key = workspaceKey;
  return withWorkspaceMutation(async () => {
    if (checkpoint) await checkpointTrackingDatabase(root);
    return task(root, key);
  });
}

export async function loadGitSyncConfig(): Promise<GitSyncConfig> {
  return (await storage.get<GitSyncConfig>(configKey())) || { remoteUrl: '' };
}

export async function saveGitSyncConfig(config: GitSyncConfig, key = workspaceKey): Promise<void> {
  // Tokens remain in the active panel only. Browser storage and Android Preferences are not secret stores.
  await storage.set(configKey(key), { ...config, token: '' });
}

function requireWorkspace(): FsEntry {
  if (!workspaceRoot) throw new Error('请先打开一个工作区');
  return workspaceRoot;
}

function requireWebHandle(root = requireWorkspace()): FileSystemDirectoryHandle {
  if (isNativeAndroidGit()) throw new Error('Android Git 应使用 JGit');
  const handle = toRaw(toRaw(root).webHandle) as FileSystemDirectoryHandle | undefined;
  if (!handle || handle.kind !== 'directory') throw new Error('Web Git 需要浏览器工作区目录句柄');
  return handle;
}

async function nativeOptions(config: GitSyncConfig, root = requireWorkspace()) {
  return { ...config, path: await resolveNativeWorkspacePath(root) };
}

export function countAheadBehind(localOids: readonly string[], remoteOids: readonly string[]): {
  ahead: number;
  behind: number;
  diverged: boolean;
} {
  return countWebGitAheadBehind(localOids, remoteOids);
}

export async function initGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    const branch = config.branch?.trim() || 'main';
    if (isNativeAndroidGit()) {
      const result = await nativeGitInit({ ...(await nativeOptions(config, root)), branch });
      await saveGitSyncConfig({ ...config, branch }, key);
      return { ...result, repository: true, message: '仓库初始化完成' };
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const opts = { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) };
    const safeConfig = plainConfig({ ...config, branch });
    await callExtHost('webGit.init', { handle, defaultBranch: branch }, opts);
    const status = await callExtHost('webGit.status', { handle, config: safeConfig }, opts);
    await saveGitSyncConfig({ ...config, branch }, key);
    return { ...status, message: '仓库初始化完成' };
  }, false);
}

export async function stageGitFiles(config: GitSyncConfig, paths?: string[]): Promise<GitSyncStatus> {
  return withLock(async (root) => {
    if (isNativeAndroidGit()) {
      return nativeGitStage(await resolveNativeWorkspacePath(root), paths);
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    return callExtHost(
      'webGit.stage',
      { handle, config: plainConfig(config), ...(paths ? { paths } : {}) },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
  });
}

export async function unstageGitFiles(config: GitSyncConfig, paths?: string[]): Promise<GitSyncStatus> {
  return withLock(async (root) => {
    if (isNativeAndroidGit()) {
      return nativeGitUnstage(await resolveNativeWorkspacePath(root), paths);
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    return callExtHost(
      'webGit.unstage',
      { handle, config: plainConfig(config), ...(paths ? { paths } : {}) },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
  });
}

export async function discardGitFiles(config: GitSyncConfig, paths: string[]): Promise<GitSyncStatus> {
  return withLock(async (root) => {
    if (isNativeAndroidGit()) {
      return nativeGitDiscard(await resolveNativeWorkspacePath(root), paths);
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    return callExtHost(
      'webGit.discard',
      { handle, config: plainConfig(config), paths },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
  });
}

export async function readGitFileDiff(path: string, staged: boolean): Promise<WebGitDiffResult> {
  const root = requireWorkspace();
  if (isNativeAndroidGit()) {
    return nativeGitDiff(await resolveNativeWorkspacePath(root), path, staged);
  }
  const handle = requireWebHandle(root);
  return callExtHost(
    'webGit.diff',
    { handle, path, staged },
    { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
  );
}

export async function readGitCommitFiles(oid: string): Promise<WebGitCommitFilesResult> {
  const root = requireWorkspace();
  if (isNativeAndroidGit()) {
    return nativeGitCommitFiles(await resolveNativeWorkspacePath(root), oid);
  }
  const handle = requireWebHandle(root);
  return callExtHost(
    'webGit.commitFiles',
    { handle, oid },
    { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
  );
}

export async function readGitCommitFileDiff(
  oid: string,
  path: string,
  parentOid?: string | null,
): Promise<WebGitDiffResult> {
  const root = requireWorkspace();
  if (isNativeAndroidGit()) {
    return nativeGitCommitFileDiff(await resolveNativeWorkspacePath(root), oid, path, parentOid);
  }
  const handle = requireWebHandle(root);
  return callExtHost(
    'webGit.commitFileDiff',
    { handle, oid, path, ...(parentOid !== undefined ? { parentOid } : {}) },
    { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
  );
}

export async function checkoutGitBranch(
  config: GitSyncConfig,
  branch: string,
  create = false,
): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    if (isNativeAndroidGit()) {
      const result = await nativeGitCheckout(await resolveNativeWorkspacePath(root), branch, create);
      await saveGitSyncConfig({ ...config, branch: result.branch || branch }, key);
      return result;
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const result = await callExtHost(
      'webGit.checkout',
      { handle, config: plainConfig(config), branch, create },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
    await saveGitSyncConfig({ ...config, branch: result.branch || branch }, key);
    return result;
  });
}

export async function fetchGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    if (isNativeAndroidGit()) {
      const result = await nativeGitFetch(await nativeOptions(config, root));
      await saveGitSyncConfig(config, key);
      return { ...result, message: '远程状态已更新' };
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const result = await callExtHost(
      'webGit.fetch',
      { handle, config: await remoteConfigWithTransport(config) },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
    await saveGitSyncConfig(config, key);
    return result;
  }, false);
}

export async function commitGitWorkspace(
  config: GitSyncConfig,
  message = `Sync from ANH Lite ${new Date().toISOString()}`,
  options: { stagedOnly?: boolean } = {},
): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    if (isNativeAndroidGit()) {
      const optionsNative = await nativeOptions(config, root);
      if (!(await resolveProjectEntry(root, '.git'))) await nativeGitInit(optionsNative);
      const result = await nativeGitCommit({
        ...optionsNative,
        message,
        ...(options.stagedOnly !== undefined ? { stagedOnly: options.stagedOnly } : {}),
      });
      await saveGitSyncConfig(config, key);
      return { ...result, message: '提交完成' };
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const identity = await readGitWorkspaceIdentity(root);
    const result = await callExtHost(
      'webGit.commit',
      {
        handle,
        config: plainConfig(config),
        message,
        globalName: identity.globalName,
        globalEmail: identity.globalEmail,
        ...(options.stagedOnly !== undefined ? { stagedOnly: options.stagedOnly } : {}),
      },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
    await saveGitSyncConfig(config, key);
    return result;
  });
}

export async function pullGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    if (isNativeAndroidGit()) {
      const options = await nativeOptions(config, root);
      const current = await nativeGitStatus(options.path);
      if ((current.changed || 0) > 0 || current.clean === false) throw new Error('工作区存在未提交变更，请先提交后再拉取');
      const result = await nativeGitPull(options);
      await saveGitSyncConfig(config, key);
      return { ...result, lastSync: Date.now(), message: '拉取完成' };
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const result = await callExtHost(
      'webGit.pull',
      { handle, config: await remoteConfigWithTransport(config) },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
    await saveGitSyncConfig(config, key);
    return result;
  });
}

export async function pushGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    if (isNativeAndroidGit()) {
      const options = await nativeOptions(config, root);
      const current = await nativeGitStatus(options.path);
      if ((current.changed || 0) > 0 || current.clean === false) throw new Error('工作区存在未提交变更，请先提交后再推送');
      const result = await nativeGitPush(options);
      await saveGitSyncConfig(config, key);
      return { ...result, lastSync: Date.now(), message: '推送完成' };
    }
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const result = await callExtHost(
      'webGit.push',
      { handle, config: await remoteConfigWithTransport(config) },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
    await saveGitSyncConfig(config, key);
    return result;
  });
}

export async function cloneGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async (root, key) => {
    const remoteUrl = config.remoteUrl.trim();
    if (!remoteUrl) throw new Error('请填写 Git 远程仓库地址');
    if (isNativeAndroidGit()) {
      const result = await nativeGitClone(await nativeOptions(config, root));
      await saveGitSyncConfig(config, key);
      return { ...result, lastSync: Date.now(), message: '克隆完成' };
    }
    const visible = await Fs.list(root);
    if (visible.length) throw new Error('克隆只允许写入空工作区，请选择一个空目录');
    const handle = requireWebHandle(root);
    await ensureWebHandleWritePermission(handle);
    const result = await callExtHost(
      'webGit.clone',
      { handle, config: await remoteConfigWithTransport(config) },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
    await saveGitSyncConfig(config, key);
    return result;
  }, false);
}

export async function syncGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return pullGitWorkspace(config);
}

export async function getGitStatus(): Promise<GitSyncStatus> {
  const config = plainConfig(await loadGitSyncConfig());
  if (!workspaceRoot) return { configured: !!config.remoteUrl, repository: false, ahead: 0, behind: 0, changed: 0 };
  if (isNativeAndroidGit()) {
    try {
      return { ...(await nativeGitStatus(await resolveNativeWorkspacePath(workspaceRoot))), repository: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { configured: !!config.remoteUrl, repository: false, ahead: 0, behind: 0, changed: 0, message, error: message };
    }
  }
  try {
    const handle = requireWebHandle(workspaceRoot);
    return await callExtHost(
      'webGit.status',
      { handle, config },
      { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
    );
  } catch (error) {
    const hasDotGit = await probeWorkspaceHasDotGit(workspaceRoot);
    const message = error instanceof Error ? error.message : String(error);
    return {
      configured: !!config.remoteUrl,
      repository: hasDotGit,
      ahead: 0,
      behind: 0,
      changed: 0,
      message,
      error: message,
    };
  }
}
