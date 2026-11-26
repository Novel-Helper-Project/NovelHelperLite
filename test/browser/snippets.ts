import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, SnippetString, Selection, Position, WorkspaceEdit, commands, executeCodeCommand } from '../../src/services/codeApi';
import { registerDefCompletions } from '../../../andrea-novel-helper/src/language/defCompletion';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立 Code 工程…'), error = ref('');
  const subscriptions: vscode.Disposable[] = [];
  let document: vscode.TextDocument, retained: monaco.editor.ITextModel, uid: number, identity: string, second: string;
  let inserted = false, filled = false, renamed = false, undone = false;
  const initial = '灵感：\n';
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const uri = (name: string) => Uri.file(`${store.state.rootEntry!.path}/${name}`);
  const verifyModel = () => require(!retained.isDisposed() && getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown') === retained, '正文模型丢失');
  onMounted(safely(async () => {
    const name = `anh-snippets-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 工程注释\n "AndreaNovelHelper.database.backend":"json", }');
    subscriptions.push(registerAnhFileOperations(), registerAnhDocumentSave());
    await writeProjectText(store.state.rootEntry!, '正文.md', initial);
    document = await workspace.openTextDocument(uri('正文.md')); await codeWindow.showTextDocument(document, 1);
    require(await document.save(), '初始保存失败');
    uid = store.state.openFiles.find(file => file.path === document.fileName)!.uid;
    identity = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md']!;
    retained = getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown'); retained.setEOL(monaco.editor.EndOfLineSequence.LF);
    second = store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right')!;
    registerDefCompletions({ subscriptions } as vscode.ExtensionContext);
    subscriptions.push(commands.registerCommand('fixture.insertSnippet', async () => {
      const editor = codeWindow.activeTextEditor!;
      const end = document.positionAt(document.getText().length); editor.selection = new Selection(end, end);
      require(await commands.executeCommand<boolean>('editor.action.insertSnippet', { snippet: '${1:安娜}走进${2:书店}，$1想起${TM_FILENAME_BASE}。$0' }), '片段插入失败');
    }));
    status.value = '就绪：双分屏共享原正文；插入原生片段后可用一次 Ctrl+Z 撤销';
  }));
  onBeforeUnmount(() => { for (const subscription of subscriptions.reverse()) subscription.dispose(); });
  return () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;background:#191919;color:#ddd' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 原生片段 / &Def 定义补全'),
    h('div', [h('button', { onClick: safely(async () => {
      const tab = store.getGroupFiles(second).find(file => file.uid === uid)!;
      await executeCodeCommand(tab.editorInstanceId!, 'fixture.insertSnippet'); inserted = true;
      require(document.getText().includes('安娜走进书店，安娜想起正文。'), '占位符/镜像/真实文件名不匹配');
      status.value = '片段插入通过：右屏占位符已选中、左屏同步；请在右屏 Ctrl+Z 后核对撤销';
    }) }, '插入 Code 片段'), h('button', { onClick: () => {
      error.value = ''; try { require(inserted && document.getText().replaceAll('\r\n', '\n') === initial, '未一次撤销原片段'); verifyModel(); undone = true; status.value = '一次撤销通过；再次插入片段，在右屏输入莉莉，Tab 到地点输入剧场，再 Tab 结束'; } catch (reason) { error.value = String(reason); }
    } }, '核对一次撤销'), h('button', { onClick: safely(async () => {
      require(undone && document.getText().includes('莉莉走进剧场，莉莉想起正文。'), '镜像占位符或 Tab 跳转失败'); verifyModel(); filled = true;
      const edit = new WorkspaceEdit(); edit.renameFile(document.uri, uri('新章节.md')); require(await workspace.applyEdit(edit), '重命名失败');
      verifyModel(); require(document.isDirty, '未保存片段丢失');
      const editor = await codeWindow.showTextDocument(document, 2);
      require(await editor.insertSnippet(new SnippetString('\n${TM_FILENAME}|${RELATIVE_FILEPATH}|${WORKSPACE_NAME}\n'), document.positionAt(document.getText().length)), '重命名后变量插入失败');
      require(document.getText().includes(`新章节.md|新章节.md|${store.state.rootEntry!.name}`), '重命名后仍使用内部或旧路径变量'); renamed = true;
      editor.selection = new Selection(new Position(document.lineCount - 1, 0), new Position(document.lineCount - 1, 0));
      status.value = '镜像/Tab/重命名/原模型/dirty和资源变量通过；在右屏末尾输入 &D，选择原 &Def Title 补全并输入章节标题';
    }) }, '核对占位符并重命名'), h('button', { onClick: safely(async () => {
      require(filled && renamed && document.getText().includes('\n&Def Title = 章节标题'), '原 &Def 补全未正确替换前缀');
      require(await document.save(), '最终保存失败'); verifyModel();
      require(await readProjectText(store.state.rootEntry!, '新章节.md') === document.getText(), '磁盘正文不一致');
      require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['新章节.md'] === identity, '原UUID丢失');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 工程注释'), 'JSONC注释丢失');
      status.value = '全部通过：Code 原片段/一次撤销/镜像占位符/Tab 跳转/双分屏同步/未保存重命名/真实资源变量/原 &Def 补全/UUID 与原格式保存';
    }) }, '最终核对保存')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
