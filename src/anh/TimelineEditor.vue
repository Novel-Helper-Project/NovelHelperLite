<template>
  <section class="anh-timeline-editor">
    <header class="row items-center q-gutter-xs q-px-sm">
      <q-btn flat dense icon="account_tree" label="流程图" :color="!gantt ? 'primary' : undefined" @click="switchView(false)" />
      <q-btn flat dense icon="view_timeline" label="甘特图" :color="gantt ? 'primary' : undefined" @click="switchView(true)" />
      <q-space />
      <q-btn flat dense icon="code" label="源文件" @click="source" />
      <q-btn flat dense icon="save" label="保存" @click="save" />
    </header>
    <div class="anh-timeline-editor__body">
      <TimelineGanttPage v-if="gantt" :host="host" :instance-id="instance" />
      <TimelinePage v-else :host="host" :instance-id="instance" />
    </div>
    <q-banner v-if="error" dense class="bg-negative text-white" role="alert">
      {{ error }}
      <template #action><q-btn flat label="重新读取" @click="host.postMessage({ type: 'requestTimelineData' })" /></template>
    </q-banner>
  </section>
</template>
<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from 'vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { commands, Uri } from 'src/services/codeApi';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import { createAnhTimelineEditor } from './timelineEditor';
import { groupIds } from 'src/services/editorGroupLayout';
const TimelinePage = defineAsyncComponent(() => import('../../../andrea-novel-helper/packages/webview/src/pages/TimelinePage.vue'));
const TimelineGanttPage = defineAsyncComponent(() => import('../../../andrea-novel-helper/packages/webview/src/pages/TimelineGanttPage.vue'));
const props = defineProps<{ file: OpenFile }>();
const instance = `anh-timeline-${editorInstanceId(props.file)}`;
const gantt = computed(() => props.file.editorMode === 'andrea.timelineGanttJson5Editor');
const host = createAnhTimelineEditor(props.file), error = ref('');
const targetGroup = () => ({ viewColumn: groupIds(useWorkspaceStore().state.editorGroups.root)
  .indexOf(props.file.editorGroupId ?? useWorkspaceStore().state.editorGroups.activeGroupId) + 1 });
const subscription = host.onMessage(value => {
  const message = value as { type?: string; error?: string; ok?: boolean };
  if (message.type === 'timelineError' || message.type === 'timelineResourceError' ||
      ((message.type === 'saveAck' || message.type === 'dataChangeAck') && message.ok === false))
    error.value = message.error ?? '时间线编辑失败';
  else if (message.type === 'timelineData') error.value = '';
});
async function switchView(useGantt: boolean) {
  await commands.executeCommand('vscode.openWith', Uri.file(props.file.path),
    useGantt ? 'andrea.timelineGanttJson5Editor' : 'andrea.timelineJson5Editor', targetGroup());
}
async function source() { await commands.executeCommand('vscode.openWith', Uri.file(props.file.path), 'default', targetGroup()); }
async function save() {
  try {
    if (!await host.save()) throw new Error('保存文件失败');
    error.value = '';
  } catch (reason) { error.value = String(reason); }
}
onBeforeUnmount(() => { subscription(); host.dispose(); });
</script>
<style scoped>
.anh-timeline-editor { height: 100%; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--dash-page-bg); color: var(--dash-page-fg); }
.anh-timeline-editor > header { flex: none; border-bottom: 1px solid #8884; }
.anh-timeline-editor__body { flex: 1; min-height: 0; position: relative; overflow: hidden; }
</style>
<style src="../../../andrea-novel-helper/packages/webview/src/css/writing-dashboard-theme.scss"></style>
