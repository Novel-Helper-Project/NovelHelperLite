import git from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import type { FsEntry } from 'src/services/filesystem';
import Fs from 'src/services/filesystem';
import { storage } from 'src/services/storage';
import {
  isNativeAndroidGit,
  nativeGitClone,
  nativeGitCommit,
  nativeGitInit,
  nativeGitPull,
  nativeGitPush,
  nativeGitStatus,
} from './nativeGit';
import { createWebGitFilesystem, type WebGitFilesystem } from './webGitFilesystem';

export type GitSyncConfig = {
  remoteUrl: string;
  branch?: string;
  token?: string;
};

export type GitSyncStatus = {
  configured: boolean;
  branch?: string;
  ahead: number;
  behind: number;
  changed: number;
  lastSync?: number;
  message?: string;
  clean?: boolean;
  files?: string[];
  conflicts?: string[];
  repository?: boolean;
  diverged?: boolean;
};

type GitFs = WebGitFilesystem;
type StatusMatrixRow = [string, number, number, number];

const DIR = '/repo';
const AUTHOR = { name: 'ANH Lite', email: 'anh-lite@local' };

let workspaceRoot: FsEntry | null = null;
let workspaceKey = '';
let operation: Promise<unknown> = Promise.resolve();

export function setGitWorkspaceRoot(root: FsEntry | null, key?: string): void {
  workspaceRoot = root;
  workspaceKey = key || root?.path || '';
}

export function getGitWorkspaceRoot(): FsEntry | null {
  return workspaceRoot;
}

function configKey(): string {
  return `git-sync-config:${encodeURIComponent(workspaceKey || 'default')}`;
}

function withLock<T>(task: () => Promise<T>): Promise<T> {
  const next = operation.then(task, task);
  operation = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function loadGitSyncConfig(): Promise<GitSyncConfig> {
  return (await storage.get<GitSyncConfig>(configKey())) || { remoteUrl: '' };
}

export async function saveGitSyncConfig(config: GitSyncConfig): Promise<void> {
  // Tokens remain in the active panel only. Browser storage and Android Preferences are not secret stores.
  await storage.set(configKey(), { ...config, token: '' });
}

function requireWorkspace(): FsEntry {
  if (!workspaceRoot) throw new Error('请先打开一个工作区');
  return workspaceRoot;
}

function nativeOptions(config: GitSyncConfig) {
  const root = requireWorkspace();
  if (!root.path) throw new Error('当前 Android 工作区没有可供原生 Git 使用的真实路径');
  return { ...config, path: root.path };
}

function getWebFs(): GitFs {
  if (isNativeAndroidGit()) throw new Error('Android Git 应使用 JGit');
  return createWebGitFilesystem(requireWorkspace());
}

function auth(config: GitSyncConfig) {
  return config.token ? () => ({ username: 'git', password: config.token }) : undefined;
}

async function hasWebRepository(fs: GitFs): Promise<boolean> {
  try {
    await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    return true;
  } catch {
    try {
      await fs.promises.stat('/repo/.git');
      return true;
    } catch {
      return false;
    }
  }
}

async function hasWebHead(fs: GitFs): Promise<boolean> {
  try {
    await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    return true;
  } catch {
    return false;
  }
}

async function ensureOrigin(fs: GitFs, remoteUrl: string): Promise<void> {
  if (!remoteUrl.trim()) return;
  const remotes = await git.listRemotes({ fs, dir: DIR });
  const current = remotes.find((remote) => remote.remote === 'origin');
  if (current?.url === remoteUrl) return;
  if (current) await git.deleteRemote({ fs, dir: DIR, remote: 'origin' });
  await git.addRemote({ fs, dir: DIR, remote: 'origin', url: remoteUrl });
}

async function ensureWebRepository(fs: GitFs, config: GitSyncConfig): Promise<void> {
  if (!(await hasWebRepository(fs))) {
    await git.init({ fs, dir: DIR, defaultBranch: config.branch || 'main' });
  }
  await ensureOrigin(fs, config.remoteUrl.trim());
}

function matrixFiles(matrix: StatusMatrixRow[]): string[] {
  return matrix.filter(([, head, workdir, stage]) => head !== workdir || workdir !== stage).map(([path]) => path);
}

async function conflictFiles(fs: GitFs, matrix: StatusMatrixRow[]): Promise<string[]> {
  const conflicts: string[] = [];
  for (const [filepath] of matrix) {
    const status = await git.status({ fs, dir: DIR, filepath }).catch(() => 'unknown');
    if (status === '*conflict*') conflicts.push(filepath);
  }
  return conflicts;
}

export function countAheadBehind(localOids: readonly string[], remoteOids: readonly string[]): {
  ahead: number;
  behind: number;
  diverged: boolean;
} {
  const local = new Set(localOids);
  const remote = new Set(remoteOids);
  const ahead = [...local].filter((oid) => !remote.has(oid)).length;
  const behind = [...remote].filter((oid) => !local.has(oid)).length;
  return { ahead, behind, diverged: ahead > 0 && behind > 0 };
}

async function readAheadBehind(
  fs: GitFs,
  branch: string,
): Promise<{ ahead: number; behind: number; diverged: boolean }> {
  const remoteRef = `refs/remotes/origin/${branch}`;
  try {
    const [localLog, remoteLog] = await Promise.all([
      git.log({ fs, dir: DIR, ref: branch }),
      git.log({ fs, dir: DIR, ref: remoteRef }),
    ]);
    return countAheadBehind(
      localLog.map((item) => item.oid),
      remoteLog.map((item) => item.oid),
    );
  } catch {
    return { ahead: 0, behind: 0, diverged: false };
  }
}

async function webStatus(config: GitSyncConfig, fs = getWebFs()): Promise<GitSyncStatus> {
  if (!(await hasWebRepository(fs))) {
    return {
      configured: !!config.remoteUrl,
      repository: false,
      branch: config.branch || 'main',
      ahead: 0,
      behind: 0,
      changed: 0,
      clean: true,
      message: '当前工作区尚未初始化 Git',
    };
  }
  const matrix = (await git.statusMatrix({ fs, dir: DIR })) as StatusMatrixRow[];
  const files = matrixFiles(matrix);
  const conflicts = await conflictFiles(fs, matrix);
  const branch =
    (await git.currentBranch({ fs, dir: DIR, fullname: false }).catch(() => null)) ||
    config.branch ||
    'main';
  const divergence = await readAheadBehind(fs, branch);
  const remotes = await git.listRemotes({ fs, dir: DIR }).catch(() => []);
  return {
    configured: remotes.some((remote) => remote.remote === 'origin') || !!config.remoteUrl,
    repository: true,
    branch,
    ...divergence,
    changed: files.length,
    clean: files.length === 0 && conflicts.length === 0,
    files,
    conflicts,
  };
}

async function stageWebChanges(fs: GitFs): Promise<number> {
  const matrix = (await git.statusMatrix({ fs, dir: DIR })) as StatusMatrixRow[];
  const conflicts = await conflictFiles(fs, matrix);
  if (conflicts.length) throw new Error(`存在 Git 冲突，请先处理：${conflicts.join('、')}`);
  for (const [filepath, , workdir, stage] of matrix) {
    if (workdir === 0) {
      if (stage !== 0) await git.remove({ fs, dir: DIR, filepath });
    } else if (workdir !== stage) {
      await git.add({ fs, dir: DIR, filepath });
    }
  }
  return matrix.filter(([, , workdir, stage]) => workdir !== stage).length;
}

async function fetchWeb(config: GitSyncConfig, fs: GitFs, branch: string): Promise<void> {
  if (!config.remoteUrl.trim()) throw new Error('请填写 Git 远程仓库地址');
  await ensureOrigin(fs, config.remoteUrl.trim());
  await git.fetch({
    fs,
    http,
    dir: DIR,
    remote: 'origin',
    ref: branch,
    singleBranch: true,
    onAuth: auth(config),
  });
}

function isMissingRemoteBranch(error: unknown): boolean {
  const message = String(error).toLowerCase();
  return ['empty', 'not found', 'no refspec', 'no such ref', 'could not find', "couldn't find"].some(
    (fragment) => message.includes(fragment),
  );
}

export async function commitGitWorkspace(
  config: GitSyncConfig,
  message = `Sync from ANH Lite ${new Date().toISOString()}`,
): Promise<GitSyncStatus> {
  return withLock(async () => {
    if (isNativeAndroidGit()) {
      try {
        await nativeGitStatus(nativeOptions(config).path);
      } catch {
        await nativeGitInit(nativeOptions(config));
      }
      const result = await nativeGitCommit({ ...nativeOptions(config), message });
      await saveGitSyncConfig(config);
      return { ...result, message: '提交完成' };
    }
    const fs = getWebFs();
    await ensureWebRepository(fs, config);
    const staged = await stageWebChanges(fs);
    if (staged > 0) await git.commit({ fs, dir: DIR, message, author: AUTHOR });
    await saveGitSyncConfig(config);
    return { ...(await webStatus(config, fs)), message: staged ? '提交完成' : '没有需要提交的变更' };
  });
}

export async function pullGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async () => {
    if (isNativeAndroidGit()) {
      const current = await nativeGitStatus(nativeOptions(config).path);
      if ((current.changed || 0) > 0 || current.clean === false) throw new Error('工作区存在未提交变更，请先提交后再拉取');
      const result = await nativeGitPull(nativeOptions(config));
      await saveGitSyncConfig(config);
      return { ...result, lastSync: Date.now(), message: '拉取完成' };
    }
    const fs = getWebFs();
    if (!(await hasWebRepository(fs))) throw new Error('当前工作区不是 Git 仓库，请先初始化提交或克隆');
    if (!(await hasWebHead(fs))) throw new Error('当前仓库还没有本地提交；远程已有内容时请在空目录中克隆');
    const before = await webStatus(config, fs);
    if (!before.clean) throw new Error('工作区存在未提交变更或冲突，请先处理后再拉取');
    const branch = before.branch || config.branch || 'main';
    await fetchWeb(config, fs, branch);
    const divergence = await readAheadBehind(fs, branch);
    if (divergence.diverged) throw new Error('本地与远程分支已经分叉，Web Lite 不会自动合并；请在 Code 版处理后再同步');
    if (divergence.behind > 0) {
      await git.pull({
        fs,
        http,
        dir: DIR,
        remote: 'origin',
        ref: branch,
        singleBranch: true,
        fastForwardOnly: true,
        onAuth: auth(config),
        author: AUTHOR,
      });
    }
    await saveGitSyncConfig(config);
    return { ...(await webStatus(config, fs)), lastSync: Date.now(), message: divergence.behind ? '拉取完成' : '已经是最新版本' };
  });
}

export async function pushGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async () => {
    if (isNativeAndroidGit()) {
      const current = await nativeGitStatus(nativeOptions(config).path);
      if ((current.changed || 0) > 0 || current.clean === false) throw new Error('工作区存在未提交变更，请先提交后再推送');
      const result = await nativeGitPush(nativeOptions(config));
      await saveGitSyncConfig(config);
      return { ...result, lastSync: Date.now(), message: '推送完成' };
    }
    const fs = getWebFs();
    if (!(await hasWebRepository(fs))) throw new Error('当前工作区不是 Git 仓库，请先初始化提交');
    const before = await webStatus(config, fs);
    if (!before.clean) throw new Error('工作区存在未提交变更或冲突，请先处理后再推送');
    const branch = before.branch || config.branch || 'main';
    await fetchWeb(config, fs, branch).catch((error) => {
      if (!isMissingRemoteBranch(error)) throw error;
    });
    const divergence = await readAheadBehind(fs, branch);
    if (divergence.behind > 0) throw new Error('远程包含本地尚未拉取的提交，请先拉取；不会执行强制推送');
    await git.push({ fs, http, dir: DIR, remote: 'origin', ref: branch, onAuth: auth(config) });
    await saveGitSyncConfig(config);
    return { ...(await webStatus(config, fs)), lastSync: Date.now(), message: '推送完成' };
  });
}

export async function cloneGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return withLock(async () => {
    const remoteUrl = config.remoteUrl.trim();
    if (!remoteUrl) throw new Error('请填写 Git 远程仓库地址');
    if (isNativeAndroidGit()) {
      const result = await nativeGitClone(nativeOptions(config));
      await saveGitSyncConfig(config);
      return { ...result, lastSync: Date.now(), message: '克隆完成' };
    }
    const root = requireWorkspace();
    const visible = (await Fs.list(root)).filter((entry) => entry.name !== '.git');
    if (visible.length) throw new Error('克隆只允许写入空工作区，请选择一个空目录');
    const fs = getWebFs();
    await git.clone({
      fs,
      http,
      dir: DIR,
      url: remoteUrl,
      ref: config.branch || undefined,
      singleBranch: true,
      onAuth: auth(config),
    });
    await saveGitSyncConfig(config);
    return { ...(await webStatus(config, fs)), lastSync: Date.now(), message: '克隆完成' };
  });
}

export async function syncGitWorkspace(config: GitSyncConfig): Promise<GitSyncStatus> {
  return pullGitWorkspace(config);
}

export async function getGitStatus(): Promise<GitSyncStatus> {
  const config = await loadGitSyncConfig();
  if (!workspaceRoot) return { configured: !!config.remoteUrl, repository: false, ahead: 0, behind: 0, changed: 0 };
  if (isNativeAndroidGit()) {
    if (!workspaceRoot.path) return { configured: false, repository: false, ahead: 0, behind: 0, changed: 0 };
    try {
      return { ...(await nativeGitStatus(workspaceRoot.path)), repository: true };
    } catch (error) {
      return { configured: !!config.remoteUrl, repository: false, ahead: 0, behind: 0, changed: 0, message: error instanceof Error ? error.message : String(error) };
    }
  }
  try {
    return await webStatus(config);
  } catch (error) {
    return { configured: !!config.remoteUrl, repository: false, ahead: 0, behind: 0, changed: 0, message: error instanceof Error ? error.message : String(error) };
  }
}
