<template>
  <div class="editor-title-actions" role="toolbar" aria-label="标签页操作">
    <q-btn
      v-for="action in actions.primary"
      :key="action.id"
      dense
      flat
      :title="action.tooltip"
      :aria-label="action.title"
      :disable="!action.enabled"
      @click="
        action.children ? undefined : run({ id: action.id, alt: ($event as MouseEvent).altKey })
      "
    >
      <CodeContributionIcon v-if="action.icon" :icon="action.icon" /><span v-else>{{
        action.title
      }}</span>
      <q-menu v-if="action.children"
        ><EditorTitleMenu :actions="action.children" @run="run"
      /></q-menu>
    </q-btn>
    <q-btn
      v-if="actions.secondary.length"
      dense
      flat
      icon="more_horiz"
      title="更多标签页操作"
      aria-label="更多标签页操作"
    >
      <q-menu><EditorTitleMenu :actions="actions.secondary" @run="run" /></q-menu>
    </q-btn>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { Notify } from 'quasar';
import type { OpenFile } from 'src/stores/workspace';
import { useSettingsStore } from 'src/stores/settings';
import { resolveEditorTitle, executeEditorTitleAction } from 'src/services/codeMenus';
import CodeContributionIcon from './CodeContributionIcon.vue';
import EditorTitleMenu from './EditorTitleMenu.vue';
const props = defineProps<{ file: OpenFile }>();
const settings = useSettingsStore(),
  altHeld = ref(false);
const actions = computed(() =>
  resolveEditorTitle(props.file, { alt: altHeld.value, dark: settings.isDarkMode }),
);
const key = (event: KeyboardEvent) => {
  altHeld.value = event.altKey;
};
const blur = () => {
  altHeld.value = false;
};
onMounted(() => {
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', key);
  window.addEventListener('blur', blur);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', key);
  window.removeEventListener('keyup', key);
  window.removeEventListener('blur', blur);
});
async function run(event: { id: string; alt: boolean }) {
  try {
    await executeEditorTitleAction(props.file, event.id, event.alt);
  } catch (error) {
    Notify.create({ type: 'negative', message: String(error) });
  }
}
</script>
<style scoped>
.editor-title-actions {
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  gap: 1px;
  padding: 0 2px;
  overflow-x: auto;
  scrollbar-width: none;
}
.editor-title-actions::-webkit-scrollbar {
  display: none;
}
.editor-title-actions :deep(.q-btn) {
  min-width: 26px;
  min-height: 26px;
  flex-shrink: 0;
  color: var(--vscode-muted);
}
.editor-title-actions :deep(.q-btn:hover) {
  color: var(--vscode-text);
}
</style>
