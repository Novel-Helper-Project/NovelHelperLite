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
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, executeCodeCommand, Selection, languages } from '../../src/services/codeApi';
import { registerPortableExtension, deactivatePortableExtension, extensions } from '../../src/services/codeExtensions';
import { bindCodeWorkspaceSnippets } from '../../src/services/codeWorkspaceSnippets';
import { registerCodeSnippetCompletions } from '../../src/services/codeSnippetCompletions';
import { codeSnippetRegistry } from '../../src/services/codeSnippetRegistry';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { CODE_EDITOR_CONTRIBUTIONS, CODE_SNIPPET_FILES } from '@anh/compat-core';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立原格式工程与声明片段库…'), error = ref('');
  const subscriptions: vscode.Disposable[] = [];
  const id = 'fixture.original-snippets';
  let extensionRegistration: vscode.Disposable;
  let document: vscode.TextDocument, model: monaco.editor.ITextModel, editor: vscode.TextEditor, instance: number, uuid: string;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const snippetText = (updated = false) => `{ // Code 原格式手机片段\n"手机灵感":{"scope":"markdown,plaintext", "prefix":["mylg","灵感"], "body":["${updated ? '更新：' : ''}\${1:安娜}走进\${2:书店}，$1记下\${TM_FILENAME_BASE}。$0"],"description":"手机记录灵感，回家 Code 接续",},}`;
  const end = () => { const position = document.positionAt(document.getText().length); editor.selection = new Selection(position, position); };
  onMounted(safely(async () => {
    const name = `anh-named-snippets-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 原工程注释\n "AndreaNovelHelper.database.backend":"json", }');
    await writeProjectText(store.state.rootEntry!, '.vscode/writing.code-snippets', snippetText());
    await writeProjectText(store.state.rootEntry!, '正文.md', '');
    await codeConfiguration.setRoot(store.state.rootEntry);
    extensionRegistration = registerPortableExtension({ id, packageJSON: { displayName: 'Code 原 ANH 片段', contributes: CODE_EDITOR_CONTRIBUTIONS },
      extensionUri: Uri.parse(`anh-extension://${id}/`), readResource: path => Promise.resolve(CODE_SNIPPET_FILES[path]!),
      createContext: () => Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext), load: () => Promise.resolve({ activate: () => ({}) }) });
    subscriptions.push(extensionRegistration, registerAnhDocumentSave(), bindCodeWorkspaceSnippets(), registerCodeSnippetCompletions(languages));
    require(!extensions.getExtension(id)!.isActive && (await codeSnippetRegistry.list('markdown')).some(item => item.name === 'Def Title'), '声明片段错误依赖扩展激活');
    document = await workspace.openTextDocument(Uri.file(`${name}/正文.md`));
    await codeWindow.showTextDocument(document); editor = await codeWindow.showTextDocument(document, -2);
    require(await document.save(), '初始身份保存失败');
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    model = getMonacoDocument(file, 'markdown');
    instance = store.getGroupFiles(store.state.editorGroups.activeGroupId).find(tab => tab.uid === file.uid)!.editorInstanceId!;
    uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md']!;
    status.value = '就绪：原扩展未激活，声明片段已可用；先按名称插入 Code 原主标题';
  }));
  onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 原声明片段 / 工程片段 / 标准命令'),
    h('div', [h('button', { onClick: safely(async () => {
      end(); require(await executeCodeCommand(instance, 'editor.action.insertSnippet', { name: 'Def Title', langId: 'markdown' }), '原名称片段未插入');
      require(document.getText() === '&Def Title = 主标题', '未使用原文件中的默认占位符');
      status.value = '原文件片段通过；请把当前占位符实际输入为「第一章」，按 Tab，再打开工程片段选择器';
    }) }, '按名称插入 Code 原片段'), h('button', { onClick: safely(async () => {
      require(document.getText().includes('&Def Title = 第一章'), '请先填写原片段占位符');
      end(); await editor.edit(builder => builder.insert(document.positionAt(document.getText().length), '\n')); end();
      require(await executeCodeCommand(instance, 'editor.action.insertSnippet'), '未选择工程片段');
      status.value = '工程片段已插入；请实际输入「莉莉」，Tab 输入「走廊」，再 Tab 结束';
    }) }, '打开工程片段选择器'), h('button', { onClick: safely(async () => {
      require(document.getText().includes('莉莉走进走廊，莉莉记下正文。'), '工程片段镜像/Tab/文件变量失败');
      await workspace.fs.writeFile(Uri.file(`${store.state.rootEntry!.path}/.vscode/writing.code-snippets`), new TextEncoder().encode(snippetText(true)));
      const deadline = Date.now() + 6000;
      while (!(await codeSnippetRegistry.list('markdown')).some(item => item.name === '手机灵感' && item.body.startsWith('更新：'))) {
        if (Date.now() > deadline) throw new Error('工作区片段监听未刷新');
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      end(); await editor.edit(builder => builder.insert(document.positionAt(document.getText().length), '\n')); end();
      status.value = '原文件更新监听通过；请在右屏输入「mylg」，从补全选择该片段，输入「小雨」、Tab、「车站」、Tab';
    }) }, '核对并更新工程片段'), h('button', { onClick: safely(async () => {
      require(document.getText().includes('更新：小雨走进车站，小雨记下正文。'), '补全未使用更新后的片段');
      require(!model.isDisposed() && store.getGroupFiles(store.state.editorGroups.activeGroupId).some(tab => tab.editorInstanceId === instance), '原模型/标签丢失');
      await extensions.getExtension(id)!.activate(); await deactivatePortableExtension(id);
      require((await codeSnippetRegistry.list('markdown')).some(item => item.name === 'Def Title'), '停用扩展错误移除声明片段');
      extensionRegistration.dispose(); require(!(await codeSnippetRegistry.list('markdown')).some(item => item.name === 'Def Title'), '注销后原片段仍在');
      require(await document.save(), '最终正文保存失败');
      require(await readProjectText(store.state.rootEntry!, '正文.md') === document.getText(), '实际磁盘不一致');
      require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md'] === uuid, 'Code UUID 丢失');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 原工程注释'), '设置注释丢失');
      require((await readProjectText(store.state.rootEntry!, '.vscode/writing.code-snippets'))!.includes('// Code 原格式手机片段'), '片段JSONC被重写');
      status.value = '全部通过：原声明文件/按名命令/工程选择器/真实补全/更新监听/镜像Tab/分屏模型/声明生命周期/Code UUID与JSONC保存';
    }) }, '核对并保存原工程')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]), h(CodeQuickInput)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
