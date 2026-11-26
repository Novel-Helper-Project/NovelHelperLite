/** Browser acceptance fixture: real OPFS files, Monaco, and the original Code writing helpers. */
import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Dialog, Notify, Quasar, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as vscode from 'vscode';
import type * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { commands, Uri, workspace, window as codeWindow, Range, Selection, WorkspaceEdit } from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { registerMarkdownToolbar } from '../../../andrea-novel-helper/src/typeset/markdownToolbar';
import { AutoScrollProvider } from '../../../andrea-novel-helper/src/Provider/autoScrollProvider';
import { registerAutoPairConfiguration } from '../../../andrea-novel-helper/src/typeset/autoPairConfiguration';
import { codeModelForDocument } from '../../src/services/codeTextDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({
  setup() {
    const store = useWorkspaceStore(), status = ref('正在建立原格式工程…'), error = ref('');
    const subscriptions: vscode.Disposable[] = [];
    let handle: FileSystemDirectoryHandle, document: vscode.TextDocument, other: vscode.TextDocument;
    const safely = (work: () => unknown) => () => { void Promise.resolve().then(() => { error.value = ''; return work(); }).catch(reason => { error.value = String(reason); }); };
    const verify = async () => {
      const text = await (await (await handle.getFileHandle('正文.md')).getFile()).text();
      const settingsDir = await handle.getDirectoryHandle('.vscode');
      const settings = await (await (await settingsDir.getFileHandle('settings.json')).getFile()).text();
      status.value = `正文首行：${document.getText().split('\n')[0]}；磁盘首行：${text.split('\n')[0]}；dirty：${document.isDirty}；设置注释：${settings.includes('// Code 原设置注释') ? '保留' : '丢失'}；原配置键：${workspace.getConfiguration('AndreaNovelHelper.autoScroll').get('enabled', false)}；自定义配对：${JSON.stringify(workspace.getConfiguration('andrea.typeset').get('pairs'))}`;
    };
    onMounted(safely(async () => {
      const name = `anh-writing-${Date.now()}`;
      handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const sources = [
        ['正文.md', ['手机灵感', ...Array.from({ length: 100 }, (_, i) => `第${i + 1}行：回家在 Code 继续写作。`)].join('\n')],
        ['旁页.md', '旁页原内容'],
        ['.vscode/settings.json', '{\n  // Code 原设置注释\n  "AndreaNovelHelper.markdownToolbarEnabled": true,\n  "AndreaNovelHelper.autoScroll.enabled": false,\n  "AndreaNovelHelper.autoScroll.debounceDelay": 100,\n  "andrea.typeset.pairs": ["【】", "“”"],\n  "editor.wordWrap": "off"\n}\n'],
      ];
      for (const [path, text] of sources) {
        const parts = path!.split('/'); let directory = handle;
        for (const name of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(name, { create: true });
        const writer = await (await directory.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writer.write(text!); await writer.close();
      }
      store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      await codeConfiguration.setRoot(store.state.rootEntry);
      subscriptions.push(codeConfigurationRegistry.registerManifest('writing-fixture', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
      const context = { subscriptions } as vscode.ExtensionContext;
      registerMarkdownToolbar(context); new AutoScrollProvider().activate(context); registerAutoPairConfiguration(context);
      document = await workspace.openTextDocument(Uri.file(`${name}/正文.md`));
      other = await workspace.openTextDocument(Uri.file(`${name}/旁页.md`));
      await codeWindow.showTextDocument(document, 1); await codeWindow.showTextDocument(other, -2);
      await codeWindow.showTextDocument(document, 1); await verify();
    }));
    onBeforeUnmount(() => { for (const item of [...subscriptions].reverse()) item.dispose(); });
    const actions: [string, () => unknown][] = [
      ['选中灵感', () => { const editor = codeWindow.activeTextEditor; if (editor) { editor.selection = new Selection(0, 0, 0, 4); editor.revealRange(new Range(0, 0, 0, 4)); } }],
      ['切换配对', async () => { await workspace.getConfiguration('andrea.typeset').update('pairs', ['《》', '“”'], 2); await verify(); }],
      ['撤销', async () => { await codeModelForDocument(document)?.undo(); await verify(); }],
      ['Markdown 格式', () => commands.executeCommand('AndreaNovelHelper.showMarkdownFormatMenu')],
      ['自动滚动设置', () => commands.executeCommand('andrea.autoScroll.toggleMenu')],
      ['追加正文', async () => {
        const edit = new WorkspaceEdit(), position = document.positionAt(document.getText().length);
        edit.insert(document.uri, position, '\n手机补记一行灵感。'); await workspace.applyEdit(edit as unknown as vscode.WorkspaceEdit); await verify();
      }],
      ['保存核对', async () => { await document.save(); await verify(); }],
      ['核对工程', verify],
      ['卸载工具', () => { for (const item of [...subscriptions].reverse()) item.dispose(); subscriptions.length = 0; status.value = '工具已卸载，正文和分屏保留'; }],
    ];
    return () => h(QLayout, { style: 'height:100vh;display:flex;flex-direction:column;background:white' }, () => [
      h('div', { style: 'padding:8px;flex:none' }, [h('strong', 'Code 同源 Markdown 与自动滚动 · OPFS 工程'), h('div', { id: 'status' }, status.value),
        ...actions.map(([label, work]) => h('button', { style: 'margin:4px', onClick: safely(work) }, label)),
        error.value ? h('p', { role: 'alert' }, error.value) : undefined]),
      h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]), h(CodeStatusBar), h(CodeQuickInput),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
