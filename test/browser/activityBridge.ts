/** Real OPFS, shared Monaco views and Code's original writing controller across ANH reloads. */
import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands } from '../../src/services/codeApi';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { readProjectText, writeProjectText } from '../../src/services/projectCompatibility';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { getMonacoDocument } from '../../src/services/monacoDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
import { registerAnhWritingActivity, pendingWritingEdits } from '../../src/anh/writingActivityRecorder';
import { createAnhWritingStatsHost } from '../../src/anh/writingStats';
import { registerLiteWritingStats } from '../../../andrea-novel-helper/src/lite/writingStats';
import { analyzeText, CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import { workspaceDocumentContentChanging } from '../../src/services/codeDocumentSignals';
import { mayRecordWritingActivity } from '../../src/anh/writingActivityOwnership';
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立 Code 原格式工程…'), error = ref('');
  const subscriptions: vscode.Disposable[] = [];
  let document: vscode.TextDocument, model: monaco.editor.ITextModel, uid: number, bodyId: string;
  let controller: ReturnType<typeof registerLiteWritingStats>, host: ReturnType<typeof createAnhWritingStatsHost>;
  let activity: vscode.Disposable[] = [], saving: vscode.Disposable;
  const observed: { before: string; after: string; allowed: boolean }[] = [];
  let initial = '', firstAdded = 0, firstSaved = false, unloaded = false, gapVerified = false, restored = false;
  let atUnload = '', atRestore = '', databaseAtUnload = '';
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const checkModel = () => { require(!model.isDisposed() && getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown') === model, '原正文模型丢失'); };
  const mount = () => {
    activity = [registerAnhWritingActivity(), registerAnhWritingActivity()]; saving = registerAnhDocumentSave();
    host = createAnhWritingStatsHost(); controller = registerLiteWritingStats({ subscriptions } as vscode.ExtensionContext);
  };
  const retire = async () => {
    await controller?.deactivate();
    for (const item of activity) item.dispose(); activity = []; saving?.dispose();
  };
  onMounted(safely(async () => {
    const name = `anh-activity-bridge-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 原设置\n "AndreaNovelHelper.database.backend":"json", "AndreaNovelHelper.timeStats.idleThresholdMs":60000, }');
    subscriptions.push(codeConfigurationRegistry.registerManifest('activity-fixture', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
    await codeConfiguration.setRoot(store.state.rootEntry);
    initial = '# 手机灵感\n\n回家继续写作。\n'; await writeProjectText(store.state.rootEntry!, '正文.md', initial);
    document = await workspace.openTextDocument(Uri.file(`${name}/正文.md`)); await codeWindow.showTextDocument(document, 1);
    uid = store.state.openFiles.find(file => file.path === document.fileName)!.uid;
    model = getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown');
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    subscriptions.push(commands.registerCommand('_anh.host.writingStats', () => host)); mount();
    subscriptions.push(workspaceDocumentContentChanging.event(event => { if (event.file.uid === uid) observed.push({ before: event.before, after: event.after, allowed: mayRecordWritingActivity(event.root, event.file.path) }); }));
    status.value = '就绪：两个分屏、重复挂载记录器；请实际输入一段中文灵感后核对统计';
  }));
  onBeforeUnmount(() => { void retire().finally(() => { for (const item of subscriptions.reverse()) item.dispose(); }); });
  return () => h(QLayout, { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;background:#191919;color:#ddd' }, () => [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 通用文档信号与原版写作控制器'),
    h('div', [h('button', { onClick: safely(async () => {
      require(document.isDirty, '请先实际输入'); require(await document.save(), '保存失败');
      firstAdded = analyzeText(document.getText()).total - analyzeText(initial).total;
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot; bodyId = snapshot.pathMappings['正文.md']!;
      require(firstAdded > 0 && snapshot.files[bodyId]!.writingStats?.charsAdded === firstAdded, `实际计数 ${snapshot.files[bodyId]?.writingStats?.charsAdded} / 预期 ${firstAdded}；原始输入 ${JSON.stringify(observed)}`); checkModel();
      firstSaved = true; status.value = `首次通过：实际新增 ${firstAdded} 字词；双分屏与两个记录器只记一次，原 Code UUID/统计已落盘`;
    }) }, '核对首次统计'), h('button', { onClick: safely(async () => {
      require(firstSaved && !unloaded, '请先核对统计');
      const ids = Object.keys(store.state.editorGroups.groups); store.closeEditorTab(ids[0]!, uid); checkModel();
      require(store.state.openFiles.some(file => file.uid === uid), '关闭一个分屏误关正文');
      await retire(); atUnload = document.getText();
      databaseAtUnload = JSON.stringify((await readTrackingDatabase(store.state.rootEntry!)).snapshot);
      require(pendingWritingEdits(uid).length === 0, '卸载前原控制器未排空统计');
      unloaded = true; status.value = '关闭一个分屏和卸载通过：原控制器完成最后会话；请继续实际输入，测试独立编辑不计数';
    }) }, '关闭一屏并卸载 ANH'), h('button', { onClick: safely(async () => {
      require(unloaded && document.isDirty && document.getText() !== atUnload, '请在卸载后实际输入');
      require(pendingWritingEdits(uid).length === 0, '卸载后通用 store 仍创建 ANH 活动');
      require(await document.save(), '独立正文保存失败');
      require(JSON.stringify((await readTrackingDatabase(store.state.rootEntry!)).snapshot) === databaseAtUnload, '独立保存修改了 ANH 数据库'); checkModel();
      require(await readProjectText(store.state.rootEntry!, '正文.md') === document.getText(), '独立保存未落盘');
      gapVerified = true; status.value = '独立编辑通过：正文保存、无 ANH 编辑队列、数据库原样；可以重新挂载';
    }) }, '核对独立编辑'), h('button', { onClick: () => {
      if (!gapVerified) { error.value = '请先核对独立编辑'; return; }
      atRestore = document.getText(); mount(); restored = true;
      status.value = '已重新挂载：以当前正文为基线，请再实际输入一段中文，然后最终核对';
    } }, '重新挂载 ANH'), h('button', { onClick: safely(async () => {
      require(restored && document.isDirty, '重新挂载后请实际输入'); require(await document.save(), '恢复保存失败');
      await controller.deactivate();
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot;
      const expected = firstAdded + analyzeText(document.getText()).total - analyzeText(atRestore).total;
      require(snapshot.pathMappings['正文.md'] === bodyId, '重新挂载改变 UUID');
      require(snapshot.files[bodyId]!.writingStats?.charsAdded === expected, '卸载期间内容被补记或恢复后计数重复');
      require(pendingWritingEdits(uid).length === 0, '最终会话未排空'); checkModel();
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 原设置'), 'JSONC 注释丢失');
      status.value = `全部通过：Code 原写作控制器 / 双分屏与重复挂载只计一次 / 关闭一屏保留模型 / 卸载独立编辑不计数 / 重新挂载跳过间隔 / 原 UUID / 最后会话排空 / 累计 ${expected} 字词`;
    }) }, '最终核对统计')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]), h(CodeStatusBar),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
