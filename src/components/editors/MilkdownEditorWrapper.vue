<template>
  <div
    class="milkdown-editor-container"
    @keydown="handleKeydown"
    @scroll.passive="handleContainerScroll"
  >
    <!-- 右上角版式与主题快捷栏 -->
    <div class="milkdown-appearance-anchor" @mousedown.stop>
      <button
        type="button"
        class="milkdown-appearance-trigger"
        :class="{ open: appearancePanelOpen }"
        title="调整 Milkdown 版式与编辑器主题"
        @click="appearancePanelOpen = !appearancePanelOpen"
      >
        <span class="trigger-dot" :style="{ background: currentTheme.swatch }"></span>
        <span class="trigger-layout">{{ currentLayoutLabel }}</span>
        <span class="trigger-sep">·</span>
        <span class="trigger-theme">{{ currentTheme.label }}</span>
      </button>

      <div v-if="appearancePanelOpen" class="milkdown-appearance-panel">
        <div class="panel-header">
          <span class="panel-title">Milkdown 版式与主题</span>
          <button type="button" class="panel-reset" @click="resetMilkdownAppearance">恢复默认</button>
        </div>

        <div class="panel-section">
          <div class="section-label">版式预设</div>
          <div class="preset-grid">
            <button
              v-for="preset in MILKDOWN_LAYOUT_PRESETS"
              :key="preset.id"
              type="button"
              class="preset-chip"
              :class="{ active: milkdownAppearance.layout === preset.id }"
              :title="preset.description"
              @click="onSelectLayout(preset.id)"
            >
              {{ preset.label }}
            </button>
          </div>
        </div>

        <div class="panel-section">
          <div class="section-label">编辑器主题</div>
          <div class="theme-grid">
            <button
              v-for="theme in MILKDOWN_THEMES"
              :key="theme.id"
              type="button"
              class="theme-chip"
              :class="{ active: milkdownAppearance.theme === theme.id }"
              @click="milkdownAppearance.theme = theme.id"
            >
              <span class="theme-swatch" :style="{ background: theme.swatch }"></span>
              <span class="theme-name">{{ theme.label }}</span>
            </button>
          </div>
        </div>

        <div class="panel-section">
          <div class="section-label">字体</div>
          <div class="preset-grid">
            <button
              v-for="font in MILKDOWN_FONT_FAMILIES"
              :key="font.id"
              type="button"
              class="preset-chip"
              :class="{ active: milkdownAppearance.fontFamily === font.id }"
              @click="milkdownAppearance.fontFamily = font.id"
            >
              {{ font.label }}
            </button>
          </div>
        </div>

        <div class="panel-section sliders">
          <label class="slider-row">
            <span>字号</span>
            <input
              v-model.number="milkdownAppearance.fontSize"
              type="range"
              min="13"
              max="24"
              step="1"
            />
            <span class="slider-val">{{ milkdownAppearance.fontSize }}px</span>
          </label>
          <label class="slider-row">
            <span>行距</span>
            <input
              v-model.number="milkdownAppearance.lineHeight"
              type="range"
              min="1.4"
              max="2.4"
              step="0.05"
            />
            <span class="slider-val">{{ milkdownAppearance.lineHeight.toFixed(2) }}</span>
          </label>
          <label class="slider-row">
            <span>段距</span>
            <input
              v-model.number="milkdownAppearance.paragraphSpacing"
              type="range"
              min="0.2"
              max="1.6"
              step="0.05"
            />
            <span class="slider-val">{{ milkdownAppearance.paragraphSpacing.toFixed(2) }}em</span>
          </label>
          <label class="slider-row" :class="{ disabled: milkdownAppearance.layout === 'full' }">
            <span>页宽</span>
            <input
              v-model.number="milkdownAppearance.pageWidth"
              type="range"
              min="560"
              max="1200"
              step="16"
              :disabled="milkdownAppearance.layout === 'full'"
            />
            <span class="slider-val">
              {{ milkdownAppearance.layout === 'full' ? '全宽' : `${milkdownAppearance.pageWidth}px` }}
            </span>
          </label>
          <label class="toggle-row">
            <input v-model="milkdownAppearance.firstLineIndent" type="checkbox" />
            <span>首行缩进 2 字符（正文段落）</span>
          </label>
        </div>

        <div class="panel-hint">
          快捷键：Ctrl+Space 补全 · Ctrl+单击 / F12 跳定义或双链 · Shift+F12 查引用
        </div>
      </div>
    </div>

    <MilkdownEditor
      :model-value="content"
      :readonly="isReadonly"
      :code-bridge="bridge"
      @update:model-value="handleModelUpdate"
      @mousedown="appearancePanelOpen = false"
    />

    <!-- 移动端 IME 停靠式补全区：输入法开启或编辑聚焦期间常驻底部，固定占位避免编辑区反复跳动 -->
    <div
      v-if="showMobileCompletionDock"
      class="milkdown-mobile-suggest-dock"
      @mousedown.prevent
      @pointerdown="onMobileDockPointerDown"
      @pointerup="onMobileDockPointerEnd"
      @pointercancel="onMobileDockPointerEnd"
    >
      <div
        v-if="hasCompletionItems && mobileDocExpanded && bridge.completionState.activeDoc"
        class="milkdown-mobile-suggest-doc"
        tabindex="-1"
      >
        <CodeMarkdown :content="bridge.completionState.activeDoc" />
      </div>
      <div class="milkdown-mobile-suggest-bar" role="listbox">
        <div
          v-if="hasCompletionItems"
          ref="suggestListRef"
          class="milkdown-mobile-suggest-strip"
        >
          <button
            v-for="(entry, idx) in bridge.completionState.items"
            :key="entry.id"
            type="button"
            class="milkdown-mobile-suggest-chip"
            :class="{ active: idx === bridge.completionState.activeIndex }"
            role="option"
            :aria-selected="idx === bridge.completionState.activeIndex"
            @pointerdown="onMobileChipPointerDown($event, idx)"
            @pointermove="onMobileChipPointerMove($event)"
            @mousedown.prevent
            @click.prevent.stop="onMobileChipClick(idx)"
          >
            <span class="suggest-kind-badge">{{ kindBadge(entry.kind) }}</span>
            <span class="chip-label">{{ entry.label }}</span>
            <span v-if="entry.detail" class="chip-detail">{{ entry.detail }}</span>
          </button>
        </div>
        <div v-else class="milkdown-mobile-suggest-standby">
          <span class="standby-text">
            {{ bridge.focusState.composing ? '正在输入…' : '补全就绪 · 输入关键词自动匹配' }}
          </span>
        </div>

        <div class="milkdown-mobile-suggest-actions">
          <button
            v-if="hasCompletionItems && bridge.completionState.activeDoc"
            type="button"
            class="mobile-suggest-action"
            :class="{ active: mobileDocExpanded }"
            :title="mobileDocExpanded ? '收起候选说明' : '展开候选说明'"
            :aria-label="mobileDocExpanded ? '收起候选说明' : '展开候选说明'"
            :aria-expanded="mobileDocExpanded"
            @pointerdown.prevent
            @mousedown.prevent
            @click="toggleMobileDocExpanded"
          >
            <svg
              class="mobile-suggest-chevron"
              :class="{ expanded: mobileDocExpanded }"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M6 15l6-6 6 6" />
            </svg>
          </button>
          <button
            v-if="!hasCompletionItems"
            type="button"
            class="mobile-suggest-action mobile-suggest-trigger"
            title="手动触发补全"
            aria-label="手动触发补全"
            @pointerdown.prevent
            @mousedown.prevent
            @click.prevent.stop="bridge.triggerCompletionManual()"
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
            </svg>
          </button>
          <button
            v-if="hasCompletionItems"
            type="button"
            class="mobile-suggest-action"
            title="清空当前候选"
            aria-label="清空当前候选"
            @pointerdown.prevent
            @mousedown.prevent
            @click.prevent.stop="bridge.hideCompletion()"
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
          <button
            v-else
            type="button"
            class="mobile-suggest-action"
            title="收起键盘"
            aria-label="收起键盘"
            @pointerdown.prevent
            @mousedown.prevent
            @click.prevent.stop="bridge.blurEditor()"
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="20" height="12" rx="2" />
              <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h8M9 19l3 3 3-3" />
            </svg>
          </button>
        </div>
      </div>
    </div>

    <!-- Code API Hover 卡片 -->
    <Teleport to="body">
      <div
        v-if="bridge.hoverState.visible && bridge.hoverState.contents.length"
        class="milkdown-code-hover"
        :style="hoverStyle"
        @mouseenter="bridge.setHoverCardEntered(true)"
        @mouseleave="bridge.setHoverCardEntered(false)"
      >
        <div
          v-for="(item, idx) in bridge.hoverState.contents"
          :key="idx"
          class="milkdown-code-hover-block"
        >
          <CodeMarkdown :content="item" />
        </div>
      </div>
    </Teleport>

    <!-- 桌面端 Code API 补全悬浮菜单 -->
    <Teleport to="body">
      <div
        v-if="
          bridge.completionState.visible &&
          bridge.completionState.items.length &&
          completionLayout.mode === 'floating'
        "
        class="milkdown-code-suggest-wrap"
        :class="{ 'flip-up': completionLayout.flipUp }"
        :style="completionLayout.style"
      >
        <div ref="suggestListRef" class="milkdown-code-suggest-list" role="listbox">
          <div
            v-for="(entry, idx) in bridge.completionState.items"
            :key="entry.id"
            class="milkdown-code-suggest-item"
            :class="{ active: idx === bridge.completionState.activeIndex }"
            role="option"
            :aria-selected="idx === bridge.completionState.activeIndex"
            @mouseenter="bridge.selectCompletionIndex(idx)"
            @mousedown.prevent
            @click.prevent.stop="bridge.acceptCompletion(idx)"
          >
            <span class="suggest-kind-badge">{{ kindBadge(entry.kind) }}</span>
            <span class="suggest-label">{{ entry.label }}</span>
            <span v-if="entry.detail" class="suggest-detail">{{ entry.detail }}</span>
          </div>
        </div>
        <div v-if="bridge.completionState.activeDoc" class="milkdown-code-suggest-doc">
          <CodeMarkdown :content="bridge.completionState.activeDoc" />
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  ref,
  watch,
} from 'vue';
import type { OpenFile } from 'src/stores/workspace';
import MilkdownEditor from '../MilkdownEditor.vue';
import CodeMarkdown from '../CodeMarkdown.vue';
import { saveFile } from 'src/services/fileSaver';
import { MilkdownCodeBridge } from 'src/services/milkdownCodeBridge';
import {
  applyMilkdownLayoutPreset,
  getMilkdownThemeMeta,
  MILKDOWN_FONT_FAMILIES,
  MILKDOWN_LAYOUT_PRESETS,
  MILKDOWN_THEMES,
  milkdownAppearance,
  resetMilkdownAppearance,
  type MilkdownLayoutPreset,
} from 'src/services/milkdownAppearance';
import { computeCompletionPopupLayout, useMobileViewport } from 'src/utils/mobileViewport';

const props = defineProps<{
  file: OpenFile;
}>();

const emit = defineEmits<{
  'update:content': [content: string];
}>();

const content = ref(props.file.content);
const suggestListRef = ref<HTMLDivElement | null>(null);
const appearancePanelOpen = ref(false);
const mobileDocExpanded = ref(false);
const mobileViewport = useMobileViewport();
const currentTheme = computed(() => getMilkdownThemeMeta(milkdownAppearance.theme));
const currentLayoutLabel = computed(
  () =>
    MILKDOWN_LAYOUT_PRESETS.find((item) => item.id === milkdownAppearance.layout)?.label ?? '专注居中',
);

function onSelectLayout(presetId: MilkdownLayoutPreset) {
  const suggestTheme = milkdownAppearance.theme === 'workbench';
  applyMilkdownLayoutPreset(presetId, { suggestTheme });
}

const isReadonly = computed(
  () => !!props.file.isReadonly || (!props.file.handle && !props.file.fsEntry && !props.file.onSave),
);

const bridge = new MilkdownCodeBridge(
  () => props.file,
  () => isReadonly.value,
);

const normalizeEol = (value: string) => value.replace(/\r\n?/g, '\n');
let syncingLocalEdit = false;

// 监听外部文件内容变化（忽略仅 CRLF/LF 归一化导致的本地回环）
watch(
  () => props.file.content,
  (newContent) => {
    if (syncingLocalEdit) return;
    if (newContent !== content.value && normalizeEol(newContent) !== normalizeEol(content.value)) {
      content.value = newContent;
    }
  },
);

function handleModelUpdate(newContent: string) {
  syncingLocalEdit = true;
  try {
    content.value = newContent;
    emit('update:content', newContent);
  } finally {
    syncingLocalEdit = false;
  }
}

onActivated(() => bridge.setVisible(true));
onDeactivated(() => bridge.setVisible(false));
onBeforeUnmount(() => bridge.dispose());

const hasCompletionItems = computed(
  () => bridge.completionState.visible && bridge.completionState.items.length > 0,
);

const showMobileCompletionDock = computed(() => {
  if (isReadonly.value || !mobileViewport.useMobileCompletionDock) return false;
  return mobileViewport.keyboardVisible || bridge.focusState.focused || hasCompletionItems.value;
});

watch(
  () => mobileViewport.useMobileCompletionDock,
  (isMobileDock) => {
    bridge.setKeepCompletionOnScroll(isMobileDock);
  },
  { immediate: true },
);

watch(
  () => [
    showMobileCompletionDock.value,
    hasCompletionItems.value,
    mobileDocExpanded.value,
  ],
  ([dockVisible, hasItems]) => {
    if (!hasItems) {
      mobileDocExpanded.value = false;
    }
    if (dockVisible) {
      void nextTick(() => bridge.scrollCursorIntoView());
    }
  },
);

function toggleMobileDocExpanded() {
  mobileDocExpanded.value = !mobileDocExpanded.value;
  bridge.focusEditor();
}

watch(
  () => [mobileViewport.viewportHeight, mobileViewport.viewportWidth, mobileViewport.keyboardVisible],
  () => {
    if (bridge.completionState.visible) {
      bridge.refreshCompletionCoords();
    }
  },
);

watch(
  () => bridge.completionState.activeIndex,
  (index) => {
    if (!bridge.completionState.visible) return;
    void nextTick(() => {
      const el = suggestListRef.value?.children.item(index) as HTMLElement | null;
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  },
);

function handleContainerScroll() {
  bridge.notifyScroll({ keepCompletion: mobileViewport.useMobileCompletionDock });
}

let dockInteractTimer: ReturnType<typeof setTimeout> | undefined;
function onMobileDockPointerDown() {
  if (dockInteractTimer) {
    clearTimeout(dockInteractTimer);
    dockInteractTimer = undefined;
  }
  bridge.setCompletionPanelInteracting(true);
}
function onMobileDockPointerEnd() {
  if (dockInteractTimer) clearTimeout(dockInteractTimer);
  // Keep interacting guard briefly across the pointerup -> click transition on mobile touch.
  dockInteractTimer = setTimeout(() => {
    dockInteractTimer = undefined;
    bridge.setCompletionPanelInteracting(false);
  }, 120);
}

let chipPointerStart: { x: number; y: number; index: number; dragged: boolean } | null = null;
function onMobileChipPointerDown(event: PointerEvent, index: number) {
  chipPointerStart = { x: event.clientX, y: event.clientY, index, dragged: false };
  bridge.selectCompletionIndex(index);
}
function onMobileChipPointerMove(event: PointerEvent) {
  if (!chipPointerStart) return;
  const dx = Math.abs(event.clientX - chipPointerStart.x);
  const dy = Math.abs(event.clientY - chipPointerStart.y);
  if (dx >= 10 || dy >= 10) {
    chipPointerStart.dragged = true;
  }
}
function onMobileChipClick(index: number) {
  const dragged = chipPointerStart?.index === index && chipPointerStart.dragged;
  chipPointerStart = null;
  bridge.setCompletionPanelInteracting(false);
  if (!dragged) {
    void bridge.acceptCompletion(index);
  }
}

const hoverStyle = computed(() => {
  const vw = mobileViewport.viewportWidth;
  const innerH = typeof window !== 'undefined' ? window.innerHeight : mobileViewport.viewportHeight;
  const maxWidth = Math.min(420, Math.max(220, vw - 16));
  const left = Math.max(8, Math.min(bridge.hoverState.x, vw - maxWidth - 8));
  const spaceAbove = bridge.hoverState.top - mobileViewport.viewportOffsetTop - 8;
  const spaceBelow = mobileViewport.visibleBottom - bridge.hoverState.bottom - 8;
  const preferAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
  if (preferAbove) {
    return {
      left: `${left}px`,
      bottom: `${Math.max(8, innerH - bridge.hoverState.top + 6)}px`,
      maxWidth: `${maxWidth}px`,
      maxHeight: `${Math.max(120, Math.min(340, Math.floor(spaceAbove - 6)))}px`,
    };
  }
  return {
    left: `${left}px`,
    top: `${Math.max(mobileViewport.viewportOffsetTop + 8, bridge.hoverState.bottom + 6)}px`,
    maxWidth: `${maxWidth}px`,
    maxHeight: `${Math.max(120, Math.min(340, Math.floor(spaceBelow - 6)))}px`,
  };
});

const completionLayout = computed(() => {
  const innerH = typeof window !== 'undefined' ? window.innerHeight : mobileViewport.viewportHeight;
  return computeCompletionPopupLayout({
    anchorX: bridge.completionState.x,
    anchorTop: bridge.completionState.top,
    anchorBottom: bridge.completionState.bottom,
    hasDoc: !!bridge.completionState.activeDoc,
    innerHeight: innerH,
    metrics: mobileViewport,
  });
});

function kindBadge(kind: number): string {
  switch (kind) {
    case 14: // Snippet
      return '片';
    case 13: // Keyword
      return '词';
    case 2: // Function
    case 1: // Method
      return '函';
    case 16: // File
      return '文';
    default:
      return '角';
  }
}

// 注册保存快捷键
function handleKeydown(e: KeyboardEvent) {
  const isSave =
    (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S');
  if (isSave) {
    e.preventDefault();
    void saveFile(props.file, content.value);
  }
}
</script>

<style scoped>
.milkdown-editor-container {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* 改进的滚动条样式 */
.milkdown-editor-container::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.milkdown-editor-container::-webkit-scrollbar-track {
  background: transparent;
}

.milkdown-editor-container::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.milkdown-editor-container::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.2);
}

.milkdown-editor-container::-webkit-scrollbar-corner {
  background: transparent;
}

/* 亮色主题适配 */
.theme-light .milkdown-editor-container::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.2);
  border: 1px solid rgba(0, 0, 0, 0.1);
}

.theme-light .milkdown-editor-container::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(0, 0, 0, 0.2);
}

/* 版式与主题悬浮快捷栏 */
.milkdown-appearance-anchor {
  position: absolute;
  top: 10px;
  right: 16px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  pointer-events: auto;
}

.milkdown-appearance-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.35));
  background: var(--vscode-editorWidget-background, rgba(37, 37, 38, 0.88));
  color: var(--vscode-editorWidget-foreground, #d4d4d4);
  font-size: 12px;
  cursor: pointer;
  backdrop-filter: blur(8px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
  opacity: 0.78;
  transition: opacity 0.15s ease, border-color 0.15s ease;
}

.milkdown-appearance-trigger:hover,
.milkdown-appearance-trigger.open {
  opacity: 1;
  border-color: var(--vscode-focusBorder, #4dabf7);
}

.milkdown-appearance-trigger .trigger-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid rgba(128, 128, 128, 0.45);
  flex: 0 0 auto;
}

.milkdown-appearance-trigger .trigger-sep {
  opacity: 0.5;
}

.milkdown-appearance-panel {
  margin-top: 6px;
  width: 316px;
  max-height: calc(100vh - 140px);
  overflow-y: auto;
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--vscode-editorWidget-border, #454545);
  background: var(--vscode-editorWidget-background, #252526);
  color: var(--vscode-editorWidget-foreground, #cccccc);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
  font-size: 12px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.panel-title {
  font-weight: 600;
  font-size: 13px;
}

.panel-reset {
  background: transparent;
  border: none;
  color: var(--vscode-textLink-foreground, #4dabf7);
  cursor: pointer;
  font-size: 12px;
  padding: 2px 4px;
}

.panel-reset:hover {
  text-decoration: underline;
}

.panel-section {
  margin-bottom: 10px;
}

.section-label {
  font-size: 11px;
  opacity: 0.72;
  margin-bottom: 5px;
}

.preset-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.preset-chip {
  padding: 4px 9px;
  border-radius: 5px;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.32));
  background: var(--vscode-input-background, rgba(128, 128, 128, 0.1));
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}

.preset-chip.active {
  border-color: var(--vscode-focusBorder, #4dabf7);
  background: var(--vscode-list-activeSelectionBackground, rgba(77, 171, 247, 0.22));
  color: var(--vscode-list-activeSelectionForeground, inherit);
  font-weight: 600;
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}

.theme-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 5px;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.3));
  background: var(--vscode-input-background, rgba(128, 128, 128, 0.08));
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}

.theme-chip.active {
  border-color: var(--vscode-focusBorder, #4dabf7);
  background: var(--vscode-list-activeSelectionBackground, rgba(77, 171, 247, 0.22));
  font-weight: 600;
}

.theme-swatch {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  border: 1px solid rgba(128, 128, 128, 0.45);
  flex: 0 0 auto;
}

.theme-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sliders {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.slider-row {
  display: grid;
  grid-template-columns: 36px 1fr 48px;
  align-items: center;
  gap: 8px;
}

.slider-row.disabled {
  opacity: 0.5;
}

.slider-val {
  text-align: right;
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  cursor: pointer;
}

.panel-hint {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.24));
  font-size: 11px;
  opacity: 0.7;
  line-height: 1.45;
}

@media (max-width: 768px) {
  .milkdown-appearance-anchor {
    top: 6px;
    right: 8px;
  }

  .milkdown-appearance-trigger {
    padding: 4px 8px;
    font-size: 11px;
    min-height: 28px;
    opacity: 0.9;
  }

  .milkdown-appearance-panel {
    width: min(316px, calc(100vw - 16px));
    max-height: calc(var(--app-viewport-height, 100dvh) - 108px);
  }
}

@media (max-width: 480px) {
  .milkdown-appearance-trigger .trigger-layout,
  .milkdown-appearance-trigger .trigger-sep {
    display: none;
  }
}
</style>

<style>
.milkdown-code-hover {
  position: fixed;
  z-index: 6500;
  max-width: 420px;
  max-height: 360px;
  overflow-y: auto;
  background: var(--vscode-editorHoverWidget-background, #252526);
  color: var(--vscode-editorHoverWidget-foreground, #cccccc);
  border: 1px solid var(--vscode-editorHoverWidget-border, #454545);
  border-radius: 4px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  padding: 6px 10px;
  font-size: 13px;
}

.milkdown-code-hover-block + .milkdown-code-hover-block {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--vscode-editorHoverWidget-border, rgba(128, 128, 128, 0.28));
}

.milkdown-code-suggest-wrap {
  position: fixed;
  z-index: 6600;
  display: flex;
  align-items: stretch;
  gap: 2px;
  font-size: 13px;
}

.milkdown-code-suggest-wrap.flip-up {
  align-items: flex-end;
}

.milkdown-code-suggest-list {
  width: 310px;
  max-height: 260px;
  overflow-y: auto;
  background: var(--vscode-editorSuggestWidget-background, #252526);
  color: var(--vscode-editorSuggestWidget-foreground, #cccccc);
  border: 1px solid var(--vscode-editorSuggestWidget-border, #454545);
  border-radius: 4px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  padding: 2px 0;
  box-sizing: border-box;
}

.milkdown-code-suggest-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
}

.milkdown-code-suggest-item.active,
.milkdown-code-suggest-item:hover {
  background: var(--vscode-editorSuggestWidget-selectedBackground, #04395e);
  color: var(--vscode-editorSuggestWidget-selectedForeground, #ffffff);
}

.milkdown-code-suggest-item .suggest-kind-badge {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  background: rgba(77, 171, 247, 0.2);
  color: var(--vscode-symbolIcon-textForeground, #74c0fc);
}

.milkdown-code-suggest-item .suggest-label {
  flex: 0 0 auto;
  max-width: 65%;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
}

.milkdown-code-suggest-item .suggest-detail {
  flex: 1 1 0;
  min-width: 0;
  margin-left: 8px;
  text-align: right;
  font-size: 11px;
  opacity: 0.72;
  overflow: hidden;
  text-overflow: ellipsis;
}

.milkdown-code-suggest-doc {
  width: 300px;
  max-height: 260px;
  overflow-y: auto;
  background: var(--vscode-editorSuggestWidget-background, #252526);
  color: var(--vscode-editorSuggestWidget-foreground, #cccccc);
  border: 1px solid var(--vscode-editorSuggestWidget-border, #454545);
  border-radius: 4px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  padding: 8px 10px;
  box-sizing: border-box;
}

/* 移动端文档流底部停靠式补全区：占据真实高度，推动编辑区收缩，绝不遮挡正文或状态栏 */
.milkdown-mobile-suggest-dock {
  flex: 0 0 auto;
  z-index: 45;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
  background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background, #252526));
  border-top: 1px solid var(--vscode-editorSuggestWidget-border, var(--vscode-panel-border, #454545));
  box-sizing: border-box;
}

.milkdown-mobile-suggest-doc {
  max-height: min(160px, 30vh);
  overflow-y: auto;
  background: var(--vscode-editor-background, var(--vscode-editorSuggestWidget-background, #1e1e1e));
  color: var(--vscode-editorSuggestWidget-foreground, var(--vscode-editorWidget-foreground, #cccccc));
  border: 1px solid var(--vscode-editorSuggestWidget-border, var(--vscode-panel-border, #454545));
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
}

.milkdown-mobile-suggest-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  color: var(--vscode-editorSuggestWidget-foreground, var(--vscode-editorWidget-foreground, #cccccc));
}

.milkdown-mobile-suggest-strip {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}

.milkdown-mobile-suggest-strip::-webkit-scrollbar {
  display: none;
}

.milkdown-mobile-suggest-standby {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 34px;
  display: flex;
  align-items: center;
  padding: 0 6px;
}

.milkdown-mobile-suggest-standby .standby-text {
  font-size: 12px;
  opacity: 0.66;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.milkdown-mobile-suggest-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  max-width: 220px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.32));
  background: var(--vscode-input-background, rgba(128, 128, 128, 0.12));
  color: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  touch-action: pan-x;
}

.milkdown-mobile-suggest-chip.active {
  background: var(--vscode-editorSuggestWidget-selectedBackground, var(--vscode-list-activeSelectionBackground, #04395e));
  color: var(--vscode-editorSuggestWidget-selectedForeground, var(--vscode-list-activeSelectionForeground, #ffffff));
  border-color: var(--vscode-focusBorder, #4dabf7);
}

.milkdown-mobile-suggest-chip .suggest-kind-badge {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  background: rgba(77, 171, 247, 0.2);
  color: var(--vscode-symbolIcon-textForeground, #74c0fc);
}

.milkdown-mobile-suggest-chip .chip-label {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.milkdown-mobile-suggest-chip .chip-detail {
  font-size: 11px;
  opacity: 0.78;
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.milkdown-mobile-suggest-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 4px;
  padding-left: 6px;
  border-left: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.28));
}

.mobile-suggest-action {
  min-width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.mobile-suggest-action:hover,
.mobile-suggest-action.active {
  background: var(--vscode-editorSuggestWidget-selectedBackground, rgba(77, 171, 247, 0.24));
  border-color: var(--vscode-focusBorder, #4dabf7);
}

.mobile-suggest-chevron {
  display: block;
  transition: transform 0.18s ease;
}

.mobile-suggest-chevron.expanded {
  transform: rotate(180deg);
}
</style>
