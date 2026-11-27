<template>
  <div class="monaco-editor-container">
    <div ref="editorEl" class="monaco-host"></div>
    <!-- 移动端选区手柄 -->
    <div
      v-if="selectionHandles.visible"
      class="selection-handle selection-handle-start"
      :style="selectionHandles.startStyle"
    >
      <div
        class="selection-touch-area"
        @touchstart.prevent.stop="(e: TouchEvent) => onHandleTouchStart(e, 'start')"
      ></div>
    </div>
    <div
      v-if="selectionHandles.visible"
      class="selection-handle selection-handle-end"
      :style="selectionHandles.endStyle"
    >
      <div
        class="selection-touch-area"
        @touchstart.prevent.stop="(e: TouchEvent) => onHandleTouchStart(e, 'end')"
      ></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import 'src/services/codeMonacoLanguageConfiguration';
import { registerCodeTypeset } from 'src/services/codeTypeset';
import { bindCodeEditorSettings } from 'src/services/codeEditorSettings';
import { bindCodeMonacoKeybindings } from 'src/services/codeMonacoKeybindings';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { setCodeEditorVisible } from 'src/services/codeApi';
import { ref, reactive, onMounted, onBeforeUnmount, onActivated, onDeactivated, watch } from 'vue';
import * as monaco from 'monaco-editor';
import type { OpenFile } from 'src/stores/workspace';
import type { EditorViewState, DocumentContentChange } from 'src/types/editorState';
import { useSettingsStore } from 'src/stores/settings';
import { getActiveMonacoThemeId, registerMonacoThemeEngine } from 'src/services/codeThemeService';
import {
  registerMonacoJson5EditorActions,
  registerMonacoJsonLanguages,
} from 'src/services/monacoJsonLanguages';
registerMonacoThemeEngine(monaco.editor);
registerMonacoJsonLanguages();
import { registerEditorCommands, unregisterEditorCommands } from 'src/services/editorCommands';
import { saveFile } from 'src/services/fileSaver';
import { setupMobileInputMethodAdapter } from 'src/utils/inputMethodAdapter';
import { useMobileViewport } from 'src/utils/mobileViewport';

const props = defineProps<{
  file: OpenFile;
}>();

const emit = defineEmits<{
  'update:content': [content: string, changes?: readonly DocumentContentChange[]];
  'update:viewState': [state: EditorViewState];
}>();

const editorEl = ref<HTMLDivElement | null>(null);
const settingsStore = useSettingsStore();
let editor: monaco.editor.IStandaloneCodeEditor | null = null;
let registeredCommandPath: string | null = null;
let typesetBinding: { dispose(): void } | undefined;
let settingsBinding: { dispose(): void } | undefined;
let keybindingsBinding: { dispose(): void } | undefined;
let json5ActionsBinding: { dispose(): void } | undefined;
let cleanupIME: (() => void) | undefined;
let imeSetupTimer: ReturnType<typeof setTimeout> | undefined;
let viewStateTimer: ReturnType<typeof setTimeout> | undefined;
const mobileDevice = isMobileDevice();
const mobileViewport = useMobileViewport();

function flushViewState() {
  if (viewStateTimer) {
    clearTimeout(viewStateTimer);
    viewStateTimer = undefined;
  }
  const state = editor?.saveViewState();
  if (state) emit('update:viewState', state as unknown as EditorViewState);
}

function scheduleViewStateEmit() {
  if (viewStateTimer) clearTimeout(viewStateTimer);
  viewStateTimer = setTimeout(() => {
    viewStateTimer = undefined;
    const state = editor?.saveViewState();
    if (state) emit('update:viewState', state as unknown as EditorViewState);
  }, 400);
}

onActivated(() => setCodeEditorVisible(editorInstanceId(props.file), true));
onDeactivated(() => {
  flushViewState();
  setCodeEditorVisible(editorInstanceId(props.file), false);
});

const monacoTheme = getActiveMonacoThemeId();

// 选择手柄状态管理
const selectionHandles = reactive({
  visible: false,
  startStyle: { top: '0px', left: '0px', height: '0px', display: 'none' },
  endStyle: { top: '0px', left: '0px', height: '0px', display: 'none' },
});

// 拖动状态
let isDraggingHandle = false;
let activeHandleType: 'start' | 'end' | null = null;
let cleanupLongPress: (() => void) | undefined;

// 移动端检测
function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const hasTouch =
    typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  return hasTouch && /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}

// 更新手柄位置的核心函数
function updateSelectionHandles() {
  // 仅在移动端显示拖动手柄，桌面端直接返回
  if (!mobileDevice) {
    if (selectionHandles.visible) selectionHandles.visible = false;
    return;
  }

  if (!editor) return;

  const selection = editor.getSelection();
  // 如果没有选区或者选区是空的（光标折叠），隐藏手柄
  if (!selection || selection.isEmpty()) {
    selectionHandles.visible = false;
    return;
  }

  // 获取选区开始和结束的位置
  const startPos = selection.getStartPosition();
  const endPos = selection.getEndPosition();

  // 获取这些位置相对于编辑器的坐标 (top, left)
  const startScrolled = editor.getScrolledVisiblePosition(startPos);
  const endScrolled = editor.getScrolledVisiblePosition(endPos);

  if (!startScrolled || !endScrolled) {
    selectionHandles.visible = false;
    return;
  }

  // 计算相对容器的偏移, 修正内层 overflow guard 的位移
  // const editorDom = editor.getDomNode();
  // const host = editorEl.value;
  // if (!editorDom || !host) return;
  // const hostRect = host.getBoundingClientRect();
  // const editorRect = editorDom.getBoundingClientRect();
  const offsetX = -6;
  const offsetY = 12;

  // 获取行高，用于设置手柄的高度
  const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight);

  selectionHandles.visible = true;

  // 更新样式
  selectionHandles.startStyle = {
    top: `${startScrolled.top + offsetY}px`,
    left: `${startScrolled.left + offsetX}px`,
    height: `${startScrolled.height || lineHeight}px`,
    display: 'block',
  };

  selectionHandles.endStyle = {
    top: `${endScrolled.top + offsetY}px`,
    left: `${endScrolled.left + offsetX}px`,
    height: `${endScrolled.height || lineHeight}px`,
    display: 'block',
  };
}

// 处理手柄触摸开始
function onHandleTouchStart(e: TouchEvent, type: 'start' | 'end') {
  if (!editor) return;
  isDraggingHandle = true;
  activeHandleType = type;

  // 添加全局移动和结束监听
  window.addEventListener('touchmove', onGlobalTouchMove, { passive: false });
  window.addEventListener('touchend', onGlobalTouchEnd);
}

// 处理手柄拖动
function onGlobalTouchMove(e: TouchEvent) {
  if (!isDraggingHandle || !editor || !activeHandleType) return;

  // 阻止默认滚动行为，保证拖动流畅
  e.preventDefault();

  if (!e.touches || e.touches.length === 0) return;
  const touch = e.touches[0];
  if (!touch) return;
  const clientX = touch.clientX;
  const clientY = touch.clientY;

  // 使用 Monaco API 将屏幕坐标转换为编辑器中的文本位置
  const target = editor.getTargetAtClientPoint(clientX, clientY);

  if (target && target.position) {
    const currentSelection = editor.getSelection();
    if (!currentSelection) return;

    const newPosition = target.position;

    let newSelection: monaco.Selection;

    if (activeHandleType === 'start') {
      // 拖动开始手柄：保持结束点不变，更新开始点
      const fixedEndLine = currentSelection.endLineNumber;
      const fixedEndCol = currentSelection.endColumn;

      // 处理反向拖动（Start 拖到了 End 后面）
      if (
        newPosition.lineNumber > fixedEndLine ||
        (newPosition.lineNumber === fixedEndLine && newPosition.column >= fixedEndCol)
      ) {
        newSelection = new monaco.Selection(
          fixedEndLine,
          fixedEndCol,
          newPosition.lineNumber,
          newPosition.column,
        );
        activeHandleType = 'end';
      } else {
        newSelection = new monaco.Selection(
          newPosition.lineNumber,
          newPosition.column,
          fixedEndLine,
          fixedEndCol,
        );
      }
    } else {
      // 拖动结束手柄
      const fixedStartLine = currentSelection.startLineNumber;
      const fixedStartCol = currentSelection.startColumn;

      if (
        newPosition.lineNumber < fixedStartLine ||
        (newPosition.lineNumber === fixedStartLine && newPosition.column <= fixedStartCol)
      ) {
        // End 拖到了 Start 前面，交换身份
        newSelection = new monaco.Selection(
          newPosition.lineNumber,
          newPosition.column,
          fixedStartLine,
          fixedStartCol,
        );
        activeHandleType = 'start';
      } else {
        newSelection = new monaco.Selection(
          fixedStartLine,
          fixedStartCol,
          newPosition.lineNumber,
          newPosition.column,
        );
      }
    }

    editor.setSelection(newSelection);
    // 显式调用更新手柄
    updateSelectionHandles();

    // 自动滚动
    editor.revealPosition(newPosition);
  }
}

// 处理拖动结束
function onGlobalTouchEnd() {
  isDraggingHandle = false;
  activeHandleType = null;
  window.removeEventListener('touchmove', onGlobalTouchMove);
  window.removeEventListener('touchend', onGlobalTouchEnd);
}

// 移动端长按选区/文本弹出 Monaco 右键菜单（原生 touch.js 需抬手且易被系统 touchcancel 打断）
function setupTouchContextMenu(host: HTMLElement): () => void {
  const LONG_PRESS_MS = 420;
  const MOVE_TOLERANCE_PX = 12;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startX = 0;
  let startY = 0;
  let longPressTriggered = false;
  let suppressNextContextMenu = false;

  const clearTimer = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const shouldIgnoreTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return true;
    return Boolean(
      target.closest(
        '.selection-handle, .selection-touch-area, .lightBulbWidget, .action-widget, .context-view, .monaco-menu, .suggest-widget',
      ),
    );
  };

  const openMonacoContextMenuAt = (clientX: number, clientY: number) => {
    if (!editor) return;
    const hit = editor.getTargetAtClientPoint(clientX, clientY);
    const currentSelection = editor.getSelection();
    const keepSelection =
      !!currentSelection &&
      !currentSelection.isEmpty() &&
      (!hit?.position ||
        currentSelection.containsPosition(hit.position) ||
        (hit.position.lineNumber >= currentSelection.startLineNumber &&
          hit.position.lineNumber <= currentSelection.endLineNumber));
    if (!keepSelection && hit?.position) {
      editor.setPosition(hit.position);
    }
    const controller = editor.getContribution('editor.contrib.contextmenu') as
      | { showContextMenu?: (anchor?: { x: number; y: number }) => void }
      | null;
    if (controller?.showContextMenu) {
      controller.showContextMenu({ x: clientX, y: clientY });
    } else {
      editor.trigger('touch-longpress', 'editor.action.showContextMenu', null);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(15);
      } catch {
        // ignore vibration permission errors
      }
    }
  };

  const onTouchStart = (e: TouchEvent) => {
    clearTimer();
    longPressTriggered = false;
    if (isDraggingHandle || e.touches.length !== 1 || shouldIgnoreTarget(e.target)) return;
    const touch = e.touches[0];
    if (!touch) return;
    startX = touch.clientX;
    startY = touch.clientY;
    timer = setTimeout(() => {
      timer = undefined;
      if (isDraggingHandle || !editor) return;
      longPressTriggered = true;
      suppressNextContextMenu = true;
      openMonacoContextMenuAt(startX, startY);
    }, LONG_PRESS_MS);
  };

  const onTouchMove = (e: TouchEvent) => {
    if (timer === undefined) return;
    if (e.touches.length !== 1) {
      clearTimer();
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    if (
      Math.abs(touch.clientX - startX) > MOVE_TOLERANCE_PX ||
      Math.abs(touch.clientY - startY) > MOVE_TOLERANCE_PX
    ) {
      clearTimer();
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    clearTimer();
    if (longPressTriggered) {
      longPressTriggered = false;
      // 阻止抬手后的合成点击/Tap 关闭刚弹出的右键菜单或折叠选区
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onTouchCancel = () => {
    clearTimer();
    longPressTriggered = false;
  };

  const onNativeContextMenu = (e: MouseEvent) => {
    if (suppressNextContextMenu) {
      suppressNextContextMenu = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (shouldIgnoreTarget(e.target)) return;
    // 部分 Android ROM 会在 400ms 先于定时触发原生 contextmenu 并伴随 touchcancel，这里兜底接管并保留选区
    clearTimer();
    longPressTriggered = false;
    e.preventDefault();
    e.stopPropagation();
    openMonacoContextMenuAt(e.clientX || startX, e.clientY || startY);
  };

  host.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  host.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
  host.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
  host.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });
  host.addEventListener('contextmenu', onNativeContextMenu, { capture: true });

  return () => {
    clearTimer();
    host.removeEventListener('touchstart', onTouchStart, true);
    host.removeEventListener('touchmove', onTouchMove, true);
    host.removeEventListener('touchend', onTouchEnd, true);
    host.removeEventListener('touchcancel', onTouchCancel, true);
    host.removeEventListener('contextmenu', onNativeContextMenu, true);
  };
}

function registerCommandsForFile(file: OpenFile) {
  if (!file.path || !editor) return;
  if (registeredCommandPath && registeredCommandPath !== file.path) {
    unregisterEditorCommands(registeredCommandPath, editorInstanceId(file));
    registeredCommandPath = null;
  }

  registerEditorCommands(
    file.path,
    {
      cut: () => {
        editor?.trigger('toolbar', 'editor.action.clipboardCutAction', null);
      },
      copy: () => {
        editor?.trigger('toolbar', 'editor.action.clipboardCopyAction', null);
      },
      paste: () => {
        if (!editor) return;

        try {
          editor.trigger('toolbar', 'editor.action.clipboardPasteAction', {
            pasteOnNewLine: false,
          });
        } catch (err) {
          const rawMessage =
            err instanceof Error ? err.message : typeof err === 'string' ? err : '未知错误';

          if (rawMessage.includes("unknown service 'productService'")) {
            throw new Error(
              'Monaco 内部粘贴服务在当前运行环境不可用,这是一个已知限制。请改用键盘快捷键 Ctrl+V 进行粘贴。',
            );
          }

          throw new Error(`Monaco 粘贴命令失败: ${rawMessage}`);
        }
      },
    },
    editorInstanceId(file),
  );
  registeredCommandPath = file.path;
}

// 检查是否为大文件，大文件禁用语法高亮以提升性能
function isLargeFile(content: string): boolean {
  const threshold = settingsStore.editor.largeFileThreshold ?? 500000;
  return content.length > threshold;
}

onMounted(() => {
  if (!editorEl.value) return;

  // 检测是否为大文件
  const isLarge = isLargeFile(props.file.content);

  // 优先根据文件扩展名检测语言,其次使用 MIME 类型
  // 大文件使用 plaintext 以禁用语法高亮
  const detectedLanguage =
    getLanguageFromFileName(props.file.name) || getLanguageFromMime(props.file.mime || '');
  const language = isLarge ? 'plaintext' : detectedLanguage;

  if (isLarge) {
    console.info(
      `[Monaco] 大文件检测: ${props.file.name} (${props.file.content.length} 字符)，已禁用语法高亮`,
    );
  }

  const compactMobile = mobileDevice || mobileViewport.isCompactViewport;
  editor = monaco.editor.create(editorEl.value, {
    model: getMonacoDocument(props.file, language, { forceLanguage: isLarge }),
    theme: monacoTheme,
    automaticLayout: true,
    fixedOverflowWidgets: true,
    wordWrap: settingsStore.editor.wordWrap ? 'on' : 'off',
    fontSize: settingsStore.editor.fontSize,
    fontFamily: settingsStore.editor.fontFamily,
    tabSize: settingsStore.editor.tabSize,
    // 移动端/窄屏精简边距，避免小地图和宽装订线挤压文本，并让补全弹窗留在软键盘上方可见区
    ...(compactMobile
      ? {
          minimap: { enabled: false },
          glyphMargin: false,
          lineNumbersMinChars: 3,
          scrollBeyondLastLine: true,
        }
      : {}),
    // 大文件优化选项
    ...(isLarge
      ? {
          folding: false, // 禁用代码折叠
          lineNumbers: 'on', // 保持行号
          minimap: { enabled: false }, // 禁用小地图
          renderWhitespace: 'none', // 不渲染空白字符
          guides: { indentation: false }, // 禁用缩进参考线
        }
      : {}),
  });

  // 注册剪贴板命令
  registerCommandsForFile(props.file);
  typesetBinding = registerCodeTypeset(editor, () => props.file);
  keybindingsBinding = bindCodeMonacoKeybindings(editor, () => props.file);
  json5ActionsBinding = registerMonacoJson5EditorActions(editor);
  settingsBinding = bindCodeEditorSettings(
    editor,
    () => ({
      root: props.file.workspaceRoot ?? null,
      languageId: editor?.getModel()?.getLanguageId() ?? language,
    }),
    () => ({ ...settingsStore.editor }),
    () => isLargeFile(props.file.content),
  );

  // 注册保存快捷键 (Ctrl/Cmd + S)
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    const content = editor?.getValue() ?? '';
    void saveFile(props.file, content);
  });

  // 移动端输入法适配与长按右键菜单
  if (isMobileDevice()) {
    cleanupLongPress = setupTouchContextMenu(editorEl.value);
    const setupIMEAdapter = () => {
      if (editorEl.value && !cleanupIME) {
        cleanupIME = setupMobileInputMethodAdapter(editorEl.value, {
          enableAutoScroll: true,
          scrollPadding: 120,
        });
      }
    };

    // 延迟初始化，确保 DOM 完全就绪
    imeSetupTimer = setTimeout(setupIMEAdapter, 100);
  }

  // 恢复视图状态（跳过 contributionsState，避免 Monaco WordHighlighter.restore 取消内部 Delayer 产生未捕获 Canceled）
  if (props.file.viewState) {
    const saved = props.file.viewState as unknown as Partial<monaco.editor.ICodeEditorViewState>;
    const safeState: monaco.editor.ICodeEditorViewState = {
      cursorState: saved.cursorState ?? [],
      viewState: saved.viewState as monaco.editor.ICodeEditorViewState['viewState'],
      contributionsState: {},
    };
    if (safeState.viewState) {
      editor.restoreViewState(safeState);
    }
  }

  // 监听内容变化
  editor.onDidChangeModelContent((event) => {
    const content = editor?.getValue() ?? '';
    emit('update:content', content, event.changes);
  });

  // 监听选区变化，更新手柄位置（节流保存视图状态，避免滚动/打字每帧序列化）
  editor.onDidChangeCursorSelection(() => {
    if (mobileDevice) updateSelectionHandles();
    scheduleViewStateEmit();
  });

  // 监听滚动，更新手柄位置
  editor.onDidScrollChange(() => {
    if (mobileDevice) updateSelectionHandles();
    scheduleViewStateEmit();
  });

  // 监听主题变化
  watch(
    () => [settingsStore.activeColorThemeId, settingsStore.isDarkMode],
    () => {
      monaco.editor.setTheme(getActiveMonacoThemeId());
    },
  );

  // 监听移动端视口与软键盘高度变化，重新布局 Monaco 使内置补全框与光标保持在输入法上方
  watch(
    () => [mobileViewport.viewportWidth, mobileViewport.viewportHeight, mobileViewport.keyboardVisible],
    () => {
      if (!editor) return;
      const isCompactNow = mobileDevice || mobileViewport.isCompactViewport;
      if (isCompactNow) {
        editor.updateOptions({ minimap: { enabled: false }, glyphMargin: false, lineNumbersMinChars: 3 });
      }
      editor.layout();
      if (mobileViewport.keyboardVisible) {
        const pos = editor.getPosition();
        if (pos) editor.revealPositionInCenterIfOutsideViewport(pos);
      }
    },
  );

  // 监听文件变化,更新编辑器内容和语言
  watch(
    () => props.file,
    (newFile, oldFile) => {
      if (!editor) return;

      // 如果是同一个文件,不需要更新
      if (newFile.path === oldFile?.path) return;

      const model = editor.getModel();
      if (!model) return;

      // 更新语言
      const language =
        getLanguageFromFileName(newFile.name) || getLanguageFromMime(newFile.mime || '');
      monaco.editor.setModelLanguage(model, language);

      // 更新内容(仅在内容不同时更新,避免破坏撤销栈)
      if (model.getValue() !== newFile.content) {
        model.setValue(newFile.content);
      }

      // 恢复视图状态
      if (newFile.viewState) {
        editor.restoreViewState(newFile.viewState as unknown as monaco.editor.ICodeEditorViewState);
      }

      // 重新注册此文件的剪贴板命令
      registerCommandsForFile(newFile);
    },
    { deep: false },
  );

});

onBeforeUnmount(() => {
  json5ActionsBinding?.dispose();
  keybindingsBinding?.dispose();
  settingsBinding?.dispose();
  typesetBinding?.dispose();
  if (viewStateTimer) {
    clearTimeout(viewStateTimer);
    viewStateTimer = undefined;
  }
  if (imeSetupTimer) clearTimeout(imeSetupTimer);
  cleanupLongPress?.();
  cleanupLongPress = undefined;
  cleanupIME?.();
  // 清理剪贴板命令注册
  if (registeredCommandPath) {
    unregisterEditorCommands(registeredCommandPath, editorInstanceId(props.file));
    registeredCommandPath = null;
  }

  // 清理选择手柄的全局事件监听器
  window.removeEventListener('touchmove', onGlobalTouchMove);
  window.removeEventListener('touchend', onGlobalTouchEnd);

  if (editor) {
    // 保存视图状态
    const viewState = editor.saveViewState();
    if (viewState) {
      emit('update:viewState', viewState as unknown as EditorViewState);
    }
    editor.dispose();
    editor = null;
  }
});

function getLanguageFromFileName(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (!ext) return 'plaintext';

  const extMap: Record<string, string> = {
    // TypeScript/JavaScript
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',

    // Web
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    sass: 'scss',
    less: 'less',

    // Data formats
    json: 'json',
    jsonc: 'json',
    ojson: 'json',
    rjson: 'json',
    json5: 'json5',
    ojson5: 'json5',
    rjson5: 'json5',
    tjson5: 'json5',
    xml: 'xml',
    yaml: 'yaml',
    yml: 'yaml',
    toml: 'toml',
    ini: 'ini',
    conf: 'ini',
    gitignore: 'ini',
    wcignore: 'ini',

    // Markdown & Text
    md: 'markdown',
    markdown: 'markdown',
    txt: 'plaintext',
    log: 'plaintext',
    typ: 'typst',

    // Programming languages
    vue: 'html', // Vue SFC
    svelte: 'html',
    py: 'python',
    java: 'java',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    cxx: 'cpp',
    hpp: 'cpp',
    cc: 'cpp',
    rs: 'rust',
    go: 'go',
    rb: 'ruby',
    php: 'php',

    // Shell
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    ps1: 'powershell',

    // Others
    sql: 'sql',
    graphql: 'graphql',
    gql: 'graphql',
  };

  return extMap[ext] || 'plaintext';
}

function getLanguageFromMime(mime: string): string {
  const mimeMap: Record<string, string> = {
    'text/javascript': 'javascript',
    'application/json': 'json',
    'application/json5': 'json5',
    'text/html': 'html',
    'text/css': 'css',
    'text/typescript': 'typescript',
    'text/markdown': 'markdown',
    'text/xml': 'xml',
  };
  return mimeMap[mime] || 'plaintext';
}
</script>

<style scoped>
.monaco-editor-container {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.monaco-host {
  width: 100%;
  height: 100%;
}

/* 移动端选区手柄样式：手柄本身不拦截文字区域，仅底部圆点热区响应拖动 */
.selection-handle {
  position: absolute;
  width: 12px;
  height: 20px;
  pointer-events: none;
  z-index: 1000;
}

.selection-handle::before {
  content: '';
  position: absolute;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--vscode-editor-selectionBackground, #007acc);
  border: 2px solid var(--vscode-editor-background, #fff);
}

.selection-handle-start::before {
  bottom: 0;
  left: 0;
  /* transform: translateX(-50%); */
}

.selection-handle-end::before {
  bottom: 0;
  right: 0;
  /* transform: translateX(50%); */
}

.selection-handle::after {
  content: '';
  position: absolute;
  width: 2px;
  height: 100%;
  background: var(--vscode-editor-selectionBackground, #007acc);
  bottom: 12px;
}

.selection-handle-start::after {
  left: 50%;
  transform: translateX(-50%);
}

.selection-handle-end::after {
  right: 50%;
  transform: translateX(50%);
}

.selection-touch-area {
  position: absolute;
  top: 8px;
  bottom: -16px;
  width: 30px;
  pointer-events: auto;
  touch-action: none;
  background: transparent;
}

.selection-handle-start .selection-touch-area {
  left: -18px;
}

.selection-handle-end .selection-touch-area {
  right: -18px;
}

/* 移动端输入法适配样式 */
.monaco-editor-container.ime-keyboard-visible {
  /* 键盘显示时，编辑区域可以获得更多注意力 */
  transition: transform 0.3s ease-out;
}

.monaco-editor-container.ime-keyboard-visible :deep(.monaco-editor) {
  /* 确保输入法候选框不会遮挡光标 */
  caret-color: var(--vscode-editor-foreground);
}

/* 防止 iOS Safari 的缩放和反弹 */
@supports (padding: max(0px)) {
  .monaco-editor-container {
    padding-bottom: max(0px, env(safe-area-inset-bottom));
  }
}

@media (max-width: 768px) {
  .monaco-editor-container :deep(.monaco-editor .suggest-widget) {
    max-width: calc(100vw - 16px) !important;
  }

  .monaco-editor-container :deep(.monaco-editor .suggest-widget .monaco-list-row) {
    line-height: 28px !important;
  }
}
</style>
