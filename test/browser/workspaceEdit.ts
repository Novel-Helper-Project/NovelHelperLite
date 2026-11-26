/** Disposable OPFS workspace; uses actual standard APIs, editor tabs and ANH participant. */
import { createApp, h, markRaw, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, WorkspaceEdit, TextEdit, Range, Position, window as codeWindow } from '../../src/services/codeApi';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { saveWorkspaceFile } from '@anh/compat-core';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { writeProjectText } from '../../src/services/projectCompatibility';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { readProjectText } from '../../src/services/projectCompatibility';


(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('创建一次性 OPFS 工程…'), error = ref(''), log = ref<string[]>([]);
  let current = 'draft.md', uid = 0, identity = '';
  const uri = (path: string) => Uri.file(`${store.state.rootEntry!.path}/${path}`);
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const document = () => workspace.openTextDocument(uri(current));
  onMounted(safely(async () => {
    const name = `anh-workspace-edit-${Date.now()}`, handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
    await writeProjectText(store.state.rootEntry!, 'refs.md', 'draft.md'); registerAnhFileOperations();
    workspace.onWillCreateFiles(event => { log.value.push(`will-create:${event.files.length}`); });
    workspace.onDidCreateFiles(event => { log.value.push(`did-create:${event.files.length}`); });
    workspace.onWillRenameFiles(event => {
      log.value.push(`will-rename:${event.files.length}`);
      event.waitUntil(Promise.resolve().then(async () => {
        const ref = await workspace.openTextDocument(uri('refs.md')), edit = new WorkspaceEdit();
        edit.replace(ref.uri, new Range(ref.positionAt(0), ref.positionAt(ref.getText().length)), 'novel.md'); return edit;
      }));
    });
    workspace.onDidRenameFiles(() => { log.value.push('did-rename'); });
    status.value = '准备就绪，请按顺序操作；可在分屏中输入未保存内容';
  }));
  return () => h('main', { style: 'padding:16px;background:#191919;color:#ddd;height:100vh;display:flex;flex-direction:column' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 12px' }, 'Code → ANH Lite · WorkspaceEdit 实机验收'),
    h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px' }, [
      h('button', { onClick: safely(async () => {
        const edit = new WorkspaceEdit(); edit.createFile(uri(current)); edit.insert(uri(current), new Position(0, 0), 'AB'); edit.insert(uri(current), new Position(0, 0), '# 手机灵感\n\n');
        require(await workspace.applyEdit(edit), '创建后编辑失败');
        const doc = await document(); require(doc.getText().startsWith('AB# 手机灵感'), '同位置插入顺序不一致');
        await codeWindow.showTextDocument(doc, 1); uid = store.state.openFiles.find(file => file.path === doc.fileName)!.uid;
        store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
        identity = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings[current]!;
        require(identity, '未创建 Code 身份'); status.value = '创建→连续编辑成功；两个分屏共享模型；新 Code UUID 已建立';
      }) }, '1 创建并分屏'),
      h('button', { onClick: safely(async () => {
        const file = store.state.openFiles.find(file => file.uid === uid)!, model = getMonacoDocument(file, 'markdown'), text = model.getValue();
        const edit = new WorkspaceEdit(); edit.renameFile(uri(current), uri('novel.md')); edit.insert(uri('novel.md'), new Position(model.getLineCount() - 1, model.getLineContent(model.getLineCount()).length), '继续写作');
        require(await workspace.applyEdit(edit), '重命名连续编辑失败'); current = 'novel.md';
        require(getMonacoDocument(file, 'markdown') === model && model.getValue() === text + '继续写作', '共享模型或未保存内容丢失');
        require((await workspace.openTextDocument(uri('refs.md'))).getText() === 'novel.md', 'waitUntil 引用未更新');
        require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings[current] === identity, '重命名 UUID 丢失');
        status.value = '重命名→继续编辑成功；未保存内容、分屏、UUID 保留；waitUntil 已更新引用';
      }) }, '2 重命名并更新引用'),
      h('button', { onClick: safely(async () => {
        const doc = await document(), file = store.state.openFiles.find(file => file.uid === uid)!, model = getMonacoDocument(file, 'markdown'), before = doc.getText();
        const edit = new WorkspaceEdit(); edit.replace(doc.uri, new Range(0, 0, 0, 2), 'XY'); edit.set(doc.uri, [...edit.get(doc.uri), TextEdit.setEndOfLine(2)]);
        require(await workspace.applyEdit(edit), 'EOL 编辑失败'); require(Number(doc.eol) === 2 && doc.getText().startsWith('XY'), 'CRLF 与文本未共同应用');
        await model.undo(); require(doc.getText() === before, '一次撤销没有同时恢复文本和 EOL');
        status.value = '真实 Monaco：文本与 CRLF 共同应用，一次 Undo 完整恢复；两个分屏同步';
      }) }, '3 CRLF 和一次撤销'),
      h('button', { onClick: safely(async () => {
        const host = { workspace, WorkspaceEdit, Range, Position };
        await saveWorkspaceFile(host, uri('anna.ojson5'), '{name:"安娜",future:NaN}');
        await saveWorkspaceFile(host, uri('anna.ojson5'), '{name:"安娜",future:Infinity}');
        require(await readProjectText(store.state.rootEntry!, 'anna.ojson5') === '{name:"安娜",future:Infinity}', 'Code 共享保存结果不一致');
        status.value = '原 Code 关系图保存流程：新建/再次编辑关联文件成功，JSON5 扩展字段保留';
      }) }, '4 原 Code 保存流程'),
      h('button', { onClick: safely(async () => {
        const edit = new WorkspaceEdit(); edit.createFile(uri('retained.txt')); edit.renameFile(uri('missing.txt'), uri('bad.txt')); edit.createFile(uri('never.txt'));
        require(!await workspace.applyEdit(edit), '错误序列应失败');
        require(Number((await workspace.fs.stat(uri('retained.txt'))).type) === 1, '先前成功资源不应丢失');
        let missing = false; try { await workspace.fs.stat(uri('never.txt')); } catch { missing = true; } require(missing, '失败后的操作仍被执行');
        status.value = '资源失败即停止；先前成功资源保留；后续文件没有创建';
      }) }, '5 失败顺序保护'),
      h('button', { onClick: safely(async () => {
        const doc = await document(); require(await doc.save(), '正文保存失败');
        const ref = await workspace.openTextDocument(uri('refs.md')); require(await ref.save(), '引用保存失败');
        require(await readProjectText(store.state.rootEntry!, current) === doc.getText(), '正文磁盘不一致');
        require(await readProjectText(store.state.rootEntry!, 'refs.md') === 'novel.md', '引用磁盘不一致');
        require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings[current] === identity, '最终 UUID 不一致');
        status.value = '全部验收通过：OPFS 实际落盘；正文/引用一致；Code UUID、分屏模型和撤销历史保留';
      }) }, '6 保存并校验磁盘'),
    ]),
    h('p', { role: 'status', style: 'margin:4px 0;white-space:pre-wrap' }, status.value),
    h('p', { style: 'font-size:12px;margin:4px 0' }, `事件：${log.value.join(' → ')}`),
    error.value ? h('pre', { role: 'alert', style: 'color:#ff7777' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0;margin-top:10px' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
