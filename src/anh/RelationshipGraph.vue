<template>
  <section class="anh-relationship-graph">
    <RoleRelationshipGraphPage :host="host" />
  </section>
</template>
<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import RoleRelationshipGraphPage from '../../../andrea-novel-helper/packages/webview/src/pages/RoleRelationshipGraphPage.vue';
import { createAnhRelationshipGraphHost } from './relationshipGraph';
const emit = defineEmits<{ 'source-opened': [] }>();
const host = createAnhRelationshipGraphHost(() => emit('source-opened'));
onBeforeUnmount(() => host.dispose());
</script>
<style scoped>
.anh-relationship-graph {
  height: 100%;
  width: 100%;
  min-width: 0;
  --vscode-editor-background: #1e1e1e;
  --vscode-editor-foreground: #d4d4d4;
  --vscode-sideBar-background: #252526;
  --vscode-input-background: #3c3c3c;
  --vscode-input-foreground: #d4d4d4;
  --vscode-descriptionForeground: #aaa;
  --vscode-foreground: #d4d4d4;
  --vscode-focusBorder: #007fd4;
}
.anh-relationship-graph :deep(.role-graph-page) { height: 100%; width: 100%; }
</style>
