/** Runs Code's original preview assets against real OPFS documents and movable Webview tabs. */
import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Dialog, Notify, Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as vscode from 'vscode';
import type * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { commands, Uri, workspace, window as codeWindow } from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { createCodeExtensionContext } from '../../src/services/codeExtensionContext';
import { registerAnhPreview } from '../../src/anh/preview';
import { registerAnhScripts } from '../../src/anh/scripts';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { codeWebviewPanel } from '../../src/services/codeWebviews';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
const previewCommand = new URLSearchParams(location.search).get('reader') === 'patchouli' ? 'myPreview.openPatchouli' : 'myPreview.open';
createApp({
  setup() {
    const store = useWorkspaceStore(), status = ref('正在打开 Code 原预览…'), error = ref('');
    let context: vscode.ExtensionContext | undefined, handle: FileSystemDirectoryHandle | undefined;
    const originals = new Map([
      ['正文.md', '# 第一章\n安娜走进北城，账本写着 $&。\n\n' + '这是原版分页的长段落，安娜继续写作。'.repeat(60) + '\n\n- 清晨的灵感\n- 回家继续写作\n\n![原工程插图](插图.svg)\n\n[[下一章|继续冒险]] #手机灵感\n'],
      ['下一章.md', '# 第二章\n安娜与贝拉在北城相遇。\n'],
      ['novel-helper/cast.ojson5', '{roles:[{name:"安娜",uuid:"anna",type:"主角",color:"#c026d3",description:"故事的主人公"},{name:"北城",type:"词汇",color:"#0284c7"}]}\n'],
      ['插图.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="260" height="80"><rect width="260" height="80" fill="#dbeafe"/><text x="20" y="45" font-size="22">Code 原工程插图</text></svg>'],
    ]);
    const safely = (work: () => unknown) => () => { void Promise.resolve().then(() => { error.value = ''; return work(); }).catch(reason => { error.value = String(reason); }); };
    const file = () => store.state.openFiles.find(value => value.name === '正文.md')!;
    const view = () => { const value = store.state.openFiles.find(value => value.webviewId); return value?.webviewId ? codeWebviewPanel(value.webviewId) : undefined; };
    const open = async (name = '正文.md') => { const document = await workspace.openTextDocument(Uri.file(`${store.state.rootEntry!.path}/${name}`)); await codeWindow.showTextDocument(document, 1); };
    const verify = async () => {
      const changed = [];
      for (const [path, original] of originals) {
        const parts = path.split('/'); let folder = handle!;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
        if (await (await (await folder.getFileHandle(parts.at(-1)!)).getFile()).text() !== original) changed.push(path);
      }
      status.value = `磁盘变更：${changed.join('、') || '无'}；预览标签：${store.state.openFiles.filter(value => value.webviewId).length}；编辑组：${Object.keys(store.state.editorGroups.groups).length}`;
    };
    onMounted(safely(async () => {
      const name = `anh-preview-${Date.now()}`;
      handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of originals) {
        const parts = path.split('/'); let folder = handle;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
        const writer = await (await folder.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writer.write(text); await writer.close();
      }
      store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      await codeConfiguration.setRoot(store.state.rootEntry);
      context = await createCodeExtensionContext({ id: 'anh.preview-fixture', extensionUri: Uri.parse('anh-extension://preview-fixture/'), extensionPath: '/' } as vscode.Extension<unknown>, name);
      registerAnhPreview(context, registerAnhScripts(context));
      await open(); await commands.executeCommand(previewCommand); await verify();
    }));
    onBeforeUnmount(() => { for (const item of context?.subscriptions ?? []) item.dispose(); });
    return () => h('main', { style: 'height:100vh; display:flex; flex-direction:column; background:white' }, [
      h('div', { style: 'padding:8px;flex:none' }, [
        h('strong', 'Code 原写作预览 · 实际工作区验收'), h('div', status.value),
        ...[
          ['核对磁盘', verify], ['编辑第一章', () => open()], ['切换第二章', () => open('下一章.md')],
          ['追加正文', () => { const model = getMonacoDocument(file(), 'markdown'); model.pushEditOperations([], [{ range: { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 1 }, text: '手机记录的灵感。' }], () => null); }],
          ['撤销正文', () => getMonacoDocument(file(), 'markdown').undo()],
          ['隐藏预览', async () => { const panel = view(); if (panel) { const group = Object.values(store.state.editorGroups.groups).find(group => group.tabs.some(tab => store.state.openFiles.find(file => file.uid === tab.fileUid)?.webviewId === panel.id)); if (group) { const doc = await workspace.openTextDocument(Uri.file(`${store.state.rootEntry!.path}/正文.md`)); await codeWindow.showTextDocument(doc, { viewColumn: panel.viewColumn! }); } } }],
          ['显示预览', () => view()?.reveal()], ['移动预览到左侧', () => view()?.reveal(1)],
          ['关闭预览', () => view()?.dispose()],
          ['重新打开预览', async () => { await open(); await commands.executeCommand(previewCommand); }],
          ['关闭工作区', async () => { await store.switchWorkspace(''); store.setRootEntry(null); }],
        ].map(([label, work]) => h('button', { style: 'margin:4px', onClick: safely(work as () => unknown) }, label as string)),
        error.value ? h('p', { role: 'alert' }, error.value) : undefined,
      ]),
      h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
