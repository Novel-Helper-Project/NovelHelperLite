import { computed, reactive, watch } from 'vue';
import type * as vscode from 'vscode';
import { Notify } from 'quasar';
import Fs from 'src/services/filesystem';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { invalidateRoleHighlights } from 'src/services/roleHighlight';
import { useWorkspaceStore } from 'src/stores/workspace';
import { commands, window as codeWindow } from 'src/services/codeApi';
import { createCodeStatusBarItem } from 'src/services/codeStatusBar';
import { registerEditorContributions } from 'src/services/codeMenus';
import { gitBadgeCount } from 'src/services/gitBadgeState';
import { probeGitCompanionExtension } from 'src/services/webGitCompanionBridge';
import {
  checkoutGitBranch,
  cloneGitWorkspace,
  commitGitWorkspace,
  discardGitFiles,
  fetchGitWorkspace,
  getGitStatus,
  initGitWorkspace,
  loadGitSyncConfig,
  probeWorkspaceHasDotGit,
  pullGitWorkspace,
  pushGitWorkspace,
  readGitCommitFileDiff,
  readGitCommitFiles,
  readGitFileDiff,
  saveGitSyncConfig,
  setGitWorkspaceRoot,
  stageGitFiles,
  unstageGitFiles,
  type GitSyncConfig,
  type GitSyncStatus,
  type WebGitCommitFilesResult,
} from 'src/services/gitSync';

export const gitConfig = reactive<GitSyncConfig>({
  remoteUrl: '',
  branch: 'main',
  token: '',
  corsProxy: '',
});

export const gitStatus = reactive<GitSyncStatus>({
  configured: false,
  repository: false,
  branch: 'main',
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
});

export const gitWorkbench = reactive({
  busy: false,
  loading: false,
  lastError: '',
});

export const gitTotalChanges = computed(() => {
  if (!gitStatus.repository) return 0;
  const staged = gitStatus.staged?.length ?? 0;
  const unstaged = gitStatus.unstaged?.length ?? 0;
  const conflicts = gitStatus.conflicts?.length ?? 0;
  if (staged + unstaged + conflicts > 0) return staged + unstaged + conflicts;
  return gitStatus.changed ?? 0;
});

let bound = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let refreshInFlight: Promise<GitSyncStatus> | null = null;
let refreshInFlightGeneration = -1;
let queuedRefresh = false;
let queuedReloadConfig = false;
let workspaceGeneration = 0;
let branchStatusItem: vscode.StatusBarItem | undefined;
let syncStatusItem: vscode.StatusBarItem | undefined;

function emptyGitStatus(): GitSyncStatus {
  return {
    configured: false,
    repository: false,
    branch: 'main',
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
    diverged: false,
    configShadowed: false,
  };
}

function resetGitWorkbenchForWorkspace(): void {
  workspaceGeneration++;
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
  }
  refreshInFlight = null;
  refreshInFlightGeneration = -1;
  queuedRefresh = false;
  queuedReloadConfig = false;
  gitWorkbench.loading = false;
  gitConfig.remoteUrl = '';
  gitConfig.branch = 'main';
  gitConfig.token = '';
  gitConfig.corsProxy = '';
  gitWorkbench.lastError = '';
  applyStatus(emptyGitStatus());
}

function applyStatus(next: GitSyncStatus) {
  gitStatus.configured = next.configured;
  gitStatus.repository = next.repository ?? false;
  gitStatus.branch = next.branch || gitConfig.branch || 'main';
  gitStatus.ahead = next.ahead ?? 0;
  gitStatus.behind = next.behind ?? 0;
  gitStatus.changed = next.changed ?? 0;
  gitStatus.clean = next.clean ?? gitStatus.changed === 0;
  gitStatus.files = next.files ?? [];
  gitStatus.staged = next.staged ?? [];
  gitStatus.unstaged = next.unstaged ?? [];
  gitStatus.conflicts = next.conflicts ?? [];
  gitStatus.branches = next.branches ?? [];
  gitStatus.remotes = next.remotes ?? [];
  gitStatus.recentCommits = next.recentCommits ?? [];
  gitStatus.hasHead = next.hasHead ?? false;
  gitStatus.diverged = next.diverged ?? false;
  gitStatus.configShadowed = next.configShadowed ?? false;
  if (next.lastSync !== undefined) gitStatus.lastSync = next.lastSync;
  if (next.message !== undefined) gitStatus.message = next.message;
  else delete gitStatus.message;

  const originRemote = gitStatus.remotes.find((r) => r.name === 'origin')?.url;
  if (originRemote && !gitConfig.remoteUrl) {
    gitConfig.remoteUrl = originRemote;
  }
  if (gitStatus.branch) {
    gitConfig.branch = gitStatus.branch;
  }
  gitBadgeCount.value = gitTotalChanges.value;
  updateStatusBar();
}

function updateStatusBar() {
  if (!branchStatusItem || !syncStatusItem) return;
  const store = useWorkspaceStore();
  if (!store.state.rootEntry) {
    branchStatusItem.hide();
    syncStatusItem.hide();
    return;
  }
  if (!gitStatus.repository) {
    if (gitWorkbench.loading) {
      branchStatusItem.text = '$(sync~spin) Git';
      branchStatusItem.tooltip = '正在检测工作区 Git 仓库状态…';
      branchStatusItem.command = 'git.openView';
      branchStatusItem.show();
      syncStatusItem.hide();
      return;
    }
    branchStatusItem.text = '$(git-branch) 初始化 Git';
    branchStatusItem.tooltip = '当前工作区尚未初始化 Git 仓库，点击初始化';
    branchStatusItem.command = 'git.init';
    branchStatusItem.show();
    syncStatusItem.hide();
    return;
  }

  const branch = gitStatus.branch || 'main';
  const dirtyMark = gitTotalChanges.value > 0 ? '*' : '';
  branchStatusItem.text = `$(git-branch) ${branch}${dirtyMark}`;
  branchStatusItem.tooltip = `当前分支：${branch}（点击切换或创建分支）`;
  branchStatusItem.command = 'git.checkout';
  branchStatusItem.show();

  if (gitWorkbench.busy || gitWorkbench.loading) {
    syncStatusItem.text = '$(sync~spin)';
    syncStatusItem.tooltip = gitWorkbench.busy ? '正在执行 Git 操作...' : '正在扫描 Git 状态...';
  } else {
    syncStatusItem.text = `$(sync) ${gitStatus.behind}↓ ${gitStatus.ahead}↑`;
    syncStatusItem.tooltip = gitStatus.configured
      ? `同步更改（落后 ${gitStatus.behind}，领先 ${gitStatus.ahead}）`
      : '打开源代码管理配置远程仓库';
  }
  syncStatusItem.command = gitStatus.configured ? 'git.sync' : 'git.openView';
  syncStatusItem.show();
}

export async function refreshGitState(options: { reloadConfig?: boolean } = {}): Promise<GitSyncStatus> {
  if (refreshInFlight && refreshInFlightGeneration === workspaceGeneration) {
    queuedRefresh = true;
    if (options.reloadConfig) queuedReloadConfig = true;
    return refreshInFlight;
  }
  const generation = workspaceGeneration;
  refreshInFlightGeneration = generation;
  gitWorkbench.loading = true;
  updateStatusBar();
  let job: Promise<GitSyncStatus> | null = null;
  job = (async () => {
    try {
      const store = useWorkspaceStore();
      setGitWorkspaceRoot(store.state.rootEntry, store.state.workspaceId);
      if (options.reloadConfig) {
        const saved = await loadGitSyncConfig();
        if (generation !== workspaceGeneration) return { ...gitStatus };
        gitConfig.remoteUrl = saved.remoteUrl || '';
        gitConfig.branch = saved.branch || 'main';
        gitConfig.token = saved.token || '';
        gitConfig.corsProxy = saved.corsProxy || '';
      }
      if (store.state.rootEntry && !gitStatus.repository) {
        const hasDotGit = await probeWorkspaceHasDotGit(store.state.rootEntry);
        if (generation !== workspaceGeneration) return { ...gitStatus };
        if (hasDotGit) {
          gitStatus.repository = true;
          updateStatusBar();
        }
      }
      const next = await getGitStatus();
      if (generation !== workspaceGeneration) return { ...gitStatus };
      gitWorkbench.lastError = next.error || '';
      applyStatus(next);
      return next;
    } catch (error) {
      if (generation !== workspaceGeneration) return { ...gitStatus };
      gitWorkbench.lastError = error instanceof Error ? error.message : String(error);
      updateStatusBar();
      return { ...gitStatus };
    } finally {
      if (refreshInFlight === job) {
        refreshInFlight = null;
        refreshInFlightGeneration = -1;
      }
      if (generation === workspaceGeneration) {
        gitWorkbench.loading = false;
        updateStatusBar();
        if (queuedRefresh) {
          const reloadConfig = queuedReloadConfig;
          queuedRefresh = false;
          queuedReloadConfig = false;
          if (reloadConfig) {
            void refreshGitState({ reloadConfig: true });
          } else {
            scheduleGitRefresh(1200);
          }
        }
      }
    }
  })();
  refreshInFlight = job;
  return job;
}

export function scheduleGitRefresh(delayMs = 350): void {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    void refreshGitState();
  }, delayMs);
}

async function runGitAction<T>(
  action: () => Promise<T>,
  options: { successMessage?: string; reloadWorkspace?: boolean } = {},
): Promise<T | undefined> {
  if (gitWorkbench.busy) return undefined;
  gitWorkbench.busy = true;
  gitWorkbench.lastError = '';
  updateStatusBar();
  try {
    const result = await action();
    if (result && typeof result === 'object' && 'ahead' in result && 'behind' in result) {
      applyStatus(result as unknown as GitSyncStatus);
    }
    if (options.reloadWorkspace) {
      invalidateRoleHighlights();
      await useWorkspaceStore().reloadWorkspaceFilesFromDisk();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('git-sync-completed'));
      }
    }
    if (options.successMessage) {
      Notify.create({ type: 'positive', message: options.successMessage, timeout: 2500 });
    }
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    gitWorkbench.lastError = message;
    gitStatus.message = message;
    Notify.create({ type: 'negative', message, timeout: 6000 });
    return undefined;
  } finally {
    gitWorkbench.busy = false;
    updateStatusBar();
  }
}

export async function saveGitRemoteConfig(next?: Partial<GitSyncConfig>): Promise<void> {
  if (next) Object.assign(gitConfig, next);
  await saveGitSyncConfig({ ...gitConfig });
  await refreshGitState();
  Notify.create({ type: 'positive', message: 'Git 远程配置已保存', timeout: 2000 });
}

export function initGitRepoAction() {
  return runGitAction(() => initGitWorkspace({ ...gitConfig }), {
    successMessage: 'Git 仓库初始化完成',
  });
}

export function stageGitAction(paths?: string[]) {
  return runGitAction(() => stageGitFiles({ ...gitConfig }, paths));
}

export function unstageGitAction(paths?: string[]) {
  return runGitAction(() => unstageGitFiles({ ...gitConfig }, paths));
}

export function discardGitAction(paths: string[]) {
  return runGitAction(() => discardGitFiles({ ...gitConfig }, paths), {
    reloadWorkspace: true,
    successMessage: `已放弃 ${paths.length} 个文件的更改`,
  });
}

export function commitGitAction(message: string, stagedOnly = (gitStatus.staged?.length ?? 0) > 0) {
  const trimmed = message.trim();
  const commitMessage = trimmed || `Sync from ANH Lite ${new Date().toISOString()}`;
  return runGitAction(
    () => commitGitWorkspace({ ...gitConfig }, commitMessage, { stagedOnly }),
    { successMessage: '提交完成' },
  );
}

export function fetchGitAction() {
  return runGitAction(() => fetchGitWorkspace({ ...gitConfig }), {
    successMessage: '已获取远程更新',
  });
}

export function pullGitAction() {
  return runGitAction(
    async () => {
      const store = useWorkspaceStore();
      if (store.state.openFiles.some((file) => !file.diffData && !file.webviewId && !file.isSettings && file.content !== (file.savedContent ?? file.content))) {
        throw new Error('编辑器中有尚未保存的内容，请先保存再拉取');
      }
      return pullGitWorkspace({ ...gitConfig });
    },
    { reloadWorkspace: true, successMessage: '拉取完成' },
  );
}

export function pushGitAction() {
  return runGitAction(() => pushGitWorkspace({ ...gitConfig }), {
    successMessage: '推送完成',
  });
}

export function syncGitAction() {
  return runGitAction(
    async () => {
      const store = useWorkspaceStore();
      if (store.state.openFiles.some((file) => !file.diffData && !file.webviewId && !file.isSettings && file.content !== (file.savedContent ?? file.content))) {
        throw new Error('编辑器中有尚未保存的内容，请先保存再同步');
      }
      const afterPull = await pullGitWorkspace({ ...gitConfig });
      applyStatus(afterPull);
      if (afterPull.ahead > 0) {
        return pushGitWorkspace({ ...gitConfig });
      }
      return afterPull;
    },
    { reloadWorkspace: true, successMessage: 'Git 同步完成' },
  );
}

export function cloneGitAction() {
  return runGitAction(() => cloneGitWorkspace({ ...gitConfig }), {
    reloadWorkspace: true,
    successMessage: 'Git 克隆完成',
  });
}

export function checkoutBranchAction(branch: string, create = false) {
  return runGitAction(() => checkoutGitBranch({ ...gitConfig }, branch, create), {
    reloadWorkspace: true,
    successMessage: create ? `已创建并切换到分支 ${branch}` : `已切换到分支 ${branch}`,
  });
}

export async function openGitFileInEditor(relativePath: string): Promise<void> {
  const store = useWorkspaceStore();
  const root = store.state.rootEntry;
  if (!root) return;
  const entry = await resolveProjectEntry(root, relativePath);
  if (!entry || entry.kind !== 'file') {
    Notify.create({ type: 'warning', message: `文件不存在或已被删除：${relativePath}` });
    return;
  }
  const content = await Fs.readText(entry);
  store.upsertAndFocus({
    path: entry.path || relativePath,
    name: entry.name,
    content,
    savedContent: content,
    fsEntry: entry,
    workspaceRoot: root,
    handle: entry.webHandle?.kind === 'file' ? entry.webHandle : null,
    isImage: false,
  });
}

export async function openGitDiffTab(relativePath: string, staged: boolean): Promise<void> {
  try {
    const diff = await readGitFileDiff(relativePath, staged);
    const store = useWorkspaceStore();
    const basename = relativePath.split('/').pop() || relativePath;
    const tabPath = `__git_diff__:${staged ? 'staged' : 'working'}:${relativePath}`;
    const existing = store.state.openFiles.find((file) => file.path === tabPath);
    const diffData = {
      filePath: diff.path,
      staged: diff.staged,
      original: diff.original,
      modified: diff.modified,
      originalLabel: diff.originalLabel,
      modifiedLabel: diff.modifiedLabel,
    };
    if (existing) {
      existing.diffData = diffData;
      existing.content = diff.modified;
      existing.savedContent = diff.modified;
      store.upsertAndFocus(existing);
      return;
    }
    store.upsertAndFocus({
      path: tabPath,
      name: `${basename} (${staged ? '已暂存' : '工作区对比'})`,
      content: diff.modified,
      savedContent: diff.modified,
      isReadonly: true,
      isImage: false,
      diffData,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    Notify.create({ type: 'negative', message: `打开差异对比失败：${message}` });
  }
}

export async function loadGitCommitDetails(oid: string): Promise<WebGitCommitFilesResult> {
  return readGitCommitFiles(oid);
}

export async function openGitCommitFileDiffTab(
  oid: string,
  relativePath: string,
  parentOid?: string | null,
): Promise<void> {
  try {
    const diff = await readGitCommitFileDiff(oid, relativePath, parentOid);
    const store = useWorkspaceStore();
    const basename = relativePath.split('/').pop() || relativePath;
    const shortOid = oid.slice(0, 7);
    const tabPath = `__git_commit_diff__:${oid}:${relativePath}`;
    const existing = store.state.openFiles.find((file) => file.path === tabPath);
    const diffData = {
      filePath: diff.path,
      staged: false,
      original: diff.original,
      modified: diff.modified,
      originalLabel: diff.originalLabel,
      modifiedLabel: diff.modifiedLabel,
    };
    if (existing) {
      existing.diffData = diffData;
      existing.content = diff.modified;
      existing.savedContent = diff.modified;
      store.upsertAndFocus(existing);
      return;
    }
    store.upsertAndFocus({
      path: tabPath,
      name: `${basename} (${shortOid})`,
      content: diff.modified,
      savedContent: diff.modified,
      isReadonly: true,
      isImage: false,
      diffData,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    Notify.create({ type: 'negative', message: `打开历史差异对比失败：${message}` });
  }
}

export async function pickAndCheckoutBranch(): Promise<void> {
  if (!gitStatus.repository) {
    await initGitRepoAction();
    return;
  }
  const current = gitStatus.branch || 'main';
  const branches = gitStatus.branches?.length ? gitStatus.branches : [current];
  const createItem = {
    label: '$(add) 创建新分支...',
    description: '基于当前 HEAD 创建并切换',
    action: 'create' as const,
    branch: '',
  };
  const branchItems = branches.map((name) => ({
    label: `${name === current ? '$(check) ' : '$(git-branch) '}${name}`,
    description: name === current ? '当前分支' : '本地分支',
    action: 'checkout' as const,
    branch: name,
  }));
  const picked = await codeWindow.showQuickPick([createItem, ...branchItems], {
    placeHolder: '选择要切换的分支，或创建新分支',
  });
  if (!picked || Array.isArray(picked)) return;
  if (picked.action === 'create') {
    const newBranch = await codeWindow.showInputBox({
      prompt: '输入新分支名称',
      placeHolder: '例如：chapter-rewrite',
      validateInput: (value) => {
        const trimmed = value.trim();
        if (!trimmed) return '分支名不能为空';
        if (/[\s~^:?*[\]\\]/.test(trimmed)) return '分支名包含非法字符';
        return undefined;
      },
    });
    if (newBranch?.trim()) {
      await checkoutBranchAction(newBranch.trim(), true);
    }
    return;
  }
  if (picked.branch && picked.branch !== current) {
    await checkoutBranchAction(picked.branch, false);
  }
}

export function bindGitWorkbench(): void {
  if (bound) return;
  bound = true;

  branchStatusItem = createCodeStatusBarItem('workbench.git.branch', 1, 1000);
  syncStatusItem = createCodeStatusBarItem('workbench.git.sync', 1, 999);

  const store = useWorkspaceStore();
  watch(
    () => [store.state.rootEntry, store.state.workspaceId] as const,
    ([root, workspaceId]) => {
      resetGitWorkbenchForWorkspace();
      setGitWorkspaceRoot(root, workspaceId);
      if (!root) {
        return;
      }
      void refreshGitState({ reloadConfig: true });
    },
    { immediate: true },
  );

  if (typeof window !== 'undefined') {
    void probeGitCompanionExtension(250);
    window.addEventListener('workspace-files-changed', () => scheduleGitRefresh(1500));
    window.addEventListener('git-sync-completed', () => scheduleGitRefresh(250));
  }

  commands.registerCommand('git.openView', () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'git' }));
    }
  });
  commands.registerCommand('git.refresh', () => refreshGitState());
  commands.registerCommand('git.init', () => initGitRepoAction());
  commands.registerCommand('git.stageAll', () => stageGitAction());
  commands.registerCommand('git.unstageAll', () => unstageGitAction());
  commands.registerCommand('git.fetch', () => fetchGitAction());
  commands.registerCommand('git.pull', () => pullGitAction());
  commands.registerCommand('git.push', () => pushGitAction());
  commands.registerCommand('git.sync', () => syncGitAction());
  commands.registerCommand('git.checkout', () => pickAndCheckoutBranch());
  commands.registerCommand('git.createBranch', async () => {
    const name = await codeWindow.showInputBox({
      prompt: '输入新分支名称',
      placeHolder: '例如：draft-v2',
    });
    if (name?.trim()) await checkoutBranchAction(name.trim(), true);
  });
  commands.registerCommand('git.commit', async (message?: unknown) => {
    const text =
      typeof message === 'string' && message.trim()
        ? message
        : await codeWindow.showInputBox({
            prompt: '输入 Git 提交说明',
            placeHolder: '例如：完成第三章初稿',
          });
    if (text !== undefined) await commitGitAction(text);
  });
  commands.registerCommand('git.openFile', (path?: unknown) => {
    if (typeof path === 'string' && path) return openGitFileInEditor(path);
  });
  commands.registerCommand('git.openDiff', (path?: unknown, staged?: unknown) => {
    if (typeof path === 'string' && path) return openGitDiffTab(path, Boolean(staged));
  });

  registerEditorContributions({
    commands: [
      { command: 'git.refresh', title: '刷新源代码管理状态', category: 'Git' },
      { command: 'git.init', title: '初始化仓库', category: 'Git' },
      { command: 'git.stageAll', title: '暂存所有更改', category: 'Git' },
      { command: 'git.unstageAll', title: '取消暂存所有更改', category: 'Git' },
      { command: 'git.commit', title: '提交', category: 'Git' },
      { command: 'git.fetch', title: '获取 (Fetch)', category: 'Git' },
      { command: 'git.pull', title: '拉取 (Pull)', category: 'Git' },
      { command: 'git.push', title: '推送 (Push)', category: 'Git' },
      { command: 'git.sync', title: '同步更改 (Pull & Push)', category: 'Git' },
      { command: 'git.checkout', title: '切换分支...', category: 'Git' },
      { command: 'git.createBranch', title: '创建分支...', category: 'Git' },
    ],
  });
}
