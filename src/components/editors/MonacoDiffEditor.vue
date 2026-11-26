<template>
  <div class="monaco-diff-container">
    <div class="diff-toolbar">
      <div class="diff-labels">
        <span class="diff-side-label" :title="diffData?.originalLabel">{{ diffData?.originalLabel }}</span>
        <span class="diff-arrow">↔</span>
        <span class="diff-side-label is-modified" :title="diffData?.modifiedLabel">{{ diffData?.modifiedLabel }}</span>
      </div>
      <div class="diff-actions">
        <button
          type="button"
          class="diff-btn"
          :title="sideBySide ? '切换为行内对比' : '切换为并排对比'"
          @click="sideBySide = !sideBySide"
        >
          <span class="material-icons">{{ sideBySide ? 'view_agenda' : 'vertical_split' }}</span>
          <span>{{ sideBySide ? '行内' : '并排' }}</span>
        </button>
        <button
          type="button"
          class="diff-btn"
          title="打开原文件进行编辑"
          @click="openSourceFile"
        >
          <span class="material-icons">edit_note</span>
          <span>打开文件</span>
        </button>
      </div>
    </div>
    <div ref="hostEl" class="monaco-diff-host" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as monaco from 'monaco-editor';
import { useQuasar } from 'quasar';
import type { OpenFile } from 'src/stores/workspace';
import { useSettingsStore } from 'src/stores/settings';
import { getActiveMonacoThemeId, registerMonacoThemeEngine } from 'src/services/codeThemeService';
import { registerMonacoJsonLanguages } from 'src/services/monacoJsonLanguages';
import { commands } from 'src/services/codeApi';

registerMonacoThemeEngine(monaco.editor);
registerMonacoJsonLanguages();

const props = defineProps<{ file: OpenFile }>();
const $q = useQuasar();
const settingsStore = useSettingsStore();
const hostEl = ref<HTMLDivElement | null>(null);
const sideBySide = ref($q.screen.width > 768);

const diffData = computed(() => props.file.diffData);

let diffEditor: monaco.editor.IStandaloneDiffEditor | null = null;
let originalModel: monaco.editor.ITextModel | null = null;
let modifiedModel: monaco.editor.ITextModel | null = null;

function inferLanguage(path: string, explicit?: string): string {
  if (explicit) return explicit;
  const lower = path.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.json5') || lower.endsWith('.ojson5') || lower.endsWith('.rjson5') || lower.endsWith('.tjson5')) return 'json5';
  if (lower.endsWith('.json') || lower.endsWith('.jsonc') || lower.endsWith('.ojson') || lower.endsWith('.rjson')) return 'json';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.scss')) return 'scss';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  return 'plaintext';
}

function disposeModels() {
  if (diffEditor) diffEditor.setModel(null);
  originalModel?.dispose();
  modifiedModel?.dispose();
  originalModel = null;
  modifiedModel = null;
}

function applyModels() {
  if (!diffEditor || !diffData.value) return;
  const data = diffData.value;
  const language = inferLanguage(data.filePath, data.language);
  const nextOriginal = monaco.editor.createModel(data.original, language);
  const nextModified = monaco.editor.createModel(data.modified, language);
  const prevOriginal = originalModel;
  const prevModified = modifiedModel;
  originalModel = nextOriginal;
  modifiedModel = nextModified;
  diffEditor.setModel({ original: nextOriginal, modified: nextModified });
  prevOriginal?.dispose();
  prevModified?.dispose();
}

function openSourceFile() {
  const target = diffData.value?.filePath;
  if (!target) return;
  void commands.executeCommand('git.openFile', target);
}

onMounted(() => {
  if (!hostEl.value) return;
  diffEditor = monaco.editor.createDiffEditor(hostEl.value, {
    readOnly: true,
    originalEditable: false,
    renderSideBySide: sideBySide.value,
    automaticLayout: true,
    theme: getActiveMonacoThemeId(),
    fontSize: settingsStore.editor.fontSize,
    fontFamily: settingsStore.editor.fontFamily,
    wordWrap: settingsStore.editor.wordWrap ? 'on' : 'off',
    scrollBeyondLastLine: false,
    minimap: { enabled: false },
    renderOverviewRuler: true,
    ignoreTrimWhitespace: false,
  });
  applyModels();
});

watch(
  () => [
    diffData.value?.original,
    diffData.value?.modified,
    diffData.value?.filePath,
    diffData.value?.staged,
  ],
  () => {
    applyModels();
  },
);

watch(sideBySide, (value) => {
  diffEditor?.updateOptions({ renderSideBySide: value });
});

watch(
  () => [
    settingsStore.theme.colorTheme,
    settingsStore.isDarkMode,
    settingsStore.editor.fontSize,
    settingsStore.editor.fontFamily,
    settingsStore.editor.wordWrap,
  ],
  () => {
    monaco.editor.setTheme(getActiveMonacoThemeId());
    diffEditor?.updateOptions({
      fontSize: settingsStore.editor.fontSize,
      fontFamily: settingsStore.editor.fontFamily,
      wordWrap: settingsStore.editor.wordWrap ? 'on' : 'off',
    });
  },
);

onBeforeUnmount(() => {
  disposeModels();
  diffEditor?.dispose();
  diffEditor = null;
});
</script>

<style scoped>
.monaco-diff-container {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--vscode-editor-background);
}

.diff-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 30px;
  flex-shrink: 0;
  padding: 0 10px;
  border-bottom: 1px solid var(--vscode-border);
  background: var(--vscode-sideBar-background, var(--vscode-sidebar-bg));
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  font-size: 12px;
}

.diff-labels {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}

.diff-side-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diff-side-label.is-modified {
  color: var(--vscode-foreground, var(--vscode-text));
  font-weight: 500;
}

.diff-arrow {
  flex-shrink: 0;
  opacity: 0.7;
}

.diff-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.diff-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--vscode-foreground, var(--vscode-text));
  border-radius: 3px;
  padding: 2px 6px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  cursor: pointer;
}

.diff-btn:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.08));
}

.diff-btn .material-icons {
  font-size: 14px;
}

.monaco-diff-host {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
}
</style>
