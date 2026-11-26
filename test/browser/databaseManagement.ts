import { createApp, h, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QBtn, QCard, QCardActions, QCardSection, QCheckbox, QDialog, QIcon, QInput, QItem, QItemLabel, QItemSection, QLinearProgress, QList } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as vscode from 'vscode';
import { createTrackedMetadata, buildEmptyWritingProjectSummary, buildWritingFileSummary, compareDatabaseTransfers, snapshotDatabaseTransfer, databaseDifferenceIssues } from '@anh/compat-core';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CodeOutputPanel from '../../src/components/CodeOutputPanel.vue';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { commands } from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { registerAnhDatabaseManagement } from '../../src/anh/databaseManagement';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { updateTrackingDatabase, readTrackingDatabase, inspectTrackingDatabase } from '../../src/services/trackingDatabase';
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('准备原格式工程…'), error = ref(''), busy = ref(false);
  const subscriptions: vscode.Disposable[] = [], uuid = 'ab-browser-migration';
  const safe = (fn: () => Promise<void>) => async () => { if (busy.value) return; busy.value = true; error.value = ''; try { await fn(); } catch (reason) { error.value = String(reason); } finally { busy.value = false; } };
  const prepare = async () => {
    const name = `anh-database-migration-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    await store.switchWorkspace(name, name); store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    const root = store.state.rootEntry!;
    await writeProjectText(root, '.vscode/settings.json', '{ // Code 原设置\n "AndreaNovelHelper.database.backend":"json", "futureSetting":true, }');
    await writeProjectText(root, 'chapters/start.md', '# 中文🌙\r\n手机上的灵感'); await codeConfiguration.setRoot(root);
    const stats = { totalMillis: 60000, charsAdded: 80, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 80, achievedMilestones: [500], buckets: [{ start: 1000, end: 61000, charsAdded: 80 }], sessions: [{ start: 1000, end: 61000 }] };
    await updateTrackingDatabase(root, snapshot => {
      snapshot.files[uuid] = { ...createTrackedMetadata({ uuid, filePath: 'chapters/start.md', size: 30, mtime: 1, hash: 'original' }), writingStats: stats, futureMetadata: { keep: true } };
      snapshot.pathMappings['chapters/start.md'] = uuid;
      snapshot.fileSummaries[uuid] = { ...buildWritingFileSummary(uuid, 'chapters/start.md', stats) };
      snapshot.projectSummary = { ...buildEmptyWritingProjectSummary(), totalMillisAll: 60000 };
      snapshot.index = { futureIndex: { keep: true } };
    });
    registerAnhDatabaseManagement({ subscriptions } as vscode.ExtensionContext);
    status.value = 'JSON 工程就绪：原 UUID、写作历史、两级汇总、索引扩展及 JSONC。';
  };
  const verify = async () => {
    const root = store.state.rootEntry!, selected = await readTrackingDatabase(root);
    const json = await inspectTrackingDatabase(root, 'json'), sqlite = await inspectTrackingDatabase(root, 'sqlite');
    const issues = databaseDifferenceIssues(compareDatabaseTransfers(snapshotDatabaseTransfer(json.snapshot), snapshotDatabaseTransfer(sqlite.snapshot)));
    if (!json.exists || !sqlite.exists || issues.length) throw new Error(`两端不一致：${issues.join('、')}`);
    if (selected.snapshot.pathMappings['chapters/start.md'] !== uuid || selected.snapshot.files[uuid]?.writingStats?.charsAdded !== 80 || selected.snapshot.projectSummary?.totalMillisAll !== 60000 || selected.snapshot.fileSummaries[uuid]?.charsDeleted !== 2) throw new Error('身份/历史/汇总丢失');
    if (!(await readProjectText(root, '.vscode/settings.json'))?.includes('// Code 原设置')) throw new Error('JSONC 注释丢失');
    if (await readProjectText(root, 'chapters/start.md') !== '# 中文🌙\r\n手机上的灵感') throw new Error('原正文被改写');
    status.value = `验证通过：当前 ${selected.format.toUpperCase()}；JSON ↔ SQLite 完整数据一致，UUID/历史/汇总/扩展字段/JSONC/正文均保留。`;
  };
  onMounted(safe(prepare)); onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  return () => h('main', { style: 'padding:24px;min-height:100vh;background:#222;color:#eee' }, [
    h('h1', { style: 'font-size:22px' }, 'Code → ANH Lite · 数据库迁移'),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert' }, error.value) : null,
    h('div', { style: 'display:flex;gap:12px;flex-wrap:wrap' }, [
      h('button', { disabled: busy.value, onClick: safe(async () => { await commands.executeCommand('AndreaNovelHelper.database.switchBackend'); status.value = `切换命令已返回：${(await readTrackingDatabase(store.state.rootEntry!)).format}`; }) }, '切换数据库后端'),
      h('button', { disabled: busy.value, onClick: safe(verify) }, '核对完整接续'),
      h('button', { disabled: busy.value, onClick: safe(async () => { await commands.executeCommand('AndreaNovelHelper.database.compare'); }) }, '比较两种数据库'),
      h('button', { disabled: busy.value, onClick: safe(async () => { await commands.executeCommand('AndreaNovelHelper.database.healthCheck'); }) }, '检查逻辑一致性'),
      h('button', { disabled: busy.value, onClick: safe(async () => { await commands.executeCommand('AndreaNovelHelper.database.optimize'); status.value = `优化命令已返回：${(await readTrackingDatabase(store.state.rootEntry!)).format}`; }) }, '优化 SQLite 数据库'),
    ]), h(CodeQuickInput), h(CodeOutputPanel),
  ]);
} }).use(createPinia()).use(Quasar, {
  plugins: { Dialog, Notify },
  components: { QBtn, QCard, QCardActions, QCardSection, QCheckbox, QDialog, QIcon, QInput, QItem, QItemLabel, QItemSection, QLinearProgress, QList },
}).mount('#q-app');
