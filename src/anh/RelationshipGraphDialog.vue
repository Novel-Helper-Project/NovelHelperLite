<template>
  <q-dialog v-model="opened" maximized>
    <q-card class="column no-wrap anh-graph-dialog">
      <q-bar class="bg-dark text-white">
        <span>角色关系图谱</span><q-space />
        <q-btn dense flat icon="close" aria-label="关闭关系图谱" @click="opened = false" />
      </q-bar>
      <div class="col anh-graph-dialog__body"><RelationshipGraph v-if="opened" @source-opened="opened = false" /></div>
    </q-card>
  </q-dialog>
</template>
<script setup lang="ts">
import { defineAsyncComponent, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useWorkspaceStore } from 'src/stores/workspace';
const RelationshipGraph = defineAsyncComponent(() => import('./RelationshipGraph.vue'));
const opened = ref(false), store = useWorkspaceStore();
const open = () => { opened.value = true; };
const close = () => { opened.value = false; };
watch(() => [store.state.workspaceId, store.state.rootEntry], () => { opened.value = false; });
onMounted(() => {
  window.addEventListener('anh-open-relationship-graph', open);
  window.addEventListener('anh-close-relationship-graph', close);
});
onBeforeUnmount(() => {
  window.removeEventListener('anh-open-relationship-graph', open);
  window.removeEventListener('anh-close-relationship-graph', close);
});
</script>
<style scoped>
.anh-graph-dialog__body { min-height: 0; overflow: hidden; }
</style>
