<template>
  <div class="q-pa-md">
    <div class="row items-center q-mb-md"><div class="text-subtitle1">文件身份与写作统计</div><q-space /><q-btn flat icon="refresh" label="刷新" :loading="loading" @click="refresh" /></div>
    <q-banner v-if="error" class="bg-red-1 text-negative q-mb-md">{{ error }}</q-banner>
    <q-banner v-if="pendingWal" rounded class="q-mb-md" style="background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.45);">
      检测到未合并的 SQLite WAL 日志，当前仅可读取。若桌面端 VS Code 已关闭此工作区，可手动确认合并以恢复写入。
      <template #action>
        <q-btn flat dense icon="merge" label="合并 WAL 日志" :loading="mergingWal" @click="handleMergeWal" />
      </template>
    </q-banner>
    <template v-if="database">
      <div class="text-caption q-mb-md">{{ database.format === 'sqlite' ? 'SQLite' : 'JSON 分片' }} · {{ Object.keys(database.snapshot.files).length }} 个文件身份</div>
      <div class="row q-gutter-lg q-mb-md">
        <div>累计写作 {{ minutes(totalMillis) }}</div>
        <div>累计输入 {{ charsAdded }} 字符</div>
        <div>今日写作 {{ minutes(todayMillis) }}</div>
      </div>
      <q-list separator>
        <q-item v-for="summary in summaries" :key="summary.uuid">
          <q-item-section><q-item-label>{{ summary.path }}</q-item-label><q-item-label caption>{{ summary.charsAdded }} 字符 · {{ minutes(summary.totalMillis) }} · {{ summary.sessionsCount }} 次写作</q-item-label></q-item-section>
        </q-item>
      </q-list>
      <div v-if="!summaries.length" class="text-grey q-my-lg">尚无写作统计。编辑并保存文档后更新。</div>
      <div class="text-caption text-grey q-mt-md">统计数据保存在 novel-helper/.anh-fsdb。</div>
      <q-btn class="q-mt-sm" outline icon="sync" label="将文件身份与批注纳入 Git 同步" :loading="loading" @click="enableSync" />
      <div v-if="syncMessage" class="text-caption q-mt-sm">{{ syncMessage }}</div>
    </template>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useProjectStore } from 'src/stores/project';
import { hasPendingSqliteWal, readTrackingDatabase } from 'src/services/trackingDatabase';
import { enableTrackingGitSync } from 'src/services/trackingGitPolicy';
import { commands } from 'src/services/codeApi';
import { writingDayKey } from '@anh/compat-core';
const project = useProjectStore();
const database = ref<Awaited<ReturnType<typeof readTrackingDatabase>> | null>(null);
const error = ref('');
const loading = ref(false);
const pendingWal = ref(false);
const mergingWal = ref(false);
const syncMessage = ref('');
async function handleMergeWal() {
  mergingWal.value = true;
  try {
    const merged = await commands.executeCommand<boolean>('andrea.database.mergeWal');
    if (merged) await refresh();
  } finally {
    mergingWal.value = false;
  }
}
async function enableSync() {
  const root = project.state.root;
  if (!root) return;
  loading.value = true;
  try { await enableTrackingGitSync(root); syncMessage.value = '已更新 .gitignore。请在 Git 面板查看变更并提交；嵌套忽略规则仍需检查。'; }
  catch (e) { error.value = e instanceof Error ? e.message : String(e); }
  finally { loading.value = false; }
}
const summaries = computed(() => Object.values(database.value?.snapshot.fileSummaries ?? {}).sort((a, b) => b.lastActiveTime - a.lastActiveTime));
const totalMillis = computed(() => database.value?.snapshot.projectSummary?.totalMillisAll ?? summaries.value.reduce((sum, item) => sum + item.totalMillis, 0));
const charsAdded = computed(() => summaries.value.reduce((sum, item) => sum + item.charsAdded, 0));
const todayMillis = computed(() => {
  const start = writingDayKey(), end = start + 86400000;
  return Object.values(database.value?.snapshot.files ?? {}).reduce((total, file) => total + (file.writingStats?.sessions ?? []).reduce((sum, session) => sum + Math.max(0, Math.min(end, session.end) - Math.max(start, session.start)), 0), 0);
});
const minutes = (ms: number) => `${Math.floor(ms / 3600000)} 小时 ${Math.floor(ms / 60000) % 60} 分钟`;
let sequence = 0;
async function refresh() {
  const id = ++sequence, root = project.state.root;
  database.value = null; error.value = ''; pendingWal.value = false;
  if (!root) return;
  loading.value = true;
  try {
    const [result, walPending] = await Promise.all([readTrackingDatabase(root), hasPendingSqliteWal(root)]);
    if (id === sequence) {
      database.value = result;
      pendingWal.value = result.format === 'sqlite' && walPending;
    }
  }
  catch (e) { if (id === sequence) error.value = e instanceof Error ? e.message : String(e); }
  finally { if (id === sequence) loading.value = false; }
}
watch(() => project.state.root, () => { void refresh(); }, { immediate: true });
</script>
