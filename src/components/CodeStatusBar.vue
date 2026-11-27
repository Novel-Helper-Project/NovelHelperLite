<template>
  <q-footer v-if="visible.length" class="code-status-bar">
    <div class="status-side">
      <template v-for="item in left" :key="item.id"
        ><button
          v-if="item.command"
          type="button"
          :title="tooltip(item)"
          :aria-label="aria(item)"
          :style="appearance(item)"
          @click="run(item)"
        >
          <CodeTextWithIcons :text="item.text" /></button
        ><span v-else :title="tooltip(item)" :aria-label="aria(item)" :style="appearance(item)"
          ><CodeTextWithIcons :text="item.text" /></span
      ></template>
    </div>
    <div class="status-side status-right">
      <template v-for="item in right" :key="item.id"
        ><button
          v-if="item.command"
          type="button"
          :title="tooltip(item)"
          :aria-label="aria(item)"
          :style="appearance(item)"
          @click="run(item)"
        >
          <CodeTextWithIcons :text="item.text" /></button
        ><span v-else :title="tooltip(item)" :aria-label="aria(item)" :style="appearance(item)"
          ><CodeTextWithIcons :text="item.text" /></span
      ></template>
    </div>
  </q-footer>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import CodeTextWithIcons from './CodeTextWithIcons.vue';
import { Notify } from 'quasar';
import { statusBarItems, type CodeStatusBarItem } from 'src/services/codeStatusBar';
import { executeCodeCommandForFile } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
const visible = computed(() => statusBarItems.value.filter((item) => item.visible && item.text));
const left = computed(() =>
  visible.value.filter((item) => item.alignment === 1).sort((a, b) => b.priority - a.priority),
);
const right = computed(() =>
  visible.value.filter((item) => item.alignment === 2).sort((a, b) => b.priority - a.priority),
);
const text = (item: CodeStatusBarItem) => item.text.replace(/\$\([\w~-]+\)\s*/g, '');
const tooltip = (item: CodeStatusBarItem) =>
  typeof item.tooltip === 'string'
    ? item.tooltip
    : (item.tooltip?.value ?? item.name ?? text(item));
const aria = (item: CodeStatusBarItem) =>
  item.accessibilityInformation?.label ?? item.name ?? text(item);
const color = (value: string | { id: string } | undefined) =>
  typeof value === 'string'
    ? value
    : value
      ? `var(--vscode-${value.id.replace(/\./g, '-')})`
      : undefined;
const appearance = (item: CodeStatusBarItem) => ({
  color: color(item.color),
  backgroundColor: color(item.backgroundColor),
});
async function run(item: CodeStatusBarItem) {
  const command = item.command;
  if (!command) return;
  const store = useWorkspaceStore(),
    group = store.state.editorGroups.groups[store.state.editorGroups.activeGroupId];
  const file = group
    ? (store.getGroupFiles(group.id).find((file) => file.uid === group.activeFileUid) ?? null)
    : null;
  try {
    await executeCodeCommandForFile(
      file,
      typeof command === 'string' ? command : command.command,
      ...(typeof command === 'string' ? [] : (command.arguments ?? [])),
    );
  } catch (error) {
    Notify.create({ type: 'negative', message: String(error) });
  }
}
</script>
<style scoped>
.code-status-bar {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 10px;
  height: 24px;
  min-height: 24px;
  padding: 0 8px env(safe-area-inset-bottom);
  background: var(--vscode-statusBar-background, #1b2a3b);
  color: var(--vscode-statusBar-foreground, #dfe3ea);
  border-top: 1px solid var(--vscode-border);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.code-status-bar::-webkit-scrollbar {
  display: none;
}
.status-side {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  flex-shrink: 0;
}
.status-right {
  margin-left: auto;
}
button,
span {
  flex-shrink: 0;
  font: inherit;
  font-size: 12px;
  line-height: 24px;
  color: inherit;
  background: none;
  border: 0;
  padding: 0 6px;
  white-space: nowrap;
}
button {
  cursor: pointer;
}
button:hover,
button:focus-visible {
  background: var(--vscode-statusBarItem-hoverBackground, #ffffff20);
  outline: 1px solid currentColor;
  outline-offset: -1px;
}
</style>
<style>
html.mobile-keyboard-open .code-status-bar {
  display: none;
}
</style>
