import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '../../src/css/app.scss';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { createTrackedMetadata, buildEmptyWritingProjectSummary, writingDayKey } from '@anh/compat-core';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands } from '../../src/services/codeApi';
import { registerAnhTrackingMaintenance } from '../../src/anh/trackingMaintenance';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase, updateTrackingDatabase, TRACKING_DIR } from '../../src/services/trackingDatabase';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
const original = '# 原标题🌙\r\n桌面正文。', uuid = 'ab-code-original', oldPath = 'C:/Desktop/Novel/chapters/start.md';
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('准备原工程…'), error = ref(''), running = ref(false), passed = ref<string[]>([]);
  let subscriptions: vscode.Disposable[] = [], document: vscode.TextDocument, databaseDocument: vscode.TextDocument | undefined, backend: 'json' | 'sqlite' = 'json';
  const require: (value: unknown, message: string) => asserts value = (value, message) => { if (!value) throw new Error(message); };
  const safely = (task: () => void | Promise<void>) => () => {
    if (running.value) return;
    running.value = true; error.value = '';
    void Promise.resolve().then(task).catch(reason => { error.value = String(reason); }).finally(() => { running.value = false; });
  };
  const prepare = async (format: 'json' | 'sqlite') => {
    subscriptions.reverse().forEach(item => item.dispose()); subscriptions = []; backend = format; databaseDocument = undefined;
    const name = `anh-maintenance-${format}-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    await store.switchWorkspace(name, name); store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    const root = store.state.rootEntry!;
    await writeProjectText(root, '.vscode/settings.json', `{ // Code 原工程注释\n "AndreaNovelHelper.database.backend":"${format}", "futureUnknown":true, }`);
    await writeProjectText(root, 'Chapters/Start.md', original); await codeConfiguration.setRoot(root);
    const day = writingDayKey();
    await updateTrackingDatabase(root, snapshot => {
      snapshot.pathMappings[oldPath] = uuid;
      const writingStats = { totalMillis: 60000, charsAdded: 50, charsDeleted: 2, lastActiveTime: day + 61000, sessionsCount: 1, averageCPM: 50,
        buckets: [{ start: day + 60000, end: day + 120000, charsAdded: 50 }], sessions: [{ start: day, end: day + 60000 }], achievedMilestones: [10], futureStats: 'keep' };
      snapshot.files[uuid] = { ...createTrackedMetadata({ uuid, filePath: oldPath, size: 9, mtime: 1, hash: 'old' }), futureMetadata: { keep: true }, writingStats };
      snapshot.projectSummary = { ...buildEmptyWritingProjectSummary(), totalMillisAll: 999999 };
    });
    registerAnhTrackingMaintenance({ subscriptions } as vscode.ExtensionContext);
    document = await workspace.openTextDocument(Uri.file(`${name}/Chapters/Start.md`)); await codeWindow.showTextDocument(document); await codeWindow.showTextDocument(document, -2);
    status.value = `${format} 就绪：原桌面路径/小写索引/UUID/历史。请实际输入「手机灵感」，然后修复。`;
  };
  const check = async () => {
    const text = document.getText(), root = store.state.rootEntry!;
    require(document.isDirty && text.includes('手机灵感'), '请先实际输入手机灵感');
    const before = (await readTrackingDatabase(root)).snapshot;
    require(before.pathMappings['Chapters/Start.md'] === uuid, '路径或原UUID未修复');
    require(before.files[uuid]?.writingStats?.charsAdded === 50 && before.files[uuid]?.writingStats?.totalMillis === 60000, '写作历史丢失');
    require(before.projectSummary?.totalMillisAll === 60000 && before.projectSummary.today.chars === 50, '原汇总算法未修复');
    require(before.files[uuid].futureMetadata && Reflect.get(before.files[uuid].writingStats, 'futureStats') === 'keep', '未知字段丢失');
    const save = registerAnhDocumentSave();
    try { require(await document.save(), '正文保存失败'); } finally { save.dispose(); }
    const after = (await readTrackingDatabase(root)).snapshot;
    require(after.pathMappings['Chapters/Start.md'] === uuid && after.files[uuid]?.writingStats?.charsAdded === 50, '保存后UUID或历史改变');
    require(await readProjectText(root, 'Chapters/Start.md') === text && !document.isDirty, '真实落盘正文不匹配');
    require((await readProjectText(root, '.vscode/settings.json'))!.includes('// Code 原工程注释'), 'JSONC注释丢失');
    require(Object.keys(store.state.editorGroups.groups).length === 2, '双分屏丢失');
    if (!passed.value.includes(backend)) passed.value.push(backend);
    status.value = `通过 ${passed.value.join('、')}：真实命令/两种数据库/旧桌面路径/实际大小写/原UUID与历史/汇总/手机灵感实际保存/双分屏/JSONC。`;
  };
  const openDatabase = async () => {
    require(backend === 'json', '此步骤验证JSON文本缓冲区');
    databaseDocument = await workspace.openTextDocument(Uri.file(`${store.state.rootEntry!.path}/${TRACKING_DIR}/index.json`)); await codeWindow.showTextDocument(databaseDocument);
    status.value = '请实际编辑数据库源码，然后执行路径修复；应提示未保存并保持磁盘原样。';
  };
  const checkDirty = async () => {
    require(databaseDocument?.isDirty, '请先实际编辑数据库源码');
    const root = store.state.rootEntry!, before = await readProjectText(root, `${TRACKING_DIR}/index.json`), text = databaseDocument.getText();
    await commands.executeCommand('AndreaNovelHelper.fileTracking.repairPathKeys');
    require(await readProjectText(root, `${TRACKING_DIR}/index.json`) === before && databaseDocument.getText() === text && databaseDocument.isDirty, '未保存编辑或数据库被覆盖');
    status.value = '未保存数据库保护通过：原命令拒绝修复，磁盘与未保存编辑都保持。';
  };
  onMounted(safely(() => prepare('json'))); onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:18px;line-height:1.4;margin:0 0 8px' }, 'Code → ANH Lite · 数据库维护与写作接续'),
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
      h('button', { disabled: running.value, onClick: safely(async () => { await commands.executeCommand('AndreaNovelHelper.fileTracking.repairPathKeys'); status.value = '路径修复命令已返回；继续修复写作汇总。'; }) }, '修复路径索引'),
      h('button', { disabled: running.value, onClick: safely(async () => { await commands.executeCommand('AndreaNovelHelper.timeStats.repairSummary'); status.value = '汇总修复命令已返回；可以核对接续并保存。'; }) }, '修复写作汇总'),
      h('button', { disabled: running.value, onClick: safely(check) }, '核对接续并保存'),
      h('button', { disabled: running.value, onClick: safely(() => prepare('sqlite')) }, '准备 SQLite 工程'),
      h('button', { disabled: running.value, onClick: safely(openDatabase) }, '打开数据库源码'),
      h('button', { disabled: running.value, onClick: safely(checkDirty) }, '核对未保存保护'),
    ]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77;white-space:pre-wrap' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]), h(CodeStatusBar),
  ])]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
