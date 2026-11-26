import type {
  GitCommitSummary,
  GitFileChange,
  GitRemoteInfo,
  WebGitCheckoutArgs,
  WebGitCommitArgs,
  WebGitCommitFileDiffArgs,
  WebGitCommitFilesArgs,
  WebGitCommitFilesResult,
  WebGitDiffArgs,
  WebGitDiffResult,
  WebGitDiscardArgs,
  WebGitInitArgs,
  WebGitStageArgs,
  WebGitStatusArgs,
  WebGitStatusResult,
  WebGitUnstageArgs,
} from './webGitOperations';
import { createWasmGitFsaHost, type FsaHost } from './wasmGitFsaHost';

interface WasmGitModule {
  fsaRoot: string;
  fsaMount(host: FsaHost): void;
  fsaInvalidateWorkingTree(): void;
  fsaClearAll(): void;
  callMain(args: string[]): Promise<number>;
  callAnhJson<T>(fnName: string, argTypes: ReadonlyArray<'string' | 'number'>, args: readonly unknown[]): Promise<T>;
}

type WasmGitModuleFactory = (options?: Record<string, unknown>) => Promise<WasmGitModule>;

interface RawAnhStatusResponse {
  error?: string;
  repository?: boolean;
  branch?: string;
  hasHead?: boolean;
  ahead?: number;
  behind?: number;
  diverged?: boolean;
  staged?: GitFileChange[];
  unstaged?: GitFileChange[];
  conflicts?: string[];
  branches?: string[];
  remotes?: GitRemoteInfo[];
  recentCommits?: GitCommitSummary[];
}

const REPO_MOUNT = '/repo';
const DEFAULT_AUTHOR = { name: 'ANH Lite', email: 'anh-lite@local' };

let modulePromise: Promise<WasmGitModule> | null = null;
let loadFailed = false;
let serialQueue: Promise<unknown> = Promise.resolve();
let activeHandle: FileSystemDirectoryHandle | null = null;
let activeHost: FsaHost | null = null;

/**
 * Returns true when the current JS runtime supports WebAssembly JSPI
 * (Chrome/Edge 137+, Node 24+, or Chromium with JSPI enabled).
 */
export function isWasmGitJspiSupported(): boolean {
  if (typeof WebAssembly === 'undefined') return false;
  const wa = WebAssembly as unknown as { Suspending?: unknown; promising?: unknown };
  return typeof wa.Suspending === 'function' && typeof wa.promising === 'function';
}

export function isWasmGitFsaAvailable(): boolean {
  return !loadFailed && isWasmGitJspiSupported();
}

async function loadWasmGitModule(): Promise<WasmGitModule> {
  if (modulePromise) return modulePromise;
  modulePromise = (async () => {
    const [factoryMod, wasmUrlMod] = await Promise.all([
      import('wasm-git-fsa/lg2_fsa_jspi.mjs'),
      import('wasm-git-fsa/lg2_fsa_jspi.wasm?url'),
    ]);
    const factory = factoryMod.default as unknown as WasmGitModuleFactory;
    const wasmUrl = wasmUrlMod.default;
    return await factory({
      locateFile: (filename: string) => (filename.endsWith('.wasm') ? wasmUrl : filename),
      print: () => {},
      printErr: () => {},
    });
  })().catch((error) => {
    modulePromise = null;
    loadFailed = true;
    throw error;
  });
  return modulePromise;
}

function enqueueSerialized<T>(task: () => Promise<T>): Promise<T> {
  const next = serialQueue.then(task, task);
  serialQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function withMountedRepo<T>(
  handle: FileSystemDirectoryHandle,
  fn: (mod: WasmGitModule, host: FsaHost) => Promise<T>,
  options: { preserveWorkingCache?: boolean } = {},
): Promise<T> {
  return enqueueSerialized(async () => {
    const mod = await loadWasmGitModule();
    if (activeHandle !== handle || !activeHost) {
      activeHandle = handle;
      activeHost = createWasmGitFsaHost(handle);
      mod.fsaMount(activeHost);
    } else if (!options.preserveWorkingCache) {
      activeHost.resetHandlesCache();
      mod.fsaInvalidateWorkingTree();
    }
    return fn(mod, activeHost);
  });
}

function assertNoError<T extends { error?: string }>(res: T): T {
  if (res.error) throw new Error(res.error);
  return res;
}

function toStatusResult(
  raw: RawAnhStatusResponse,
  remoteUrl: string,
  fallbackBranch: string | undefined,
  configShadowed: boolean,
): WebGitStatusResult {
  if (!raw.repository) {
    return {
      configured: !!remoteUrl,
      repository: false,
      branch: fallbackBranch || 'main',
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
  const staged = (raw.staged ?? []).slice().sort((a, b) => a.path.localeCompare(b.path));
  const unstaged = (raw.unstaged ?? []).slice().sort((a, b) => a.path.localeCompare(b.path));
  const conflicts = (raw.conflicts ?? []).slice().sort((a, b) => a.localeCompare(b));
  const fileSet = new Set<string>();
  for (const item of staged) fileSet.add(item.path);
  for (const item of unstaged) fileSet.add(item.path);
  const files = [...fileSet].sort((a, b) => a.localeCompare(b));
  const remotes = raw.remotes ?? [];
  const branch = raw.branch || fallbackBranch || 'main';
  const branches = raw.branches?.length ? raw.branches : [branch];
  return {
    configured: remotes.some((r) => r.name === 'origin') || !!remoteUrl,
    repository: true,
    branch,
    ahead: raw.ahead ?? 0,
    behind: raw.behind ?? 0,
    diverged: raw.diverged ?? false,
    changed: files.length,
    clean: files.length === 0 && conflicts.length === 0,
    files,
    staged,
    unstaged,
    conflicts,
    branches,
    remotes,
    recentCommits: raw.recentCommits ?? [],
    hasHead: raw.hasHead ?? false,
    ...(configShadowed ? { configShadowed: true } : {}),
  };
}

export function invalidateWasmGitSession(handle?: FileSystemDirectoryHandle): void {
  if (!handle || activeHandle === handle) {
    activeHandle = null;
    activeHost = null;
  }
}

export async function wasmGitInit(args: WebGitInitArgs): Promise<void> {
  await withMountedRepo(args.handle, async (mod) => {
    const res = await mod.callAnhJson<{ ok?: boolean; error?: string }>(
      'anh_git_init_json',
      ['string', 'string'],
      [REPO_MOUNT, args.defaultBranch || 'main'],
    );
    assertNoError(res);
  });
}

export async function wasmGitStatus(args: WebGitStatusArgs): Promise<WebGitStatusResult> {
  return withMountedRepo(args.handle, async (mod, host) => {
    const raw = await mod.callAnhJson<RawAnhStatusResponse>('anh_git_status_json', ['string'], [REPO_MOUNT]);
    assertNoError(raw);
    return toStatusResult(raw, args.config.remoteUrl, args.config.branch, host.wasGitConfigShadowed());
  });
}

export async function wasmGitChangedPaths(handle: FileSystemDirectoryHandle): Promise<string[]> {
  return withMountedRepo(handle, async (mod) => {
    const res = await mod.callAnhJson<{ paths?: string[]; error?: string }>(
      'anh_git_changed_paths_json',
      ['string'],
      [REPO_MOUNT],
    );
    assertNoError(res);
    return res.paths ?? [];
  });
}

export async function wasmGitStage(args: WebGitStageArgs): Promise<WebGitStatusResult> {
  const paths = (args.paths ?? []).map((p) => p.replace(/\\/g, '/').replace(/^\/+/, '')).filter(Boolean);
  return withMountedRepo(args.handle, async (mod, host) => {
    const res = await mod.callAnhJson<{ ok?: boolean; error?: string }>(
      'anh_git_stage_json',
      ['string', 'string'],
      [REPO_MOUNT, paths.join('\n')],
    );
    assertNoError(res);
    const raw = await mod.callAnhJson<RawAnhStatusResponse>('anh_git_status_json', ['string'], [REPO_MOUNT]);
    assertNoError(raw);
    return {
      ...toStatusResult(raw, args.config.remoteUrl, args.config.branch, host.wasGitConfigShadowed()),
      message: paths.length ? `已暂存 ${paths.length} 个文件` : '已暂存全部更改',
    };
  });
}

export async function wasmGitUnstage(args: WebGitUnstageArgs): Promise<WebGitStatusResult> {
  const paths = (args.paths ?? []).map((p) => p.replace(/\\/g, '/').replace(/^\/+/, '')).filter(Boolean);
  return withMountedRepo(args.handle, async (mod, host) => {
    const res = await mod.callAnhJson<{ ok?: boolean; error?: string }>(
      'anh_git_unstage_json',
      ['string', 'string'],
      [REPO_MOUNT, paths.join('\n')],
    );
    assertNoError(res);
    const raw = await mod.callAnhJson<RawAnhStatusResponse>('anh_git_status_json', ['string'], [REPO_MOUNT]);
    assertNoError(raw);
    return {
      ...toStatusResult(raw, args.config.remoteUrl, args.config.branch, host.wasGitConfigShadowed()),
      message: paths.length ? `已取消暂存 ${paths.length} 个文件` : '已取消全部暂存',
    };
  });
}

export async function wasmGitDiscard(args: WebGitDiscardArgs): Promise<WebGitStatusResult> {
  const paths = args.paths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, '')).filter(Boolean);
  return withMountedRepo(args.handle, async (mod, host) => {
    if (paths.length) {
      const res = await mod.callAnhJson<{ ok?: boolean; error?: string }>(
        'anh_git_discard_json',
        ['string', 'string'],
        [REPO_MOUNT, paths.join('\n')],
      );
      assertNoError(res);
    }
    const raw = await mod.callAnhJson<RawAnhStatusResponse>('anh_git_status_json', ['string'], [REPO_MOUNT]);
    assertNoError(raw);
    return {
      ...toStatusResult(raw, args.config.remoteUrl, args.config.branch, host.wasGitConfigShadowed()),
      message: `已放弃 ${paths.length} 个文件的更改`,
    };
  });
}

export async function wasmGitCommit(args: WebGitCommitArgs): Promise<WebGitStatusResult> {
  return withMountedRepo(args.handle, async (mod, host) => {
    const res = await mod.callAnhJson<{ committed?: boolean; oid?: string; error?: string }>(
      'anh_git_commit_json',
      ['string', 'string', 'string', 'string', 'number'],
      [
        REPO_MOUNT,
        args.message || 'Commit from ANH Lite',
        args.globalName || DEFAULT_AUTHOR.name,
        args.globalEmail || DEFAULT_AUTHOR.email,
        args.stagedOnly ? 1 : 0,
      ],
    );
    assertNoError(res);
    const raw = await mod.callAnhJson<RawAnhStatusResponse>('anh_git_status_json', ['string'], [REPO_MOUNT]);
    assertNoError(raw);
    return {
      ...toStatusResult(raw, args.config.remoteUrl, args.config.branch, host.wasGitConfigShadowed()),
      message: res.committed ? '提交完成' : '没有需要提交的变更',
    };
  });
}

export async function wasmGitCheckoutBranch(args: WebGitCheckoutArgs): Promise<WebGitStatusResult> {
  const branch = args.branch.trim();
  if (!branch) throw new Error('分支名称不能为空');
  return withMountedRepo(args.handle, async (mod, host) => {
    const res = await mod.callAnhJson<{ ok?: boolean; error?: string }>(
      'anh_git_checkout_json',
      ['string', 'string', 'number'],
      [REPO_MOUNT, branch, args.create ? 1 : 0],
    );
    assertNoError(res);
    const raw = await mod.callAnhJson<RawAnhStatusResponse>('anh_git_status_json', ['string'], [REPO_MOUNT]);
    assertNoError(raw);
    return {
      ...toStatusResult(raw, args.config.remoteUrl, branch, host.wasGitConfigShadowed()),
      message: args.create ? `已创建并切换到分支 ${branch}` : `已切换到分支 ${branch}`,
    };
  });
}

export async function wasmGitReadFileDiff(args: WebGitDiffArgs): Promise<WebGitDiffResult> {
  const filepath = args.path.replace(/\\/g, '/').replace(/^\/+/, '');
  return withMountedRepo(args.handle, async (mod) => {
    const res = await mod.callAnhJson<WebGitDiffResult & { error?: string }>(
      'anh_git_diff_json',
      ['string', 'string', 'number'],
      [REPO_MOUNT, filepath, args.staged ? 1 : 0],
    );
    return assertNoError(res);
  });
}

export async function wasmGitCommitFiles(args: WebGitCommitFilesArgs): Promise<WebGitCommitFilesResult> {
  return withMountedRepo(
    args.handle,
    async (mod) => {
      const res = await mod.callAnhJson<WebGitCommitFilesResult & { error?: string }>(
        'anh_git_commit_files_json',
        ['string', 'string'],
        [REPO_MOUNT, args.oid],
      );
      return assertNoError(res);
    },
    { preserveWorkingCache: true },
  );
}

export async function wasmGitCommitFileDiff(args: WebGitCommitFileDiffArgs): Promise<WebGitDiffResult> {
  const filepath = args.path.replace(/\\/g, '/').replace(/^\/+/, '');
  return withMountedRepo(
    args.handle,
    async (mod) => {
      const res = await mod.callAnhJson<WebGitDiffResult & { error?: string }>(
        'anh_git_commit_file_diff_json',
        ['string', 'string', 'string', 'string'],
        [REPO_MOUNT, args.oid, args.parentOid ?? '', filepath],
      );
      return assertNoError(res);
    },
    { preserveWorkingCache: true },
  );
}

/** Run any full libgit2 CLI subcommand (e.g. `['stash', 'list']`, `['blame', 'ch1.md']`, `['merge', ...]`). */
export async function wasmGitRunCli(handle: FileSystemDirectoryHandle, cliArgs: string[]): Promise<number> {
  return withMountedRepo(handle, async (mod) => {
    return mod.callMain(['--git-dir', `${REPO_MOUNT}/.git`, ...cliArgs]);
  });
}
