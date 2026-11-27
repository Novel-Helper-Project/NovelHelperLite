import { Capacitor, registerPlugin } from '@capacitor/core';
export { resolveNativeWorkspacePath } from './nativeWorkspacePath';
import type { GitSyncConfig, GitSyncStatus } from './gitSync';
import type { WebGitCommitFilesResult, WebGitDiffResult } from './webGitOperations';
import type { ProjectGitState } from '@anh/compat-core';

type NativeGitOptions = GitSyncConfig & {
  path: string;
  authorName?: string;
  authorEmail?: string;
  message?: string;
  requireChanges?: boolean;
  stagedOnly?: boolean;
};

interface NativeGitPlugin {
  identity(options: { path?: string }): Promise<ProjectGitState>;
  configureIdentity(options: { path?: string; name: string; email: string; scope: 'local' | 'global' }): Promise<void>;
  status(options: { path: string }): Promise<GitSyncStatus>;
  init(options: NativeGitOptions): Promise<GitSyncStatus>;
  cloneRepository(options: NativeGitOptions): Promise<GitSyncStatus>;
  stage(options: { path: string; paths?: string[] }): Promise<GitSyncStatus>;
  unstage(options: { path: string; paths?: string[] }): Promise<GitSyncStatus>;
  discard(options: { path: string; paths: string[] }): Promise<GitSyncStatus>;
  diff(options: { path: string; filePath: string; staged: boolean }): Promise<WebGitDiffResult>;
  commitFiles(options: { path: string; oid: string }): Promise<WebGitCommitFilesResult>;
  commitFileDiff(options: { path: string; oid: string; parentOid?: string | null; filePath: string }): Promise<WebGitDiffResult>;
  checkout(options: { path: string; branch: string; create?: boolean }): Promise<GitSyncStatus>;
  fetch(options: NativeGitOptions): Promise<GitSyncStatus>;
  commit(options: NativeGitOptions): Promise<GitSyncStatus>;
  pull(options: NativeGitOptions): Promise<GitSyncStatus>;
  push(options: NativeGitOptions): Promise<GitSyncStatus>;
}

const NativeGit = registerPlugin<NativeGitPlugin>('NativeGit');

export function nativeGitIdentity(path?: string): Promise<ProjectGitState> {
  return NativeGit.identity(path ? { path } : {});
}
export function nativeGitConfigureIdentity(path: string | undefined, name: string, email: string, scope: 'local' | 'global'): Promise<void> {
  return NativeGit.configureIdentity({ ...(path ? { path } : {}), name, email, scope });
}

export function isNativeAndroidGit(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function nativeGitStatus(path: string): Promise<GitSyncStatus> {
  return NativeGit.status({ path });
}

export async function nativeGitInit(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.init(options);
}

export async function nativeGitClone(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.cloneRepository(options);
}

export async function nativeGitStage(path: string, paths?: string[]): Promise<GitSyncStatus> {
  return NativeGit.stage(paths ? { path, paths } : { path });
}

export async function nativeGitUnstage(path: string, paths?: string[]): Promise<GitSyncStatus> {
  return NativeGit.unstage(paths ? { path, paths } : { path });
}

export async function nativeGitDiscard(path: string, paths: string[]): Promise<GitSyncStatus> {
  return NativeGit.discard({ path, paths });
}

export async function nativeGitDiff(path: string, filePath: string, staged: boolean): Promise<WebGitDiffResult> {
  return NativeGit.diff({ path, filePath, staged });
}

export async function nativeGitCommitFiles(path: string, oid: string): Promise<WebGitCommitFilesResult> {
  return NativeGit.commitFiles({ path, oid });
}

export async function nativeGitCommitFileDiff(
  path: string,
  oid: string,
  filePath: string,
  parentOid?: string | null,
): Promise<WebGitDiffResult> {
  return NativeGit.commitFileDiff({
    path,
    oid,
    filePath,
    ...(parentOid !== undefined ? { parentOid } : {}),
  });
}

export async function nativeGitCheckout(path: string, branch: string, create = false): Promise<GitSyncStatus> {
  return NativeGit.checkout({ path, branch, create });
}

export async function nativeGitFetch(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.fetch(options);
}

export async function nativeGitCommit(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.commit(options);
}

export async function nativeGitPull(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.pull(options);
}

export async function nativeGitPush(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.push(options);
}
