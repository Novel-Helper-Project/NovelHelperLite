import { Capacitor, registerPlugin } from '@capacitor/core';
import type { GitSyncConfig, GitSyncStatus } from './gitSync';

type NativeGitOptions = GitSyncConfig & {
  path: string;
  authorName?: string;
  authorEmail?: string;
  message?: string;
};

interface NativeGitPlugin {
  status(options: { path: string }): Promise<GitSyncStatus>;
  init(options: NativeGitOptions): Promise<GitSyncStatus>;
  cloneRepository(options: NativeGitOptions): Promise<GitSyncStatus>;
  commit(options: NativeGitOptions): Promise<GitSyncStatus>;
  pull(options: NativeGitOptions): Promise<GitSyncStatus>;
  push(options: NativeGitOptions): Promise<GitSyncStatus>;
}

const NativeGit = registerPlugin<NativeGitPlugin>('NativeGit');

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
