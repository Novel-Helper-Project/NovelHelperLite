<template>
  <CodeWebviewPanel v-if="file.webviewId" :file="file" />
  <EditorContainer v-else
    :file="file"
    @update:content="updateContent"
    @update:viewState="updateView"
    @update:imageState="updateImage"
  />
</template>
<script setup lang="ts">
import EditorContainer from './EditorContainer.vue';
import CodeWebviewPanel from './CodeWebviewPanel.vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import type { EditorViewState, ImageViewState, DocumentContentChange } from 'src/types/editorState';
const props = defineProps<{ file: OpenFile; groupId: string }>();
const store = useWorkspaceStore();
function updateContent(content: string, changes?: readonly DocumentContentChange[]) {
  store.updateFileContent(props.file.uid, content, changes);
}
function updateView(state: EditorViewState) {
  store.setTabViewState(props.groupId, props.file.uid, state);
}
function updateImage(state: ImageViewState) {
  const file = props.file;
  file.imageState = state;
}
</script>
