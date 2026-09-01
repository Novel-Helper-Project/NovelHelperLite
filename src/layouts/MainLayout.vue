<template>
  <q-layout view="lHh Lpr lFf" class="safe-area">
    <q-header class="app-header safe-area-top">
      <q-toolbar>
        <!-- 侧边栏切换按钮 -->
        <q-btn
          flat
          round
          dense
          icon="menu"
          class="sidebar-toggle-btn"
          @click="toggleSidebar"
          :title="effectiveSidebarVisible ? '隐藏侧边栏' : '显示侧边栏'"
        />

        <q-toolbar-title>Novel Helper Lite</q-toolbar-title>
        <div class="header-meta">Quasar v{{ $q.version }}</div>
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
          <router-view />
        </div>
      </div>
    </q-page-container>

    <!-- 调试悬浮窗 -->
    <DebugOverlay />
  </q-layout>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import VscodeSidebar from 'components/VscodeSidebar.vue';
import DebugOverlay from 'components/DebugOverlay.vue';
import { useWorkspaceStore } from 'src/stores/workspace';

const $q = useQuasar();
const workspaceStore = useWorkspaceStore();
const compactSidebarOpen = ref(false);
const isCompact = computed(() => $q.screen.width <= 768);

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

onMounted(() => {
  window.addEventListener('open-sidebar-tab', handleOpenSidebarTab);
  window.addEventListener('open-dashboard', handleOpenDashboard);
});
onBeforeUnmount(() => {
  window.removeEventListener('open-sidebar-tab', handleOpenSidebarTab);
  window.removeEventListener('open-dashboard', handleOpenDashboard);
});
</script>

<style scoped>
.sidebar-toggle-btn {
  margin-right: 8px;
}

.workspace-shell {
  height: 100%;
}

.workspace-frame {
  display: flex;
  height: 100%;
  width: 100%;
  position: relative;
  min-height: 0;
  min-width: 0;
}

.sidebar-host {
  flex: 0 0 auto;
  min-width: 0;
  height: 100%;
}

.workspace-main {
  flex: 1;
  overflow: hidden;
}

/* 响应式设计 - 在小屏幕上更突出 */
@media (max-width: 768px) {
  .sidebar-toggle-btn {
    margin-right: 4px;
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
</style>
