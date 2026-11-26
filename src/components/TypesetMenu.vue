<template>
  <q-btn-dropdown dense flat icon="format_line_spacing" label="排版">
    <q-list>
      <q-item
        v-for="action in actions"
        :key="action.id"
        clickable
        v-close-popup
        @click="run(action.id)"
        ><q-item-section>{{ action.label }}</q-item-section></q-item
      >
      <q-item clickable v-close-popup @click="settingsOpen = true"
        ><q-item-section>排版设置</q-item-section></q-item
      >
    </q-list>
  </q-btn-dropdown>
  <q-dialog v-model="settingsOpen"
    ><q-card style="width: 680px; max-width: 95vw"
      ><q-card-section class="row items-center"
        >排版设置<q-space /><q-btn flat round icon="close" v-close-popup /></q-card-section
      ><CodeSettings initial-query="andrea.typeset." style="max-height: 75vh" /></q-card
  ></q-dialog>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { Notify } from 'quasar';
import CodeSettings from './CodeSettings.vue';
import { runTypesetCommand } from 'src/services/codeTypeset';
const props = defineProps<{ uid: number }>();
const settingsOpen = ref(false);
const actions = [
  { id: 'normalize', label: '规范排版' },
  { id: 'addBlanks', label: '补齐段间空行并排版' },
  { id: 'enter', label: '智慧切段 / 跳出引号' },
] as const;
async function run(command: 'normalize' | 'addBlanks' | 'enter') {
  try {
    await runTypesetCommand(props.uid, command);
  } catch (error) {
    Notify.create({ type: 'negative', message: String(error) });
  }
}
</script>
