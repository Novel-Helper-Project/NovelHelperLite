<template>
  <q-page class="column no-wrap editor-page">
    <EditorWorkbench />
  </q-page>
</template>

<script setup lang="ts">
import EditorWorkbench from 'components/EditorWorkbench.vue';
</script>

<style scoped>
.editor-page {
  padding: 0;
  height: 100%;
}
</style>
