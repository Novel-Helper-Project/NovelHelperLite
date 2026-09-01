<template>
  <section class="git-panel">
    <div class="git-panel-heading">
      <div>
        <div class="git-title">Git 同步</div>
        <div class="git-subtitle">{{ nativeAndroid ? 'JGit 直接操作当前工作区的 .git' : 'isomorphic-git 直接操作当前工作区的 .git' }}</div>
      </div>
      <span class="status-dot" :class="{ ready: status.configured && !busy }" :title="status.message || '未同步'" />
    </div>

    <label class="field-label" for="git-remote">远程仓库 URL</label>
    <input id="git-remote" v-model="config.remoteUrl" class="git-input" type="url" placeholder="https://github.com/user/repo.git" />
    <label class="field-label" for="git-branch">分支</label>
    <input id="git-branch" v-model="config.branch" class="git-input" type="text" placeholder="main" />
    <label class="field-label" for="git-token">访问令牌（可选）</label>
    <input id="git-token" v-model="config.token" class="git-input" type="password" placeholder="仅保存在本机" autocomplete="off" />

    <div class="git-actions">
      <button class="git-button" type="button" :disabled="busy" @click="runCommit">
        <span class="material-icons">commit</span>提交变更
      </button>
      <button class="git-button primary" type="button" :disabled="busy" @click="runSync">
        <span class="material-icons">download</span>{{ busy ? '处理中…' : '拉取' }}
      </button>
      <button class="git-button primary" type="button" :disabled="busy" @click="runPush">
        <span class="material-icons">upload</span>推送
      </button>
      <button v-if="status.repository === false" class="git-button" type="button" :disabled="busy" @click="runClone">
        <span class="material-icons">cloud_download</span>克隆到空目录
      </button>
      <button class="git-button" type="button" :disabled="busy" @click="saveConfigOnly">
        <span class="material-icons">save</span>保存配置
      </button>
    </div>

    <div class="git-status" role="status">
      <span>{{ status.message || (status.configured ? '已配置，等待同步' : '尚未配置远程仓库') }}</span>
      <span v-if="status.branch">{{ status.branch }} · {{ status.changed }} 个变更 · ↑{{ status.ahead }} ↓{{ status.behind }}</span>
    </div>
    <p class="git-hint">支持 GitHub、GitLab 及其他 HTTPS Git 远程仓库。访问令牌只保留在当前页面或应用进程中，不写入普通本地存储。</p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { Notify } from 'quasar';
import {
  getGitStatus,
  cloneGitWorkspace,
  commitGitWorkspace,
  pushGitWorkspace,
  loadGitSyncConfig,
  saveGitSyncConfig,
  syncGitWorkspace,
  type GitSyncConfig,
  type GitSyncStatus,
} from 'src/services/gitSync';
import { isNativeAndroidGit } from 'src/services/nativeGit';
import { invalidateRoleHighlights } from 'src/services/roleHighlight';
import { useWorkspaceStore } from 'src/stores/workspace';

const config = reactive<GitSyncConfig>({ remoteUrl: '', branch: 'main', token: '' });
const status = reactive<GitSyncStatus>({ configured: false, ahead: 0, behind: 0, changed: 0 });
const busy = ref(false);
const workspaceStore = useWorkspaceStore();
const nativeAndroid = isNativeAndroidGit();

async function load() {
  Object.assign(config, await loadGitSyncConfig());
  if (!config.branch) config.branch = 'main';
  Object.assign(status, await getGitStatus());
}

async function saveConfigOnly() {
  await saveGitSyncConfig({ ...config });
  Object.assign(status, await getGitStatus());
  Notify.create({ type: 'positive', message: 'Git 同步配置已保存' });
}

async function runSync() {
  busy.value = true;
  try {
    const next = await syncGitWorkspace({ ...config });
    Object.assign(status, next);
    invalidateRoleHighlights();
    await workspaceStore.reloadWorkspaceFilesFromDisk();
    window.dispatchEvent(new CustomEvent('git-sync-completed'));
    Notify.create({ type: 'positive', message: 'Git 同步完成' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    status.message = message;
    Notify.create({ type: 'negative', message: `Git 同步失败：${message}`, timeout: 6000 });
  } finally {
    busy.value = false;
  }
}

async function runCommit() {
  busy.value = true;
  try {
    const next = await commitGitWorkspace({ ...config });
    Object.assign(status, next);
    Notify.create({ type: 'positive', message: 'Git 提交完成' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    status.message = message;
    Notify.create({ type: 'negative', message: `Git 提交失败：${message}`, timeout: 6000 });
  } finally {
    busy.value = false;
  }
}

async function runPush() {
  busy.value = true;
  try {
    const next = await pushGitWorkspace({ ...config });
    Object.assign(status, next);
    Notify.create({ type: 'positive', message: 'Git 推送完成' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    status.message = message;
    Notify.create({ type: 'negative', message: `Git 推送失败：${message}`, timeout: 6000 });
  } finally {
    busy.value = false;
  }
}

async function runClone() {
  busy.value = true;
  try {
    const next = await cloneGitWorkspace({ ...config });
    Object.assign(status, next);
    invalidateRoleHighlights();
    await workspaceStore.reloadWorkspaceFilesFromDisk();
    window.dispatchEvent(new CustomEvent('git-sync-completed'));
    Notify.create({ type: 'positive', message: 'Git 克隆完成' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    status.message = message;
    Notify.create({ type: 'negative', message: `Git 克隆失败：${message}`, timeout: 6000 });
  } finally {
    busy.value = false;
  }
}

onMounted(() => { void load(); });
</script>

<style scoped>
.git-panel { padding: 14px; color: var(--vscode-foreground, #ddd); }
.git-panel-heading { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 16px; }
.git-title { font-size: 15px; font-weight: 600; }
.git-subtitle, .git-hint { color: var(--vscode-descriptionForeground, #9aa4b2); font-size: 12px; line-height: 1.5; }
.status-dot { width: 9px; height: 9px; margin: 5px 2px 0 8px; border-radius: 50%; background: #6b7280; }
.status-dot.ready { background: #4ade80; box-shadow: 0 0 0 3px rgba(74, 222, 128, .15); }
.field-label { display: block; margin: 11px 0 5px; font-size: 12px; color: var(--vscode-descriptionForeground, #aeb8c5); }
.git-input { box-sizing: border-box; width: 100%; padding: 7px 8px; border: 1px solid var(--vscode-input-border, #3e4652); border-radius: 3px; color: var(--vscode-input-foreground, #eee); background: var(--vscode-input-background, #252526); font: inherit; font-size: 12px; }
.git-input:focus { outline: 1px solid var(--vscode-focusBorder, #3794ff); }
.git-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 15px; }
.git-button { display: inline-flex; align-items: center; gap: 5px; padding: 7px 9px; border: 1px solid var(--vscode-button-border, #505862); border-radius: 3px; color: var(--vscode-button-secondaryForeground, #eee); background: var(--vscode-button-secondaryBackground, #3a3d41); font: inherit; font-size: 12px; cursor: pointer; }
.git-button.primary { color: var(--vscode-button-foreground, #fff); background: var(--vscode-button-background, #0e639c); border-color: transparent; }
.git-button:disabled { opacity: .55; cursor: default; }
.material-icons { font-size: 15px; }
.git-status { display: flex; justify-content: space-between; gap: 8px; margin-top: 15px; padding-top: 11px; border-top: 1px solid var(--vscode-panel-border, #333); color: var(--vscode-descriptionForeground, #aeb8c5); font-size: 11px; }
.git-hint { margin: 13px 0 0; }
</style>
