<template>
  <CodeWebviewFrame :owner="panel" :title="panel?.title ?? file.name" :visible="visible" />
</template>
<script setup lang="ts">
import { computed } from 'vue';
import type { OpenFile } from 'src/stores/workspace';
import { codeWebviewPanel } from 'src/services/codeWebviews';
import CodeWebviewFrame from './CodeWebviewFrame.vue';
const props = withDefaults(defineProps<{ file: OpenFile; visible?: boolean }>(), { visible: true });
const panel = computed(() => codeWebviewPanel(props.file.webviewId!));
</script>
