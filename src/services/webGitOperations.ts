import './bufferPolyfill';
import git, { type HttpClient } from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import { validateProjectGitIdentity } from '@anh/compat-core';
import { createWebGitFilesystem, type WebGitFilesystem } from './webGitFilesystem';
import { readGitWorkspaceConflicts, stageGitWorkspaceChanges } from './gitWorkspaceIndex';
import { fastWebGitStatusMatrix, resetFastGitCaches } from './webGitFastStatus';
import {
  invalidateWasmGitSession,
  isWasmGitFsaAvailable,
  wasmGitChangedPaths,
  wasmGitCheckoutBranch,
  wasmGitCommit,
  wasmGitCommitFileDiff,
  wasmGitCommitFiles,
  wasmGitDiscard,
  wasmGitReadFileDiff,
  wasmGitStage,
  wasmGitStatus,
  wasmGitUnstage,
} from './wasmGitFsaEngine';
import {
  createCompanionGitHttpClient,
  detectDirectGitApiRemote,
  formatWebGitNetworkError,
  resolveWebGitTransportMode,
  type CompanionHttpInvoker,
} from './webGitHttpTransport';
import { directApiFetch, directApiPullOrClone, directApiPush } from './webGitProviderApi';
import type { FsEntry } from './filesystem';

const DIR = '/repo';
const DEFAULT_AUTHOR = { name: 'ANH Lite', email: 'anh-lite@local' };
const UTF8_DECODER = new TextDecoder('utf-8');
export type StatusMatrixRow = [string, number, number, number];

export type GitFileStatusCode = 'M' | 'A' | 'D' | 'U';

export interface GitFileChange {
  path: string;
  status: GitFileStatusCode;
}

export interface GitCommitSummary {
  oid: string;
  shortOid: string;
  message: string;
  author: string;
  timestamp: number;
}

export interface GitRemoteInfo {
  name: string;
  url: string;
}

export interface WebGitIdentityResult {
  hasRepo: boolean;
  localName: string;
  localEmail: string;
}

export interface WebGitInitArgs {
  handle: FileSystemDirectoryHandle;
  defaultBranch?: string;
}

export interface WebGitLocalIdentityArgs {
  handle: FileSystemDirectoryHandle;
  name: string;
  email: string;
}

export interface WebGitInitialCommitArgs {
  handle: FileSystemDirectoryHandle;
  globalName: string;
  globalEmail: string;
}

export interface WebGitRemoteConfig {
  remoteUrl: string;
  branch?: string;
  token?: string;
  corsProxy?: string;
  useCompanion?: boolean;
}

export interface WebGitStatusArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
}

export interface WebGitCommitArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
  message: string;
  globalName: string;
  globalEmail: string;
  /** When true, commit only currently staged index changes; when false/omitted, stage all working tree changes first. */
  stagedOnly?: boolean;
}

export interface WebGitStageArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
  paths?: string[];
}

export interface WebGitUnstageArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
  paths?: string[];
}

export interface WebGitDiscardArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
  paths: string[];
}

export interface WebGitDiffArgs {
  handle: FileSystemDirectoryHandle;
  path: string;
  staged: boolean;
}

export interface WebGitDiffResult {
  path: string;
  staged: boolean;
  original: string;
  modified: string;
  originalLabel: string;
  modifiedLabel: string;
}

export interface WebGitCommitFilesArgs {
  handle: FileSystemDirectoryHandle;
  oid: string;
}

export interface WebGitCommitFilesResult {
  oid: string;
  shortOid: string;
  parentOid: string | null;
  message: string;
  author: string;
  email: string;
  timestamp: number;
  files: GitFileChange[];
}

export interface WebGitCommitFileDiffArgs {
  handle: FileSystemDirectoryHandle;
  oid: string;
  parentOid?: string | null;
  path: string;
}

export interface WebGitCheckoutArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
  branch: string;
  create?: boolean;
}

export interface WebGitFetchArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
}

export interface WebGitPullArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
}

export interface WebGitPushArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
}

export interface WebGitCloneArgs {
  handle: FileSystemDirectoryHandle;
  config: WebGitRemoteConfig;
}

export interface WebGitStatusResult {
  configured: boolean;
  branch?: string;
  ahead: number;
  behind: number;
  changed: number;
  lastSync?: number;
  message?: string;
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
}

function handleEntry(handle: FileSystemDirectoryHandle): FsEntry {
  return { kind: 'directory', name: handle.name || 'workspace', path: handle.name || 'workspace', webHandle: handle };
}

function webFs(handle: FileSystemDirectoryHandle): WebGitFilesystem {
  return createWebGitFilesystem(handleEntry(handle));
}

function auth(config: WebGitRemoteConfig) {
  return config.token ? () => ({ username: 'git', password: config.token }) : undefined;
}

function normalizeGitPath(filepath: string): string {
  return filepath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Maps isomorphic-git statusMatrix rows `[filepath, HEAD, WORKDIR, STAGE]`
 * into VS Code Source Control buckets (`staged`, `unstaged`, and unique `files`).
 */
export function classifyStatusMatrix(matrix: readonly StatusMatrixRow[]): {
  staged: GitFileChange[];
  unstaged: GitFileChange[];
  files: string[];
} {
  const staged: GitFileChange[] = [];
  const unstaged: GitFileChange[] = [];
  const fileSet = new Set<string>();

  for (const [rawPath, head, workdir, stage] of matrix) {
    const filepath = normalizeGitPath(rawPath);
    if (!filepath || filepath === '.git' || filepath.startsWith('.git/')) continue;

    // Staged vs HEAD
    if (head === 0 && stage >= 2) {
      staged.push({ path: filepath, status: 'A' });
      fileSet.add(filepath);
    } else if (head === 1 && stage === 0) {
      staged.push({ path: filepath, status: 'D' });
      fileSet.add(filepath);
    } else if (head === 1 && stage >= 2) {
      staged.push({ path: filepath, status: 'M' });
      fileSet.add(filepath);
    }

    // Working tree vs Stage
    if (head === 0 && workdir === 2 && stage === 0) {
      unstaged.push({ path: filepath, status: 'U' });
      fileSet.add(filepath);
    } else if (head === 0 && workdir === 2 && stage === 3) {
      unstaged.push({ path: filepath, status: 'M' });
      fileSet.add(filepath);
    } else if (head === 0 && workdir === 0 && stage >= 2) {
      unstaged.push({ path: filepath, status: 'D' });
      fileSet.add(filepath);
    } else if (head === 1 && workdir === 2 && (stage === 1 || stage === 3)) {
      unstaged.push({ path: filepath, status: 'M' });
      fileSet.add(filepath);
    } else if (head === 1 && workdir === 0 && stage >= 1) {
      unstaged.push({ path: filepath, status: 'D' });
      fileSet.add(filepath);
    } else if (head === 1 && workdir >= 1 && stage === 0) {
      unstaged.push({ path: filepath, status: 'U' });
      fileSet.add(filepath);
    }
  }

  staged.sort((a, b) => a.path.localeCompare(b.path));
  unstaged.sort((a, b) => a.path.localeCompare(b.path));
  const files = [...fileSet].sort((a, b) => a.localeCompare(b));
  return { staged, unstaged, files };
}

export function countWebGitAheadBehind(localOids: readonly string[], remoteOids: readonly string[]): {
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

async function hasInitializedRepository(fs: WebGitFilesystem): Promise<boolean> {
  try {
    const head = await fs.promises.stat('/repo/.git/HEAD');
    return head.isFile();
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw error;
  }
}

async function hasRepository(fs: WebGitFilesystem): Promise<boolean> {
  try {
    await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    return true;
  } catch {
    return hasInitializedRepository(fs);
  }
}

async function hasHead(fs: WebGitFilesystem): Promise<boolean> {
  try {
    await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    return true;
  } catch {
    return false;
  }
}

async function ensureOrigin(fs: WebGitFilesystem, remoteUrl: string): Promise<void> {
  if (!remoteUrl.trim()) return;
  const remotes = await git.listRemotes({ fs, dir: DIR });
  const current = remotes.find((remote) => remote.remote === 'origin');
  if (current?.url === remoteUrl) return;
  if (current) await git.deleteRemote({ fs, dir: DIR, remote: 'origin' });
  await git.addRemote({ fs, dir: DIR, remote: 'origin', url: remoteUrl });
}

async function readAheadBehind(
  fs: WebGitFilesystem,
  branch: string,
  cache?: Record<string, unknown>,
): Promise<{ ahead: number; behind: number; diverged: boolean }> {
  const remoteRef = `refs/remotes/origin/${branch}`;
  try {
    const [localOid, remoteOid] = await Promise.all([
      git.resolveRef({ fs, dir: DIR, ref: branch }),
      git.resolveRef({ fs, dir: DIR, ref: remoteRef }),
    ]);
    if (localOid === remoteOid) {
      return { ahead: 0, behind: 0, diverged: false };
    }
    const [localLog, remoteLog] = await Promise.all([
      git.log({ fs, dir: DIR, ref: branch, depth: 100, ...(cache ? { cache } : {}) }),
      git.log({ fs, dir: DIR, ref: remoteRef, depth: 100, ...(cache ? { cache } : {}) }),
    ]);
    return countWebGitAheadBehind(
      localLog.map((item) => item.oid),
      remoteLog.map((item) => item.oid),
    );
  } catch {
    return { ahead: 0, behind: 0, diverged: false };
  }
}

async function readRecentCommits(
  fs: WebGitFilesystem,
  depth = 20,
  cache?: Record<string, unknown>,
): Promise<GitCommitSummary[]> {
  try {
    const entries = await git.log({ fs, dir: DIR, depth, ...(cache ? { cache } : {}) });
    return entries.map((entry) => ({
      oid: entry.oid,
      shortOid: entry.oid.slice(0, 7),
      message: (entry.commit.message || '').split(/\r?\n/)[0]?.trim() || '(无提交说明)',
      author: entry.commit.author?.name || 'Unknown',
      timestamp: (entry.commit.author?.timestamp ?? 0) * 1000,
    }));
  } catch {
    return [];
  }
}

function resolveHttpOptions(
  config: WebGitRemoteConfig,
  companionHttp?: CompanionHttpInvoker,
): { httpClient: HttpClient; corsProxy?: string } {
  if (config.useCompanion && companionHttp) {
    return { httpClient: createCompanionGitHttpClient(companionHttp) };
  }
  const corsProxy = config.corsProxy?.trim();
  return {
    httpClient: http,
    ...(corsProxy ? { corsProxy } : {}),
  };
}

async function fetchRemote(
  config: WebGitRemoteConfig,
  fs: WebGitFilesystem,
  branch: string,
  companionHttp?: CompanionHttpInvoker,
): Promise<void> {
  if (!config.remoteUrl.trim()) throw new Error('请填写 Git 远程仓库地址');
  await ensureOrigin(fs, config.remoteUrl.trim());
  const { httpClient, corsProxy } = resolveHttpOptions(config, companionHttp);
  try {
    await git.fetch({
      fs,
      http: httpClient,
      dir: DIR,
      remote: 'origin',
      ref: branch,
      singleBranch: true,
      onAuth: auth(config),
      ...(corsProxy ? { corsProxy } : {}),
    });
  } catch (error) {
    throw formatWebGitNetworkError(error, config.remoteUrl);
  }
}

function isMissingRemoteBranch(error: unknown): boolean {
  const message = String(error).toLowerCase();
  return ['empty', 'not found', 'no refspec', 'no such ref', 'could not find', "couldn't find"].some(
    (fragment) => message.includes(fragment),
  );
}

async function readHeadBlobText(fs: WebGitFilesystem, filepath: string): Promise<{ exists: boolean; text: string }> {
  try {
    const headOid = await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    const { blob } = await git.readBlob({ fs, dir: DIR, oid: headOid, filepath });
    return { exists: true, text: UTF8_DECODER.decode(blob) };
  } catch {
    return { exists: false, text: '' };
  }
}

async function readStageBlobBytes(fs: WebGitFilesystem, filepath: string): Promise<Uint8Array | null> {
  let matchedOid: string | null = null;
  const target = normalizeGitPath(filepath);
  await git.walk({
    fs,
    dir: DIR,
    trees: [git.STAGE()],
    map: async (walkPath, [entry]) => {
      if (walkPath === '.') return;
      if (walkPath === target && entry) {
        matchedOid = await entry.oid();
        return null;
      }
      if (!target.startsWith(`${walkPath}/`)) return null;
      return undefined;
    },
  });
  if (!matchedOid) return null;
  try {
    const { blob } = await git.readBlob({ fs, dir: DIR, oid: matchedOid });
    return blob;
  } catch {
    return null;
  }
}

async function readWorkdirText(fs: WebGitFilesystem, filepath: string): Promise<{ exists: boolean; text: string }> {
  try {
    const data = await fs.promises.readFile(`${DIR}/${normalizeGitPath(filepath)}`);
    return { exists: true, text: typeof data === 'string' ? data : UTF8_DECODER.decode(data) };
  } catch {
    return { exists: false, text: '' };
  }
}

/** Pure worker-safe isomorphic-git operations running inside the Extension Host Worker. */
export async function webGitReadIdentity(handle: FileSystemDirectoryHandle): Promise<WebGitIdentityResult> {
  const fs = webFs(handle);
  const hasRepo = await hasInitializedRepository(fs);
  return {
    hasRepo,
    localName: hasRepo ? (await git.getConfig({ fs, dir: DIR, path: 'user.name' })) ?? '' : '',
    localEmail: hasRepo ? (await git.getConfig({ fs, dir: DIR, path: 'user.email' })) ?? '' : '',
  };
}

export async function webGitInit(args: WebGitInitArgs): Promise<void> {
  invalidateChangedPathsCache(args.handle);
  const fs = webFs(args.handle);
  const current = await webGitReadIdentity(args.handle);
  if (current.hasRepo) return;
  const branch = args.defaultBranch || 'main';
  await git.init({ fs, dir: DIR, defaultBranch: branch });
  // Recover from a partial `.git` directory that already had `config` but lacked `HEAD`.
  if (!(await hasInitializedRepository(fs))) {
    await fs.promises.writeFile('/repo/.git/HEAD', `ref: refs/heads/${branch}\n`);
  }
}

export async function webGitConfigureLocalIdentity(args: WebGitLocalIdentityArgs): Promise<void> {
  validateProjectGitIdentity(args.name, args.email);
  const current = await webGitReadIdentity(args.handle);
  if (!current.hasRepo) throw new Error('请先初始化 Git 仓库，再配置 local 用户信息');
  const fs = webFs(args.handle);
  await git.setConfig({ fs, dir: DIR, path: 'user.name', value: args.name });
  await git.setConfig({ fs, dir: DIR, path: 'user.email', value: args.email });
}

export async function webGitInitialCommit(args: WebGitInitialCommitArgs, assertCurrent: () => void = () => {}): Promise<void> {
  const identity = await webGitReadIdentity(args.handle);
  assertCurrent();
  if (!identity.hasRepo) throw new Error('请先初始化 Git 仓库');
  const name = identity.localName || args.globalName;
  const email = identity.localEmail || args.globalEmail;
  validateProjectGitIdentity(name, email);
  const fs = webFs(args.handle);
  if (!(await stageGitWorkspaceChanges(fs, assertCurrent, undefined, args.handle))) {
    throw new Error('没有需要创建初始提交的变更');
  }
  assertCurrent();
  await git.commit({ fs, dir: DIR, message: 'chore: initialize novel helper project', author: { name, email } });
}

const inFlightChangedPathsByHandle = new WeakMap<FileSystemDirectoryHandle, Promise<string[]>>();
const inFlightStatusByHandle = new WeakMap<FileSystemDirectoryHandle, Promise<WebGitStatusResult>>();

export function getActiveWebGitBackend(): 'wasm-git-jspi' | 'isomorphic-git' {
  return isWasmGitFsaAvailable() ? 'wasm-git-jspi' : 'isomorphic-git';
}

function invalidateChangedPathsCache(handle: FileSystemDirectoryHandle): void {
  inFlightChangedPathsByHandle.delete(handle);
  inFlightStatusByHandle.delete(handle);
  resetFastGitCaches(handle);
  invalidateWasmGitSession(handle);
}

/** Fast worker-side changed-path scan for word-count Git baseline guard (deduplicates in-flight scans). */
export async function webGitChangedPaths(handle: FileSystemDirectoryHandle): Promise<string[]> {
  const active = inFlightChangedPathsByHandle.get(handle);
  if (active) return active;
  const job = (async () => {
    if (isWasmGitFsaAvailable()) {
      try {
        return await wasmGitChangedPaths(handle);
      } catch {
        // Fall through to JS fast status matrix on any WASM engine error.
      }
    }
    const fs = webFs(handle);
    const cache: Record<string, unknown> = {};
    await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    const matrix = await fastWebGitStatusMatrix(handle, fs, cache, DIR);
    return matrix
      .filter(([, head, worktree, stage]) => head !== worktree || worktree !== stage)
      .map(([filepath]) => filepath);
  })();
  inFlightChangedPathsByHandle.set(handle, job);
  try {
    return await job;
  } finally {
    if (inFlightChangedPathsByHandle.get(handle) === job) {
      inFlightChangedPathsByHandle.delete(handle);
    }
  }
}

export async function webGitStatus(args: WebGitStatusArgs, existingFs?: WebGitFilesystem): Promise<WebGitStatusResult> {
  if (!existingFs) {
    const active = inFlightStatusByHandle.get(args.handle);
    if (active) return active;
  }
  const job = (async (): Promise<WebGitStatusResult> => {
    if (!existingFs && isWasmGitFsaAvailable()) {
      try {
        return await wasmGitStatus(args);
      } catch {
        // Seamless automatic fallback to isomorphic-git + fastWebGitStatusMatrix.
      }
    }
    const fs = existingFs ?? webFs(args.handle);
    if (!(await hasRepository(fs))) {
      return {
        configured: !!args.config.remoteUrl,
        repository: false,
        branch: args.config.branch || 'main',
        ahead: 0,
        behind: 0,
        changed: 0,
        clean: true,
        files: [],
        staged: [],
        unstaged: [],
        conflicts: [],
        branches: [],
        remotes: [],
        recentCommits: [],
        hasHead: false,
        message: '当前工作区尚未初始化 Git',
      };
    }
    const cache: Record<string, unknown> = {};
    const matrix = await fastWebGitStatusMatrix(args.handle, fs, cache, DIR);
    const headExists = await hasHead(fs);
    const { staged, unstaged, files } = classifyStatusMatrix(matrix);
    const conflicts = await readGitWorkspaceConflicts(fs, cache).catch(() => []);
    const branch =
      (await git.currentBranch({ fs, dir: DIR, fullname: false }).catch(() => null)) ||
      args.config.branch ||
      'main';
    const [divergence, remotesRaw, branchesRaw, recentCommits] = await Promise.all([
      readAheadBehind(fs, branch, cache),
      git.listRemotes({ fs, dir: DIR }).catch(() => []),
      git.listBranches({ fs, dir: DIR }).catch(() => []),
      headExists ? readRecentCommits(fs, 20, cache) : Promise.resolve([]),
    ]);
    const remotes = remotesRaw.map((remote) => ({ name: remote.remote, url: remote.url }));
    const branches = branchesRaw.length ? branchesRaw : [branch];
    return {
      configured: remotes.some((remote) => remote.name === 'origin') || !!args.config.remoteUrl,
      repository: true,
      branch,
      ...divergence,
      changed: files.length,
      clean: files.length === 0 && conflicts.length === 0,
      files,
      staged,
      unstaged,
      conflicts,
      branches,
      remotes,
      recentCommits,
      hasHead: headExists,
      ...(fs.wasGitConfigShadowed() ? { configShadowed: true } : {}),
    };
  })();

  if (!existingFs) {
    inFlightStatusByHandle.set(args.handle, job);
  }
  try {
    return await job;
  } finally {
    if (!existingFs && inFlightStatusByHandle.get(args.handle) === job) {
      inFlightStatusByHandle.delete(args.handle);
    }
  }
}

export async function webGitStage(args: WebGitStageArgs): Promise<WebGitStatusResult> {
  invalidateChangedPathsCache(args.handle);
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitStage(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  if (!(await hasRepository(fs))) throw new Error('当前工作区尚未初始化 Git 仓库');
  const conflicts = await readGitWorkspaceConflicts(fs);
  if (conflicts.length) throw new Error(`存在 Git 冲突，请先处理：${conflicts.join('、')}`);

  const paths = (args.paths ?? []).map(normalizeGitPath).filter(Boolean);
  if (!paths.length) {
    await stageGitWorkspaceChanges(fs, () => {}, undefined, args.handle);
  } else {
    for (const filepath of paths) {
      let existsOnDisk = true;
      try {
        await fs.promises.stat(`${DIR}/${filepath}`);
      } catch {
        existsOnDisk = false;
      }
      if (!existsOnDisk) {
        await git.remove({ fs, dir: DIR, filepath });
      } else {
        await git.add({ fs, dir: DIR, filepath });
      }
    }
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    message: paths.length ? `已暂存 ${paths.length} 个文件` : '已暂存全部更改',
  };
}

export async function webGitUnstage(args: WebGitUnstageArgs): Promise<WebGitStatusResult> {
  invalidateChangedPathsCache(args.handle);
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitUnstage(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  if (!(await hasRepository(fs))) throw new Error('当前工作区尚未初始化 Git 仓库');
  const headExists = await hasHead(fs);
  let paths = (args.paths ?? []).map(normalizeGitPath).filter(Boolean);
  if (!paths.length) {
    const matrix = await fastWebGitStatusMatrix(args.handle, fs, {}, DIR);
    paths = classifyStatusMatrix(matrix).staged.map((item) => item.path);
  }
  for (const filepath of paths) {
    if (headExists) {
      await git.resetIndex({ fs, dir: DIR, filepath });
    } else {
      await git.remove({ fs, dir: DIR, filepath });
    }
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    message: paths.length ? `已取消暂存 ${paths.length} 个文件` : '没有已暂存的更改',
  };
}

export async function webGitDiscard(args: WebGitDiscardArgs): Promise<WebGitStatusResult> {
  invalidateChangedPathsCache(args.handle);
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitDiscard(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  if (!(await hasRepository(fs))) throw new Error('当前工作区尚未初始化 Git 仓库');
  const paths = args.paths.map(normalizeGitPath).filter(Boolean);
  if (!paths.length) return webGitStatus({ handle: args.handle, config: args.config }, fs);

  const matrix = await fastWebGitStatusMatrix(args.handle, fs, {}, DIR);
  const rowByPath = new Map(matrix.map((row) => [normalizeGitPath(row[0]), row]));
  for (const filepath of paths) {
    const row = rowByPath.get(filepath);
    if (!row) continue;
    const [, head, , stage] = row;
    if (stage === 0) {
      // Untracked in index -> remove working tree file.
      await fs.promises.unlink(`${DIR}/${filepath}`).catch(() => undefined);
    } else if (head === 1 && stage === 1) {
      await git.checkout({ fs, dir: DIR, ref: 'HEAD', filepaths: [filepath], force: true });
    } else {
      // File has staged changes; restore working tree back to the staged blob.
      const stagedBytes = await readStageBlobBytes(fs, filepath);
      if (stagedBytes) {
        const parentDir = filepath.includes('/') ? `${DIR}/${filepath.slice(0, filepath.lastIndexOf('/'))}` : DIR;
        if (parentDir !== DIR) await fs.promises.mkdir(parentDir).catch(() => undefined);
        await fs.promises.writeFile(`${DIR}/${filepath}`, stagedBytes);
      }
    }
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    message: `已放弃 ${paths.length} 个文件的更改`,
  };
}

export async function webGitReadFileDiff(args: WebGitDiffArgs): Promise<WebGitDiffResult> {
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitReadFileDiff(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  const filepath = normalizeGitPath(args.path);
  if (!(await hasRepository(fs))) {
    const workdir = await readWorkdirText(fs, filepath);
    return {
      path: filepath,
      staged: false,
      original: '',
      modified: workdir.text,
      originalLabel: '空',
      modifiedLabel: `${filepath} (工作区)`,
    };
  }
  if (args.staged) {
    const [headBlob, stageBytes] = await Promise.all([
      readHeadBlobText(fs, filepath),
      readStageBlobBytes(fs, filepath),
    ]);
    return {
      path: filepath,
      staged: true,
      original: headBlob.text,
      modified: stageBytes ? UTF8_DECODER.decode(stageBytes) : '',
      originalLabel: headBlob.exists ? `${filepath} (HEAD)` : `${filepath} (新增)`,
      modifiedLabel: stageBytes ? `${filepath} (暂存区)` : `${filepath} (已删除)`,
    };
  }

  const [stageBytes, headBlob, workdir] = await Promise.all([
    readStageBlobBytes(fs, filepath),
    readHeadBlobText(fs, filepath),
    readWorkdirText(fs, filepath),
  ]);
  const hasStage = stageBytes !== null;
  const original = hasStage ? UTF8_DECODER.decode(stageBytes) : headBlob.text;
  const originalLabel = hasStage
    ? `${filepath} (暂存区)`
    : headBlob.exists
      ? `${filepath} (HEAD)`
      : `${filepath} (未跟踪)`;
  return {
    path: filepath,
    staged: false,
    original,
    modified: workdir.text,
    originalLabel,
    modifiedLabel: workdir.exists ? `${filepath} (工作区)` : `${filepath} (已删除)`,
  };
}

/**
 * Inspects changed files for a specific commit using tree-vs-tree OID pruning
 * (unchanged subtrees are skipped in O(1) without reading blobs).
 */
export async function webGitCommitFiles(args: WebGitCommitFilesArgs): Promise<WebGitCommitFilesResult> {
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitCommitFiles(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  const cache: Record<string, unknown> = {};
  const { commit } = await git.readCommit({ fs, dir: DIR, oid: args.oid, cache });
  const parentOid = commit.parent[0] ?? null;
  const files: GitFileChange[] = [];

  if (parentOid) {
    await git.walk({
      fs,
      dir: DIR,
      cache,
      trees: [git.TREE({ ref: parentOid }), git.TREE({ ref: args.oid })],
      map: async (filepath, [before, after]) => {
        if (filepath === '.') return undefined;
        const beforeOid = before ? await before.oid() : null;
        const afterOid = after ? await after.oid() : null;
        if (beforeOid === afterOid) return null;
        const type = after ? await after.type() : before ? await before.type() : null;
        if (type === 'tree') return undefined;
        files.push({
          path: normalizeGitPath(filepath),
          status: !beforeOid ? 'A' : !afterOid ? 'D' : 'M',
        });
        return null;
      },
    });
  } else {
    await git.walk({
      fs,
      dir: DIR,
      cache,
      trees: [git.TREE({ ref: args.oid })],
      map: async (filepath, [entry]) => {
        if (filepath === '.' || !entry) return undefined;
        const type = await entry.type();
        if (type === 'tree') return undefined;
        files.push({ path: normalizeGitPath(filepath), status: 'A' });
        return null;
      },
    });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    oid: args.oid,
    shortOid: args.oid.slice(0, 7),
    parentOid,
    message: (commit.message || '').trim() || '(无提交说明)',
    author: commit.author?.name || 'Unknown',
    email: commit.author?.email || '',
    timestamp: (commit.author?.timestamp ?? 0) * 1000,
    files,
  };
}

/** Reads before/after UTF-8 text of a file at a specific commit vs its parent for Monaco Diff. */
export async function webGitCommitFileDiff(args: WebGitCommitFileDiffArgs): Promise<WebGitDiffResult> {
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitCommitFileDiff(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  const cache: Record<string, unknown> = {};
  const filepath = normalizeGitPath(args.path);
  let parentOid = args.parentOid ?? null;
  if (args.parentOid === undefined) {
    const { commit } = await git.readCommit({ fs, dir: DIR, oid: args.oid, cache });
    parentOid = commit.parent[0] ?? null;
  }

  const readAtCommit = async (commitOid: string | null): Promise<{ exists: boolean; text: string }> => {
    if (!commitOid) return { exists: false, text: '' };
    try {
      const { blob } = await git.readBlob({ fs, dir: DIR, oid: commitOid, filepath, cache });
      return { exists: true, text: UTF8_DECODER.decode(blob) };
    } catch {
      return { exists: false, text: '' };
    }
  };

  const [before, after] = await Promise.all([readAtCommit(parentOid), readAtCommit(args.oid)]);
  const shortOid = args.oid.slice(0, 7);
  const shortParent = parentOid ? parentOid.slice(0, 7) : '空';
  return {
    path: filepath,
    staged: false,
    original: before.text,
    modified: after.text,
    originalLabel: before.exists ? `${filepath} (${shortParent})` : `${filepath} (新增前)`,
    modifiedLabel: after.exists ? `${filepath} (${shortOid})` : `${filepath} (已删除)`,
  };
}

export async function webGitCheckoutBranch(args: WebGitCheckoutArgs): Promise<WebGitStatusResult> {
  invalidateChangedPathsCache(args.handle);
  if (isWasmGitFsaAvailable()) {
    try {
      return await wasmGitCheckoutBranch(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  if (!(await hasRepository(fs))) throw new Error('当前工作区尚未初始化 Git 仓库');
  const branch = args.branch.trim();
  if (!branch) throw new Error('请输入分支名称');
  if (args.create) {
    await git.branch({ fs, dir: DIR, ref: branch, checkout: true });
  } else {
    const before = await webGitStatus({ handle: args.handle, config: args.config }, fs);
    if (!before.clean) throw new Error('当前工作区存在未提交变更，请先提交或放弃后再切换分支');
    await git.checkout({ fs, dir: DIR, ref: branch });
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: { ...args.config, branch } }, fs)),
    message: args.create ? `已创建并切换到分支 ${branch}` : `已切换到分支 ${branch}`,
  };
}

export async function webGitFetch(
  args: WebGitFetchArgs,
  companionHttp?: CompanionHttpInvoker,
): Promise<WebGitStatusResult> {
  const fs = webFs(args.handle);
  const remoteUrl = args.config.remoteUrl.trim();
  const mode = resolveWebGitTransportMode(remoteUrl, {
    companionAvailable: Boolean(args.config.useCompanion && companionHttp),
    ...(args.config.corsProxy ? { corsProxy: args.config.corsProxy } : {}),
  });

  if (mode === 'direct-api') {
    const directRemote = detectDirectGitApiRemote(remoteUrl)!;
    const hasRepo = await hasRepository(fs);
    const branch =
      (hasRepo ? await git.currentBranch({ fs, dir: DIR, fullname: false }).catch(() => null) : null) ||
      args.config.branch ||
      'main';
    const apiResult = await directApiFetch(fs, {
      remote: directRemote,
      branch,
      ...(args.config.token ? { token: args.config.token } : {}),
    });
    const status = await webGitStatus({ handle: args.handle, config: args.config }, fs);
    return {
      ...status,
      branch: apiResult.branch,
      ahead: apiResult.ahead,
      behind: apiResult.behind,
      lastSync: Date.now(),
      message: apiResult.message,
    };
  }

  if (!(await hasRepository(fs))) throw new Error('当前工作区不是 Git 仓库');
  const before = await webGitStatus({ handle: args.handle, config: args.config }, fs);
  const branch = before.branch || args.config.branch || 'main';
  await fetchRemote(args.config, fs, branch, companionHttp);
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    lastSync: Date.now(),
    message: '已获取远程更新',
  };
}

export async function webGitCommit(args: WebGitCommitArgs): Promise<WebGitStatusResult> {
  invalidateChangedPathsCache(args.handle);
  if (isWasmGitFsaAvailable() && !args.config.remoteUrl.trim()) {
    try {
      return await wasmGitCommit(args);
    } catch {
      // Fall back to isomorphic-git on WASM error.
    }
  }
  const fs = webFs(args.handle);
  const cache: Record<string, unknown> = {};
  if (!(await hasRepository(fs))) {
    await webGitInit({ handle: args.handle, defaultBranch: args.config.branch || 'main' });
  }
  await ensureOrigin(fs, args.config.remoteUrl.trim());
  const conflicts = await readGitWorkspaceConflicts(fs, cache);
  if (conflicts.length) throw new Error(`存在 Git 冲突，请先处理：${conflicts.join('、')}`);

  let stagedCount: number;
  if (args.stagedOnly) {
    const matrix = await fastWebGitStatusMatrix(args.handle, fs, cache, DIR);
    stagedCount = classifyStatusMatrix(matrix).staged.length;
  } else {
    stagedCount = await stageGitWorkspaceChanges(fs, () => {}, cache, args.handle);
  }
  if (stagedCount > 0) {
    const localName = (await git.getConfig({ fs, dir: DIR, path: 'user.name' }).catch(() => null)) ?? '';
    const localEmail = (await git.getConfig({ fs, dir: DIR, path: 'user.email' }).catch(() => null)) ?? '';
    const author = {
      name: localName || args.globalName || DEFAULT_AUTHOR.name,
      email: localEmail || args.globalEmail || DEFAULT_AUTHOR.email,
    };
    await git.commit({ fs, dir: DIR, message: args.message, author, cache });
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    message: stagedCount ? '提交完成' : '没有需要提交的变更',
  };
}

export async function webGitPull(
  args: WebGitPullArgs,
  companionHttp?: CompanionHttpInvoker,
): Promise<WebGitStatusResult> {
  invalidateChangedPathsCache(args.handle);
  const fs = webFs(args.handle);
  const remoteUrl = args.config.remoteUrl.trim();
  const mode = resolveWebGitTransportMode(remoteUrl, {
    companionAvailable: Boolean(args.config.useCompanion && companionHttp),
    ...(args.config.corsProxy ? { corsProxy: args.config.corsProxy } : {}),
  });

  if (mode === 'direct-api') {
    const directRemote = detectDirectGitApiRemote(remoteUrl)!;
    const hasRepo = await hasRepository(fs);
    const branch =
      (hasRepo ? await git.currentBranch({ fs, dir: DIR, fullname: false }).catch(() => null) : null) ||
      args.config.branch ||
      'main';
    const apiResult = await directApiPullOrClone(fs, {
      remote: directRemote,
      branch,
      ...(args.config.token ? { token: args.config.token } : {}),
    });
    const status = await webGitStatus({ handle: args.handle, config: args.config }, fs);
    return {
      ...status,
      branch: apiResult.branch,
      ahead: apiResult.ahead,
      behind: apiResult.behind,
      lastSync: Date.now(),
      message: apiResult.message,
    };
  }

  if (!(await hasRepository(fs))) throw new Error('当前工作区不是 Git 仓库，请先初始化提交或克隆');
  if (!(await hasHead(fs))) throw new Error('当前仓库还没有本地提交；远程已有内容时请在空目录中克隆');
  const before = await webGitStatus({ handle: args.handle, config: args.config }, fs);
  if (!before.clean) throw new Error('工作区存在未提交变更或冲突，请先处理后再拉取');
  const branch = before.branch || args.config.branch || 'main';
  await fetchRemote(args.config, fs, branch, companionHttp);
  const divergence = await readAheadBehind(fs, branch);
  if (divergence.diverged) {
    throw new Error('本地与远程分支已经分叉，Web Lite 不会自动合并；请在 Code 版处理后再同步');
  }
  if (divergence.behind > 0) {
    const { httpClient, corsProxy } = resolveHttpOptions(args.config, companionHttp);
    try {
      await git.pull({
        fs,
        http: httpClient,
        dir: DIR,
        remote: 'origin',
        ref: branch,
        singleBranch: true,
        fastForwardOnly: true,
        onAuth: auth(args.config),
        author: DEFAULT_AUTHOR,
        ...(corsProxy ? { corsProxy } : {}),
      });
    } catch (error) {
      throw formatWebGitNetworkError(error, args.config.remoteUrl);
    }
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    lastSync: Date.now(),
    message: divergence.behind ? '拉取完成' : '已经是最新版本',
  };
}

export async function webGitPush(
  args: WebGitPushArgs,
  companionHttp?: CompanionHttpInvoker,
): Promise<WebGitStatusResult> {
  const fs = webFs(args.handle);
  const remoteUrl = args.config.remoteUrl.trim();
  const mode = resolveWebGitTransportMode(remoteUrl, {
    companionAvailable: Boolean(args.config.useCompanion && companionHttp),
    ...(args.config.corsProxy ? { corsProxy: args.config.corsProxy } : {}),
  });

  if (mode === 'direct-api') {
    const directRemote = detectDirectGitApiRemote(remoteUrl)!;
    const hasRepo = await hasRepository(fs);
    const branch =
      (hasRepo ? await git.currentBranch({ fs, dir: DIR, fullname: false }).catch(() => null) : null) ||
      args.config.branch ||
      'main';
    const identity = hasRepo ? await webGitReadIdentity(args.handle).catch(() => null) : null;
    const latestCommit = hasRepo ? (await readRecentCommits(fs, 1))[0] : undefined;
    const apiResult = await directApiPush(fs, {
      remote: directRemote,
      branch,
      ...(args.config.token ? { token: args.config.token } : {}),
      authorName: identity?.localName || DEFAULT_AUTHOR.name,
      authorEmail: identity?.localEmail || DEFAULT_AUTHOR.email,
      ...(latestCommit?.message ? { commitMessage: latestCommit.message } : {}),
    });
    const status = await webGitStatus({ handle: args.handle, config: args.config }, fs);
    return {
      ...status,
      branch: apiResult.branch,
      ahead: apiResult.ahead,
      behind: apiResult.behind,
      lastSync: Date.now(),
      message: apiResult.message,
    };
  }

  if (!(await hasRepository(fs))) throw new Error('当前工作区不是 Git 仓库，请先初始化提交');
  const before = await webGitStatus({ handle: args.handle, config: args.config }, fs);
  if (!before.clean) throw new Error('工作区存在未提交变更或冲突，请先处理后再推送');
  const branch = before.branch || args.config.branch || 'main';
  await fetchRemote(args.config, fs, branch, companionHttp).catch((error) => {
    if (!isMissingRemoteBranch(error)) throw error;
  });
  const divergence = await readAheadBehind(fs, branch);
  if (divergence.behind > 0) throw new Error('远程包含本地尚未拉取的提交，请先拉取；不会执行强制推送');
  const { httpClient, corsProxy } = resolveHttpOptions(args.config, companionHttp);
  try {
    await git.push({
      fs,
      http: httpClient,
      dir: DIR,
      remote: 'origin',
      ref: branch,
      onAuth: auth(args.config),
      ...(corsProxy ? { corsProxy } : {}),
    });
  } catch (error) {
    throw formatWebGitNetworkError(error, args.config.remoteUrl);
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    lastSync: Date.now(),
    message: '推送完成',
  };
}

export async function webGitClone(
  args: WebGitCloneArgs,
  companionHttp?: CompanionHttpInvoker,
): Promise<WebGitStatusResult> {
  const remoteUrl = args.config.remoteUrl.trim();
  if (!remoteUrl) throw new Error('请填写 Git 远程仓库地址');
  const fs = webFs(args.handle);
  const mode = resolveWebGitTransportMode(remoteUrl, {
    companionAvailable: Boolean(args.config.useCompanion && companionHttp),
    ...(args.config.corsProxy ? { corsProxy: args.config.corsProxy } : {}),
  });

  if (mode === 'direct-api') {
    const directRemote = detectDirectGitApiRemote(remoteUrl)!;
    const branch = args.config.branch?.trim() || 'main';
    const apiResult = await directApiPullOrClone(fs, {
      remote: directRemote,
      branch,
      isClone: true,
      ...(args.config.token ? { token: args.config.token } : {}),
    });
    if (!(await hasRepository(fs))) {
      await webGitInit({ handle: args.handle, defaultBranch: branch });
    }
    await ensureOrigin(fs, remoteUrl);
    return {
      ...(await webGitStatus({ handle: args.handle, config: { ...args.config, branch } }, fs)),
      lastSync: Date.now(),
      message: apiResult.message,
    };
  }

  const { httpClient, corsProxy } = resolveHttpOptions(args.config, companionHttp);
  try {
    await git.clone({
      fs,
      http: httpClient,
      dir: DIR,
      url: remoteUrl,
      ref: args.config.branch || undefined,
      singleBranch: true,
      onAuth: auth(args.config),
      ...(corsProxy ? { corsProxy } : {}),
    });
  } catch (error) {
    throw formatWebGitNetworkError(error, remoteUrl);
  }
  return {
    ...(await webGitStatus({ handle: args.handle, config: args.config }, fs)),
    lastSync: Date.now(),
    message: '克隆完成',
  };
}
