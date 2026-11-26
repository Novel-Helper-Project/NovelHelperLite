<template>
  <section class="writing-tracking">
    <header>
      <div class="text-subtitle1">写作统计</div>
      <nav aria-label="创作工具">
        <q-btn flat dense icon="checklist" label="任务" @click="open('tasks')" />
        <q-btn flat dense icon="edit_note" label="日计划" @click="open('plan')" />
        <q-btn flat dense icon="calendar_month" label="年计划" @click="open('yearPlan')" />
        <q-btn flat dense icon="dashboard" label="工作台" @click="open()" />
        <q-btn flat dense icon="query_stats" label="完整统计" @click="openStats" />
      </nav>
    </header>
    <q-banner v-if="error" class="text-negative" role="alert">{{ error }}</q-banner>
    <TrackingDatabasePanel />
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { commands } from 'src/services/codeApi';
import TrackingDatabasePanel from './TrackingDatabasePanel.vue';

const error = ref('');
async function openStats() {
  error.value = '';
  try { await commands.executeCommand('AndreaNovelHelper.openTimeStats'); }
  catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason); }
}
async function open(widget?: 'tasks' | 'plan' | 'yearPlan') {
  error.value = '';
  try {
    await commands.executeCommand(
      widget ? 'andrea.openWritingDashboardWidget' : 'andrea.openWritingDashboard',
      ...(widget ? [widget] : []),
    );
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}
</script>

<style scoped>
.writing-tracking { height: 100%; overflow: auto; background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--vscode-panel-border); flex-wrap: wrap; }
nav { display: flex; gap: 4px; flex-wrap: wrap; }
</style>
