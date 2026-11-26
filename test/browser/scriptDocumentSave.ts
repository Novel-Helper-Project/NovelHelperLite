import { createApp, h, markRaw, onBeforeUnmount, onMounted, ref } from 'vue';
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
import { Uri, workspace, window as codeWindow, Selection } from '../../src/services/codeApi';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { registerAnhScripts } from '../../src/anh/scripts';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { withWorkspaceMutation } from '../../src/services/workspaceMutation';
import { registerWorkspaceSaveParticipant } from '../../src/services/workspaceSaveParticipants';
import original from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/07-save-document-processor.js?raw';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立 Code 格式工程…'), error = ref('');
  const subscriptions: vscode.Disposable[] = [], scriptSubscriptions: vscode.Disposable[] = [];
  let controller: ReturnType<typeof registerAnhScripts>, document: vscode.TextDocument, model: monaco.editor.ITextModel, uuid: string;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const setup = async (backend: 'json' | 'sqlite') => {
    scriptSubscriptions.splice(0).reverse().forEach(item => item.dispose()); subscriptions.splice(0).reverse().forEach(item => item.dispose());
    for (const file of [...store.state.openFiles]) store.closeFile(file.path);
    const name = `anh-script-save-${backend}-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', `{ // Code 原工程注释\n "AndreaNovelHelper.database.backend":"${backend}", }`);
    await writeProjectText(store.state.rootEntry!, '正文.md', '原文接续。');
    await writeProjectText(store.state.rootEntry!, 'novel-helper/scripts/07-save-document-processor.js', original);
    await codeConfiguration.setRoot(store.state.rootEntry);
    subscriptions.push(registerAnhDocumentSave());
    controller = registerAnhScripts({ subscriptions: scriptSubscriptions } as vscode.ExtensionContext); await controller.whenReady();
    document = await workspace.openTextDocument(Uri.file(`${name}/正文.md`));
    await codeWindow.showTextDocument(document); const editor = await codeWindow.showTextDocument(document, -2);
    require(await document.save(), '初始身份保存失败');
    model = getMonacoDocument(store.state.openFiles.find(file => file.path === document.fileName)!, 'markdown');
    uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md']!;
    const end = document.positionAt(document.getText().length); editor.selection = new Selection(end, end);
    status.value = `${backend} 就绪：请在正文中实际输入「手机灵感」，然后运行原 Code 保存处理器`;
  };
  onMounted(safely(() => setup('json')));
  onBeforeUnmount(() => { scriptSubscriptions.reverse().forEach(item => item.dispose()); subscriptions.reverse().forEach(item => item.dispose()); });
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 原处理器 document.save / 两种数据库'),
    h('div', [h('button', { onClick: safely(() => setup('sqlite')) }, '切换 SQLite 工程'), h('button', { onClick: safely(async () => {
      require(document.isDirty && document.getText().includes('手机灵感'), '请先实际输入未保存灵感');
      const text = document.getText(), version = document.version;
      const result = JSON.parse(await controller.renderPlainTextWithProcessor(document, '', 'sample.save.document')) as { saved: boolean; before: boolean; dirty: boolean; text: string; version: number };
      require(result.saved && result.before && !result.dirty && result.text === text && result.version === version, '原处理器保存返回不一致');
      require(await readProjectText(store.state.rootEntry!, '正文.md') === text, '实际落盘正文不一致');
      require(!document.isDirty && !model.isDisposed(), '保存后模型或dirty不一致');
      require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md'] === uuid, 'Code UUID 丢失');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 原工程注释'), 'JSONC 注释丢失');
      require(Object.keys(store.state.editorGroups.groups).length === 2, '双分屏丢失');
      status.value = '原样07通过：实际 Worker 保存未保存正文，读取状态刷新、两分屏模型、磁盘、Code UUID 和 JSONC 均保持';
    }) }, '运行原 Code 保存处理器'), h('button', { onClick: safely(async () => {
      model.applyEdits([{ range: model.getFullModelRange(), text: document.getText() + '【排队后保留的灵感】' }]);
      const disk = await readProjectText(store.state.rootEntry!, '正文.md'); let release!: () => void;
      let entered!: () => void;
      const ready = new Promise<void>(resolve => { entered = resolve; });
      const hold = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; entered(); }));
      await ready;
      let observed!: () => void;
      const prepared = new Promise<void>(resolve => { observed = resolve; });
      const observation = registerWorkspaceSaveParticipant(() => { observed(); return undefined; });
      const running = controller.renderPlainTextWithProcessor(document, '', 'sample.save.document');
      const rejected = running.then(() => false, () => true);
      // Wait until the real save enters the mutation queue, then retire the owning extension.
      await prepared; observation.dispose();
      scriptSubscriptions.splice(0).reverse().forEach(item => item.dispose()); release(); await hold;
      require(await rejected, '卸载后保存错误返回成功');
      require(await readProjectText(store.state.rootEntry!, '正文.md') === disk, '卸载后的排队保存写盘');
      require(document.isDirty && document.getText().includes('【排队后保留的灵感】'), '取消保存丢失未保存灵感');
      status.value = '取消保护通过：真实 Worker/排队保存/扩展卸载后拒绝写盘，未保存灵感和原磁盘均保留';
    }) }, '核对排队保存卸载保护')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]));
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
