<template>
  <section class="anh-relationship-editor">
    <header>
      <q-btn flat dense icon="refresh" label="重新读取" @click="reload" />
      <q-space />
      <q-btn flat dense icon="code" label="源文件" @click="source" />
      <q-btn flat dense icon="save" label="保存" @click="save" />
    </header>
    <div class="anh-relationship-editor__body"><RelationGraphPage ref="page" :host="host" /></div>
    <q-banner v-if="error" dense class="bg-negative text-white" role="alert">{{ error }}</q-banner>
  </section>
</template>
<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, ref } from 'vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { commands, Uri } from 'src/services/codeApi';
import { groupIds } from 'src/services/editorGroupLayout';
import { createAnhRelationshipEditor } from './relationshipEditor';
const RelationGraphPage = defineAsyncComponent(() => import('../../../andrea-novel-helper/packages/webview/src/pages/RelationGraphPage.vue'));
const props = defineProps<{ file: OpenFile }>();
const host = createAnhRelationshipEditor(props.file), error = ref('');
const page = ref<{ save(): void }>();
const subscription = host.onMessage(value => {
  const message = value as { type?: string; error?: string; ok?: boolean };
  if (message.type === 'relationshipError' || message.type === 'relationshipResourceError' ||
      ((message.type === 'saveAck' || message.type === 'dataChangeAck') && message.ok === false)) error.value = message.error ?? '关系编辑失败';
  else if (message.type === 'relationshipData') error.value = '';
});
function reload() { host.postMessage({ type: 'requestRelationshipData' }); host.postMessage({ type: 'requestRoleList' }); }
async function source() {
  try {
    const store = useWorkspaceStore();
    await commands.executeCommand('vscode.openWith', Uri.file(props.file.path), 'default', {
      viewColumn: groupIds(store.state.editorGroups.root).indexOf(props.file.editorGroupId ?? store.state.editorGroups.activeGroupId) + 1,
    });
  } catch (reason) { error.value = String(reason); }
}
function save() { page.value?.save(); }
onBeforeUnmount(() => { subscription(); host.dispose(); });
</script>
<style scoped>
.anh-relationship-editor { height: 100%; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--dash-page-bg); color: var(--dash-page-fg); }
.anh-relationship-editor > header { display: flex; flex: none; align-items: center; border-bottom: 1px solid #8884; }
.anh-relationship-editor__body { flex: 1; min-height: 0; overflow: hidden; }
</style>
<style src="../../../andrea-novel-helper/packages/webview/src/css/writing-dashboard-theme.scss"></style>
