<template>
  <i v-if="icon.startsWith('$(')" class="codicon" :class="classes" aria-hidden="true" />
  <q-icon v-else class="contribution-img-icon" :name="`img:${icon}`" />
</template>
<script setup lang="ts">
import { computed } from 'vue';
import '@vscode/codicons/dist/codicon.css';
const props = defineProps<{ icon: string }>();
const classes = computed(() => {
  const name = props.icon.slice(2, -1);
  return [
    `codicon-${name.replace('~spin', '')}`,
    ...(name.endsWith('~spin') ? ['codicon-modifier-spin'] : []),
  ];
});
</script>
<style scoped>
.codicon {
  font-family: codicon;
  font-style: normal;
  font-size: 16px;
  line-height: 1;
}
.contribution-img-icon {
  font-size: 16px;
}
</style>
