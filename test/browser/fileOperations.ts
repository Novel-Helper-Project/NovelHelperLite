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
import { Uri, workspace, window as codeWindow } from '../../src/services/codeApi';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { createTrackedMetadata } from '@anh/compat-core';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { writeProjectText } from '../../src/services/projectCompatibility';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { readProjectText } from '../../src/services/projectCompatibility';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('正在创建临时工程…'), error = ref('');
  let current = 'Chapters/正文.md', uid = 0;
  const uuid = 'ab123456-0000-4000-8000-123456789012';
  const uri = (path: string) => Uri.file(`${store.state.rootEntry!.path}/${path}`);
  const safely = (task: () => Promise<void>) => () => { void task().catch(reason => { error.value = String(reason); }); };
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const verify = async (label: string) => {
    const root = store.state.rootEntry!, snapshot = (await readTrackingDatabase(root)).snapshot;
    const file = store.state.openFiles.find(file => file.uid === uid)!;
    require(snapshot.pathMappings[current] === uuid, '原 UUID 不一致');
    require(snapshot.files[uuid]?.futureField === '保留', '未知字段丢失');
    require(await readProjectText(root, 'novel-helper/comments/original.json') === '{"original":true}', '批注被修改');
    require((await readProjectText(root, '.vscode/settings.json'))?.includes('// Code 注释'), 'JSONC 注释丢失');
    status.value = `${label}；正文 ${current}；UUID 保留；标签页 ${Object.values(store.state.editorGroups.groups).reduce((n, group) => n + group.tabs.length, 0)}；dirty ${file.content !== file.savedContent}；批注和设置保留`;
    error.value = '';
  };
  onMounted(safely(async () => {
    const name = `anh-fileops-${Date.now()}`, handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
    const root = store.state.rootEntry!;
    await writeProjectText(root, current, '# 第一章\n\n手机记录灵感，回家继续写作。\n');
    await writeProjectText(root, '.vscode/settings.json', '{ // Code 注释\n "AndreaNovelHelper.database.backend": "json"\n}');
    await writeProjectText(root, `novel-helper/.anh-fsdb/ab/${uuid}.json`, JSON.stringify({ ...createTrackedMetadata({ uuid, filePath: current, size: 1, mtime: Date.now(), hash: '' }), futureField: '保留' }));
    await writeProjectText(root, 'novel-helper/.anh-fsdb/index.json', JSON.stringify({ version: '1.0.0+idx1', entries: [{ u: uuid, p: current, d: 0 }] }));
    await writeProjectText(root, 'novel-helper/comments/original.json', '{"original":true}');
    registerAnhFileOperations();
    const doc = await workspace.openTextDocument(uri(current)); await codeWindow.showTextDocument(doc, 1);
    uid = store.state.openFiles[0]!.uid; store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    await verify('已加载原 Code 工程结构');
  }));
  return () => h('main', { style: 'padding:16px;background:#191919;color:#ddd;height:100vh;display:flex;flex-direction:column' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 12px' }, 'Code → ANH Lite 文件操作验收'),
    h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px' }, [
      h('button', { onClick: safely(async () => {
        const file = store.state.openFiles.find(file => file.uid === uid)!, model = getMonacoDocument(file, 'markdown');
        await workspace.fs.rename(uri('Chapters'), uri('VolumeOne')); current = 'VolumeOne/正文.md';
        require(getMonacoDocument(file, 'markdown') === model, '模型被替换');
        await verify('重命名成功，模型保留');
      }) }, '重命名目录'),
      h('button', { onClick: safely(async () => {
        const document = await workspace.openTextDocument(uri(current)); require(await document.save(), '保存失败');
        require(await readProjectText(store.state.rootEntry!, current) === document.getText(), '磁盘与编辑器不一致');
        await verify('已保存到新路径');
      }) }, '保存并检查'),
      h('button', { onClick: safely(async () => {
        await workspace.fs.copy(uri(current), uri('复制.md'));
        const data = (await readTrackingDatabase(store.state.rootEntry!)).snapshot, id = data.pathMappings['复制.md'];
        require(id && id !== uuid && !data.files[id]?.writingStats, '复制没有建立独立身份');
        require(await readProjectText(store.state.rootEntry!, current) === await readProjectText(store.state.rootEntry!, '复制.md'), '复制字节不同');
        await verify('复制成功，新 UUID 和独立历史');
      }) }, '复制并检查身份'),
      h('button', { onClick: safely(async () => {
        await workspace.fs.delete(uri('复制.md'));
        require(!await readProjectText(store.state.rootEntry!, '复制.md'), '复制文件仍存在');
        require(!(await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['复制.md'], '删除后身份残留');
        await verify('删除副本成功，原稿保留');
      }) }, '删除副本'),
      h('button', { onClick: safely(async () => {
        const file = store.state.openFiles.find(file => file.uid === uid)!;
        require(file.content !== file.savedContent, '请先在编辑器输入未保存内容');
        let denied = false;
        try { await workspace.fs.delete(uri(current)); } catch { denied = true; }
        require(denied, '未保存正文未受保护'); await verify('已拒绝删除未保存正文');
      }) }, '检查未保存保护'),
    ]),
    h('p', { role: 'status', style: 'margin:4px 0;white-space:pre-wrap' }, status.value),
    error.value ? h('pre', { role: 'alert', style: 'color:#ff7777' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0;margin-top:10px' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
