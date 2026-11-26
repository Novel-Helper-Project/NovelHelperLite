<template>
  <q-layout view="lHh Lpr lFf" class="safe-area">
    <q-header class="app-header safe-area-top">
      <q-toolbar class="app-toolbar">
        <!-- 侧边栏切换按钮 -->
        <q-btn
          flat
          round
          dense
          size="sm"
          icon="menu"
          class="sidebar-toggle-btn"
          @click="toggleSidebar"
          :title="effectiveSidebarVisible ? '隐藏侧边栏' : '显示侧边栏'"
        />

        <span class="app-title">ANH Lite</span>

        <WorkbenchMenuBar :compact="isMenuCompact" @toggle-sidebar="toggleSidebar" />

        <q-space />
        <q-btn flat round dense size="sm" icon="palette" title="选择颜色主题" aria-label="选择颜色主题" @click="openThemePicker" />
        <q-btn flat round dense size="sm" icon="terminal" title="命令面板 (Ctrl+Shift+P / F1)" aria-label="命令面板" @click="openCommandPalette" />
        <q-btn flat round dense size="sm" icon="sticky_note_2" title="便签看板" aria-label="便签看板" @click="openNotes" />
        <q-btn flat round dense size="sm" icon="add_comment" title="随手记 (Ctrl+Shift+J)" aria-label="随手记"
          :disable="!workspaceStore.state.rootEntry" @click="quickNote" />
      </q-toolbar>
    </q-header>

    <q-page-container class="workspace-shell">
      <div class="workspace-frame">
        <button
          v-if="isCompact && effectiveSidebarVisible"
          class="sidebar-scrim"
          type="button"
          aria-label="关闭侧边栏"
          @click="compactSidebarOpen = false"
        />
        <div v-show="effectiveSidebarVisible" class="sidebar-host">
          <VscodeSidebar />
        </div>
        <div class="workspace-main">
          <div class="workspace-editor"><router-view /></div>
          <CodeOutputPanel />
        </div>
      </div>
    </q-page-container>

    <!-- 调试悬浮窗 -->
    <DebugOverlay />
    <QuickNoteDialog />
    <CodeQuickInput />
    <CodeStatusBar />
    <WorkbenchOverlays />
  </q-layout>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import VscodeSidebar from 'components/VscodeSidebar.vue';
import DebugOverlay from 'components/DebugOverlay.vue';
import QuickNoteDialog from 'components/QuickNoteDialog.vue';
import CodeQuickInput from 'components/CodeQuickInput.vue';
import CodeStatusBar from 'components/CodeStatusBar.vue';
import CodeOutputPanel from 'components/CodeOutputPanel.vue';
import WorkbenchOverlays from 'components/WorkbenchOverlays.vue';
import WorkbenchMenuBar from 'components/WorkbenchMenuBar.vue';
import { commands } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { useMobileViewport } from 'src/utils/mobileViewport';

const $q = useQuasar();
const workspaceStore = useWorkspaceStore();
useMobileViewport();
const compactSidebarOpen = ref(false);
const isCompact = computed(() => $q.screen.width <= 768);
const isMenuCompact = computed(() => $q.screen.width <= 960);

const sidebarVisible = computed<boolean>({
  get: () => workspaceStore.state.shellVisible,
  set: (value: boolean) => workspaceStore.setShellVisible(value),
});

const effectiveSidebarVisible = computed(() =>
  isCompact.value ? compactSidebarOpen.value : sidebarVisible.value,
);

function toggleSidebar() {
  if (isCompact.value) {
    compactSidebarOpen.value = !compactSidebarOpen.value;
    return;
  }
  sidebarVisible.value = !sidebarVisible.value;
}

function handleOpenSidebarTab() {
  if (isCompact.value) compactSidebarOpen.value = true;
  else sidebarVisible.value = true;
}

function handleOpenDashboard() {
  if (isCompact.value) compactSidebarOpen.value = false;
}
function openNotes() { window.dispatchEvent(new CustomEvent('open-notes')); }
function quickNote() { window.dispatchEvent(new CustomEvent('quick-note')); }
function openCommandPalette() { void commands.executeCommand('workbench.action.showCommands'); }
function openThemePicker() { void commands.executeCommand('workbench.action.selectTheme'); }
function commandShortcut(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || event.altKey) return;
  if (event.key !== 'F1' && !((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyP')) return;
  event.preventDefault(); event.stopImmediatePropagation(); openCommandPalette();
}

onMounted(() => {
  window.addEventListener('keydown', commandShortcut, true);
  window.addEventListener('open-sidebar-tab', handleOpenSidebarTab);
  window.addEventListener('open-dashboard', handleOpenDashboard);
  window.addEventListener('open-notes', handleOpenDashboard);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', commandShortcut, true);
  window.removeEventListener('open-sidebar-tab', handleOpenSidebarTab);
  window.removeEventListener('open-dashboard', handleOpenDashboard);
  window.removeEventListener('open-notes', handleOpenDashboard);
});
</script>

<style scoped>
.app-toolbar {
  min-height: 40px;
  padding: 0 8px;
  gap: 2px;
}

.app-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.2px;
  white-space: nowrap;
  flex: 0 0 auto;
  padding: 0 6px 0 4px;
}

.sidebar-toggle-btn {
  flex-shrink: 0;
  margin-right: 2px;
}

.workspace-shell {
  box-sizing: border-box;
  height: var(--app-viewport-height, 100dvh);
  max-height: var(--app-viewport-height, 100dvh);
  overflow: hidden;
}

.workspace-frame {
  display: flex;
  flex: 1;
  height: 100%;
  width: 100%;
  position: relative;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.sidebar-host {
  flex: 0 0 auto;
  min-width: 0;
  height: 100%;
}

.workspace-main {
  flex: 1;
  overflow: hidden;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.workspace-editor {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* 响应式设计 - 在小屏幕上更紧凑且适配触控与虚拟键盘 */
@media (max-width: 768px) {
  .app-toolbar {
    min-height: 38px;
    padding: 0 4px;
    gap: 1px;
  }

  .app-toolbar :deep(.q-btn) {
    min-width: 32px;
    min-height: 32px;
  }

  .sidebar-toggle-btn {
    margin-right: 2px;
  }

  .sidebar-host {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 3;
    max-width: calc(100vw - 24px);
    overflow: hidden;
    box-shadow: 8px 0 24px rgba(0, 0, 0, 0.32);
  }

  .sidebar-scrim {
    position: absolute;
    inset: 0;
    z-index: 2;
    border: 0;
    padding: 0;
    background: rgba(0, 0, 0, 0.42);
  }
}

@media (max-width: 440px) {
  .app-title {
    display: none;
  }
}
</style>
