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
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands, Selection } from '../../src/services/codeApi';
import { acquireCodeTabGroupLock } from '../../src/services/codeTabGroups';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { registerLiteSmartTabGroupLock } from '../../../andrea-novel-helper/src/lite/smartTabGroupLock';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立原格式工程…'), error = ref('');
  const subscriptions: vscode.Disposable[] = [], lockSubscriptions: vscode.Disposable[] = [];
  let manager: Awaited<ReturnType<typeof registerLiteSmartTabGroupLock>>;
  let preview: vscode.WebviewPanel, previewGroup: string, textGroup: string, document: vscode.TextDocument;
  let retained: monaco.editor.ITextModel, uid: number, identity: string;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const mount = async () => { manager = await registerLiteSmartTabGroupLock({ subscriptions: lockSubscriptions } as vscode.ExtensionContext); };
  const unmount = async () => { lockSubscriptions.splice(0).reverse().forEach(item => item.dispose()); await manager?.whenIdle(); };
  const verifyModel = () => require(!retained.isDisposed() && getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown') === retained, '正文模型丢失');
  onMounted(safely(async () => {
    const name = `anh-group-lock-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 原工程注释\n "AndreaNovelHelper.database.backend":"json", "AndreaNovelHelper.smartTabGroupLock.enabled":true, }');
    subscriptions.push(registerAnhFileOperations(), registerAnhDocumentSave(), codeConfigurationRegistry.registerManifest('fixture.anh', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }),
      commands.registerCommand('_anh.host.smartTabGroupLock', () => ({ acquire: acquireCodeTabGroupLock })));
    await codeConfiguration.setRoot(store.state.rootEntry);
    await writeProjectText(store.state.rootEntry!, '正文.md', '原文接续。');
    await mount();
    preview = codeWindow.createWebviewPanel('myPreview', 'Code 专用预览', -1, {}); subscriptions.push(preview);
    preview.webview.html = '<!doctype html><html lang="zh-CN"><body style="background:#1d2634;color:#ddd;font:20px sans-serif;padding:30px"><h2>Code 专用预览</h2><p>此分屏由原 Code 智能锁管理。</p><p>普通打开正文应进入其他组。</p></body></html>';
    previewGroup = store.state.editorGroups.activeGroupId;
    status.value = '就绪：原 Code 管理器已挂载，请打开正文；专用预览组应保留';
  }));
  onBeforeUnmount(() => { void unmount(); subscriptions.reverse().forEach(item => item.dispose()); });
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:calc(100vh - 28px);display:flex;flex-direction:column;padding:12px' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 智能标签组锁 / 工程接续'),
    h('div', [h('button', { onClick: safely(async () => {
      await manager?.whenIdle(); require(store.state.editorGroups.groups[previewGroup]?.locked, '原智能锁未生效');
      document = await workspace.openTextDocument(Uri.file(`${store.state.rootEntry!.path}/正文.md`));
      const editor = await codeWindow.showTextDocument(document);
      textGroup = store.state.editorGroups.activeGroupId; require(textGroup !== previewGroup, '普通打开覆盖锁定组');
      require(store.getGroupFiles(previewGroup).length === 1 && preview.visible, '预览分屏丢失');
      require(await document.save(), '初始保存失败');
      uid = store.state.openFiles.find(file => file.path === document.fileName)!.uid;
      retained = getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown');
      identity = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md']!;
      const end = document.positionAt(document.getText().length); editor.selection = new Selection(end, end);
      status.value = '自动路由通过；请在正文中输入「手机记录灵感」，再核对重载';
    }) }, '打开正文（自动选择组）'), h('button', { onClick: safely(async () => {
      require(document.isDirty && document.getText().includes('手机记录灵感'), '请先实际输入未保存灵感'); verifyModel();
      await unmount(); require(!store.state.editorGroups.groups[previewGroup]?.locked, '卸载未释放自动锁');
      require(store.state.editorGroups.activeGroupId === textGroup, '卸载抢夺焦点');
      await mount(); await manager?.whenIdle(); verifyModel();
      require(store.state.editorGroups.groups[previewGroup]?.locked && document.isDirty, '重载后锁或dirty丢失');
      status.value = '原控制器卸载/重挂通过；背景预览重新锁定，焦点和未保存正文保留';
    }) }, '核对并重载 ANH 锁'), h('button', { onClick: safely(async () => {
      await commands.executeCommand('workbench.action.focusGroup', 1);
      await commands.executeCommand('workbench.action.lockEditorGroup');
      await commands.executeCommand('workbench.action.focusGroup', 2);
      await unmount(); verifyModel();
      require(store.state.editorGroups.groups[previewGroup]?.locked, '自动锁错误释放用户手动锁');
      require(store.state.editorGroups.activeGroupId === textGroup, '释放锁抢夺焦点');
      require(await document.save(), '最终保存失败');
      require(await readProjectText(store.state.rootEntry!, '正文.md') === document.getText(), '磁盘正文不一致');
      require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md'] === identity, '原UUID改变');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 原工程注释'), 'JSONC注释丢失');
      status.value = '全部通过：原 Code 智能锁/独立预览分屏/自动路由/真实输入/卸载重挂/手动锁接管/焦点模型/原UUID和JSONC实际保存';
    }) }, '手动接管锁并卸载保存')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]), h(CodeStatusBar)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
