<template>
  <q-list dense>
    <template v-for="(action, index) in actions" :key="action.id">
      <q-separator v-if="index > 0 && group(action) !== group(actions[index - 1]!)" />
      <q-item v-if="action.children" clickable :disable="!action.enabled" :title="action.tooltip">
        <q-item-section v-if="action.icon" avatar
          ><CodeContributionIcon :icon="action.icon"
        /></q-item-section>
        <q-item-section>{{ action.title }}</q-item-section
        ><q-item-section side><q-icon name="chevron_right" /></q-item-section>
        <q-menu anchor="top end" self="top start"
          ><EditorTitleMenu :actions="action.children" @run="emit('run', $event)"
        /></q-menu>
      </q-item>
      <q-item
        v-else
        clickable
        v-close-popup="-1"
        :disable="!action.enabled"
        :title="action.tooltip"
        @click="emit('run', { id: action.id, alt: ($event as MouseEvent).altKey })"
      >
        <q-item-section v-if="action.icon" avatar
          ><CodeContributionIcon :icon="action.icon"
        /></q-item-section>
        <q-item-section>{{ action.title }}</q-item-section>
      </q-item>
    </template>
  </q-list>
</template>
<script setup lang="ts">
import type { EditorTitleAction } from 'src/services/codeMenus';
import CodeContributionIcon from './CodeContributionIcon.vue';
defineProps<{ actions: EditorTitleAction[] }>();
const emit = defineEmits<{ run: [event: { id: string; alt: boolean }] }>();
const group = (action: EditorTitleAction) => action.group.split('@')[0];
</script>
