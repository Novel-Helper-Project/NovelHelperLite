<template>
  <section class="scm-panel" aria-label="源代码管理">
    <!-- 未打开工作区 -->
    <div v-if="!hasWorkspace" class="scm-welcome">
      <p class="scm-welcome-text">尚未打开文件夹或写作工作区。打开工作区后即可使用完整的 Git 版本控制功能。</p>
      <button type="button" class="scm-primary-btn" @click="openWorkspace">
        打开工作区
      </button>
    </div>

    <!-- 工作区未初始化 Git -->
    <div v-else-if="!gitStatus.repository" class="scm-welcome">
      <p v-if="gitWorkbench.loading" class="scm-welcome-text">正在检测工作区 Git 仓库状态…</p>
      <p v-else class="scm-welcome-text">当前工作区尚未初始化 Git 仓库。初始化后即可追踪章节修改、查看差异对比并提交版本。</p>
      <div v-if="gitWorkbench.lastError" class="scm-error-banner" role="alert">
        {{ gitWorkbench.lastError }}
      </div>
      <button type="button" class="scm-primary-btn" :disabled="gitWorkbench.busy || gitWorkbench.loading" @click="handleInit">
        <span class="material-icons">add_circle_outline</span>
        <span>{{ gitWorkbench.busy ? '初始化中…' : '初始化仓库' }}</span>
      </button>

      <button type="button" class="scm-secondary-btn" @click="showCloneForm = !showCloneForm">
        <span class="material-icons">cloud_download</span>
        <span>{{ showCloneForm ? '收起克隆设置' : '从远程仓库克隆到空目录' }}</span>
      </button>

      <div v-if="showCloneForm" class="scm-remote-form">
        <label class="scm-field-label" for="git-clone-url">远程仓库 URL</label>
        <input
          id="git-clone-url"
          v-model="gitConfig.remoteUrl"
          class="scm-input"
          type="url"
          placeholder="https://github.com/user/repo.git"
        />
        <label class="scm-field-label" for="git-clone-branch">分支</label>
        <input
          id="git-clone-branch"
          v-model="gitConfig.branch"
          class="scm-input"
          type="text"
          placeholder="main"
        />
        <label class="scm-field-label" for="git-clone-token">访问令牌（可选，仅当前会话）</label>
        <input
          id="git-clone-token"
          v-model="gitConfig.token"
          class="scm-input"
          type="password"
          placeholder="HTTPS Token"
          autocomplete="off"
        />
        <template v-if="!isNativeAndroid">
          <label class="scm-field-label" for="git-clone-proxy">CORS 代理 URL（可选，非 GitHub/GitLab 无插件时填写）</label>
          <input
            id="git-clone-proxy"
            v-model="gitConfig.corsProxy"
            class="scm-input"
            type="url"
            placeholder="https://your-cors-proxy.example.com"
          />
        </template>
        <div class="scm-transport-pill" :class="`mode-${transportBadge.mode}`">
          {{ transportBadge.label }}
        </div>
        <button
          type="button"
          class="scm-primary-btn"
          :disabled="gitWorkbench.busy || !gitConfig.remoteUrl.trim()"
          @click="handleClone"
        >
          克隆到当前空目录
        </button>
      </div>
    </div>

    <!-- 已初始化 Git 仓库：VS Code 源代码管理布局 -->
    <template v-else>
      <!-- 顶部仓库工具条 -->
      <div class="scm-toolbar">
        <button
          type="button"
          class="scm-branch-chip"
          :title="`当前分支：${gitStatus.branch || 'main'}（点击切换或新建分支）`"
          @click="handleSwitchBranch"
        >
          <span class="codicon codicon-git-branch" aria-hidden="true" />
          <span class="scm-branch-name">{{ gitStatus.branch || 'main' }}</span>
          <span v-if="gitStatus.behind || gitStatus.ahead" class="scm-divergence">
            ↓{{ gitStatus.behind }} ↑{{ gitStatus.ahead }}
          </span>
        </button>

        <div class="scm-toolbar-actions">
          <button
            type="button"
            class="scm-icon-btn"
            title="刷新状态"
            aria-label="刷新状态"
            :disabled="gitWorkbench.busy"
            @click="handleRefresh"
          >
            <span class="material-icons" :class="{ spinning: gitWorkbench.loading }">refresh</span>
          </button>
          <button
            type="button"
            class="scm-icon-btn"
            title="获取远程更新 (Fetch)"
            aria-label="获取远程更新"
            :disabled="gitWorkbench.busy || !canSyncRemote"
            @click="handleFetch"
          >
            <span class="material-icons">cloud_download</span>
          </button>
          <button
            type="button"
            class="scm-icon-btn"
            title="拉取 (Pull)"
            aria-label="拉取"
            :disabled="gitWorkbench.busy || !canSyncRemote"
            @click="handlePull"
          >
            <span class="material-icons">south</span>
          </button>
          <button
            type="button"
            class="scm-icon-btn"
            title="推送 (Push)"
            aria-label="推送"
            :disabled="gitWorkbench.busy || !canSyncRemote"
            @click="handlePush"
          >
            <span class="material-icons">north</span>
          </button>
          <button
            type="button"
            class="scm-icon-btn"
            :class="{ 'is-active': remoteOpen }"
            title="远程仓库与凭据设置"
            aria-label="远程仓库与凭据设置"
            @click="remoteOpen = !remoteOpen"
          >
            <span class="material-icons">tune</span>
          </button>
        </div>
      </div>

      <!-- 提交说明输入框 + 提交 / 同步主按钮 -->
      <div class="scm-commit-box">
        <textarea
          v-model="commitMessage"
          class="scm-commit-input"
          rows="2"
          :placeholder="`消息（Ctrl+Enter 提交到 &quot;${gitStatus.branch || 'main'}&quot;）`"
          aria-label="提交消息"
          @keydown="handleCommitKeydown"
        />
        <div class="scm-commit-actions">
          <button
            v-if="hasPendingChanges"
            type="button"
            class="scm-primary-btn"
            :disabled="gitWorkbench.busy"
            @click="handleCommit"
          >
            <span class="material-icons">check</span>
            <span>{{ commitButtonLabel }}</span>
          </button>
          <button
            v-else-if="canSyncRemote && (gitStatus.ahead > 0 || gitStatus.behind > 0)"
            type="button"
            class="scm-primary-btn"
            :disabled="gitWorkbench.busy"
            @click="handleSync"
          >
            <span class="material-icons">sync</span>
            <span>同步更改 ↓{{ gitStatus.behind }} ↑{{ gitStatus.ahead }}</span>
          </button>
          <button
            v-else
            type="button"
            class="scm-primary-btn"
            disabled
          >
            <span class="material-icons">check</span>
            <span>提交</span>
          </button>
        </div>
        <div v-if="gitWorkbench.lastError" class="scm-error-banner" role="alert">
          {{ gitWorkbench.lastError }}
        </div>
        <div v-if="gitStatus.configShadowed" class="scm-shadow-hint" role="status">
          浏览器安全策略限制直接写入 .git/config：提交、暂存与分支已写入真实 .git，仓库配置已安全同步至工作区影子文件（novel-helper/.anh-fsdb/git-config.json）与浏览器存储，桌面端 Code 打开后会自动合并。
        </div>
      </div>

      <!-- 可滚动的变更 / 历史 / 远程分区 -->
      <div class="scm-sections">
        <!-- 合并冲突 -->
        <div v-if="conflicts.length" class="scm-section">
          <button type="button" class="scm-section-header" @click="conflictsOpen = !conflictsOpen">
            <span class="material-icons scm-chevron">{{ conflictsOpen ? 'expand_more' : 'chevron_right' }}</span>
            <span class="scm-section-title">合并更改</span>
            <span class="scm-count-badge is-conflict">{{ conflicts.length }}</span>
          </button>
          <div v-show="conflictsOpen" class="scm-file-list">
            <div
              v-for="path in conflicts"
              :key="`conflict:${path}`"
              class="scm-file-row"
              @click="openFile(path)"
            >
              <span class="scm-file-main" :title="path">
                <span class="scm-file-name">{{ fileName(path) }}</span>
                <span v-if="dirName(path)" class="scm-file-dir">{{ dirName(path) }}</span>
              </span>
              <span class="scm-status-letter status-C" title="存在冲突">C</span>
            </div>
          </div>
        </div>

        <!-- 暂存的更改 -->
        <div v-if="stagedFiles.length" class="scm-section">
          <div class="scm-section-header-row">
            <button type="button" class="scm-section-header" @click="stagedOpen = !stagedOpen">
              <span class="material-icons scm-chevron">{{ stagedOpen ? 'expand_more' : 'chevron_right' }}</span>
              <span class="scm-section-title">暂存的更改</span>
              <span class="scm-count-badge">{{ stagedFiles.length }}</span>
            </button>
            <div class="scm-section-actions">
              <button
                type="button"
                class="scm-inline-btn"
                title="取消暂存所有更改"
                aria-label="取消暂存所有更改"
                :disabled="gitWorkbench.busy"
                @click.stop="handleUnstageAll"
              >
                <span class="material-icons">remove</span>
              </button>
            </div>
          </div>
          <div v-show="stagedOpen" class="scm-file-list" role="list">
            <div
              v-for="item in stagedFiles"
              :key="`staged:${item.path}`"
              class="scm-file-row"
              role="listitem"
              @click="openDiff(item.path, true)"
            >
              <span class="scm-file-main" :title="`${item.path}（点击查看暂存对比）`">
                <span class="scm-file-name" :class="{ 'is-deleted': item.status === 'D' }">{{ fileName(item.path) }}</span>
                <span v-if="dirName(item.path)" class="scm-file-dir">{{ dirName(item.path) }}</span>
              </span>
              <span class="scm-row-actions">
                <button
                  v-if="item.status !== 'D'"
                  type="button"
                  class="scm-inline-btn"
                  title="打开文件"
                  aria-label="打开文件"
                  @click.stop="openFile(item.path)"
                >
                  <span class="material-icons">description</span>
                </button>
                <button
                  type="button"
                  class="scm-inline-btn"
                  title="取消暂存更改"
                  aria-label="取消暂存更改"
                  :disabled="gitWorkbench.busy"
                  @click.stop="handleUnstage(item.path)"
                >
                  <span class="material-icons">remove</span>
                </button>
              </span>
              <span class="scm-status-letter" :class="`status-${item.status}`" :title="statusLabel(item.status)">
                {{ item.status }}
              </span>
            </div>
          </div>
        </div>

        <!-- 工作区更改 -->
        <div class="scm-section">
          <div class="scm-section-header-row">
            <button type="button" class="scm-section-header" @click="changesOpen = !changesOpen">
              <span class="material-icons scm-chevron">{{ changesOpen ? 'expand_more' : 'chevron_right' }}</span>
              <span class="scm-section-title">更改</span>
              <span class="scm-count-badge">{{ unstagedFiles.length }}</span>
            </button>
            <div v-if="unstagedFiles.length" class="scm-section-actions">
              <button
                type="button"
                class="scm-inline-btn"
                title="放弃所有更改"
                aria-label="放弃所有更改"
                :disabled="gitWorkbench.busy"
                @click.stop="handleDiscardAll"
              >
                <span class="material-icons">undo</span>
              </button>
              <button
                type="button"
                class="scm-inline-btn"
                title="暂存所有更改"
                aria-label="暂存所有更改"
                :disabled="gitWorkbench.busy"
                @click.stop="handleStageAll"
              >
                <span class="material-icons">add</span>
              </button>
            </div>
          </div>
          <div v-show="changesOpen" class="scm-file-list" role="list">
            <div v-if="!unstagedFiles.length" class="scm-empty-hint">
              {{ stagedFiles.length ? '所有更改均已暂存' : '工作区干净，暂无未提交更改' }}
            </div>
            <div
              v-for="item in unstagedFiles"
              :key="`unstaged:${item.path}`"
              class="scm-file-row"
              role="listitem"
              @click="openDiff(item.path, false)"
            >
              <span class="scm-file-main" :title="`${item.path}（点击查看差异对比）`">
                <span class="scm-file-name" :class="{ 'is-deleted': item.status === 'D' }">{{ fileName(item.path) }}</span>
                <span v-if="dirName(item.path)" class="scm-file-dir">{{ dirName(item.path) }}</span>
              </span>
              <span class="scm-row-actions">
                <button
                  v-if="item.status !== 'D'"
                  type="button"
                  class="scm-inline-btn"
                  title="打开文件"
                  aria-label="打开文件"
                  @click.stop="openFile(item.path)"
                >
                  <span class="material-icons">description</span>
                </button>
                <button
                  type="button"
                  class="scm-inline-btn"
                  title="放弃更改"
                  aria-label="放弃更改"
                  :disabled="gitWorkbench.busy"
                  @click.stop="handleDiscard(item.path, item.status)"
                >
                  <span class="material-icons">undo</span>
                </button>
                <button
                  type="button"
                  class="scm-inline-btn"
                  title="暂存更改"
                  aria-label="暂存更改"
                  :disabled="gitWorkbench.busy"
                  @click.stop="handleStage(item.path)"
                >
                  <span class="material-icons">add</span>
                </button>
              </span>
              <span class="scm-status-letter" :class="`status-${item.status}`" :title="statusLabel(item.status)">
                {{ item.status }}
              </span>
            </div>
          </div>
        </div>

        <!-- 提交历史 -->
        <div class="scm-section">
          <button type="button" class="scm-section-header" @click="commitsOpen = !commitsOpen">
            <span class="material-icons scm-chevron">{{ commitsOpen ? 'expand_more' : 'chevron_right' }}</span>
            <span class="scm-section-title">提交历史</span>
            <span class="scm-count-badge">{{ recentCommits.length }}</span>
          </button>
          <div v-show="commitsOpen" class="scm-commit-list">
            <div v-if="!recentCommits.length" class="scm-empty-hint">
              尚无本地提交记录
            </div>
            <div v-for="commit in recentCommits" :key="commit.oid" class="scm-commit-entry">
              <button
                type="button"
                class="scm-commit-row"
                :class="{ 'is-expanded': expandedCommits[commit.oid] }"
                :title="`${commit.oid}\n${commit.message}\n${commit.author}`"
                @click="toggleCommitExpand(commit.oid)"
              >
                <span class="material-icons scm-commit-chevron">
                  {{ expandedCommits[commit.oid] ? 'expand_more' : 'chevron_right' }}
                </span>
                <span class="scm-commit-body">
                  <span class="scm-commit-top">
                    <span class="scm-commit-msg">{{ commit.message }}</span>
                    <span class="scm-commit-hash">{{ commit.shortOid }}</span>
                  </span>
                  <span class="scm-commit-meta">
                    <span>{{ commit.author }}</span>
                    <span>{{ formatRelativeTime(commit.timestamp) }}</span>
                  </span>
                </span>
              </button>
              <div v-if="expandedCommits[commit.oid]" class="scm-commit-details">
                <div v-if="commitDetailsLoading[commit.oid]" class="scm-empty-hint">
                  正在读取本次提交变更文件…
                </div>
                <div v-else-if="commitDetailsError[commit.oid]" class="scm-error-banner">
                  {{ commitDetailsError[commit.oid] }}
                </div>
                <template v-else-if="commitDetailsCache[commit.oid]">
                  <div
                    v-if="commitDetailsCache[commit.oid]!.message.includes('\n')"
                    class="scm-commit-full-msg"
                  >
                    {{ commitDetailsCache[commit.oid]!.message }}
                  </div>
                  <div v-if="!commitDetailsCache[commit.oid]!.files.length" class="scm-empty-hint">
                    本次提交无文件变更
                  </div>
                  <div
                    v-for="file in commitDetailsCache[commit.oid]!.files"
                    :key="`${commit.oid}:${file.path}`"
                    class="scm-file-row scm-commit-file-row"
                    @click="openCommitDiff(commit.oid, file.path, commitDetailsCache[commit.oid]!.parentOid)"
                  >
                    <span class="scm-file-main" :title="`${file.path}（点击查看该提交差异）`">
                      <span class="scm-file-name">{{ fileName(file.path) }}</span>
                      <span v-if="dirName(file.path)" class="scm-file-dir">{{ dirName(file.path) }}</span>
                    </span>
                    <span class="scm-row-actions">
                      <button
                        v-if="file.status !== 'D'"
                        type="button"
                        class="scm-inline-btn"
                        title="打开当前文件"
                        aria-label="打开当前文件"
                        @click.stop="openFile(file.path)"
                      >
                        <span class="material-icons">description</span>
                      </button>
                    </span>
                    <span class="scm-status-letter" :class="`status-${file.status}`" :title="statusLabel(file.status)">
                      {{ file.status }}
                    </span>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>

        <!-- 远程仓库与凭据设置 -->
        <div class="scm-section">
          <button type="button" class="scm-section-header" @click="remoteOpen = !remoteOpen">
            <span class="material-icons scm-chevron">{{ remoteOpen ? 'expand_more' : 'chevron_right' }}</span>
            <span class="scm-section-title">远程与同步设置</span>
            <span v-if="gitStatus.configured" class="scm-remote-badge">已配置</span>
          </button>
          <div v-show="remoteOpen" class="scm-remote-form">
            <label class="scm-field-label" for="git-remote">远程仓库 URL (origin)</label>
            <input
              id="git-remote"
              v-model="gitConfig.remoteUrl"
              class="scm-input"
              type="url"
              placeholder="https://github.com/user/repo.git"
            />
            <label class="scm-field-label" for="git-branch">默认分支</label>
            <input
              id="git-branch"
              v-model="gitConfig.branch"
              class="scm-input"
              type="text"
              placeholder="main"
            />
            <label class="scm-field-label" for="git-token">访问令牌（仅当前会话，不落盘）</label>
            <input
              id="git-token"
              v-model="gitConfig.token"
              class="scm-input"
              type="password"
              placeholder="Personal Access Token"
              autocomplete="off"
            />
            <template v-if="!isNativeAndroid">
              <label class="scm-field-label" for="git-proxy">CORS 代理 URL（可选，无插件且非 GitHub/GitLab 时填写）</label>
              <input
                id="git-proxy"
                v-model="gitConfig.corsProxy"
                class="scm-input"
                type="url"
                placeholder="https://your-cors-proxy.example.com"
              />
            </template>
            <div class="scm-transport-pill" :class="`mode-${transportBadge.mode}`">
              {{ transportBadge.label }}
            </div>
            <div class="scm-remote-actions">
              <button type="button" class="scm-secondary-btn" :disabled="gitWorkbench.busy" @click="handleSaveConfig">
                保存配置
              </button>
              <button type="button" class="scm-secondary-btn" :disabled="gitWorkbench.busy || !canSyncRemote" @click="handleSync">
                立即同步
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { Dialog } from 'quasar';
import '@vscode/codicons/dist/codicon.css';
import { useWorkspaceStore } from 'src/stores/workspace';
import { commands } from 'src/services/codeApi';
import {
  cloneGitAction,
  commitGitAction,
  discardGitAction,
  fetchGitAction,
  gitConfig,
  gitStatus,
  gitWorkbench,
  initGitRepoAction,
  loadGitCommitDetails,
  openGitCommitFileDiffTab,
  openGitDiffTab,
  openGitFileInEditor,
  pickAndCheckoutBranch,
  pullGitAction,
  pushGitAction,
  refreshGitState,
  saveGitRemoteConfig,
  stageGitAction,
  syncGitAction,
  unstageGitAction,
} from 'src/services/gitWorkbenchState';
import type { GitFileStatusCode, WebGitCommitFilesResult } from 'src/services/webGitOperations';
import { isNativeAndroidGit } from 'src/services/nativeGit';
import { gitCompanionState } from 'src/services/webGitCompanionBridge';
import { detectDirectGitApiRemote, resolveWebGitTransportMode } from 'src/services/webGitHttpTransport';

const workspaceStore = useWorkspaceStore();

const commitMessage = ref('');
const showCloneForm = ref(false);
const conflictsOpen = ref(true);
const stagedOpen = ref(true);
const changesOpen = ref(true);
const commitsOpen = ref(false);
const remoteOpen = ref(false);
const expandedCommits = reactive<Record<string, boolean>>({});
const commitDetailsCache = reactive<Record<string, WebGitCommitFilesResult>>({});
const commitDetailsLoading = reactive<Record<string, boolean>>({});
const commitDetailsError = reactive<Record<string, string>>({});

watch(
  () => [workspaceStore.state.workspaceId, workspaceStore.state.rootEntry] as const,
  () => {
    commitMessage.value = '';
    showCloneForm.value = false;
    for (const key of Object.keys(expandedCommits)) delete expandedCommits[key];
    for (const key of Object.keys(commitDetailsCache)) delete commitDetailsCache[key];
    for (const key of Object.keys(commitDetailsLoading)) delete commitDetailsLoading[key];
    for (const key of Object.keys(commitDetailsError)) delete commitDetailsError[key];
  },
);

const hasWorkspace = computed(() => !!workspaceStore.state.rootEntry);
const isNativeAndroid = computed(() => isNativeAndroidGit());
const stagedFiles = computed(() => gitStatus.staged ?? []);
const unstagedFiles = computed(() => gitStatus.unstaged ?? []);
const conflicts = computed(() => gitStatus.conflicts ?? []);
const recentCommits = computed(() => gitStatus.recentCommits ?? []);
const canSyncRemote = computed(() => !!(gitConfig.remoteUrl.trim() || gitStatus.configured));
const transportBadge = computed(() => {
  if (isNativeAndroid.value) {
    return {
      mode: 'companion',
      label: 'Android 原生 JGit 引擎：支持完整 Git 协议直连，无需伴随扩展或 CORS 代理',
    };
  }
  const url = gitConfig.remoteUrl.trim();
  const mode = resolveWebGitTransportMode(url, {
    companionAvailable: gitCompanionState.available,
    ...(gitConfig.corsProxy ? { corsProxy: gitConfig.corsProxy } : {}),
  });
  if (mode === 'companion') {
    return {
      mode,
      label: `浏览器伴随扩展已连接 (v${gitCompanionState.version || '1.0'})：完整 Git 协议免代理直连`,
    };
  }
  if (mode === 'cors-proxy') {
    return { mode, label: '自定义 CORS 代理：完整 Git 协议同步' };
  }
  if (mode === 'direct-api') {
    const provider = detectDirectGitApiRemote(url)?.provider === 'gitlab' ? 'GitLab' : 'GitHub';
    return { mode, label: `无插件 ${provider} API 直连模式（支持拉取与原子提交推送）` };
  }
  return {
    mode,
    label: url
      ? '当前远端需安装 ANH Lite 伴随扩展或配置 CORS 代理（GitHub/GitLab 支持无插件直连）'
      : '填写 GitHub/GitLab 仓库即可无插件直连；其他托管平台请安装伴随扩展或填代理',
  };
});
const hasPendingChanges = computed(() => stagedFiles.value.length > 0 || unstagedFiles.value.length > 0);
const commitButtonLabel = computed(() => {
  if (gitWorkbench.busy) return '处理中…';
  if (stagedFiles.value.length > 0) return `提交已暂存 (${stagedFiles.value.length})`;
  return `提交全部 (${unstagedFiles.value.length})`;
});

function fileName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

function dirName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx > 0 ? path.slice(0, idx) : '';
}

function statusLabel(code: GitFileStatusCode): string {
  switch (code) {
    case 'A':
      return '已添加 (Added)';
    case 'M':
      return '已修改 (Modified)';
    case 'D':
      return '已删除 (Deleted)';
    case 'U':
      return '未跟踪 (Untracked)';
  }
}

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days} 天前`;
  return new Date(timestamp).toLocaleDateString();
}

function openWorkspace() {
  void commands.executeCommand('workbench.action.files.openFolder');
}

async function handleRefresh() {
  await refreshGitState();
}

async function handleInit() {
  await initGitRepoAction();
}

async function handleClone() {
  await cloneGitAction();
}

async function handleSwitchBranch() {
  await pickAndCheckoutBranch();
}

async function handleCommit() {
  const result = await commitGitAction(commitMessage.value, stagedFiles.value.length > 0);
  if (result) commitMessage.value = '';
}

function handleCommitKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && hasPendingChanges.value && !gitWorkbench.busy) {
    event.preventDefault();
    void handleCommit();
  }
}

async function handleStage(path: string) {
  await stageGitAction([path]);
}

async function handleStageAll() {
  await stageGitAction();
}

async function handleUnstage(path: string) {
  await unstageGitAction([path]);
}

async function handleUnstageAll() {
  await unstageGitAction();
}

function confirmDiscard(message: string, onConfirm: () => void) {
  Dialog.create({
    title: '放弃更改',
    message,
    cancel: { label: '取消', flat: true },
    ok: { label: '放弃更改', color: 'negative', flat: true },
    persistent: false,
  }).onOk(onConfirm);
}

function handleDiscard(path: string, status: GitFileStatusCode) {
  const hint =
    status === 'U'
      ? `确定要永久删除未跟踪的文件 "${path}" 吗？此操作无法撤销。`
      : `确定要放弃 "${path}" 的所有未暂存更改吗？此操作无法撤销。`;
  confirmDiscard(hint, () => {
    void discardGitAction([path]);
  });
}

function handleDiscardAll() {
  const paths = unstagedFiles.value.map((item) => item.path);
  if (!paths.length) return;
  confirmDiscard(`确定要放弃全部 ${paths.length} 个文件的未暂存更改吗？（未跟踪文件将被删除，操作无法撤销）`, () => {
    void discardGitAction(paths);
  });
}

function openFile(path: string) {
  void openGitFileInEditor(path);
}

function openDiff(path: string, staged: boolean) {
  void openGitDiffTab(path, staged);
}

async function toggleCommitExpand(oid: string) {
  const next = !expandedCommits[oid];
  expandedCommits[oid] = next;
  if (!next || commitDetailsCache[oid] || commitDetailsLoading[oid]) return;
  commitDetailsLoading[oid] = true;
  commitDetailsError[oid] = '';
  try {
    commitDetailsCache[oid] = await loadGitCommitDetails(oid);
  } catch (error) {
    commitDetailsError[oid] = error instanceof Error ? error.message : String(error);
  } finally {
    commitDetailsLoading[oid] = false;
  }
}

function openCommitDiff(oid: string, path: string, parentOid: string | null) {
  void openGitCommitFileDiffTab(oid, path, parentOid);
}

async function handleFetch() {
  await fetchGitAction();
}

async function handlePull() {
  await pullGitAction();
}

async function handlePush() {
  await pushGitAction();
}

async function handleSync() {
  await syncGitAction();
}

async function handleSaveConfig() {
  await saveGitRemoteConfig();
}

onMounted(() => {
  void refreshGitState({ reloadConfig: true });
});
</script>

<style scoped>
.scm-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  color: var(--vscode-foreground, var(--vscode-text));
  font-size: 12px;
  user-select: none;
}

.scm-welcome {
  padding: 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.scm-welcome-text {
  margin: 0;
  line-height: 1.5;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
}

.scm-shadow-hint {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 3px;
  font-size: 11px;
  line-height: 1.45;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  background: rgba(55, 148, 255, 0.12);
  border: 1px solid rgba(55, 148, 255, 0.28);
}

.scm-transport-pill {
  padding: 5px 8px;
  border-radius: 3px;
  font-size: 11px;
  line-height: 1.4;
  border: 1px solid var(--vscode-border);
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  background: rgba(128, 128, 128, 0.08);
}

.scm-transport-pill.mode-companion {
  border-color: rgba(78, 201, 176, 0.45);
  background: rgba(78, 201, 176, 0.12);
  color: var(--vscode-foreground, var(--vscode-text));
}

.scm-transport-pill.mode-direct-api {
  border-color: rgba(55, 148, 255, 0.45);
  background: rgba(55, 148, 255, 0.12);
  color: var(--vscode-foreground, var(--vscode-text));
}

.scm-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--vscode-border);
  flex-shrink: 0;
}

.scm-branch-chip {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--vscode-foreground, var(--vscode-text));
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  padding: 3px 6px;
  border-radius: 3px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
}

.scm-branch-chip:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.08));
}

.scm-branch-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scm-divergence {
  font-size: 11px;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  flex-shrink: 0;
}

.scm-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 1px;
  flex-shrink: 0;
}

.scm-icon-btn,
.scm-inline-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  width: 22px;
  height: 22px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}

.scm-icon-btn:hover:not(:disabled),
.scm-inline-btn:hover:not(:disabled),
.scm-icon-btn.is-active {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.1));
  color: var(--vscode-foreground, var(--vscode-text));
}

.scm-icon-btn:disabled,
.scm-inline-btn:disabled {
  opacity: 0.38;
  cursor: default;
}

.scm-icon-btn .material-icons,
.scm-inline-btn .material-icons {
  font-size: 15px;
}

.spinning {
  animation: scm-spin 0.9s linear infinite;
}

@keyframes scm-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.scm-commit-box {
  padding: 8px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-bottom: 1px solid var(--vscode-border);
  flex-shrink: 0;
}

.scm-commit-input {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  min-height: 44px;
  max-height: 120px;
  padding: 6px 8px;
  border: 1px solid var(--vscode-input-border, var(--vscode-border));
  border-radius: 2px;
  background: var(--vscode-input-background, rgba(0, 0, 0, 0.15));
  color: var(--vscode-input-foreground, var(--vscode-foreground));
  font: inherit;
  font-size: 12px;
  line-height: 1.45;
  user-select: text;
}

.scm-commit-input:focus {
  outline: 1px solid var(--vscode-focusBorder, var(--vscode-accent));
  border-color: var(--vscode-focusBorder, var(--vscode-accent));
}

.scm-commit-actions {
  display: flex;
  gap: 6px;
}

.scm-primary-btn,
.scm-secondary-btn {
  appearance: none;
  width: 100%;
  height: 28px;
  padding: 0 10px;
  border-radius: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.scm-primary-btn {
  border: 1px solid transparent;
  background: var(--vscode-button-background, #0e639c);
  color: var(--vscode-button-foreground, #ffffff);
}

.scm-primary-btn:hover:not(:disabled) {
  background: var(--vscode-button-hoverBackground, #1177bb);
}

.scm-secondary-btn {
  border: 1px solid var(--vscode-button-secondaryBorder, var(--vscode-border));
  background: var(--vscode-button-secondaryBackground, rgba(255, 255, 255, 0.08));
  color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
}

.scm-secondary-btn:hover:not(:disabled) {
  background: var(--vscode-button-secondaryHoverBackground, rgba(255, 255, 255, 0.14));
}

.scm-primary-btn:disabled,
.scm-secondary-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.scm-primary-btn .material-icons,
.scm-secondary-btn .material-icons {
  font-size: 15px;
}

.scm-error-banner {
  font-size: 11px;
  line-height: 1.4;
  color: #f48771;
  background: rgba(241, 76, 76, 0.12);
  border: 1px solid rgba(241, 76, 76, 0.35);
  border-radius: 3px;
  padding: 5px 7px;
  word-break: break-word;
  user-select: text;
}

.scm-sections {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.scm-section {
  border-bottom: 1px solid var(--vscode-border);
}

.scm-section-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 6px;
}

.scm-section-header-row:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.06));
}

.scm-section-header {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  flex: 1 1 auto;
  min-width: 0;
  height: 26px;
  padding: 0 6px;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  cursor: pointer;
  text-align: left;
}

.scm-chevron {
  font-size: 16px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  flex-shrink: 0;
}

.scm-section-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scm-count-badge {
  margin-left: 4px;
  min-width: 16px;
  height: 16px;
  padding: 0 5px;
  border-radius: 8px;
  background: var(--vscode-badge-background, rgba(128, 128, 128, 0.35));
  color: var(--vscode-badge-foreground, var(--vscode-foreground));
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  font-weight: 600;
  flex-shrink: 0;
}

.scm-count-badge.is-conflict {
  background: rgba(241, 76, 76, 0.85);
  color: #fff;
}

.scm-remote-badge {
  margin-left: auto;
  font-size: 10px;
  font-weight: 500;
  color: #73c991;
}

.scm-section-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.scm-file-list,
.scm-commit-list {
  padding: 2px 0 6px;
}

.scm-empty-hint {
  padding: 8px 18px;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  font-size: 11px;
}

.scm-file-row {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 10px 0 18px;
  cursor: pointer;
}

.scm-file-row:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.08));
}

.scm-file-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
  overflow: hidden;
}

.scm-file-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 0;
  max-width: 70%;
}

.scm-file-name.is-deleted {
  text-decoration: line-through;
  opacity: 0.72;
}

.scm-file-dir {
  font-size: 11px;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scm-row-actions {
  display: flex;
  align-items: center;
  gap: 1px;
  opacity: 0;
  transition: opacity 0.12s ease;
  flex-shrink: 0;
}

.scm-file-row:hover .scm-row-actions,
.scm-file-row:focus-within .scm-row-actions {
  opacity: 1;
}

@media (hover: none) {
  .scm-row-actions {
    opacity: 1;
  }
}

.scm-status-letter {
  width: 14px;
  text-align: center;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.status-U,
.status-A {
  color: #73c991;
}

.status-M {
  color: #e2c08d;
}

.status-D,
.status-C {
  color: #f14c4c;
}

.scm-commit-entry {
  display: flex;
  flex-direction: column;
}

.scm-commit-row {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  width: 100%;
  text-align: left;
  cursor: pointer;
  padding: 5px 10px 5px 8px;
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

.scm-commit-row:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.06));
}

.scm-commit-row.is-expanded {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.04));
}

.scm-commit-chevron {
  font-size: 16px;
  line-height: 18px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  flex-shrink: 0;
}

.scm-commit-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.scm-commit-details {
  padding: 2px 0 6px;
  border-left: 1px solid var(--vscode-border);
  margin-left: 15px;
}

.scm-commit-full-msg {
  padding: 4px 10px 6px 14px;
  font-size: 11px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  user-select: text;
}

.scm-commit-file-row {
  padding-left: 14px;
}

.scm-commit-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.scm-commit-msg {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.scm-commit-hash {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
  flex-shrink: 0;
}

.scm-commit-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
}

.scm-remote-form {
  padding: 6px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.scm-field-label {
  font-size: 11px;
  color: var(--vscode-descriptionForeground, var(--vscode-muted));
}

.scm-input {
  box-sizing: border-box;
  width: 100%;
  padding: 5px 7px;
  border: 1px solid var(--vscode-input-border, var(--vscode-border));
  border-radius: 2px;
  background: var(--vscode-input-background, rgba(0, 0, 0, 0.15));
  color: var(--vscode-input-foreground, var(--vscode-foreground));
  font: inherit;
  font-size: 12px;
  user-select: text;
}

.scm-input:focus {
  outline: 1px solid var(--vscode-focusBorder, var(--vscode-accent));
  border-color: var(--vscode-focusBorder, var(--vscode-accent));
}

.scm-remote-actions {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}
</style>
