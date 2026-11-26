import { Capacitor, registerPlugin } from '@capacitor/core';
export { resolveNativeWorkspacePath } from './nativeWorkspacePath';
import type { GitSyncConfig, GitSyncStatus } from './gitSync';
import type { ProjectGitState } from '@anh/compat-core';

type NativeGitOptions = GitSyncConfig & {
  path: string;
  authorName?: string;
  authorEmail?: string;
  message?: string;
  requireChanges?: boolean;
};

interface NativeGitPlugin {
  identity(options: { path?: string }): Promise<ProjectGitState>;
  configureIdentity(options: { path?: string; name: string; email: string; scope: 'local' | 'global' }): Promise<void>;
  status(options: { path: string }): Promise<GitSyncStatus>;
  init(options: NativeGitOptions): Promise<GitSyncStatus>;
  cloneRepository(options: NativeGitOptions): Promise<GitSyncStatus>;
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

export async function nativeGitCommit(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.commit(options);
}

export async function nativeGitPull(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.pull(options);
}

export async function nativeGitPush(options: NativeGitOptions): Promise<GitSyncStatus> {
  return NativeGit.push(options);
}
