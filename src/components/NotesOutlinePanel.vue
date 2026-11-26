<template>
  <div class="notes-panel">
    <div class="notes-board-bar">
      <q-btn flat dense size="sm" icon="sticky_note_2" label="打开便签看板" class="notes-board-btn" @click="openBoard" />
    </div>
    <CodeTreeViewsPanel ref="treePanel" :active="active" :view-ids="ANH_NOTES_VIEW_IDS" />
  </div>
</template>

<script setup lang="ts">
import CodeTreeViewsPanel from './CodeTreeViewsPanel.vue';
import { ref } from 'vue';
import { ANH_NOTES_VIEW_IDS } from 'src/anh/notesTrees';
defineProps<{ active: boolean }>();
const treePanel = ref<InstanceType<typeof CodeTreeViewsPanel>>();
defineExpose({ focus: () => treePanel.value?.focus() });
function openBoard() { window.dispatchEvent(new CustomEvent('open-notes')); }
</script>

<style scoped>
.notes-panel { display: flex; height: 100%; min-height: 0; overflow: hidden; flex-direction: column; color: var(--vscode-foreground); }
.notes-board-bar { flex-shrink: 0; padding: 4px 8px; border-bottom: 1px solid var(--vscode-border); }
.notes-board-btn { width: 100%; justify-content: flex-start; }
</style>
