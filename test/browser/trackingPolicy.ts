/** The Explorer's real entry point, OPFS folders, standard file events and retained Monaco views. */
import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify } from 'quasar';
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
import { Uri, workspace, window as codeWindow, WorkspaceEdit } from '../../src/services/codeApi';
import { performCodeWorkspaceFileGesture } from '../../src/services/codeWorkspaceEdits';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { readProjectText, resolveProjectEntry, writeProjectText } from '../../src/services/projectCompatibility';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { getMonacoDocument } from '../../src/services/monacoDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立一次性 OPFS 工程…'), error = ref('');
  const subscriptions: vscode.Disposable[] = [];
  let document: vscode.TextDocument, model: monaco.editor.ITextModel, uid: number, bodyId: string;
  let saveRegistration: vscode.Disposable, saved = false, resources = false, unloaded = false, bareSaved = false;
  let bodyAtUnload = '';
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { void task().catch(reason => { error.value = String(reason); }); };
  const uri = (path: string) => Uri.file(`${store.state.rootEntry!.path}/${path}`);
  const checkViews = () => {
    const file = store.state.openFiles.find(file => file.uid === uid)!;
    require(getMonacoDocument(file, 'markdown') === model, '正文模型已被替换');
    require(Object.values(store.state.editorGroups.groups).every(group => group.tabs.some(tab => tab.fileUid === uid)), '原双分屏丢失');
  };
  onMounted(safely(async () => {
    const name = `anh-tracking-policy-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // 原 Code 设置\n "AndreaNovelHelper.database.backend":"json", "AndreaNovelHelper.wordCount.referenceVisibleExtensions":["tjson5"], }');
    await writeProjectText(store.state.rootEntry!, '.ftignore', '私密.md # 仅排除身份\n');
    await writeProjectText(store.state.rootEntry!, '.gitignore', 'Git草稿.md\n复制/缓存/\n');
    await writeProjectText(store.state.rootEntry!, '.wcignore', '灵感.MD\n');
    await writeProjectText(store.state.rootEntry!, '灵感.MD', '# 手机灵感\n\n回家继续写作。\n');
    subscriptions.push(registerAnhFileOperations()); saveRegistration = registerAnhDocumentSave(); subscriptions.push(saveRegistration);
    document = await workspace.openTextDocument(uri('灵感.MD')); await codeWindow.showTextDocument(document, 1);
    uid = store.state.openFiles.find(file => file.path === document.fileName)!.uid;
    model = getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown');
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    status.value = '就绪：请在正文实际输入中文灵感，然后保存身份';
  }));
  onBeforeUnmount(() => { for (const item of subscriptions.reverse()) item.dispose(); });
  return () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;background:#191919;color:#ddd' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 原资源规则与可卸载保存参与者'),
    h('div', [h('button', { onClick: safely(async () => {
      require(document.isDirty, '请先实际输入灵感'); require(await document.save(), '保存失败');
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot; bodyId = snapshot.pathMappings['灵感.MD']!;
      require(bodyId && snapshot.files[bodyId]!.fileExtension === '.md', '原 Code 扩展名/身份不正确'); checkViews();
      saved = true; status.value = '保存通过：WC 忽略不影响基础身份，原 Code .md 元数据与双分屏保留';
    }) }, '保存并核对身份'), h('button', { onClick: safely(async () => {
      require(saved, '请先保存正文');
      const edits = new WorkspaceEdit();
      for (const name of ['角色.json5', '私密.md', 'Git草稿.md', '参考.tjson5', '旧.markdown'])
        edits.createFile(uri(name), { contents: new TextEncoder().encode(name.endsWith('json5') ? '[{ name: "安娜", type: "主角" }]' : '手机记录') });
      require(await workspace.applyEdit(edits), '创建资源失败');
      await writeProjectText(store.state.rootEntry!, '源资源/角色/人物.ojson5', '[{ name: "安娜" }]');
      await writeProjectText(store.state.rootEntry!, '源资源/缓存/草稿.md', '缓存原文');
      await performCodeWorkspaceFileGesture({ root: store.state.rootEntry!, kind: 'copy', source: '源资源', target: '复制' });
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot;
      for (const name of ['角色.json5', '复制', '复制/角色', '复制/角色/人物.ojson5']) require(snapshot.pathMappings[name], `资源身份缺失：${name}`);
      for (const name of ['私密.md', 'Git草稿.md', '参考.tjson5', '旧.markdown', '复制/缓存', '复制/缓存/草稿.md']) require(!snapshot.pathMappings[name], `忽略资源错误追踪：${name}`);
      require(await resolveProjectEntry(store.state.rootEntry!, '复制/缓存/草稿.md'), '被忽略资源的实际内容丢失');
      resources = true; status.value = '资源通过：JSON5/OJSON5/目录发现、Git/FT/参考排除；原始内容均保留';
    }) }, '创建并复制角色资源'), h('button', { onClick: () => {
      if (!resources) { error.value = '请先核对资源'; return; }
      saveRegistration.dispose(); unloaded = true; bodyAtUnload = document.getText();
      status.value = 'ANH 保存参与者已卸载：请再实际输入一段灵感，然后仅保存正文';
    } }, '卸载 ANH 保存'), h('button', { onClick: safely(async () => {
      require(unloaded && document.isDirty && document.getText() !== bodyAtUnload, '请先卸载并再次实际输入');
      const before = JSON.stringify((await readTrackingDatabase(store.state.rootEntry!)).snapshot);
      require(await document.save(), '普通保存失败');
      require(JSON.stringify((await readTrackingDatabase(store.state.rootEntry!)).snapshot) === before, '未安装扩展仍写入数据库');
      require(await readProjectText(store.state.rootEntry!, '灵感.MD') === document.getText(), '正文实际保存失败'); checkViews();
      bareSaved = true; status.value = '独立保存通过：正文已落盘，Code 数据库保持原样、双分屏保留';
    }) }, '仅保存正文'), h('button', { onClick: safely(async () => {
      require(bareSaved, '请先验收独立保存');
      saveRegistration = registerAnhDocumentSave(); subscriptions.push(saveRegistration);
      require(await document.save(), '重新挂载保存失败');
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot;
      require(snapshot.pathMappings['灵感.MD'] === bodyId, '重新挂载改变原 UUID');
      const bytes = new TextEncoder().encode(document.getText());
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
      require(snapshot.files[bodyId]!.hash === hash, '重新挂载未更新实际内容摘要');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// 原 Code 设置'), 'JSONC 注释丢失'); checkViews();
      status.value = '全部通过：Code 资源与忽略规则 / 双分屏实际输入 / 无扩展独立保存 / 数据库不变 / 重新挂载原 UUID 接续 / 实际字节摘要 / JSONC 保留';
    }) }, '恢复 ANH 并接续身份')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
