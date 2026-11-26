/** Actual Monaco lightbulb actions, OPFS identities and shared workspace execution. */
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
import { Uri, workspace, window as codeWindow, languages, commands, WorkspaceEdit, TextEdit, Range, Position, CodeActionKind } from '../../src/services/codeApi';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { readProjectText, resolveProjectEntry, writeProjectText } from '../../src/services/projectCompatibility';
import { getMonacoDocument } from '../../src/services/monacoDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立一次性 OPFS 工程…'), error = ref(''), events = ref<string[]>([]);
  const subscriptions: vscode.Disposable[] = [];
  let current = 'draft.md', uid = 0, identity = '', undoExpected = '', eolExpected = '';
  let undoVerified = false, redoVerified = false, completionVerified = false, inlineRequests = 0;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const uri = (path: string) => Uri.file(`${store.state.rootEntry!.path}/${path}`);
  const doc = () => workspace.openTextDocument(uri(current));
  onMounted(safely(async () => {
    const name = `anh-code-actions-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 工程注释\n "AndreaNovelHelper.database.backend":"json", }');
    await writeProjectText(store.state.rootEntry!, 'unused.bin', 'old');
    subscriptions.push(registerAnhFileOperations());
    const initial = new WorkspaceEdit(); initial.createFile(uri(current)); initial.set(uri(current), [TextEdit.insert(new Position(0, 0), '# 手机灵感\n\n回家继续写作。\n'), TextEdit.setEndOfLine(1)]);
    require(await workspace.applyEdit(initial), '正文创建失败'); const document = await doc(); require(Number(document.eol) === 1, '测试正文应从 LF 开始'); require(await document.save(), '正文保存失败');
    await codeWindow.showTextDocument(document, 1); uid = store.state.openFiles.find(file => file.path === document.fileName)!.uid;
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right'); identity = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings[current]!;
    subscriptions.push(workspace.onDidCreateFiles(() => { events.value.push('create'); }), workspace.onDidRenameFiles(() => { events.value.push('rename'); }), workspace.onDidDeleteFiles(() => { events.value.push('delete'); }));
    subscriptions.push(commands.registerCommand('fixture.afterEolAction', async before => {
      undoExpected = String(before); const document = await doc();
      require(Number(document.eol) === 2 && document.getText().startsWith('# 写作灵感'), '文本/CRLF 没有共同应用');
      eolExpected = document.getText();
      status.value = '灯泡 EOL 修复通过：文本与 CRLF 同时应用；请在正文按 Ctrl+Z，再核对撤销';
    }));
    subscriptions.push(monaco.languages.registerInlineCompletionsProvider('markdown', {
      provideInlineCompletions(_model, position) {
        inlineRequests++;
        return { items: [{ insertText: '补全继续', range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }] };
      },
      disposeInlineCompletions() {},
    }));
    subscriptions.push(commands.registerCommand('fixture.afterResourceAction', async () => {
      current = 'chapter.md'; const document = await doc(), file = store.state.openFiles.find(file => file.uid === uid)!;
      require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings[current] === identity, 'UUID 丢失');
      require(Object.values(store.state.editorGroups.groups).every(group => group.tabs.some(tab => tab.fileUid === uid)), '分屏标签丢失');
      require(document.getText().startsWith('## 新章节\n'), `章节前缀不匹配：${JSON.stringify(document.getText().slice(0, 20))}`);
      require(document.isDirty, '资源修复后的正文应保持 dirty');
      require(getMonacoDocument(file, 'markdown').getValue() === document.getText(), '文档和分屏模型不一致');
      require(await readProjectText(store.state.rootEntry!, 'memo.md') === '# 便签\n来自 CodeAction\n', '便签没有落盘');
      require(!await resolveProjectEntry(store.state.rootEntry!, 'unused.bin'), '旧文件没有删除');
      status.value = '真实灯泡资源修复通过：创建便签→重命名正文→连续编辑→删除旧文件；原 UUID、双分屏和未保存灵感保留；后续命令只在成功后执行';
    }));
    subscriptions.push(languages.registerCodeActionsProvider({ scheme: 'file', language: 'markdown' }, {
      provideCodeActions(document) {
        if (document.uri.toString() !== uri(current).toString()) return [];
        const eol = new WorkspaceEdit(); eol.set(document.uri, [TextEdit.replace(new Range(0, 2, 0, 6), '写作灵感'), TextEdit.setEndOfLine(2)]);
        const actions: vscode.CodeAction[] = [{ title: '校对标题并转换 CRLF', kind: CodeActionKind.QuickFix, edit: eol, command: { title: '核对换行', command: 'fixture.afterEolAction', arguments: [document.getText()] } }];
        if (current === 'draft.md') {
          const edit = new WorkspaceEdit(); edit.createFile(uri('memo.md'), { contents: new TextEncoder().encode('# 便签\n来自 CodeAction\n') });
          edit.renameFile(document.uri, uri('chapter.md')); edit.insert(uri('chapter.md'), new Position(0, 0), '## 新章节\n'); edit.deleteFile(uri('unused.bin'));
          actions.push({ title: '整理为新章节并建立便签', kind: CodeActionKind.Refactor, edit, command: { title: '核对资源', command: 'fixture.afterResourceAction' } });
        }
        return actions;
      },
    }, { providedCodeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.Refactor] }));
    status.value = '就绪：在正文按 Ctrl+. 打开真实灯泡菜单；先验证换行/撤销，再输入未保存灵感并整理为新章节';
  }));
  onBeforeUnmount(() => { for (const item of subscriptions.reverse()) item.dispose(); });
  return () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;background:#191919;color:#ddd' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 标准 CodeAction 资源修复'),
    h('div', [h('button', { onClick: safely(async () => { const document = await doc(); require(undoExpected && document.getText() === undoExpected && Number(document.eol) === 1, '文本和换行没有一次撤销'); undoVerified = true; status.value = '一次 Ctrl+Z 已恢复原文本和 LF；请在正文 Ctrl+Y 核对重做，再撤销并检查补全'; }) }, '核对一次撤销'),
      h('button', { onClick: safely(async () => { const document = await doc(); require(undoVerified && eolExpected && document.getText() === eolExpected && Number(document.eol) === 2, '文本和换行没有一次重做'); redoVerified = true; status.value = '一次 Ctrl+Y 已恢复修改文本和 CRLF；请再次 Ctrl+Z，再核对撤销并检查补全'; }) }, '核对一次重做'),
      h('button', { onClick: safely(async () => {
        const document = await doc(), before = document.getText();
        require(undoVerified && redoVerified && before === undoExpected && Number(document.eol) === 1, '请先完成撤销/重做/再次撤销');
        const editor = monaco.editor.getEditors().find(editor => editor.getModel() === getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, 'markdown'));
        require(editor, '实际编辑器不存在'); const model = editor!.getModel()!;
        editor!.focus(); editor!.setPosition({ lineNumber: model.getLineCount(), column: model.getLineMaxColumn(model.getLineCount()) });
        await editor!.getAction('editor.action.inlineSuggest.trigger')!.run();
        require(inlineRequests > 0 && document.getText() === before, '内联补全提供器未运行或意外修改正文');
        completionVerified = true; status.value = `撤销/重做后真实内联补全继续可用（请求 ${inlineRequests}）；请按 Escape 关闭预览，输入未保存灵感并执行资源修复`;
      }) }, '核对内联补全'),
      h('button', { onClick: safely(async () => {
        require(undoVerified && redoVerified && completionVerified, '撤销/重做/内联补全尚未全部核对');
        const document = await doc(); require(await document.save(), '新路径保存失败'); require(await readProjectText(store.state.rootEntry!, current) === document.getText(), '磁盘正文不匹配');
        require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 工程注释'), 'JSONC 注释丢失');
        require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings[current] === identity, '最终身份丢失');
        status.value = '全部通过：真实灯泡菜单 / 文本与 EOL 撤销重做 / 内联补全 / 有序文件事务 / 未保存双分屏 / 原 Code UUID / 新路径实际保存 / JSONC 保留';
      }) }, '保存并核对工程')]),
    h('p', { role: 'status' }, status.value), h('p', { style: 'font-size:12px' }, `标准事件：${events.value.join(' → ')}`),
    error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
