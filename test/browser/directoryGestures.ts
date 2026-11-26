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
import { Uri, workspace, window as codeWindow, WorkspaceEdit, Range } from '../../src/services/codeApi';
import { performCodeWorkspaceFileGesture } from '../../src/services/codeWorkspaceEdits';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { readProjectText, resolveProjectEntry, writeProjectText } from '../../src/services/projectCompatibility';
import { getMonacoDocument } from '../../src/services/monacoDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立一次性 OPFS Code 工程…'), error = ref(''), events = ref<string[]>([]);
  const subscriptions: vscode.Disposable[] = [];
  let document: vscode.TextDocument, model: monaco.editor.ITextModel, uid = 0, bodyId = '', folderId = '', moved = false, created = false;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const uri = (path: string) => Uri.file(`${store.state.rootEntry!.path}/${path}`);
  const gesture = (operation: Omit<Parameters<typeof performCodeWorkspaceFileGesture>[0], 'root'>) => performCodeWorkspaceFileGesture({ root: store.state.rootEntry!, ...operation });
  const checkViews = () => {
    const file = store.state.openFiles.find(file => file.uid === uid)!;
    require(getMonacoDocument(file, 'markdown') === model && document.isDirty, '模型身份或未保存正文丢失');
    require(Object.values(store.state.editorGroups.groups).every(group => group.tabs.some(tab => tab.fileUid === uid)), '分屏标签丢失');
  };
  onMounted(safely(async () => {
    const name = `anh-directory-gestures-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 工程注释\n "AndreaNovelHelper.database.backend":"json", }');
    subscriptions.push(registerAnhFileOperations());
    const initial = new WorkspaceEdit(); initial.createFile(uri('稿件.md'), { contents: new TextEncoder().encode('# 手机灵感\n\n回家接续写作。\n') });
    require(await workspace.applyEdit(initial), '初始化正文失败'); document = await workspace.openTextDocument(uri('稿件.md'));
    await codeWindow.showTextDocument(document, 1); uid = store.state.openFiles.find(file => file.path === document.fileName)!.uid;
    model = getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown');
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    bodyId = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['稿件.md']!;
    subscriptions.push(workspace.onWillCreateFiles(event => {
      events.value.push('will:create');
      if (event.files[0]!.toString() !== uri('灵感.md').toString()) return;
      event.waitUntil((async () => {
        require(!await resolveProjectEntry(store.state.rootEntry!, '灵感.md'), 'will 事件晚于目录落盘');
        const edit = new WorkspaceEdit(); edit.insert(document.uri, document.positionAt(document.getText().length), '\n> 灵感目录：灵感.md\n'); return edit;
      })());
    }), workspace.onDidCreateFiles(() => { events.value.push('did:create'); }),
    workspace.onWillRenameFiles(event => {
      events.value.push('will:rename');
      if (event.files[0]!.oldUri.toString() !== uri('灵感.md').toString()) return;
      const edit = new WorkspaceEdit(), offset = document.getText().indexOf('灵感目录：灵感.md') + '灵感目录：'.length;
      edit.replace(document.uri, new Range(document.positionAt(offset), document.positionAt(offset + '灵感.md'.length)), '回家继续');
      event.waitUntil(Promise.resolve(edit));
    }), workspace.onDidRenameFiles(() => { events.value.push('did:rename'); }),
    workspace.onWillDeleteFiles(() => { events.value.push('will:delete'); }), workspace.onDidDeleteFiles(() => { events.value.push('did:delete'); }));
    status.value = '就绪：在正文实际输入未保存灵感，然后新建目录、整理并核对保存';
  }));
  onBeforeUnmount(() => { for (const item of subscriptions.reverse()) item.dispose(); });
  return () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;background:#191919;color:#ddd' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 新建目录事件与身份接续'),
    h('div', [h('button', { onClick: safely(async () => {
      require(document.isDirty, '请先在正文实际输入灵感'); require(!created, '目录已创建');
      const entry = await gesture({ kind: 'create', source: '灵感.md', directory: true });
      require(entry?.kind === 'directory', '创建结果不是目录');
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot; folderId = snapshot.pathMappings['灵感.md']!;
      require(folderId && snapshot.files[folderId]!.isDirectory && snapshot.files[folderId]!.hash === '' && snapshot.files[folderId]!.fileExtension === '', '原 Code 目录元数据不正确');
      require(document.getText().includes('> 灵感目录：灵感.md'), 'will 事件附加引用未应用'); checkViews();
      require(events.value.join(',') === 'will:create,did:create', '新建目录事件数量或顺序不正确');
      created = true; status.value = '新目录通过：一次 will/did、创建前附加引用、原 Code 目录 UUID、未保存双分屏保留';
    }) }, '新建灵感目录'), h('button', { onClick: safely(async () => {
      require(created && !moved, '请先新建目录');
      await gesture({ kind: 'rename', source: '稿件.md', target: '灵感.md/稿件.md' });
      await gesture({ kind: 'rename', source: '灵感.md', target: '回家继续' });
      checkViews(); require(document.uri.toString() === uri('回家继续/稿件.md').toString(), '正文 URI 没有随目录迁移');
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot;
      require(snapshot.pathMappings['回家继续'] === folderId && snapshot.pathMappings['回家继续/稿件.md'] === bodyId, '目录/正文 UUID 未保留');
      require(document.getText().includes('> 灵感目录：回家继续'), '目录重命名引用更新失败');
      moved = true; status.value = '整理通过：正文移入目录再重命名，原目录/正文 UUID、双分屏/未保存内容和引用接续';
    }) }, '整理并继续写作'), h('button', { onClick: safely(async () => {
      require(moved, '请先完成整理'); require(await document.save(), '正文新路径保存失败');
      require(await readProjectText(store.state.rootEntry!, '回家继续/稿件.md') === document.getText(), '实际磁盘正文不一致');
      await gesture({ kind: 'copy', source: '回家继续', target: '副本' });
      const snapshot = (await readTrackingDatabase(store.state.rootEntry!)).snapshot;
      require(snapshot.pathMappings['副本'] && snapshot.pathMappings['副本'] !== folderId, '目录副本没有独立 UUID');
      require(snapshot.pathMappings['副本/稿件.md'] && snapshot.pathMappings['副本/稿件.md'] !== bodyId, '正文副本没有独立 UUID');
      await gesture({ kind: 'delete', source: '副本', recursive: true });
      const count = events.value.length; await workspace.fs.createDirectory(uri('原始目录'));
      require(events.value.length === count, '原始 workspace.fs.createDirectory 冒充了编辑器事件');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 工程注释'), '原设置注释丢失');
      require(!await resolveProjectEntry(store.state.rootEntry!, '副本'), '副本删除失败');
      status.value = '全部通过：新建目录标准事件 / Code 目录和正文 UUID / dirty 双分屏 / 目录重命名引用 / 实际保存 / 独立复制和删除 / 原始 fs 无手势事件 / JSONC 保留';
    }) }, '保存并核对工程')]),
    h('p', { role: 'status' }, status.value), h('p', { style: 'font-size:12px' }, `标准事件：${events.value.join(' → ')}`),
    error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
