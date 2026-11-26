<template>
  <div
    class="milkdown-shell milkdown-code-host"
    :class="shellClasses"
    :style="appearanceStyle"
    @keydown="onShellKeyChange"
    @keyup="onShellKeyChange"
    @blur.capture="ctrlPressed = false"
  >
    <div ref="hostRef" class="milkdown-container" @scroll.capture.passive="onEditorScroll"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { Crepe, CrepeFeature } from '@milkdown/crepe';
import { commandsCtx, editorViewCtx, parserCtx, serializerCtx } from '@milkdown/kit/core';
import { $prose } from '@milkdown/kit/utils';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import {
  headingSchema,
  setBlockTypeCommand,
  paragraphSchema,
} from '@milkdown/kit/preset/commonmark';
import { setupMobileInputMethodAdapter, isMobileDevice } from 'src/utils/inputMethodAdapter';
import { startMilkdownLifecycle } from 'src/services/milkdownLifecycle';
import { ColorThemeKind, getCodeColorTheme, onDidChangeCodeColorTheme } from 'src/services/codeColorTheme';
import {
  getMilkdownFontCss,
  getMilkdownThemeMeta,
  loadMilkdownAppearance,
  milkdownAppearance,
} from 'src/services/milkdownAppearance';
import type { MilkdownCodeBridge } from 'src/services/milkdownCodeBridge';
import '@milkdown/crepe/theme/common/style.css';
/**
 * Available themes:
 * frame, classic, nord
 * frame-dark, classic-dark, nord-dark
 */
import '@milkdown/crepe/theme/frame-dark.css';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    readonly?: boolean;
    codeBridge?: MilkdownCodeBridge;
  }>(),
  {
    modelValue: '',
    readonly: false,
  },
);

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
  (event: 'change', value: string): void;
}>();

const isLightKind = (kind: number) =>
  kind === Number(ColorThemeKind.Light) || kind === Number(ColorThemeKind.HighContrastLight);
const workbenchLight = ref(isLightKind(Number(getCodeColorTheme().kind)));
const themeSub = onDidChangeCodeColorTheme((theme) => {
  workbenchLight.value = isLightKind(Number(theme.kind));
});

const ctrlPressed = ref(false);
function onShellKeyChange(event: KeyboardEvent) {
  ctrlPressed.value = event.ctrlKey || event.metaKey;
}

const activeThemeMeta = computed(() => getMilkdownThemeMeta(milkdownAppearance.theme));
const effectiveLight = computed(() => {
  const meta = activeThemeMeta.value;
  return meta.isLight === 'workbench' ? workbenchLight.value : meta.isLight;
});

const shellClasses = computed(() => [
  effectiveLight.value ? 'theme-light' : 'theme-dark',
  `layout-${milkdownAppearance.layout}`,
  `md-theme-${milkdownAppearance.theme}`,
  {
    'indent-first-line': milkdownAppearance.firstLineIndent,
    'ctrl-nav-active': ctrlPressed.value,
  },
]);

const appearanceStyle = computed<Record<string, string>>(() => ({
  ...activeThemeMeta.value.vars,
  '--md-page-width': `${milkdownAppearance.pageWidth}px`,
  '--md-font-size': `${milkdownAppearance.fontSize}px`,
  '--md-line-height': String(milkdownAppearance.lineHeight),
  '--md-paragraph-spacing': `${milkdownAppearance.paragraphSpacing}em`,
  '--md-font-family': getMilkdownFontCss(milkdownAppearance.fontFamily),
}));

void loadMilkdownAppearance();

function onEditorScroll() {
  props.codeBridge?.notifyScroll();
}

const hostRef = ref<HTMLDivElement | null>(null);
const editorRef = shallowRef<Crepe | null>(null);
let lifecycle: ReturnType<typeof startMilkdownLifecycle> | undefined;
let lastValue = props.modelValue;
let externalUpdate = false,
  ready = false,
  disposed = false,
  generation = 0;

const normalizeEol = (value: string) => value.replace(/\r\n?/g, '\n');

function applyExternalValue(value: string) {
  if (!ready || !editorRef.value || disposed) return;
  if (value === lastValue || normalizeEol(value) === normalizeEol(lastValue)) return;
  editorRef.value.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx),
      document = ctx.get(parserCtx)(value);
    if (!document) return;
    externalUpdate = true;
    try {
      if (!document.eq(view.state.doc)) {
        const prevAnchor = view.state.selection.anchor;
        const prevHead = view.state.selection.head;
        const tr = view.state.tr
          .replaceWith(0, view.state.doc.content.size, document.content)
          .setMeta('addToHistory', false);
        const maxPos = tr.doc.content.size;
        const safeAnchor = Math.max(0, Math.min(prevAnchor, maxPos));
        const safeHead = Math.max(0, Math.min(prevHead, maxPos));
        try {
          tr.setSelection(
            TextSelection.between(tr.doc.resolve(safeAnchor), tr.doc.resolve(safeHead)),
          );
        } catch {
          // Keep ProseMirror's default clamped selection if boundary cannot resolve
        }
        view.dispatch(tr);
      }
      // A rendered view may normalize Markdown; receiving source text must never rewrite it.
      lastValue = ctx.get(serializerCtx)(view.state.doc);
    } finally {
      externalUpdate = false;
    }
  });
}
watch(() => props.modelValue, applyExternalValue);
watch(
  () => props.readonly,
  (value) => editorRef.value?.setReadonly(value),
);

const destroyEditor = async () => {
  ready = false;
  const previous = lifecycle;
  lifecycle = undefined;
  editorRef.value = null;
  if (previous) {
    await previous.dispose();
  }
};

const createEditor = async () => {
  if (!hostRef.value) return;
  const current = ++generation;
  await destroyEditor();
  if (disposed || current !== generation || !hostRef.value) return;

  // P / H1-H6 图标（居中排版，自动继承当前文字颜色）
  const makeHeadingIcon = (label: string, fontSize = 11.5) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"><text x="12" y="16.5" text-anchor="middle" font-size="${fontSize}" font-weight="600" font-family="system-ui, -apple-system, sans-serif" fill="currentColor">${label}</text></svg>`;
  const headingIcons = {
    p: makeHeadingIcon('P', 12),
    h1: makeHeadingIcon('H1', 11.5),
    h2: makeHeadingIcon('H2', 11.5),
    h3: makeHeadingIcon('H3', 11.5),
    h4: makeHeadingIcon('H4', 11),
    h5: makeHeadingIcon('H5', 11),
    h6: makeHeadingIcon('H6', 11),
  };

  // 启用工具栏功能
  const features: Partial<Record<CrepeFeature, boolean>> = {
    [CrepeFeature.Toolbar]: true,
    [CrepeFeature.Placeholder]: true,
    [CrepeFeature.Cursor]: true,
    [CrepeFeature.BlockEdit]: true,
    [CrepeFeature.ImageBlock]: true,
    [CrepeFeature.Table]: true,
    [CrepeFeature.Latex]: true,
  };

  // 带自定义工具栏的编辑器创建
  const instance = new Crepe({
    root: hostRef.value,
    defaultValue: props.modelValue ?? '',
    features,
    featureConfigs: {
      [CrepeFeature.ImageBlock]: {
        ...(props.codeBridge
          ? {
              proxyDomURL: (url: string) => props.codeBridge!.resolveImageUrl(url),
            }
          : {}),
      },
      [CrepeFeature.Toolbar]: {
        buildToolbar: (builder) => {
          // 添加标题组（紧凑单行 + 实时高亮当前块级类型）
          const headingsGroup = builder.addGroup('headings', 'Headings');

          // 段落按钮
          headingsGroup.addItem('paragraph', {
            icon: headingIcons.p,
            active: (ctx) => {
              const parent = ctx.get(editorViewCtx).state.selection.$from.parent;
              return parent.type === paragraphSchema.type(ctx);
            },
            onRun: (ctx) => {
              const commands = ctx.get(commandsCtx);
              commands.call(setBlockTypeCommand.key, {
                nodeType: paragraphSchema.type(ctx),
              });
            },
          });

          // H1-H6 按钮
          for (let level = 1; level <= 6; level++) {
            headingsGroup.addItem(`h${level}`, {
              icon: headingIcons[`h${level}` as keyof typeof headingIcons],
              active: (ctx) => {
                const parent = ctx.get(editorViewCtx).state.selection.$from.parent;
                return parent.type === headingSchema.type(ctx) && parent.attrs.level === level;
              },
              onRun: (ctx) => {
                const commands = ctx.get(commandsCtx);
                commands.call(setBlockTypeCommand.key, {
                  nodeType: headingSchema.type(ctx),
                  attrs: { level },
                });
              },
            });
          }
        },
      },
    },
  });

  // 设置只读模式
  if (props.readonly) {
    instance.setReadonly(true);
  }

  // Publish the current document synchronously. The listener's delayed snapshots can
  // otherwise revive stale text after a shared-document undo or a source-view edit.
  instance.editor.use(
    $prose(
      (ctx) =>
        new Plugin({
          view: () => ({
            update(view, previous) {
              if (disposed || externalUpdate || view.state.doc.eq(previous.doc)) return;
              const markdown = ctx.get(serializerCtx)(view.state.doc);
              if (markdown === lastValue) return;
              lastValue = markdown;
              emit('update:modelValue', markdown);
              emit('change', markdown);
            },
          }),
        }),
    ),
  );

  if (props.codeBridge) {
    const bridge = props.codeBridge;
    instance.editor.use($prose(() => bridge.createProsePlugin()));
  }

  editorRef.value = instance;
  const owner = startMilkdownLifecycle(instance);
  lifecycle = owner;
  try {
    await owner.ready;
  } catch (reason) {
    if (lifecycle === owner) {
      lifecycle = undefined;
      editorRef.value = null;
    }
    await owner.dispose();
    throw reason;
  }
  if (disposed || generation !== current) {
    if (editorRef.value === instance) editorRef.value = null;
    if (lifecycle === owner) lifecycle = undefined;
    await owner.dispose();
    return;
  }
  ready = true;
  applyExternalValue(props.modelValue);

  // 移动端输入法适配
  if (isMobileDevice() && hostRef.value) {
    // 找到编辑器的可编辑容器
    const editableElement =
      hostRef.value.querySelector('[contenteditable="true"]') || hostRef.value;
    setupMobileInputMethodAdapter(editableElement as HTMLElement, {
      enableAutoScroll: true,
      scrollPadding: 120,
    });
  }

  console.log('Milkdown Editor created with H1-H6 toolbar');
};

onMounted(() => {
  void createEditor().catch((reason) => console.error('Milkdown editor creation failed', reason));
});

onBeforeUnmount(() => {
  disposed = true;
  generation++;
  themeSub.dispose();
  void destroyEditor().catch((reason) => console.error('Milkdown editor cleanup failed', reason));
});
</script>

<style scoped>
/* 根元素：和 Monaco wrapper 完全对齐的布局 */
.milkdown-shell {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  max-height: 100%;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.milkdown-container {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  max-height: 100%;
  flex: 1 1 auto;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* Milkdown 内部容器：支持全宽 / 居中 / 仿 Word 纸张 / 小说精排等多种版式 */
:deep(.milkdown) {
  position: absolute !important;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--md-canvas-bg, var(--vscode-editor-background));
  color: var(--md-text, var(--vscode-editor-foreground));
  overflow-y: auto;
  overflow-x: hidden;
  box-sizing: border-box;
}

:deep(.milkdown .ProseMirror) {
  flex: 1 0 auto;
  width: 100%;
  min-height: 100%;
  box-sizing: border-box;
  padding: 24px 32px 64px;
  font-size: var(--md-font-size, 16px);
  line-height: var(--md-line-height, 1.8);
  font-family: var(--md-font-family, 'Noto Serif SC', 'Noto Serif', Georgia, serif);
  color: var(--md-text, var(--vscode-editor-foreground));
  background: var(--md-paper-bg, var(--vscode-editor-background));
  caret-color: var(--md-caret, var(--vscode-editorCursor-foreground, var(--md-text, currentColor))) !important;
  outline: none;
  transition:
    background-color 0.18s ease,
    color 0.18s ease,
    max-width 0.18s ease,
    padding 0.18s ease;
}

/* 版式：全宽 */
.layout-full :deep(.milkdown) {
  background: var(--md-paper-bg, var(--vscode-editor-background));
}

.layout-full :deep(.milkdown .ProseMirror) {
  max-width: none;
  padding: 24px 36px 72px;
}

/* 版式：专注居中 & 紧凑大纲 */
.layout-focus :deep(.milkdown),
.layout-compact :deep(.milkdown) {
  background: var(--md-paper-bg, var(--vscode-editor-background));
  padding: 0 20px;
}

.layout-focus :deep(.milkdown .ProseMirror) {
  max-width: var(--md-page-width, 760px);
  margin: 0 auto;
  padding: 32px 28px 80px;
}

.layout-compact :deep(.milkdown .ProseMirror) {
  max-width: var(--md-page-width, 960px);
  margin: 0 auto;
  padding: 18px 24px 56px;
}

/* 版式：仿 Word A4 纸张 & 小说精排 */
.layout-word :deep(.milkdown),
.layout-manuscript :deep(.milkdown) {
  background: var(--md-canvas-bg, var(--vscode-sideBar-background));
  padding: 28px 24px 72px;
}

.layout-word :deep(.milkdown .ProseMirror) {
  max-width: var(--md-page-width, 816px);
  min-height: calc(100% - 16px);
  margin: 0 auto;
  padding: 56px 72px 84px;
  background: var(--md-paper-bg, #ffffff);
  border: 1px solid var(--md-paper-border, rgba(128, 128, 128, 0.25));
  border-radius: 3px;
  box-shadow: var(--md-paper-shadow, 0 4px 20px rgba(0, 0, 0, 0.14));
}

.layout-manuscript :deep(.milkdown .ProseMirror) {
  max-width: var(--md-page-width, 780px);
  min-height: calc(100% - 16px);
  margin: 0 auto;
  padding: 48px 60px 80px;
  background: var(--md-paper-bg, #f8f2e4);
  border: 1px solid var(--md-paper-border, rgba(128, 128, 128, 0.25));
  border-radius: 6px;
  box-shadow: var(--md-paper-shadow, 0 4px 20px rgba(0, 0, 0, 0.14));
}

@media (max-width: 760px) {
  .layout-full :deep(.milkdown .ProseMirror),
  .layout-focus :deep(.milkdown .ProseMirror),
  .layout-compact :deep(.milkdown .ProseMirror) {
    padding: 40px 14px 72px;
  }

  .layout-focus :deep(.milkdown),
  .layout-compact :deep(.milkdown) {
    padding: 0;
  }

  .layout-word :deep(.milkdown),
  .layout-manuscript :deep(.milkdown) {
    padding: 10px 8px 56px;
  }

  .layout-word :deep(.milkdown .ProseMirror),
  .layout-manuscript :deep(.milkdown .ProseMirror) {
    padding: 36px 16px 64px;
  }
}

/* 首行缩进（仅正文普通段落） */
.indent-first-line :deep(.milkdown .ProseMirror > p) {
  text-indent: 2em;
}

.indent-first-line :deep(.milkdown .ProseMirror > p:has(> img)),
.indent-first-line :deep(.milkdown .ProseMirror > p:has(> .milkdown-ext-tag:first-child)),
.indent-first-line :deep(.milkdown .ProseMirror > p:has(> .milkdown-ext-wikilink:first-child)),
.indent-first-line :deep(.milkdown .ProseMirror > p:has(> .milkdown-ext-comment:first-child)) {
  text-indent: 0;
}

/* Code API 诊断波浪线样式 */
:deep(.milkdown .ProseMirror .milkdown-code-diag-error) {
  text-decoration: underline wavy var(--vscode-editorError-foreground, #f14c4c);
  text-underline-offset: 2px;
}

:deep(.milkdown .ProseMirror .milkdown-code-diag-warning) {
  text-decoration: underline wavy var(--vscode-editorWarning-foreground, #cca700);
  text-underline-offset: 2px;
}

:deep(.milkdown .ProseMirror .milkdown-code-diag-info) {
  text-decoration: underline wavy var(--vscode-editorInfo-foreground, #3794ff);
  text-underline-offset: 2px;
}

:deep(.milkdown .ProseMirror .milkdown-code-diag-hint) {
  text-decoration: underline dotted var(--vscode-editorHint-foreground, #999999);
  text-underline-offset: 2px;
}

/* ANH / Obsidian 扩展标签与语法增强样式 */
:deep(.milkdown .ProseMirror .milkdown-ext-tag) {
  display: inline;
  padding: 1px 8px;
  margin: 0 2px;
  border-radius: 999px;
  font-size: 0.88em;
  font-weight: 500;
  background: var(--md-tag-bg, rgba(77, 171, 247, 0.14));
  border: 1px solid var(--md-tag-border, rgba(77, 171, 247, 0.42));
  color: var(--md-tag-color, var(--vscode-textLink-foreground, #74c0fc));
  white-space: nowrap;
}

:deep(.milkdown .ProseMirror .milkdown-ext-wikilink) {
  color: var(--md-wikilink-color, var(--vscode-textLink-foreground, #6eb5ff));
  background: var(--md-wikilink-bg, rgba(130, 170, 255, 0.12));
  border-bottom: 1px dashed var(--md-wikilink-color, var(--vscode-textLink-foreground, #6eb5ff));
  border-radius: 4px;
  padding: 0 4px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

:deep(.milkdown .ProseMirror .milkdown-ext-wikilink:hover) {
  filter: brightness(1.12);
}

:deep(.milkdown .ProseMirror .milkdown-ext-comment) {
  color: var(--md-muted, var(--vscode-descriptionForeground, #8b95a7));
  background: var(--md-comment-bg, rgba(128, 128, 128, 0.14));
  font-style: italic;
  font-family: Consolas, 'JetBrains Mono', monospace;
  font-size: 0.88em;
  padding: 1px 6px;
  border-radius: 4px;
  opacity: 0.82;
}

:deep(.milkdown .ProseMirror .milkdown-ext-mark) {
  background: var(--md-mark-bg, rgba(250, 204, 21, 0.28));
  border-radius: 3px;
  padding: 0 3px;
}

:deep(.milkdown .ProseMirror .milkdown-ext-callout-tag) {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 600;
  font-size: 0.85em;
  background: var(--md-tag-bg, rgba(77, 171, 247, 0.16));
  color: var(--md-accent, var(--vscode-textLink-foreground, #4dabf7));
}

/* Ctrl/Cmd 悬停可跳转视觉提示 */
.ctrl-nav-active :deep(.milkdown .ProseMirror .milkdown-ext-wikilink),
.ctrl-nav-active :deep(.milkdown .ProseMirror [class*='anh-code-deco-']) {
  cursor: pointer;
  text-decoration: underline;
}

/* 同步 Crepe 内置组件配色到当前 Milkdown 亮/暗主题（高对比度图标、光标、阴影与表面） */
.theme-dark :deep(.milkdown) {
  --crepe-color-background: var(--md-paper-bg, var(--vscode-editor-background, #1e1e1e));
  --crepe-color-on-background: var(--md-text, var(--vscode-editor-foreground, #d4d4d4));
  --crepe-color-surface: var(--md-widget-bg, var(--vscode-editorWidget-background, #252526));
  --crepe-color-surface-low: var(--md-code-bg, var(--vscode-panel-background, #202226));
  --crepe-color-on-surface: var(--md-text, var(--vscode-editor-foreground, #d4d4d4));
  --crepe-color-on-surface-variant: var(--md-muted, var(--vscode-descriptionForeground, #9aa6b4));
  --crepe-color-outline: var(--md-icon, var(--md-muted, #a6b1c4));
  --crepe-color-primary: var(--md-accent, var(--vscode-focusBorder, #4dabf7));
  --crepe-color-secondary: var(--md-widget-selected, rgba(255, 255, 255, 0.14));
  --crepe-color-on-secondary: var(--md-text, var(--vscode-editor-foreground, #e5e7eb));
  --crepe-color-inverse: var(--md-text, var(--vscode-editor-foreground, #e5e7eb));
  --crepe-color-on-inverse: var(--md-paper-bg, var(--vscode-editor-background, #1e1e1e));
  --crepe-color-inline-code: var(--md-accent, #7ec3ff);
  --crepe-color-inline-area: var(--md-code-bg, rgba(255, 255, 255, 0.08));
  --crepe-color-hover: var(--md-widget-hover, rgba(255, 255, 255, 0.1));
  --crepe-color-selected: var(--md-widget-selected, rgba(77, 171, 247, 0.26));
  --crepe-shadow-1: 0 3px 12px rgba(0, 0, 0, 0.42), 0 1px 3px rgba(0, 0, 0, 0.28);
  --crepe-shadow-2: 0 8px 26px rgba(0, 0, 0, 0.5), 0 2px 6px rgba(0, 0, 0, 0.32);
}

.theme-light :deep(.milkdown) {
  --crepe-color-background: var(--md-paper-bg, var(--vscode-editor-background, #ffffff));
  --crepe-color-on-background: var(--md-text, var(--vscode-editor-foreground, #1f2328));
  --crepe-color-surface: var(--md-widget-bg, var(--vscode-editorWidget-background, #f6f8fa));
  --crepe-color-surface-low: var(--md-code-bg, var(--vscode-panel-background, #eef1f5));
  --crepe-color-on-surface: var(--md-text, var(--vscode-editor-foreground, #1f2328));
  --crepe-color-on-surface-variant: var(--md-muted, var(--vscode-descriptionForeground, #57606a));
  --crepe-color-outline: var(--md-icon, var(--md-muted, #4b5563));
  --crepe-color-primary: var(--md-accent, var(--vscode-focusBorder, #2b579a));
  --crepe-color-secondary: var(--md-widget-selected, #dce2ea);
  --crepe-color-on-secondary: var(--md-text, var(--vscode-editor-foreground, #1f2328));
  --crepe-color-inverse: var(--md-text, var(--vscode-editor-foreground, #1f2328));
  --crepe-color-on-inverse: var(--md-paper-bg, var(--vscode-editor-background, #ffffff));
  --crepe-color-inline-code: var(--md-accent, #2b579a);
  --crepe-color-inline-area: var(--md-code-bg, rgba(15, 23, 42, 0.06));
  --crepe-color-hover: var(--md-widget-hover, rgba(15, 23, 42, 0.08));
  --crepe-color-selected: var(--md-widget-selected, rgba(43, 87, 154, 0.18));
  --crepe-shadow-1: 0 3px 12px rgba(15, 23, 42, 0.14), 0 1px 3px rgba(15, 23, 42, 0.09);
  --crepe-shadow-2: 0 8px 26px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.10);
}

/* 本地/远程图片适配（避免 Crepe 把时间戳数字 alt 当作 ratio 拉伸成超高黑块） */
:deep(.milkdown .milkdown-image-block) {
  margin: 0.85em 0;
  clear: both;
}

:deep(.milkdown .milkdown-image-block > .image-wrapper) {
  max-width: 100%;
  overflow: hidden;
  border-radius: 4px;
}

:deep(.milkdown .milkdown-image-block > .image-wrapper img),
:deep(.milkdown .ProseMirror img) {
  max-width: 100%;
  width: auto;
  height: auto !important;
  max-height: 72vh;
  min-height: 24px;
  object-fit: contain !important;
  border-radius: 4px;
  margin: 0.4em auto;
  display: block;
}

/* 自定义滚动条样式 - 自动适应主题 */
:deep(.milkdown::-webkit-scrollbar),
:deep(.milkdown .ProseMirror::-webkit-scrollbar) {
  width: 8px;
  height: 8px;
}

:deep(.milkdown::-webkit-scrollbar-track),
:deep(.milkdown .ProseMirror::-webkit-scrollbar-track) {
  background: transparent;
}

:deep(.milkdown::-webkit-scrollbar-thumb),
:deep(.milkdown .ProseMirror::-webkit-scrollbar-thumb) {
  background: var(--vscode-scrollbarSlider-background, rgba(128, 128, 128, 0.35));
  border-radius: 4px;
}

:deep(.milkdown::-webkit-scrollbar-thumb:hover),
:deep(.milkdown .ProseMirror::-webkit-scrollbar-thumb:hover) {
  background: var(--vscode-scrollbarSlider-hoverBackground, rgba(128, 128, 128, 0.55));
}

:deep(.milkdown::-webkit-scrollbar-corner),
:deep(.milkdown .ProseMirror::-webkit-scrollbar-corner) {
  background: transparent;
}

/* 标题样式 - 自动适应主题 */
:deep(.milkdown .ProseMirror h1) {
  font-size: 1.9em;
  font-weight: 700;
  margin: 0.8em 0 0.5em;
  line-height: 1.3;
  color: var(--md-heading, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror h2) {
  font-size: 1.48em;
  font-weight: 700;
  margin: 0.85em 0 0.45em;
  line-height: 1.35;
  color: var(--md-heading, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror h3) {
  font-size: 1.24em;
  font-weight: 600;
  margin: 0.8em 0 0.4em;
  line-height: 1.4;
  color: var(--md-heading, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror h4) {
  font-size: 1.1em;
  font-weight: 600;
  margin: 0.75em 0 0.35em;
  line-height: 1.45;
  color: var(--md-heading, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror h5) {
  font-size: 1em;
  font-weight: 600;
  margin: 0.7em 0 0.35em;
  line-height: 1.5;
  color: var(--md-heading, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror h6) {
  font-size: 0.92em;
  font-weight: 600;
  margin: 0.7em 0 0.35em;
  line-height: 1.55;
  color: var(--md-muted, var(--vscode-descriptionForeground));
}

/* 其他文本元素样式 - 自动适应主题 */
:deep(.milkdown .ProseMirror p) {
  margin: var(--md-paragraph-spacing, 0.75em) 0;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror a) {
  color: var(--md-accent, var(--vscode-textLink-foreground));
  text-decoration: none;
}

:deep(.milkdown .ProseMirror a:hover) {
  text-decoration: underline;
}

:deep(.milkdown .ProseMirror code) {
  background: var(--md-code-bg, var(--vscode-textCodeBlock-background));
  color: var(--md-accent, var(--vscode-textLink-foreground));
  padding: 0.15em 0.4em;
  border-radius: 3px;
  font-family: var(--vscode-editor-font-family, Consolas, monospace);
  font-size: 0.9em;
}

:deep(.milkdown .ProseMirror pre) {
  background: var(--md-code-bg, var(--vscode-textCodeBlock-background));
  border: 1px solid var(--md-paper-border, var(--vscode-input-border));
  border-radius: 6px;
  padding: 1em;
  overflow-x: auto;
  margin: 1em 0;
}

:deep(.milkdown .ProseMirror pre code) {
  background: none;
  padding: 0;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror blockquote) {
  border-left: 4px solid var(--md-accent, var(--vscode-textSeparator-foreground));
  background: var(--md-quote-bg, transparent);
  border-radius: 0 6px 6px 0;
  margin: 1em 0;
  padding: 0.55em 1em;
  color: var(--md-muted, var(--vscode-descriptionForeground));
}

:deep(.milkdown .ProseMirror ul),
:deep(.milkdown .ProseMirror ol) {
  margin: 0.75em 0;
  padding-left: 2em;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror li) {
  margin: 0.35em 0;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror strong) {
  font-weight: 700;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror em) {
  font-style: italic;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .ProseMirror hr) {
  border: none;
  border-top: 1px solid var(--md-paper-border, var(--vscode-textSeparator-foreground, rgba(128, 128, 128, 0.35)));
  margin: 2em 0;
}

:deep(.milkdown .ProseMirror table) {
  border-collapse: collapse;
  margin: 1em 0;
  width: 100%;
}

:deep(.milkdown .ProseMirror th),
:deep(.milkdown .ProseMirror td) {
  border: 1px solid var(--md-paper-border, var(--vscode-input-border, rgba(128, 128, 128, 0.35)));
  padding: 0.5em 0.9em;
  color: var(--md-text, var(--vscode-editor-foreground));
  background: var(--md-paper-bg, var(--vscode-editor-background));
}

:deep(.milkdown .ProseMirror th) {
  background: var(--md-code-bg, var(--md-widget-bg, rgba(128, 128, 128, 0.14)));
  color: var(--md-heading, var(--md-text, var(--vscode-editor-foreground)));
  font-weight: 600;
}

/* 选中文本样式 - 跟随当前 Milkdown 主题确保高对比度 */
:deep(.milkdown .ProseMirror ::selection) {
  background: var(--md-selection-bg, var(--vscode-editor-selectionBackground, rgba(77, 171, 247, 0.3)));
  color: var(--md-selection-fg, var(--vscode-editor-selectionForeground, inherit));
}

:deep(.milkdown .ProseMirror ::-moz-selection) {
  background: var(--md-selection-bg, var(--vscode-editor-selectionBackground, rgba(77, 171, 247, 0.3)));
  color: var(--md-selection-fg, var(--vscode-editor-selectionForeground, inherit));
}

/* ProseMirror 选区样式 */
:deep(.milkdown .ProseMirror .ProseMirror-selectednode) {
  outline: 2px solid var(--md-accent, var(--vscode-focusBorder, #4dabf7));
  outline-offset: 2px;
}

/* 占位符样式 */
:deep(.milkdown .ProseMirror .placeholder),
:deep(.milkdown .ProseMirror [data-placeholder]::before) {
  color: var(--md-muted, var(--vscode-input-placeholderForeground, #8b95a7));
  opacity: 0.72;
  pointer-events: none;
}

/* 光标样式 - 保证所有主题下清晰可见（含虚拟光标、gapcursor、拖拽光标） */
:deep(.milkdown .ProseMirror-focused) {
  --prosemirror-virtual-cursor-color: var(--md-caret, var(--md-accent, currentColor));
}

:deep(.milkdown .ProseMirror .ProseMirror-cursor) {
  border-left: 2px solid var(--md-caret, var(--vscode-editorCursor-foreground, var(--md-accent, currentColor)));
  margin-left: -2px;
}

:deep(.milkdown .ProseMirror-gapcursor:after) {
  border-top: 2px solid var(--md-caret, var(--md-text, currentColor)) !important;
}

:deep(.milkdown .crepe-drop-cursor) {
  background-color: var(--md-accent, var(--md-caret, #4dabf7)) !important;
  opacity: 0.85 !important;
}

/* 块级拖拽/加号手柄与表格控件：提高可见度，移动端触控隐藏避免遮挡正文 */
:deep(.milkdown .milkdown-block-handle .operation-item) {
  color: var(--md-icon, var(--md-muted));
  border: 1px solid transparent;
}

:deep(.milkdown .milkdown-block-handle .operation-item svg) {
  fill: var(--md-icon, var(--md-muted)) !important;
  color: var(--md-icon, var(--md-muted)) !important;
}

:deep(.milkdown .milkdown-block-handle .operation-item:hover) {
  background: var(--md-widget-hover, rgba(128, 128, 128, 0.16));
  border-color: var(--md-widget-border, rgba(128, 128, 128, 0.25));
}

:deep(.milkdown .milkdown-block-handle .operation-item:hover svg) {
  fill: var(--md-heading, var(--md-text)) !important;
}

@media (hover: none) and (pointer: coarse) {
  :deep(.milkdown .milkdown-block-handle) {
    display: none !important;
  }
}

/* 浮动选区工具条 - 单行紧凑幽灵按钮 + 主题自适应 */
:deep(.milkdown .milkdown-toolbar) {
  position: absolute !important;
  width: max-content;
  max-width: calc(100% - 20px);
  padding: 4px 6px;
  display: none;
  flex-wrap: nowrap;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;
  border: 1px solid var(--md-widget-border, var(--md-paper-border, rgba(128, 128, 128, 0.35)));
  border-radius: 8px;
  background: var(--md-widget-bg, var(--md-paper-bg, #252526));
  color: var(--md-text, var(--vscode-editorWidget-foreground, #d4d4d4));
  box-shadow: var(--crepe-shadow-2, 0 6px 22px rgba(0, 0, 0, 0.28));
  backdrop-filter: blur(10px);
  z-index: 30;
}

:deep(.milkdown .milkdown-toolbar::-webkit-scrollbar) {
  display: none;
}

/* 有选区时显示工具条 */
:deep(.milkdown .milkdown-toolbar[data-show='true']) {
  display: inline-flex;
}

/* 工具条幽灵图标按钮 */
:deep(.milkdown .milkdown-toolbar .toolbar-item) {
  flex: 0 0 auto;
  background: transparent;
  border: 1px solid transparent;
  color: var(--md-text, var(--vscode-editorWidget-foreground, #d4d4d4));
  height: 26px;
  min-width: 26px;
  border-radius: 5px;
  padding: 0 4px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 500;
  opacity: 0.92;
  transition: background-color 0.12s ease, color 0.12s ease, opacity 0.12s ease, border-color 0.12s ease;
}

:deep(.milkdown .milkdown-toolbar .toolbar-item:hover) {
  background: var(--md-widget-hover, rgba(128, 128, 128, 0.18));
  color: var(--md-heading, var(--md-text, #ffffff));
  opacity: 1;
}

:deep(.milkdown .milkdown-toolbar .toolbar-item.active) {
  background: var(--md-widget-selected, var(--md-tag-bg, rgba(77, 171, 247, 0.22)));
  border-color: var(--md-tag-border, rgba(77, 171, 247, 0.45));
  color: var(--md-accent, var(--vscode-textLink-foreground, #4dabf7));
  opacity: 1;
}

/* 工具条分割线 */
:deep(.milkdown .milkdown-toolbar .divider) {
  flex: 0 0 auto;
  width: 1px;
  height: 15px;
  background: var(--md-paper-border, rgba(128, 128, 128, 0.3));
  margin: 0 4px;
}

/* 工具条图标 - 继承按钮文字色 */
:deep(.milkdown .milkdown-toolbar .toolbar-item svg) {
  width: 16px;
  height: 16px;
  fill: currentColor;
  color: inherit;
  display: block;
}

:deep(.milkdown .milkdown-toolbar .toolbar-item svg text) {
  fill: currentColor;
}

/* 斜杠菜单样式 - 自动适应当前 Milkdown 主题 */
:deep(.milkdown .milkdown-slash-menu) {
  position: absolute;
  width: min(296px, calc(100vw - 16px));
  max-height: min(340px, calc(var(--app-viewport-height, 100dvh) - 120px));
  border: 1px solid var(--md-widget-border, var(--md-paper-border, #454545));
  border-radius: 10px;
  background: var(--md-widget-bg, var(--md-paper-bg, #252526));
  color: var(--md-text, var(--vscode-editorWidget-foreground, #cccccc));
  box-shadow: var(--crepe-shadow-2, 0 8px 26px rgba(0, 0, 0, 0.28));
  overflow-y: auto;
  z-index: 100;
}

:deep(.milkdown .milkdown-slash-menu .menu-item) {
  padding: 7px 12px;
  cursor: pointer;
  border: none;
  background: transparent;
  color: var(--md-text, var(--vscode-editor-foreground));
  text-align: left;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  transition: background-color 0.1s ease;
}

:deep(.milkdown .milkdown-slash-menu .menu-item:hover),
:deep(.milkdown .milkdown-slash-menu .menu-item.selected) {
  background: var(--md-widget-selected, rgba(128, 128, 128, 0.18));
}

:deep(.milkdown .milkdown-slash-menu .menu-item-title) {
  font-weight: 500;
  color: var(--md-text, var(--vscode-editor-foreground));
}

:deep(.milkdown .milkdown-slash-menu .menu-item-description) {
  font-size: 11px;
  color: var(--md-muted, var(--vscode-descriptionForeground));
  margin-top: 2px;
}

/* 链接预览和编辑样式 */
:deep(.milkdown .milkdown-link-preview),
:deep(.milkdown .milkdown-link-edit) {
  position: absolute;
  border: 1px solid var(--md-widget-border, var(--md-paper-border, #454545));
  border-radius: 8px;
  background: var(--md-widget-bg, var(--md-paper-bg, #252526));
  color: var(--md-text, var(--vscode-editorWidget-foreground, #cccccc));
  box-shadow: var(--crepe-shadow-2, 0 6px 20px rgba(0, 0, 0, 0.25));
  padding: 8px 12px;
  z-index: 100;
  max-width: min(320px, calc(100vw - 16px));
}

:deep(.milkdown .milkdown-link-preview a) {
  color: var(--md-accent, var(--vscode-textLink-foreground));
  text-decoration: none;
  word-break: break-all;
}

:deep(.milkdown .milkdown-link-preview a:hover) {
  color: var(--vscode-textLink-activeForeground);
  text-decoration: underline;
}

/* 输入框样式 - 跟随当前 Milkdown 主题，避免浅色纸张下出现黑底输入框 */
:deep(.milkdown input[type='text']),
:deep(.milkdown input[type='url']),
:deep(.milkdown .milkdown-image-inline input) {
  background: var(--md-paper-bg, var(--vscode-input-background));
  border: 1px solid var(--md-widget-border, var(--vscode-input-border));
  color: var(--md-text, var(--vscode-input-foreground));
  caret-color: var(--md-caret, var(--md-text, currentColor)) !important;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 12px;
  width: 100%;
  box-sizing: border-box;
}

:deep(.milkdown input[type='text']:focus),
:deep(.milkdown input[type='url']:focus) {
  outline: 1px solid var(--md-accent, var(--vscode-focusBorder));
  outline-offset: -1px;
}

/* 下拉菜单样式 */
:deep(.milkdown select) {
  background: var(--md-widget-bg, var(--vscode-dropdown-background));
  border: 1px solid var(--md-widget-border, var(--vscode-dropdown-border));
  color: var(--md-text, var(--vscode-dropdown-foreground));
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

:deep(.milkdown select:focus) {
  outline: 1px solid var(--md-accent, var(--vscode-focusBorder));
  outline-offset: -1px;
}

@media (max-width: 760px) {
  :deep(.milkdown .milkdown-toolbar) {
    max-width: calc(100vw - 16px);
    padding: 5px 6px;
    gap: 3px;
  }

  :deep(.milkdown .milkdown-toolbar .toolbar-item) {
    height: 32px;
    min-width: 32px;
    font-size: 13px;
  }
}
</style>
