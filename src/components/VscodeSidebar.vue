<template>
  <div class="vscode-shell" :style="shellStyle">
    <nav class="activity-bar">
      <!-- 标签按钮 -->
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="activity-btn"
        :class="{ 'is-active': tab.key === activeTab }"
        type="button"
        :title="tab.label"
        :aria-label="tab.label"
        @click="handleTabClick(tab.key)"
      >
        <span class="material-icons">{{ tab.icon }}</span>
      </button>

      <!-- 底部按钮组 -->
      <div class="activity-bar-footer">
        <!-- 侧边栏面板切换按钮 -->
        <button
          class="activity-btn toggle-btn"
          type="button"
          :title="sidebarPanelVisible ? '隐藏侧边栏面板' : '显示侧边栏面板'"
          :aria-label="sidebarPanelVisible ? '隐藏侧边栏面板' : '显示侧边栏面板'"
          @click="toggleSidebarPanel"
        >
          <span class="material-icons">{{
            sidebarPanelVisible ? 'chevron_left' : 'chevron_right'
          }}</span>
        </button>

        <!-- 设置按钮 -->
        <button class="activity-btn settings-btn" type="button" title="设置" aria-label="设置" @click="openSettings">
          <span class="material-icons">settings</span>
        </button>
      </div>
    </nav>

    <section v-show="sidebarPanelVisible" class="sidebar-panel" :style="panelStyle">
      <div class="panel-header">
        <span class="panel-title">{{ activeTabLabel }}</span>
        <span class="panel-subtitle">侧栏</span>
      </div>
      <div class="panel-body">
        <div class="panel-scroll">
          <FileExplorer v-show="activeTab === 'explorer'" />
          <SearchPanel v-show="activeTab === 'search'" />
          <NotesOutlinePanel v-show="activeTab === 'notes'" />
          <GitSyncPanel v-show="activeTab === 'git'" />
          <PanelPlaceholder
            v-show="!['explorer', 'search', 'notes', 'git'].includes(activeTab)"
            :label="activeTabLabel"
          />
        </div>
      </div>
    </section>

    <div
      v-show="sidebarPanelVisible"
      class="sidebar-resizer"
      :class="{ 'is-dragging': isResizing }"
      @mousedown.prevent="startResizing"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref } from 'vue';
import FileExplorer from './FileExplorer.vue';
import SearchPanel from './SearchPanel.vue';
import NotesOutlinePanel from './NotesOutlinePanel.vue';
import GitSyncPanel from './GitSyncPanel.vue';
import { useWorkspaceStore } from 'src/stores/workspace';
import { useSettingsStore } from 'src/stores/settings';
import { storage } from 'src/services/storage';
import { useQuasar } from 'quasar';

type SidebarTab = {
  key: string;
  label: string;
  icon: string;
};

const tabs: SidebarTab[] = [
  { key: 'explorer', label: '资源管理器', icon: 'folder' },
  { key: 'search', label: '搜索', icon: 'search' },
  { key: 'notes', label: '便签与大纲', icon: 'library_books' },
  { key: 'git', label: '源代码管理', icon: 'fork_right' },
  { key: 'dashboard', label: '创作工作台', icon: 'dashboard' },
  { key: 'debug', label: '运行调试', icon: 'bug_report' },
];

const activeTab = ref<SidebarTab['key']>('explorer');
const isResizing = ref(false);

const DEFAULT_SIDEBAR_WIDTH = 240;
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 520;
const ACTIVITY_BAR_WIDTH = 56;
const SIDEBAR_WIDTH_KEY = 'sidebarWidth';

const sidebarWidth = ref<number>(DEFAULT_SIDEBAR_WIDTH);
let dragStartX = 0;
let dragStartWidth = DEFAULT_SIDEBAR_WIDTH;

const workspaceStore = useWorkspaceStore();
const sidebarPanelVisible = computed<boolean>({
  get: () => workspaceStore.state.sidebarPanelVisible,
  set: (value) => workspaceStore.setSidebarPanelVisible(value),
});

const activeTabLabel = computed(
  () => tabs.find((tab) => tab.key === activeTab.value)?.label ?? '侧栏',
);

const effectiveSidebarWidth = computed(() => {
  if ($q.screen.width > 768) return sidebarWidth.value;
  return Math.min(sidebarWidth.value, Math.max(0, $q.screen.width - ACTIVITY_BAR_WIDTH - 24));
});

const panelStyle = computed(() => ({
  width: `${effectiveSidebarWidth.value}px`,
  minWidth: `${effectiveSidebarWidth.value}px`,
}));

const shellStyle = computed(() => ({
  width: `${ACTIVITY_BAR_WIDTH + (sidebarPanelVisible.value ? effectiveSidebarWidth.value : 0)}px`,
}));

const clampWidth = (value: number) =>
  Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, value));

async function loadSidebarWidth() {
  try {
    const [width, legacyVisible] = await Promise.all([
      storage.get<number>(SIDEBAR_WIDTH_KEY),
      storage.get<boolean>('sidebarPanelVisible'),
    ]);

    if (typeof width === 'number' && !Number.isNaN(width)) {
      sidebarWidth.value = clampWidth(width);
    }

    // 兼容旧版：如果工作区状态没有记录可见性且本地有旧存储，则应用一次
    if (typeof legacyVisible === 'boolean' && workspaceStore.state.sidebarPanelVisible === true) {
      workspaceStore.setSidebarPanelVisible(legacyVisible);
    }
  } catch (error) {
    console.warn('读取侧栏设置失败，将使用默认值', error);
  }
}

async function persistSidebarWidth(width: number) {
  try {
    await storage.set(SIDEBAR_WIDTH_KEY, clampWidth(width));
  } catch (error) {
    console.warn('保存侧栏设置失败', error);
  }
}

// 处理标签点击
function handleTabClick(tabKey: SidebarTab['key']) {
  if (tabKey === 'dashboard') {
    window.dispatchEvent(new CustomEvent('open-dashboard'));
    return;
  }
  if (!sidebarPanelVisible.value) {
    // 如果面板隐藏，先显示它并切换到对应标签
    sidebarPanelVisible.value = true;
    // 短暂延迟确保面板先显示再切换标签
    setTimeout(() => {
      activeTab.value = tabKey;
    }, 50);
  } else {
    // 如果面板已显示且点击的是当前活动标签，则隐藏面板
    if (activeTab.value === tabKey) {
      sidebarPanelVisible.value = false;
    } else {
      // 否则切换到对应标签
      activeTab.value = tabKey;
    }
  }
}

// 切换侧边栏面板显示/隐藏
function toggleSidebarPanel() {
  sidebarPanelVisible.value = !sidebarPanelVisible.value;
  void persistSidebarPanelVisibility();
}

function handleMouseMove(event: MouseEvent) {
  if (!isResizing.value) return;
  const delta = event.clientX - dragStartX;
  const nextWidth = clampWidth(dragStartWidth + delta);
  sidebarWidth.value = nextWidth;
}

function stopResizing() {
  if (!isResizing.value) return;
  isResizing.value = false;
  window.removeEventListener('mousemove', handleMouseMove);
  window.removeEventListener('mouseup', stopResizing);
  document.body.style.userSelect = '';
  void persistSidebarWidth(sidebarWidth.value);
}

function startResizing(event: MouseEvent) {
  if (!sidebarPanelVisible.value) return;
  isResizing.value = true;
  dragStartX = event.clientX;
  dragStartWidth = sidebarWidth.value;
  document.body.style.userSelect = 'none';
  window.addEventListener('mousemove', handleMouseMove);
  window.addEventListener('mouseup', stopResizing);
}

// 键盘事件处理
function handleKeyDown(event: KeyboardEvent) {
  // 快捷键支持 (Escape 键隐藏面板)
  if (event.key === 'Escape' && sidebarPanelVisible.value) {
    sidebarPanelVisible.value = false;
    return;
  }
}

const { upsertAndFocus } = workspaceStore;
const settingsStore = useSettingsStore();
const $q = useQuasar();

// 持久化面板可见性状态
async function persistSidebarPanelVisibility() {
  try {
    await storage.set('sidebarPanelVisible', sidebarPanelVisible.value);
  } catch (error) {
    console.warn('保存面板可见性设置失败', error);
  }
}

// 定义设置数据类型
interface SettingsData {
  imageViewing: {
    showPinchCenter: boolean;
  };
  theme: {
    mode: 'light' | 'dark' | 'auto';
  };
  editor: {
    fontSize: number;
    fontFamily: string;
    tabSize: number;
    wordWrap: boolean;
  };
}

// 创建保存回调函数，避免重复代码
function createSaveCallback() {
  return async (content: string) => {
    try {
      const parsedSettings = JSON.parse(content) as SettingsData;

      // 保存到存储层
      await storage.set('settings', parsedSettings);

      // 同步到settings store
      if (parsedSettings.imageViewing) {
        settingsStore.setImageViewingShowPinchCenter(parsedSettings.imageViewing.showPinchCenter);
      }
      if (parsedSettings.theme) {
        settingsStore.setThemeMode(parsedSettings.theme.mode);
      }
      if (parsedSettings.editor) {
        settingsStore.setEditorFontSize(parsedSettings.editor.fontSize);
        settingsStore.setEditorFontFamily(parsedSettings.editor.fontFamily);
        settingsStore.setEditorTabSize(parsedSettings.editor.tabSize);
        settingsStore.setEditorWordWrap(parsedSettings.editor.wordWrap);
      }

      console.log('✅ 设置已保存并同步到应用');
    } catch (error) {
      console.error('❌ 保存设置失败:', error);
      throw error;
    }
  };
}

// 打开设置文件标签页
function openSettings() {
  $q.dialog({
    title: '打开设置',
    message: '请选择打开方式:',
    options: {
      type: 'radio',
      model: 'ui',
      items: [
        { label: '设置界面 (推荐)', value: 'ui' },
        { label: '设置 JSON 文件', value: 'json' },
      ],
    },
    cancel: true,
    persistent: false,
  }).onOk((selectedOption: string) => {
    if (selectedOption === 'ui') {
      // 打开设置标签页
      openSettingsTab();
    } else {
      // 打开设置 JSON 文件
      void openSettingsJson();
    }
  });
}

function openSettingsTab() {
  // 创建一个虚拟的设置文件并在标签页中打开
  const settingsFile = {
    path: '__settings__',
    name: '⚙️ 设置',
    content: '',
    handle: null,
    mime: 'application/settings',
    isImage: false,
    isSettings: true, // 特殊标记
  };

  upsertAndFocus(settingsFile);
}

async function openSettingsJson() {
  try {
    // 从存储层读取设置，如果没有则使用默认设置
    let settingsData = await storage.get<SettingsData>('settings');

    // 如果没有存储的设置，使用当前settings store的设置
    if (!settingsData) {
      settingsData = {
        imageViewing: settingsStore.$state.imageViewing,
        theme: settingsStore.$state.theme,
        editor: settingsStore.$state.editor,
      };
    }

    // 创建设置文件对象
    const settingsFile = {
      path: 'settings.json',
      name: 'settings.json',
      content: JSON.stringify(settingsData, null, 2),
      handle: null,
      mime: 'application/json',
      isImage: false,
      onSave: createSaveCallback(),
    };

    // 通过workspace store打开设置文件
    upsertAndFocus(settingsFile);
  } catch (error) {
    console.error('❌ 打开设置文件失败:', error);
    // 回退到当前settings store的设置
    const currentSettings = {
      imageViewing: settingsStore.$state.imageViewing,
      theme: settingsStore.$state.theme,
      editor: settingsStore.$state.editor,
    };

    const settingsFile = {
      path: 'settings.json',
      name: 'settings.json',
      content: JSON.stringify(currentSettings, null, 2),
      handle: null,
      mime: 'application/json',
      isImage: false,
      onSave: createSaveCallback(),
    };

    upsertAndFocus(settingsFile);
  }
}

const PanelPlaceholder = defineComponent({
  name: 'PanelPlaceholder',
  props: {
    label: {
      type: String,
      required: true,
    },
  },
  setup(props) {
    return () =>
      h('div', { class: 'panel-placeholder' }, [
        h('p', { class: 'placeholder-title' }, props.label),
        h('p', { class: 'placeholder-desc' }, '这里可以挂载其他侧栏页，比如搜索、Git 或调试。'),
      ]);
  },
});

function handleOpenSidebarTab(event: Event) {
  if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return;
  if (!tabs.some((tab) => tab.key === event.detail)) return;
  sidebarPanelVisible.value = true;
  activeTab.value = event.detail;
}

onMounted(async () => {
  try {
    await loadSidebarWidth();
  } catch (error) {
    console.warn('初始化侧边栏失败，将使用默认值', error);
  }
  // 添加键盘事件监听
  window.addEventListener('open-sidebar-tab', handleOpenSidebarTab);
  window.addEventListener('keydown', handleKeyDown);
});
onBeforeUnmount(() => {
  if (isResizing.value) {
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', stopResizing);
  }
  window.removeEventListener('open-sidebar-tab', handleOpenSidebarTab);
  window.removeEventListener('keydown', handleKeyDown);
  document.body.style.userSelect = '';
});
</script>

<style scoped>
/* 侧边栏容器 */
.vscode-shell {
  display: flex;
  height: 100%;
  position: relative;
}

/* 侧边栏面板显示/隐藏动画 */
.sidebar-panel {
  width: 240px;
  min-width: 240px;
  height: 100%;
  background-color: var(--vscode-sideBar-background);
  border-right: 1px solid var(--vscode-sideBar-border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: all 0.2s ease-in-out;
  flex-shrink: 0;
  position: relative;
}

/* 隐藏状态下的侧边栏面板 */
.sidebar-panel[style*='width: 0px'],
.sidebar-panel[style*='width: 0'] {
  min-width: 0;
  border-right: none;
  overflow: hidden;
}

.sidebar-panel * {
  opacity: 1;
  transition: opacity 0.15s ease-in-out;
}

.panel-body {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  overflow: hidden;
}

.panel-scroll {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 0;
}

/* 活动栏底部按钮组 */
.activity-bar-footer {
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--vscode-border);
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

/* 侧边栏切换按钮 */
.toggle-btn {
  background-color: var(--vscode-button-secondaryBackground);
  border: 1px solid var(--vscode-button-secondaryBorder);
  margin-bottom: 4px;
}

.toggle-btn:hover {
  background-color: var(--vscode-button-secondaryHoverBackground);
}

.toggle-btn .material-icons {
  font-size: 16px;
}

/* 设置按钮 */
.activity-bar-footer .settings-btn .material-icons {
  font-size: 18px;
}

.sidebar-resizer {
  position: absolute;
  top: 0;
  right: -2px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  background: transparent;
  transition: background-color 0.15s ease;
}

.sidebar-resizer:hover,
.sidebar-resizer.is-dragging {
  background: rgba(255, 255, 255, 0.08);
}
</style>
