<template><CodeContributionIcon v-if="display" :icon="display" /></template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import type * as vscode from 'vscode';
import { Uri, workspace } from 'src/services/codeApi';
import CodeContributionIcon from './CodeContributionIcon.vue';
const props = defineProps<{ icon?: vscode.TreeItem['iconPath']; fallback?: string }>();
const quasar = useQuasar(),
  display = ref('');
let version = 0,
  blob: string | undefined;
const selected = computed(() => {
  const icon = props.icon;
  return icon && typeof icon === 'object' && 'light' in icon
    ? quasar.dark.isActive
      ? icon.dark
      : icon.light
    : icon;
});
const revoke = () => {
  if (blob) URL.revokeObjectURL(blob);
  blob = undefined;
};
watch(
  [selected, () => props.fallback],
  async ([icon, fallback]) => {
    const current = ++version;
    revoke();
    display.value = fallback ?? '$(file)';
    if (!icon) return;
    if (typeof icon === 'object' && 'id' in icon) {
      display.value = `$(${icon.id})`;
      return;
    }
    const uri = typeof icon === 'string' ? Uri.file(icon) : icon;
    if (['data', 'https', 'http', 'blob'].includes(uri.scheme)) {
      display.value = uri.toString();
      return;
    }
    if (uri.scheme !== 'file') return;
    try {
      const bytes = await workspace.fs.readFile(uri);
      if (current !== version) return;
      const type = /\.svg$/i.test(uri.path)
        ? 'image/svg+xml'
        : /\.png$/i.test(uri.path)
          ? 'image/png'
          : /\.webp$/i.test(uri.path)
            ? 'image/webp'
            : /\.gif$/i.test(uri.path)
              ? 'image/gif'
              : 'image/jpeg';
      blob = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
      display.value = blob;
    } catch {
      /* Keep the file or folder fallback when an icon cannot be read. */
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  version++;
  revoke();
});
</script>
