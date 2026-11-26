<template>
  <template v-for="(part, index) in parts" :key="index"
    ><CodeContributionIcon v-if="part.icon" :icon="part.text" /><span v-else>{{
      part.text
    }}</span></template
  >
</template>
<script setup lang="ts">
import { computed } from 'vue';
import CodeContributionIcon from './CodeContributionIcon.vue';
const props = defineProps<{ text: string }>();
const parts = computed(() => {
  const result: { text: string; icon: boolean }[] = [];
  let offset = 0;
  for (const match of props.text.matchAll(/\$\([\w-]+(?:~spin)?\)/g)) {
    if (match.index > offset)
      result.push({ text: props.text.slice(offset, match.index), icon: false });
    result.push({ text: match[0], icon: true });
    offset = match.index + match[0].length;
  }
  if (offset < props.text.length) result.push({ text: props.text.slice(offset), icon: false });
  return result;
});
</script>
