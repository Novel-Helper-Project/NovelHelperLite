<template>
  <div
    class="monaco-pane"
    :class="{ 'active-group': isActiveGroup && orderedGroups.length > 1 }"
    @pointerdown.capture="focusGroup"
    @focusin="focusGroup"
  >
    <!-- 隐藏的测量容器，只渲染未测量的标签，测量后自动移除 -->
    <div ref="tabMeasureRef" class="tab-measure-container" aria-hidden="true">
      <div
        v-for="file in unmeasuredFiles"
        :key="'measure-' + file.uid"
        class="tab"
        :class="{ unloaded: file.isUnloaded }"
        :ref="(el) => setMeasureRef(file.path, el as HTMLDivElement | null)"
      >
        <span class="tab-label">
          {{ file.name }}
          <span v-if="isFileDirty(file)" class="tab-dirty"></span>
          <span v-if="file.isUnloaded" class="tab-unloaded-icon">💤</span>
        </span>
        <button class="tab-close" type="button">×</button>
      </div>
    </div>

    <div class="tabstrip">
      <div ref="tabbarRef" class="tabbar">
        <div ref="tabTrackRef" class="tab-track" :style="tabTrackStyle">
          <div class="tab-spacer" :style="{ width: `${tabLayout.before}px` }" />
          <template v-for="entry in tabLayout.visible" :key="entry.file.uid">
            <div
              class="tab"
              :class="{
                active: entry.file.uid === workspace.currentFile?.uid,
                unloaded: entry.file.isUnloaded,
              }"
              @mousedown.left="activateTab(entry.file.path)"
              draggable="true"
              @dragstart="dragTab($event, entry.file)"
              @dragover.prevent
              @drop.stop.prevent="dropTab($event, entry.file)"
              :ref="(el) => setTabRef(entry.file.path, el as HTMLDivElement | null)"
              :title="
                entry.file.isUnloaded
                  ? `${entry.file.name} (已卸载，点击重新加载)`
                  : entry.file.name
              "
            >
              <span class="tab-label">
                {{ entry.file.name }}
                <span v-if="isFileDirty(entry.file)" class="tab-dirty" aria-hidden="true"></span>
                <span v-if="entry.file.isUnloaded" class="tab-unloaded-icon" aria-hidden="true"
                  >💤</span
                >
              </span>
              <button
                class="tab-close"
                type="button"
                @mousedown.stop
                @click.stop="closeTab(entry.file.path)"
              >
                ×
              </button>
            </div>
          </template>
          <div class="tab-spacer" :style="{ width: `${tabLayout.after}px` }" />
          <div v-if="surface !== 'editor'" class="tab active dashboard-tab" :title="surfaceTitle">
            <span class="tab-label"
              ><span class="material-icons tab-icon">{{
                surface === 'notes' ? 'sticky_note_2' : 'dashboard'
              }}</span
              >{{ surfaceTitle }}</span
            >
            <button class="tab-close" type="button" title="关闭工作台" @click="surface = 'editor'">
              ×
            </button>
          </div>
          <div v-if="!workspace.openFiles.length && surface === 'editor'" class="tab-placeholder">
            暂无打开的文件
          </div>
        </div>
      </div>

      <div class="tabstrip-actions">
        <EditorTitleActions
          v-if="surface === 'editor' && workspace.currentFile"
          :file="workspace.currentFile"
        />
        <div class="group-controls row items-center no-wrap">
          <span v-if="orderedGroups.length > 1" class="group-index-badge">
            第 {{ orderedGroups.indexOf(groupId) + 1 }} 组
          </span>
          <q-btn
            dense
            flat
            size="sm"
            class="desktop-group-action"
            :icon="groupLocked ? 'lock' : 'lock_open'"
            :title="groupLocked ? '解锁编辑器组' : '锁定编辑器组'"
            :aria-pressed="groupLocked"
            @click="store.setEditorGroupLocked(groupId, !groupLocked)"
          />
          <q-btn
            dense
            flat
            size="sm"
            class="desktop-group-action"
            icon="vertical_split"
            title="向右拆分当前标签页"
            @click="split('right')"
          />
          <q-btn
            dense
            flat
            size="sm"
            class="desktop-group-action"
            icon="horizontal_split"
            title="向下拆分当前标签页"
            @click="split('down')"
          />
          <q-btn dense flat size="sm" icon="more_horiz" title="标签页组操作">
            <q-menu
              ><q-list dense>
                <q-item clickable v-close-popup @click="store.setEditorGroupLocked(groupId, !groupLocked)">
                  <q-item-section>{{ groupLocked ? '解锁编辑器组' : '锁定编辑器组' }}</q-item-section>
                </q-item>
                <q-item
                  v-for="direction in directions"
                  :key="direction.id"
                  clickable
                  v-close-popup
                  @click="split(direction.id)"
                >
                  <q-item-section>向{{ direction.label }}拆分当前标签页</q-item-section>
                </q-item>
                <template v-if="workspace.currentFile">
                  <template v-for="target in otherGroups" :key="target.id">
                    <q-item clickable v-close-popup @click="transfer(target.id, false)"
                      ><q-item-section>移动标签页到第 {{ target.number }} 组</q-item-section></q-item
                    >
                    <q-item clickable v-close-popup @click="transfer(target.id, true)"
                      ><q-item-section>在第 {{ target.number }} 组打开</q-item-section></q-item
                    >
                  </template>
                </template>
                <q-item
                  v-if="otherGroups.length"
                  clickable
                  v-close-popup
                  @click="store.joinEditorGroup(groupId)"
                  ><q-item-section>合并到相邻组</q-item-section></q-item
                >
                <q-separator />
                <q-item
                  v-for="file in store.state.openFiles"
                  :key="file.uid"
                  clickable
                  v-close-popup
                  @click="activateTab(file.path)"
                  ><q-item-section>打开 {{ file.name }}</q-item-section></q-item
                >
              </q-list></q-menu
            >
          </q-btn>
        </div>
      </div>
    </div>
    <div
      v-if="surface !== 'editor' || (workspace.currentFile && !workspace.currentFile.webviewId)"
      class="editor-toolbar"
    >
      <span class="breadcrumb-path">
        {{
          surface === 'notes'
            ? 'novel-helper/notes'
            : surface === 'dashboard'
              ? 'novel-helper/dashboard'
              : currentPathLabel
        }}
      </span>
    </div>

    <q-banner v-if="workspace.currentFile?.trackingError" class="bg-orange-1 text-negative" dense>{{
      workspace.currentFile.trackingError
    }}</q-banner>
    <div ref="editorBodyRef" class="editor-body">
      <WritingDashboard v-if="surface === 'dashboard'" />
      <StickyNotesBoard v-else-if="surface === 'notes'" />
      <ProjectWelcome v-else-if="!workspace.currentFile" />

      <!-- 保持 keep-alive 挂载，避免切换到 Hello/工作台等 Webview 标签页时销毁所有已缓存的 Monaco 编辑器 -->
      <div
        v-show="surface === 'editor' && !!workspace.currentFile && !workspace.currentFile.webviewId"
        class="editor-keepalive-host"
      >
        <keep-alive :max="keepAliveMax">
          <EditorTabContent
            v-if="lastTextFile"
            :key="editorInstanceId(lastTextFile)"
            :file="lastTextFile"
            :group-id="groupId"
          />
        </keep-alive>
      </div>
      <CodeWebviewPanel v-for="file in webviewFiles" :key="file.uid" :file="file"
        :visible="surface === 'editor' && workspace.currentFile?.uid === file.uid"
        v-show="surface === 'editor' && workspace.currentFile?.uid === file.uid" />
    </div>
    <q-dialog v-model="titleSettingsOpen"
      ><q-card style="width: 680px; max-width: 95vw">
        <q-card-section class="row items-center"
          >扩展与编辑器设置<q-space /><q-btn flat round icon="close" v-close-popup
        /></q-card-section>
        <CodeSettings
          v-if="titleSettingsOpen"
          :initial-query="titleSettingsQuery"
          style="max-height: 75vh"
        /> </q-card
    ></q-dialog>
    <q-dialog v-model="commentsOpen" position="right" seamless>
      <DocumentCommentsPanel
        v-if="workspace.currentFile"
        :key="workspace.currentFile.uid"
        :file="workspace.currentFile"
        @close="commentsOpen = false"
      />
    </q-dialog>
  </div>
</template>

<script setup lang="ts">
import CodeWebviewPanel from './CodeWebviewPanel.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { Dialog, Notify } from 'quasar';
import { groupIds, type SplitDirection } from 'src/services/editorGroupLayout';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import { activateCodeEditor, commands, getCodeEditor } from 'src/services/codeApi';
import { readTabDrag, TAB_DRAG_TYPE } from 'src/services/editorTabDrag';

import { useWorkspaceStore } from 'src/stores/workspace';
import type { OpenFile } from 'src/stores/workspace';
import { useSettingsStore } from 'src/stores/settings';

import EditorTitleActions from './EditorTitleActions.vue';
import CodeSettings from './CodeSettings.vue';
import EditorTabContent from './EditorTabContent.vue';
import ProjectWelcome from './ProjectWelcome.vue';
import WritingDashboard from './WritingDashboard.vue';
import StickyNotesBoard from './StickyNotesBoard.vue';
import DocumentCommentsPanel from './DocumentCommentsPanel.vue';
import { saveFile } from 'src/services/fileSaver';

const props = defineProps<{ groupId: string }>();
const groupId = computed(() => props.groupId);
const store = useWorkspaceStore();
const workspace = reactive({
  get openFiles() {
    return store.getGroupFiles(props.groupId);
  },
  get currentFile() {
    const uid = store.state.editorGroups.groups[props.groupId]?.activeFileUid;
    return store.getGroupFiles(props.groupId).find((file) => file.uid === uid) ?? null;
  },
});
const isActiveGroup = computed(() => store.state.editorGroups.activeGroupId === props.groupId);
const groupLocked = computed(() => !!store.state.editorGroups.groups[props.groupId]?.locked);
const orderedGroups = computed(() => groupIds(store.state.editorGroups.root));
const otherGroups = computed(() =>
  orderedGroups.value.flatMap((id, index) =>
    id === props.groupId ? [] : [{ id, number: index + 1 }],
  ),
);
const directions: { id: SplitDirection; label: string }[] = [
  { id: 'left', label: '左' },
  { id: 'right', label: '右' },
  { id: 'up', label: '上' },
  { id: 'down', label: '下' },
];
const reloadUnloadedFile = store.reloadUnloadedFile;
function setActiveFile(path: string) {
  store.setActiveFile(path, props.groupId);
}
function closeFile(path: string) {
  const file = workspace.openFiles.find((file) => file.path === path);
  if (file) store.closeEditorTab(props.groupId, file.uid);
}
function focusGroup() {
  if (!isActiveGroup.value) store.focusEditorGroup(props.groupId);
  const file = workspace.currentFile;
  const uid = file ? editorInstanceId(file) : undefined;
  activateCodeEditor(uid !== undefined && getCodeEditor(uid) ? uid : undefined);
}
function split(direction: SplitDirection) {
  const id = store.splitEditorGroup(props.groupId, direction);
  if (id)
    void nextTick(() => {
      const group = store.state.editorGroups.groups[id];
      const file = store.getGroupFiles(id).find((file) => file.uid === group?.activeFileUid);
      if (file) activateCodeEditor(editorInstanceId(file), true);
    });
}
function transfer(target: string, copy: boolean) {
  if (workspace.currentFile)
    store.moveEditorTab(workspace.currentFile.uid, props.groupId, target, copy);
}
function dragTab(event: DragEvent, file: OpenFile) {
  event.dataTransfer?.setData(
    TAB_DRAG_TYPE,
    JSON.stringify({ workspaceId: store.state.workspaceId, groupId: props.groupId, uid: file.uid }),
  );
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove';
}
function dropTab(event: DragEvent, before: OpenFile) {
  const data = readTabDrag(event, store.state.workspaceId);
  if (data)
    store.moveEditorTab(
      data.uid,
      data.groupId,
      props.groupId,
      event.ctrlKey || event.metaKey,
      workspace.openFiles.findIndex((file) => file.uid === before.uid),
    );
}

const settingsStore = useSettingsStore();
const commentsOpen = ref(false);
const titleSettingsOpen = ref(false),
  titleSettingsQuery = ref('');
function titleEvent(event: Event) {
  const detail = (event as CustomEvent<{ instanceId: number; query?: string }>).detail;
  if (!workspace.currentFile || detail?.instanceId !== editorInstanceId(workspace.currentFile))
    return;
  if (event.type === 'editor-title-comments') commentsOpen.value = true;
  else {
    titleSettingsQuery.value = detail.query ?? '';
    titleSettingsOpen.value = true;
  }
}
const surface = ref<'editor' | 'dashboard' | 'notes'>('editor');
const surfaceTitle = computed(() => (surface.value === 'notes' ? '便签看板' : '创作工作台'));
function showNotes() {
  if (isActiveGroup.value) surface.value = 'notes';
}
function showEditor() {
  if (isActiveGroup.value) surface.value = 'editor';
}

const webviewFiles = computed(() => workspace.openFiles.filter((file) => !!file.webviewId));
const lastTextFileUid = ref<number | null>(null);
const lastTextFile = computed<OpenFile | null>(() => {
  const current = workspace.currentFile;
  if (current && !current.webviewId) return current;
  if (lastTextFileUid.value === null) return null;
  return workspace.openFiles.find((file) => file.uid === lastTextFileUid.value && !file.webviewId) ?? null;
});
watch(
  () => workspace.currentFile,
  (file) => {
    if (file && !file.webviewId) {
      lastTextFileUid.value = file.uid;
    } else if (
      lastTextFileUid.value !== null &&
      !workspace.openFiles.some((candidate) => candidate.uid === lastTextFileUid.value)
    ) {
      lastTextFileUid.value = null;
    }
  },
  { immediate: true },
);

// 动态计算 keep-alive 的 max 值
const keepAliveMax = computed(() => {
  if (settingsStore.tabs.enableGC) {
    return settingsStore.tabs.maxCachedTabs;
  }
  return 20; // 默认值
});

const editorBodyRef = ref<HTMLDivElement | null>(null);
const tabbarRef = ref<HTMLDivElement | null>(null);
const tabTrackRef = ref<HTMLDivElement | null>(null);
const tabMeasureRef = ref<HTMLDivElement | null>(null);
const measureRefs = new Map<string, HTMLDivElement>();
const measuredPaths = ref(new Set<string>()); // 已测量的文件路径
// 记录每个文件测量时的休眠状态，用于检测状态变化
const measuredUnloadedState = new Map<string, boolean>();

// 计算未测量的文件列表（包括状态变化的文件）
const unmeasuredFiles = computed(() => {
  return workspace.openFiles.filter((file) => {
    // 如果从未测量过，需要测量
    if (!measuredPaths.value.has(file.path)) return true;
    // 如果状态发生变化，需要重新测量
    const prevState = measuredUnloadedState.get(file.path);
    if (prevState !== undefined && prevState !== !!file.isUnloaded) {
      // 状态变化，清除旧测量数据
      measuredPaths.value.delete(file.path);
      tabSizes.delete(file.path);
      return true;
    }
    return false;
  });
});
let resizeObserver: ResizeObserver | null = null;
let revealListener: ((event: Event) => void) | null = null;
let activateTabListener: ((event: Event) => void) | null = null;
let closeTabListener: ((event: Event) => void) | null = null;
let pendingReveal: RevealDetail | null = null;
let tabbarWheelListener: ((event: WheelEvent) => void) | null = null;
let tabResizeObserver: ResizeObserver | null = null;
const tabRefs = new Map<string, HTMLDivElement>();
const tabScroll = ref(0);
const tabMetrics = reactive({ viewport: 0 });
const tabSizes = new Map<string, number>();
const tabSizesVersion = ref(0);
let tabTouchStartX: number | null = null;
let tabTouchStartScroll = 0;
let dashboardListener: ((event: Event) => void) | null = null;
const TAB_GAP = 0;
const TAB_OVERSCAN = 120;

const tabLayout = computed(() => {
  // depend on sizes version
  // eslint-disable-next-line @typescript-eslint/no-unused-expressions
  tabSizesVersion.value;
  let acc = 0;
  const positions: Array<{
    file: OpenFile;
    start: number;
    end: number;
  }> = [];
  for (const file of workspace.openFiles) {
    const width = tabSizes.get(file.path) ?? 120;
    const start = acc;
    const end = start + width;
    positions.push({ file, start, end });
    acc = end + TAB_GAP;
  }
  const total = acc > 0 ? acc - TAB_GAP : 0;
  const viewport = tabMetrics.viewport || 0;
  const windowStart = Math.max(0, tabScroll.value - TAB_OVERSCAN);
  const windowEnd = tabScroll.value + viewport + TAB_OVERSCAN;
  const visible = positions.filter((pos) => pos.end > windowStart && pos.start < windowEnd);
  const firstVisible = visible[0];
  const lastVisible = visible[visible.length - 1];
  const before = firstVisible ? firstVisible.start : 0;
  const lastEnd = lastVisible ? lastVisible.end : 0;
  const after = Math.max(0, total - lastEnd);
  const visibleWidth = firstVisible && lastVisible ? lastEnd - firstVisible.start : 0;
  return {
    total,
    visible,
    before,
    after,
    visibleWidth,
  };
});

const tabTrackStyle = computed(() => ({
  transform: `translateX(-${tabScroll.value}px)`,
}));

const currentPathLabel = computed(() => {
  if (workspace.currentFile?.webviewId) return '扩展视图';
  const path = workspace.currentFile?.path;
  if (!path) return '请选择左侧文件以打开';
  const normalized = path.replace(/^\\+/, '/');
  return normalized.replace(/^\/+/, '/');
});

onMounted(() => {
  window.addEventListener('editor-title-comments', titleEvent);
  window.addEventListener('editor-title-settings', titleEvent);
  dashboardListener = (event) => {
    if (!isActiveGroup.value) return;
    if ((event as CustomEvent<{ section?: string }>).detail?.section !== 'tracking') {
      void commands.executeCommand('andrea.openWritingDashboard');
      return;
    }
    surface.value = 'dashboard';
  };
  window.addEventListener('open-dashboard', dashboardListener);
  window.addEventListener('open-notes', showNotes);
  window.addEventListener('open-editor', showEditor);

  revealListener = (event: Event) => {
    if (isActiveGroup.value) handleRevealEvent(event);
  };
  window.addEventListener('workspace-reveal', revealListener);

  // 监听激活标签页事件（供外部调用）
  activateTabListener = (event: Event) => {
    if (!isActiveGroup.value) return;
    const detail = (event as CustomEvent<{ path: string }>).detail;
    if (detail?.path) {
      void activateTab(detail.path);
    }
  };
  window.addEventListener('editor-activate-tab', activateTabListener);

  // 监听关闭标签页事件（供外部调用）
  closeTabListener = (event: Event) => {
    if (!isActiveGroup.value) return;
    const detail = (event as CustomEvent<{ path: string }>).detail;
    if (detail?.path) {
      closeTab(detail.path);
    }
  };
  window.addEventListener('editor-close-tab', closeTabListener);

  tabbarWheelListener = (event: WheelEvent) => handleTabbarWheel(event);
  tabbarRef.value?.addEventListener('wheel', tabbarWheelListener, { passive: false });
  if (tabbarRef.value) {
    tabbarRef.value.addEventListener('touchstart', handleTabTouchStart, { passive: true });
    tabbarRef.value.addEventListener('touchmove', handleTabTouchMove, { passive: false });
    tabbarRef.value.addEventListener('touchend', handleTabTouchEnd, { passive: true });
  }
  measureTabs();
  if ('ResizeObserver' in window) {
    tabResizeObserver = new ResizeObserver(() => measureTabs());
    const host = tabbarRef.value;
    const track = tabTrackRef.value;
    if (host) tabResizeObserver.observe(host);
    if (track) tabResizeObserver.observe(track);
  }

  watch(
    () => workspace.openFiles.length,
    () => {
      void nextTick(() => {
        measureTabs();
        ensureActiveTabVisible();
      });
    },
  );

  watch(
    () => workspace.currentFile?.uid,
    (current, previous) => {
      if (current !== previous && current !== undefined) surface.value = 'editor';
    },
  );

  watch(
    () => workspace.openFiles.map((f) => f.path).join('|'),
    () => {
      void nextTick(() => {
        measureTabs();
        ensureActiveTabVisible();
      });
    },
  );

  // 监听标签页休眠状态变化，触发重新测量
  watch(
    () => workspace.openFiles.map((f) => `${f.path}:${f.isUnloaded ? '1' : '0'}`).join('|'),
    () => {
      void nextTick(() => {
        measureTabs();
      });
    },
  );

  watch(
    () => tabLayout.value.total,
    () => {
      clampTabScroll();
    },
  );
});

onBeforeUnmount(() => {
  window.removeEventListener('editor-title-comments', titleEvent);
  window.removeEventListener('editor-title-settings', titleEvent);
  window.removeEventListener('open-notes', showNotes);
  window.removeEventListener('open-editor', showEditor);
  if (dashboardListener) {
    window.removeEventListener('open-dashboard', dashboardListener);
    dashboardListener = null;
  }
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (revealListener) {
    window.removeEventListener('workspace-reveal', revealListener);
    revealListener = null;
  }
  if (activateTabListener) {
    window.removeEventListener('editor-activate-tab', activateTabListener);
    activateTabListener = null;
  }
  if (closeTabListener) {
    window.removeEventListener('editor-close-tab', closeTabListener);
    closeTabListener = null;
  }
  if (tabbarWheelListener && tabbarRef.value) {
    tabbarRef.value.removeEventListener('wheel', tabbarWheelListener);
  }
  if (tabbarRef.value) {
    tabbarRef.value.removeEventListener('touchstart', handleTabTouchStart);
    tabbarRef.value.removeEventListener('touchmove', handleTabTouchMove);
    tabbarRef.value.removeEventListener('touchend', handleTabTouchEnd);
  }
  if (tabResizeObserver) {
    tabResizeObserver.disconnect();
    tabResizeObserver = null;
  }
});

type RevealDetail = { path: string; line: number; column?: number };

function handleRevealEvent(event: Event) {
  const detail = (event as CustomEvent<RevealDetail>).detail;
  if (!detail) return;
  pendingReveal = detail;
  applyPendingReveal();
}

function handleTabbarWheel(event: WheelEvent) {
  const host = tabbarRef.value;
  if (!host) return;
  // 将纵向滚动转为横向滚动
  const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  if (delta === 0) return;
  event.preventDefault();
  updateTabScroll(tabScroll.value + delta);
}

function handleTabTouchStart(event: TouchEvent) {
  if (!event.touches?.length) return;
  tabTouchStartX = event.touches[0]?.clientX ?? null;
  tabTouchStartScroll = tabScroll.value;
}

function handleTabTouchMove(event: TouchEvent) {
  if (tabTouchStartX == null) return;
  if (!event.touches?.length) return;
  const currentX = event.touches[0]?.clientX ?? tabTouchStartX;
  const delta = tabTouchStartScroll + (tabTouchStartX - currentX);
  if (Math.abs(tabTouchStartX - currentX) > 2) {
    event.preventDefault();
  }
  updateTabScroll(delta);
}

function handleTabTouchEnd() {
  tabTouchStartX = null;
}

function applyPendingReveal() {
  if (!pendingReveal) return;
  if (!workspace.currentFile || workspace.currentFile.path !== pendingReveal.path) return;
  // Monaco 编辑器现在由 EditorContainer 管理,reveal 功能已废弃
  pendingReveal = null;
}

function measureTabs() {
  const host = tabbarRef.value;
  if (!host) return;
  tabMetrics.viewport = host.clientWidth;

  // 从测量容器获取未测量标签的宽度
  for (const file of workspace.openFiles) {
    if (measuredPaths.value.has(file.path)) {
      // 已经测量过，跳过
      continue;
    }

    const measureEl = measureRefs.get(file.path);
    if (measureEl) {
      // 测量并缓存宽度
      tabSizes.set(file.path, measureEl.offsetWidth);
      // 记录测量时的休眠状态
      measuredUnloadedState.set(file.path, !!file.isUnloaded);
      // 标记为已测量，下次渲染时将从测量容器中移除
      measuredPaths.value.add(file.path);
    } else {
      // 如果测量元素不存在，尝试从可见元素获取
      const visibleEl = tabRefs.get(file.path);
      if (visibleEl) {
        tabSizes.set(file.path, visibleEl.offsetWidth);
        measuredUnloadedState.set(file.path, !!file.isUnloaded);
        measuredPaths.value.add(file.path);
      } else if (!tabSizes.has(file.path)) {
        // 最后才使用默认值（不标记为已测量，等待下次测量）
        tabSizes.set(file.path, 120);
      }
    }
  }

  // 清理已关闭文件的测量记录
  const openPaths = new Set(workspace.openFiles.map((f) => f.path));
  for (const path of measuredPaths.value) {
    if (!openPaths.has(path)) {
      measuredPaths.value.delete(path);
      measuredUnloadedState.delete(path);
      tabSizes.delete(path);
    }
  }

  tabSizesVersion.value += 1;
  clampTabScroll();
}

function setMeasureRef(path: string, el: HTMLDivElement | null) {
  if (el) {
    measureRefs.set(path, el);
  } else {
    measureRefs.delete(path);
  }
}

function clampTabScroll() {
  // 使用 tabLayout.total，它基于所有标签的缓存宽度计算
  const totalWidth = tabLayout.value.total;
  const max = Math.max(0, totalWidth - tabMetrics.viewport);
  tabScroll.value = Math.max(0, Math.min(tabScroll.value, max));
}

function updateTabScroll(next: number) {
  // 使用 tabLayout.total，它基于所有标签的缓存宽度计算
  const totalWidth = tabLayout.value.total;
  const max = Math.max(0, totalWidth - tabMetrics.viewport);
  const clampedValue = Math.max(0, Math.min(next, max));
  tabScroll.value = clampedValue;
}

function setTabRef(path: string, el: HTMLDivElement | null) {
  if (el) {
    tabRefs.set(path, el);
  } else {
    tabRefs.delete(path);
  }
}

function ensureActiveTabVisible() {
  if (!workspace.currentFile) return;
  const pos = getTabPosition(workspace.currentFile.path);
  if (!pos) return;
  const hostWidth = tabMetrics.viewport;
  const current = tabScroll.value;
  const visibleEnd = current + hostWidth;
  if (pos.start < current) {
    updateTabScroll(pos.start);
  } else if (pos.end > visibleEnd) {
    updateTabScroll(pos.end - hostWidth);
  }
}

function getTabPosition(path: string): { start: number; end: number } | null {
  let acc = 0;
  for (const file of workspace.openFiles) {
    const width = tabSizes.get(file.path) ?? 120;
    const start = acc;
    const end = start + width;
    if (file.path === path) return { start, end };
    acc = end + TAB_GAP;
  }
  return null;
}

// 方案 B：Milkdown 完全使用 flex 布局填满 editor-body，不再单独计算高度

async function activateTab(path: string) {
  surface.value = 'editor';
  // 检查文件是否已卸载，如果是则先重新加载
  const file = workspace.openFiles.find((f) => f.path === path);
  if (file?.isUnloaded) {
    await reloadUnloadedFile(path);
  }

  setActiveFile(path);
  void nextTick(() => {
    ensureActiveTabVisible();
    if (workspace.currentFile) activateCodeEditor(editorInstanceId(workspace.currentFile), true);
  });
}

function closeTab(path: string) {
  const file = workspace.openFiles.find((file) => file.path === path);
  if (!file) return;
  const elsewhere = Object.values(store.state.editorGroups.groups).some(
    (group) => group.id !== props.groupId && group.tabs.some((tab) => tab.fileUid === file.uid),
  );
  if (!isFileDirty(file) || elsewhere) {
    closeFile(path);
    return;
  }
  Dialog.create({
    title: '未保存的更改',
    message: `文件「${file.name}」有未保存的更改。`,
    options: {
      type: 'radio',
      model: 'save',
      items: [
        { label: '保存后关闭', value: 'save' },
        { label: '放弃更改', value: 'discard' },
      ],
    },
    cancel: { label: '取消', flat: true },
    ok: { label: '确定', color: 'primary' },
    persistent: true,
  }).onOk((choice: string) => {
    if (choice === 'discard') {
      closeFile(path);
      return;
    }
    void saveFile(file, file.content)
      .then(() => {
        if (!isFileDirty(file)) closeFile(path);
      })
      .catch((error: unknown) => {
        Notify.create({ type: 'negative', message: `保存失败，标签页已保留：${String(error)}` });
      });
  });
}

function isFileDirty(file: OpenFile) {
  return !!file.trackingError || file.content !== (file.savedContent ?? '');
}
</script>

<style scoped>
/* 隐藏的测量容器，用于预先计算所有标签宽度 */
.tab-measure-container {
  position: absolute;
  visibility: hidden;
  pointer-events: none;
  height: 0;
  overflow: hidden;
  display: flex;
  gap: 4px;
}

.active-group {
  box-shadow: inset 0 0 0 1px var(--vscode-focusBorder, #4dabf7);
}
.tabstrip-actions {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  max-width: 55%;
  min-width: 0;
  border-left: 1px solid var(--vscode-border);
  background: var(--vscode-tab-inactiveBackground);
}
.group-controls {
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 0 4px;
  flex-shrink: 0;
}
.group-controls :deep(.q-btn) {
  min-width: 26px;
  min-height: 26px;
  color: var(--vscode-muted);
}
.group-controls :deep(.q-btn:hover) {
  color: var(--vscode-text);
}
.group-index-badge {
  font-size: 11px;
  color: var(--vscode-muted);
  padding: 0 4px;
  white-space: nowrap;
}
.monaco-pane {
  min-height: 0;
  height: 100%;
  max-height: 100%;
  flex: 1;
  min-width: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 0;
  overflow: hidden;
  background: var(--vscode-main-bg);
}

.tabstrip {
  display: flex;
  align-items: stretch;
  flex-shrink: 0;
  min-width: 0;
  height: 36px;
  box-sizing: border-box;
  background: var(--vscode-tab-inactiveBackground);
  border-bottom: 1px solid var(--vscode-border);
}
.tabbar {
  flex: 1 1 0;
  height: 100%;
  padding: 0;
  background: transparent;
  overflow: hidden;
  position: relative;
  min-width: 0;
}

.tab-track {
  display: flex;
  align-items: stretch;
  gap: 0;
  height: 100%;
  min-width: 100%;
  will-change: transform;
  transition: transform 0.08s ease-out;
}

.tab-spacer {
  flex: 0 0 auto;
}

.tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: 0 10px;
  flex: 0 0 auto;
  margin-right: 0;
  border-right: 1px solid var(--vscode-border);
  border-top: 2px solid transparent;
  box-sizing: border-box;
  cursor: pointer;
  color: var(--vscode-muted);
  transition:
    background 0.15s ease,
    color 0.15s ease;
}

@media (max-width: 640px) {
  .desktop-group-action {
    display: none;
  }

  .tabstrip {
    height: 38px;
  }

  .tab {
    padding: 0 8px;
  }
}

.tab.active {
  background: var(--vscode-tab-activeBackground);
  color: var(--vscode-text);
  border-top-color: var(--vscode-accent);
}

.tab:hover {
  background: var(--vscode-tab-hoverBackground);
  color: var(--vscode-text);
}

.tab.active:hover {
  background: var(--vscode-tab-activeBackground);
}

.tab-label {
  font-size: 12px;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.tab-dirty {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--vscode-text);
  opacity: 0.75;
}

.tab-unloaded-icon {
  font-size: 10px;
  margin-left: 2px;
  opacity: 0.7;
}

.tab.unloaded {
  opacity: 0.6;
}

.tab.unloaded .tab-label {
  font-style: italic;
}

.tab-close {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
}

.tab-placeholder {
  color: var(--vscode-muted);
  font-size: 12px;
  padding: 0 8px;
}

.monaco-host {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  width: 100%;
  height: 100%;
}

.monaco-wrapper {
  width: 100%;
  height: 100%;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.milkdown-wrapper {
  width: 100%;
  height: 100%;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.editor-body {
  flex: 1 1 auto;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  min-height: 0;
  max-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--vscode-editor-background);
  padding: 0;
  margin: 0;
  overflow: hidden;
  box-sizing: border-box;
}

.editor-keepalive-host {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.welcome {
  height: 100%;
  display: grid;
  place-items: center;
  text-align: center;
  color: var(--vscode-muted);
  gap: 6px;
}

.welcome-title {
  font-size: 18px;
  color: var(--vscode-text);
  font-weight: 700;
}

.welcome-subtitle,
.welcome-hint {
  font-size: 13px;
}

.editor-toolbar {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  height: 24px;
  padding: 0 10px;
  background: var(--vscode-editor-background);
  border-bottom: 1px solid var(--vscode-border);
  overflow: hidden;
}

.breadcrumb-path {
  font-size: 12px;
  color: var(--vscode-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.image-viewer {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.image-placeholder {
  flex: 1;
  display: grid;
  place-items: center;
  border: 1px dashed var(--vscode-border);
  border-radius: 0;
  color: var(--vscode-muted);
  background: var(--vscode-editor-background);
  font-size: 13px;
}

.theme-light .image-placeholder {
  background: var(--vscode-editor-background);
}

/* 选择手柄样式 */
.selection-handle {
  position: absolute;
  width: 4px; /* 增大手柄宽度，更容易触摸 */
  background-color: #007acc; /* VSCode 默认选中色 */
  pointer-events: auto;
  z-index: 100;
  touch-action: none; /* 防止拖动时触发滚动 */
  border-radius: 2px; /* 稍微圆角 */
}

/* 透明扩展区域 - 增大可点击区域 */
.selection-handle::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 24px; /* 24x24px 的触摸区域 */
  height: 24px;
  /* 透明但可点击 */
  background-color: transparent;
  border-radius: 50%;
  /* 确保在主手柄下面 */
  z-index: -1;
}

/* 圆点头部 - 使用伪元素 */
.selection-handle::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -6px; /* 调整圆点位置 */
  transform: translateX(-50%); /* 居中 */
  width: 8px; /* 圆点尺寸 */
  height: 8px;
  border-radius: 50%; /* 完全的圆形 */
  background-color: #007acc;
}

/* 圆点中心隐藏的点击扩大区域 */
.selection-handle::before {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -10px; /* 与圆点对齐 */
  transform: translateX(-50%);
  width: 16px; /* 扩大点击区域 */
  height: 16px;
  border-radius: 50%; /* 圆形 */
  background-color: transparent; /* 透明 */
  pointer-events: auto; /* 确保可点击 */
  z-index: 10; /* 在圆点上方 */
}
</style>
