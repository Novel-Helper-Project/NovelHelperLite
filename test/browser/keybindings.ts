import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { parse } from 'jsonc-parser';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands, Selection } from '../../src/services/codeApi';
import { registerPortableExtension, deactivatePortableExtension, extensions } from '../../src/services/codeExtensions';
import { codeKeybindingSources } from '../../src/services/codeKeybindings';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { CODE_EDITOR_CONTRIBUTIONS, CODE_CONFIGURATION_CONTRIBUTIONS, CODE_SNIPPET_FILES } from '@anh/compat-core';
import { registerSmartEnter } from '../../../andrea-novel-helper/src/typeset/smartEnter';
import { registerContextKeys } from '../../../andrea-novel-helper/src/typeset/contextKeys';
import { registerEditorSettings } from '../../../andrea-novel-helper/src/typeset/editorSettings';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立 Code 原格式工程与快捷键…'), error = ref(''), subscriptions: vscode.Disposable[] = [];
  const id = 'fixture.original-keybindings', initial = '正文。  ';
  let registration: vscode.Disposable, document: vscode.TextDocument, editor: vscode.TextEditor, model: monaco.editor.ITextModel, uuid: string;
  let chordCount = 0;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => void | Promise<void>) => () => { error.value = ''; void Promise.resolve().then(task).catch(reason => { error.value = String(reason); }); };
  const end = () => { const position = document.positionAt(document.getText().length); editor.selection = new Selection(position, position); };
  const lineEnd = () => Number(document.eol) === 2 ? '\r\n' : '\n';
  const replace = async (text: string) => { await editor.edit(builder => builder.replace(new Selection(document.positionAt(0), document.positionAt(document.getText().length)), text)); end(); };
  onMounted(safely(async () => {
    const name = `anh-keybindings-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 原快捷键验收注释\n "AndreaNovelHelper.database.backend":"json", "fixtureUnknown":17, }');
    await writeProjectText(store.state.rootEntry!, '正文.md', initial); await codeConfiguration.setRoot(store.state.rootEntry);
    registration = registerPortableExtension({ id, packageJSON: { contributes: { ...CODE_EDITOR_CONTRIBUTIONS, ...CODE_CONFIGURATION_CONTRIBUTIONS,
      keybindings: [...CODE_EDITOR_CONTRIBUTIONS.keybindings!, { key: 'ctrl+k ctrl+i', command: 'fixture.chord', args: { marker: '[组合键]' }, when: 'editorTextFocus && !editorReadonly' }] } },
      extensionUri: Uri.parse(`anh-extension://${id}/`), readResource: path => Promise.resolve(CODE_SNIPPET_FILES[path]!),
      createContext: () => Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext), load: () => Promise.resolve({ activate(context) {
        registerSmartEnter(context); registerContextKeys(context); registerEditorSettings(context, () => {}, true);
        void commands.executeCommand('setContext', 'andrea.anh.enabled', true);
        context.subscriptions.push({ dispose: () => { void commands.executeCommand('setContext', 'andrea.anh.enabled', false); } },
          commands.registerCommand('fixture.chord', async (args: unknown) => {
            require(codeWindow.activeTextEditor === editor && !!args && typeof args === 'object' && 'marker' in args && args.marker === '[组合键]', '组合键未绑定来源分屏/原参数');
            chordCount++; await editor.edit(builder => builder.insert(editor.selection.active, (args as { marker: string }).marker));
          }));
      } }) });
    subscriptions.push(registration, registerAnhDocumentSave()); await extensions.getExtension(id)!.activate();
    document = await workspace.openTextDocument(Uri.file(`${name}/正文.md`));
    await codeWindow.showTextDocument(document); editor = await codeWindow.showTextDocument(document, -2); end();
    require(await document.save(), '身份保存失败'); const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    model = getMonacoDocument(file, 'markdown'); uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md']!;
    status.value = '就绪：请在右屏实际按 Enter，再点击核对原回车';
  }));
  onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 原 manifest 快捷键 / 原命令 / 分屏'),
    h('div', [h('button', { onClick: safely(() => {
      require(document.getText() === '正文。' + lineEnd().repeat(2) + '    ', `原 Enter 未执行正确切段：${JSON.stringify(document.getText())}`);
      require(document.offsetAt(editor.selection.active) === document.getText().length, '原回车光标未落在缩进末尾');
      status.value = '原回车通过；请右屏 Ctrl+Z 一次撤销，再 Ctrl+Alt+I 打开原快速设置，选择段间空行数并设为2';
    }) }, '核对原回车'), h('button', { onClick: safely(() => {
      require(document.getText() === initial, '原切段没有一次撤销恢复');
      require(workspace.getConfiguration('andrea.typeset').get('blankLinesBetweenParas') === 2, '原快捷设置未写回2');
      end(); status.value = '原快捷设置/一次撤销通过；请右屏实际按 Ctrl+K，再 Ctrl+I';
    }) }, '核对设置与撤销'), h('button', { onClick: safely(async () => {
      require(chordCount === 1 && document.getText() === initial + '[组合键]', '原生组合键/参数/来源分屏失败');
      await deactivatePortableExtension(id);
      require(codeKeybindingSources().some(source => source.id === id), '停用错误删除声明');
      await replace('独立正文  '); status.value = '组合键通过，命令已停用；请右屏按 Enter，确认仅原生换行后再核对';
    }) }, '核对组合键并停用'), h('button', { onClick: safely(async () => {
      require(document.getText() === '独立正文  ' + lineEnd(), '停用后仍有ANH段落改写');
      await extensions.getExtension(id)!.activate(); await replace(initial);
      status.value = '停用回退通过；已重新挂载原命令，请右屏按 Enter，使用新的两行空行设置';
    }) }, '核对停用并重挂'), h('button', { onClick: safely(async () => {
      require(document.getText() === '正文。' + lineEnd().repeat(3) + '    ', '重挂/新配置的原回车失败');
      require(document.offsetAt(editor.selection.active) === document.getText().length, '重挂原回车光标错误');
      require(!model.isDisposed(), '原分屏模型丢失'); require(await document.save(), '最终保存失败');
      require(await readProjectText(store.state.rootEntry!, '正文.md') === document.getText(), '实际磁盘不符');
      require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文.md'] === uuid, '原Code UUID丢失');
      const settings = await readProjectText(store.state.rootEntry!, '.vscode/settings.json');
      require(settings!.includes('// Code 原快捷键验收注释') && (parse(settings!) as { fixtureUnknown?: number }).fixtureUnknown === 17, '原JSONC/未知键丢失');
      registration.dispose(); require(!codeKeybindingSources().some(source => source.id === id), '注销未释放声明');
      status.value = '全部通过：原manifest/原Enter/真实快捷设置/一次撤销/原生组合键/来源标签/停用回退/重挂/原模型/Code UUID与JSONC保存';
    }) }, '核对并保存原工程')]), h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]), h(CodeQuickInput)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
