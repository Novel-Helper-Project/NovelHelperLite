<template>
  <div ref="shellRef" class="vscode-shell" :style="shellStyle">
    <nav class="activity-bar" aria-label="活动栏">
      <!-- 标签按钮 -->
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="activity-btn"
        :class="{ 'is-active': tab.key === activeTab && sidebarPanelVisible }"
        type="button"
        :title="tab.badge ? `${tab.label} (${tab.badge})` : tab.label"
        :aria-label="tab.badge ? `${tab.label} (${tab.badge})` : tab.label"
        @click="handleTabClick(tab.key)"
      >
        <CodeContributionIcon v-if="tab.contributedIcon" :icon="tab.contributedIcon" />
        <span v-else class="material-icons">{{ tab.icon }}</span>
        <span v-if="tab.badge" class="activity-badge">{{ tab.badge > 99 ? '99+' : tab.badge }}</span>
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
        <button
          class="activity-btn settings-btn"
          type="button"
          title="设置"
          aria-label="设置"
          @click="openSettings"
        >
          <span class="material-icons">settings</span>
        </button>
      </div>
    </nav>

    <section
      v-show="sidebarPanelVisible"
      class="sidebar-panel"
      :class="{ 'is-resizing': isResizing }"
      :style="panelStyle"
    >
      <div class="panel-header">
        <span class="panel-title">{{ activeTabLabel }}</span>
        <button
          class="panel-collapse-btn"
          type="button"
          title="折叠侧边栏面板"
          aria-label="折叠侧边栏面板"
          @click="toggleSidebarPanel"
        >
          <span class="material-icons">chevron_left</span>
        </button>
      </div>
      <div class="panel-body">
        <div class="panel-scroll">
          <FileExplorer v-show="activeTab === 'explorer'" :class="{ 'explorer-with-views': hasExplorerViews }" />
          <SearchPanel v-show="activeTab === 'search'" />
          <NotesOutlinePanel ref="notesPanel" v-show="activeTab === notesTab" :active="activeTab === notesTab && sidebarPanelVisible" />
          <GitSyncPanel v-show="activeTab === 'git'" />
          <CodeExtensionViewsPanel
            ref="extensionPanel"
            v-show="extensionPanelVisible"
            :class="{ 'explorer-extension-views': activeTab === 'explorer' }"
            :active="extensionPanelVisible && sidebarPanelVisible"
            :container-id="activeTab"
            :fallback-view-ids="activeTab === 'codeViews' ? fallbackViewIds : undefined"
            :exclude-view-ids="ANH_NOTES_VIEW_IDS"
          />
          <PanelPlaceholder
            v-show="!['explorer', 'search', notesTab, 'git'].includes(activeTab) && !extensionPanelVisible"
            :label="activeTabLabel"
          />
        </div>
      </div>
    </section>

    <div
      v-show="sidebarPanelVisible"
      class="sidebar-resizer"
      :class="{ 'is-dragging': isResizing }"
      @pointerdown.prevent="startResizing"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import FileExplorer from './FileExplorer.vue';
import SearchPanel from './SearchPanel.vue';
import NotesOutlinePanel from './NotesOutlinePanel.vue';
import GitSyncPanel from './GitSyncPanel.vue';
import CodeExtensionViewsPanel from './CodeExtensionViewsPanel.vue';
import CodeContributionIcon from './CodeContributionIcon.vue';
import { codeSidebarViewTarget, registeredCodeSidebarViews, requestedCodeViewContainer } from 'src/services/codeViewContainers';
import { resolveCodeViewDefinition } from 'src/services/codeMenus';
import { requestedTreeView } from 'src/services/codeTreeViews';
import { requestedWebviewView } from 'src/services/codeWebviewViews';
import { ANH_NOTES_VIEW_IDS } from 'src/anh/notesTrees';
import { useWorkspaceStore } from 'src/stores/workspace';
import { useSettingsStore } from 'src/stores/settings';
import { storage } from 'src/services/storage';
import { gitBadgeCount } from 'src/services/gitBadgeState';
import { useQuasar } from 'quasar';

type SidebarTab = {
  key: string;
  label: string;
  icon: string;
  contributedIcon?: string | undefined;
  badge?: number | undefined;
};

const $q = useQuasar();
const sidebarViews = computed(() => registeredCodeSidebarViews({ dark: $q.dark.isActive }));
const notesTab = computed(() => resolveCodeViewDefinition(ANH_NOTES_VIEW_IDS[0])?.containerId ?? 'notes');
const fallbackViewIds = computed(() => sidebarViews.value.views.filter(view =>
  !(ANH_NOTES_VIEW_IDS as readonly string[]).includes(view.id) && view.containerId !== 'explorer'
  && !sidebarViews.value.containers.some(container => container.id === view.containerId),
).map(view => view.id));
const tabs = computed<SidebarTab[]>(() => [
  { key: 'explorer', label: '资源管理器', icon: 'folder' },
  { key: 'search', label: '搜索', icon: 'search' },
  ...sidebarViews.value.containers.map(container => ({
    key: container.id, label: container.title, contributedIcon: container.icon, icon: 'view_sidebar',
  })),
  ...(fallbackViewIds.value.length ? [{ key: 'codeViews', label: '扩展视图', icon: 'extension' }] : []),
  { key: 'git', label: '源代码管理', icon: 'fork_right', badge: gitBadgeCount.value || undefined },
  { key: 'dashboard', label: '创作工作台', icon: 'dashboard' },
]);

const shellRef = ref<HTMLElement | null>(null);
const activeTab = ref<SidebarTab['key']>('explorer');
const extensionPanel = ref<InstanceType<typeof CodeExtensionViewsPanel>>();
const notesPanel = ref<InstanceType<typeof NotesOutlinePanel>>();
const hasExplorerViews = computed(() => sidebarViews.value.views.some(view => view.containerId === 'explorer'));
const extensionPanelVisible = computed(() => activeTab.value !== notesTab.value && (
  activeTab.value === 'explorer' ? hasExplorerViews.value
    : activeTab.value === 'codeViews' || sidebarViews.value.containers.some(container => container.id === activeTab.value)
));
const isResizing = ref(false);

const DEFAULT_SIDEBAR_WIDTH = 260;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 520;
const ACTIVITY_BAR_WIDTH = 48;
const SIDEBAR_WIDTH_KEY = 'sidebarWidth';

const sidebarWidth = ref<number>(DEFAULT_SIDEBAR_WIDTH);
let dragStartX = 0;
let dragStartWidth = DEFAULT_SIDEBAR_WIDTH;

const workspaceStore = useWorkspaceStore();
const sidebarPanelVisible = computed<boolean>({
  get: () => workspaceStore.state.sidebarPanelVisible,
  set: (value) => workspaceStore.setSidebarPanelVisible(value),
});
let pendingViewId: string | undefined;
function openRequestedView() {
  const target = pendingViewId && codeSidebarViewTarget(pendingViewId);
  if (!target) return;
  pendingViewId = undefined; activeTab.value = target; sidebarPanelVisible.value = true;
  window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: target }));
}
watch(requestedTreeView, request => { if (request) { pendingViewId = request.id; openRequestedView(); } }, { immediate: true });
watch(requestedWebviewView, request => { if (request) { pendingViewId = request.id; openRequestedView(); } }, { immediate: true });
watch(sidebarViews, openRequestedView);
watch(requestedCodeViewContainer, async request => {
  if (!request || !sidebarViews.value.containers.some(container => container.id === request.id)) return;
  activeTab.value = request.id; sidebarPanelVisible.value = true;
  window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: request.id }));
  await nextTick();
  if (activeTab.value !== request.id || requestedCodeViewContainer.value !== request) return;
  if (activeTab.value === notesTab.value) await notesPanel.value?.focus?.();
  else await extensionPanel.value?.focus?.();
});
watch(tabs, values => { if (!values.some(tab => tab.key === activeTab.value)) activeTab.value = 'explorer'; });

const activeTabLabel = computed(
  () => tabs.value.find((tab) => tab.key === activeTab.value)?.label ?? '侧栏',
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

function handlePointerMove(event: PointerEvent) {
  if (!isResizing.value) return;
  const delta = event.clientX - dragStartX;
  const nextWidth = clampWidth(dragStartWidth + delta);
  sidebarWidth.value = nextWidth;
}

function stopResizing() {
  if (!isResizing.value) return;
  isResizing.value = false;
  window.removeEventListener('pointermove', handlePointerMove);
  window.removeEventListener('pointerup', stopResizing);
  window.removeEventListener('pointercancel', stopResizing);
  document.body.style.userSelect = '';
  void persistSidebarWidth(sidebarWidth.value);
}

function startResizing(event: PointerEvent) {
  if (!sidebarPanelVisible.value) return;
  isResizing.value = true;
  dragStartX = event.clientX;
  dragStartWidth = sidebarWidth.value;
  document.body.style.userSelect = 'none';
  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', stopResizing);
  window.addEventListener('pointercancel', stopResizing);
}

// 键盘事件处理：仅在焦点位于侧栏内部且无弹窗/菜单打开时，Escape 才折叠面板
function handleKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !sidebarPanelVisible.value || event.defaultPrevented) return;
  if (!shellRef.value?.contains(document.activeElement)) return;
  if (document.querySelector('.q-dialog, .q-menu')) return;
  sidebarPanelVisible.value = false;
}

const { upsertAndFocus } = workspaceStore;
const settingsStore = useSettingsStore();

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
        const themeConfig = parsedSettings.theme as {
          mode: 'light' | 'dark' | 'auto';
          colorTheme?: string;
        };
        if (themeConfig.colorTheme) {
          settingsStore.setColorTheme(themeConfig.colorTheme);
        } else {
          settingsStore.setThemeMode(themeConfig.mode);
        }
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
  const target = event.detail === 'notes' ? notesTab.value : event.detail;
  if (!tabs.value.some((tab) => tab.key === target)) return;
  sidebarPanelVisible.value = true;
  activeTab.value = target;
}

onMounted(async () => {
  window.addEventListener('open-sidebar-tab', handleOpenSidebarTab);
  try {
    await loadSidebarWidth();
  } catch (error) {
    console.warn('初始化侧边栏失败，将使用默认值', error);
  }
  // 添加键盘事件监听
  window.addEventListener('keydown', handleKeyDown);
});
onBeforeUnmount(() => {
  if (isResizing.value) {
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', stopResizing);
    window.removeEventListener('pointercancel', stopResizing);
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

/* 侧边栏面板 */
.sidebar-panel {
  width: 260px;
  min-width: 200px;
  height: 100%;
  background-color: var(--vscode-sideBar-background);
  border-right: 1px solid var(--vscode-sideBar-border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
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

.panel-collapse-btn {
  border: 0;
  background: transparent;
  color: var(--vscode-muted);
  width: 24px;
  height: 24px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.panel-collapse-btn:hover {
  background: var(--vscode-list-hoverBackground);
  color: var(--vscode-text);
}

.panel-collapse-btn .material-icons {
  font-size: 18px;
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
  inset: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  padding: 0;
}

.explorer-with-views {
  flex: 1 1 55%;
  height: auto;
  min-height: 120px;
  overflow: hidden;
}

.explorer-extension-views {
  flex: 1 1 45%;
  height: auto;
  min-height: 120px;
  border-top: 1px solid var(--vscode-border);
  overflow: hidden;
}

.activity-btn :deep(.codicon),
.activity-btn :deep(.q-icon) {
  font-size: 20px;
}

.activity-btn {
  position: relative;
}

.activity-badge {
  position: absolute;
  right: 4px;
  bottom: 4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--vscode-activityBarBadge-background, var(--vscode-accent, #007acc));
  color: var(--vscode-activityBarBadge-foreground, #ffffff);
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
  box-sizing: border-box;
  pointer-events: none;
}

/* 活动栏底部按钮组 */
.activity-bar-footer {
  margin-top: auto;
  padding: 6px 0 8px;
  border-top: 1px solid var(--vscode-border);
  width: 100%;
  flex-shrink: 0;
  position: sticky;
  bottom: 0;
  background: var(--vscode-activity-bg);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

/* 侧边栏切换按钮 */
.toggle-btn {
  background-color: var(--vscode-button-secondaryBackground);
  border: 1px solid var(--vscode-button-secondaryBorder);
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
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  touch-action: none;
  background: transparent;
  z-index: 4;
  transition: background-color 0.15s ease;
}

.sidebar-resizer:hover,
.sidebar-resizer.is-dragging {
  background: var(--vscode-accent);
  opacity: 0.45;
}
</style>
