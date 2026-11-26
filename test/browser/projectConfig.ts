/** Acceptance fixture: original Code formats, shared validators and real Monaco split decorations. */
import { createApp, h, markRaw, onBeforeUnmount, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { Dialog, Notify, Quasar, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import type * as vscode from 'vscode';
import type * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { workspace, window as codeWindow, languages, Uri, Range, WorkspaceEdit } from '../../src/services/codeApi';
import { registerProjectConfigFeatures } from '../../../andrea-novel-helper/src/projectConfig/registerProjectConfigFeatures';
import { codeModelForDocument } from '../../src/services/codeTextDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({
  setup() {
    const store = useWorkspaceStore(), status = ref('建立原格式工程…'), error = ref(''), messages = ref<string[]>([]);
    const subscriptions: vscode.Disposable[] = [];
    let handle: FileSystemDirectoryHandle, document: vscode.TextDocument, json5: vscode.TextDocument;
    const source = '# Code 原工程\r\n## 项目名称\r\n跨平台小说\r\n## 项目描述\r\n手机记录，回家接续写作。\r\n## 作者\r\n作者\r\n## 项目UUID\r\n错误 UUID\r\n## 标签\r\n奇幻, 冒险\r\n## 封面\r\n![封面](cover.svg)\r\n';
    const jsonSource = '// Code 原配置注释\r\n{ rolesFile: "cast.ojson5", includes: ["cast.ojson5"], future: { keep: 0xAA } }\r\n';
    const update = () => { messages.value = languages.getDiagnostics().flatMap(([uri, items]) => items.map(item => `${uri.path.split('/').pop()}: ${item.message}`)); };
    const safely = (work: () => unknown) => () => { void Promise.resolve().then(() => { error.value = ''; return work(); }).catch(reason => { error.value = String(reason); }); };
    const verify = async () => {
      const md = await (await (await handle.getFileHandle('anhproject.md')).getFile()).text();
      const json = await (await (await handle.getFileHandle('project-config.json5')).getFile()).text();
      status.value = `Markdown ${document.isDirty ? '未保存' : '已保存'}；磁盘 ${md === source ? '原文' : md === document.getText() ? '等于当前缓冲区' : '不同'}；JSON5 原文${json === jsonSource ? '保留' : '改变'}；CRLF ${md.includes('\r\n') ? '保留' : '丢失'}；诊断 ${languages.getDiagnostics().reduce((sum, [, items]) => sum + items.length, 0)} 项`;
      update();
    };
    onMounted(safely(async () => {
      const name = `anh-project-config-${Date.now()}`;
      handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of [
        ['anhproject.md', source], ['project-config.json5', jsonSource],
        ['cover.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="navy"/></svg>'],
      ]) {
        const writer = await (await handle.getFileHandle(path!, { create: true })).createWritable();
        await writer.write(text!); await writer.close();
      }
      store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      registerProjectConfigFeatures({ subscriptions } as vscode.ExtensionContext);
      subscriptions.push(languages.onDidChangeDiagnostics(update));
      document = await workspace.openTextDocument(Uri.file(`${name}/anhproject.md`));
      json5 = await workspace.openTextDocument(Uri.file(`${name}/project-config.json5`));
      await codeWindow.showTextDocument(document, 1); await codeWindow.showTextDocument(document, -2);
      await verify();
    }));
    onBeforeUnmount(() => { for (const item of [...subscriptions].reverse()) item.dispose(); });
    const actions: [string, () => unknown][] = [
      ['修复 UUID', async () => {
        const edit = new WorkspaceEdit(); edit.replace(document.uri, new Range(8, 0, 8, document.lineAt(8).text.length), '12345678-1234-4123-8123-123456789012');
        await workspace.applyEdit(edit as unknown as vscode.WorkspaceEdit); await verify();
      }],
      ['撤销', async () => { await codeModelForDocument(document)?.undo(); await verify(); }],
      ['保存核对', async () => { await document.save(); await verify(); }],
      ['JSON5 配置', () => codeWindow.showTextDocument(json5, 2)],
      ['工程标题', () => codeWindow.showTextDocument(document, 2)],
      ['核对工程', verify],
      ['卸载检查器', () => { for (const item of [...subscriptions].reverse()) item.dispose(); subscriptions.length = 0; update(); status.value = '检查器已卸载，诊断与标题装饰已清理'; }],
      ['关闭工程', () => { store.setRootEntry(null); update(); status.value = '工程已关闭'; }],
    ];
    return () => h(QLayout, { style: 'height:100vh;display:flex;flex-direction:column;background:white' }, () => [
      h('div', { style: 'padding:8px;flex:none;max-height:42vh;overflow:auto' }, [h('strong', 'Code 同源工程配置 · OPFS 工程'), h('div', { id: 'status' }, status.value),
        ...actions.map(([label, work]) => h('button', { style: 'margin:4px', onClick: safely(work) }, label)),
        h('div', { id: 'diagnostics' }, messages.value.map(message => h('div', message))), error.value ? h('p', { role: 'alert' }, error.value) : undefined]),
      h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
