<template>
  <q-btn
    flat
    dense
    round
    :disable="disabled"
    :title="button.tooltip || '操作'"
    :aria-label="button.tooltip || '操作'"
    :aria-pressed="button.toggle?.checked"
    @click.stop="$emit('trigger')"
  >
    <CodeContributionIcon :icon="icon" />
  </q-btn>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import type * as vscode from 'vscode';
import CodeContributionIcon from './CodeContributionIcon.vue';
const props = defineProps<{ button: vscode.QuickInputButton; disabled?: boolean }>();
defineEmits<{ trigger: [] }>();
const quasar = useQuasar();
const icon = computed(() => {
  const path = props.button.iconPath;
  if ('id' in path) return `$(${path.id})`;
  if ('scheme' in path) return path.toString();
  return (quasar.dark.isActive ? path.dark : path.light).toString();
});
</script>
