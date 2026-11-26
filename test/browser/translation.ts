import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '../../src/css/app.scss';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands, Selection, ConfigurationTarget } from '../../src/services/codeApi';
import { registerAnhClientLLM } from '../../src/anh/clientLLM';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
const prefix = '# 第一章\r\n\r\n', original = '手机灵感🌙\r\n回家继续写作。', tail = '\r\n\r\n尾段保留。', translated = 'Hello 🌙\r\nNext paragraph.';
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('准备 Code 工程…'), error = ref(''), passed = ref<string[]>([]), running = ref(false);
  let subscriptions: vscode.Disposable[] = [], document: vscode.TextDocument, editor: vscode.TextEditor, backend: 'json' | 'sqlite' = 'json', uuid: string;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => void | Promise<void>) => () => {
    if (running.value) return;
    running.value = true; error.value = '';
    void Promise.resolve().then(task).catch(reason => { error.value = String(reason); }).finally(() => { running.value = false; });
  };
  const select = async () => { editor = await codeWindow.showTextDocument(document); editor.selection = new Selection(document.positionAt(prefix.length), document.positionAt(prefix.length + original.length)); };
  const prepare = async (format: 'json' | 'sqlite') => {
    subscriptions.reverse().forEach(item => item.dispose()); subscriptions = []; backend = format;
    const name = `anh-translation-${format}-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    const settings = { 'AndreaNovelHelper.database.backend': format, 'AndreaNovelHelper.typo.clientLLM.enabled': true,
      'AndreaNovelHelper.typo.clientLLM.apiBase': 'http://127.0.0.1:9013/v1', 'AndreaNovelHelper.typo.clientLLM.apiKey': 'loopback-fixture',
      'AndreaNovelHelper.translate.targets': ['英文', '繁体中文'], 'AndreaNovelHelper.translate.alwaysUseDefaultTarget': false, 'AndreaNovelHelper.translate.alwaysUseDefaultAction': false, futureUnknown: 17 };
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', `{ // Code 原工程注释\n${JSON.stringify(settings, null, 2).slice(1, -1)},\n}`);
    await writeProjectText(store.state.rootEntry!, '正文/第一章.md', prefix + original + tail);
    await codeConfiguration.setRoot(store.state.rootEntry);
    const context = { subscriptions } as vscode.ExtensionContext; registerAnhClientLLM(context); subscriptions.push(registerAnhDocumentSave());
    document = await workspace.openTextDocument(Uri.file(`${name}/正文/第一章.md`)); await select(); require(await document.save(), '首次保存失败');
    uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md']!;
    status.value = `${format} 就绪；点击翻译后选择英文、替换选区。仅发送到本地验收服务。`;
  };
  onMounted(safely(() => prepare('json')));
  onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  const translate = async () => {
    await select(); await commands.executeCommand('andrea.typo.translateSelection');
    require(document.getText() === prefix + translated + tail, '真实 Monaco 中的译文、段落或未选正文不匹配');
    require(document.isDirty, '翻译未产生普通未保存编辑');
    status.value = `${backend} 原翻译命令通过：真实本地 SSE、emoji、末尾事件、CRLF、原选区替换；请按 Ctrl+Z 验证一次撤销。`;
  };
  const verifyUndo = () => { require(document.getText() === prefix + original + tail, '一次撤销后原正文不一致'); status.value = '一次撤销通过。接着验证请求期间写作与实际保存。'; };
  const staleAndSave = async () => {
    const cfg = workspace.getConfiguration('AndreaNovelHelper');
    await cfg.update('translate.alwaysUseDefaultTarget', true, ConfigurationTarget.Workspace);
    await cfg.update('translate.defaultTarget', '英文', ConfigurationTarget.Workspace);
    await cfg.update('translate.alwaysUseDefaultAction', true, ConfigurationTarget.Workspace);
    await select();
    const getCount = async () => (await (await fetch('http://127.0.0.1:9013/state')).json() as { count: number }).count;
    const previous = await getCount(), operation = commands.executeCommand('andrea.typo.translateSelection');
    let started = false;
    for (let i = 0; i < 100; i++) { if (await getCount() > previous) { started = true; break; } await new Promise(resolve => setTimeout(resolve, 10)); }
    require(started, '本地 API 未收到真实请求');
    const addition = '\r\n手机新增灵感🌙'; const end = document.positionAt(document.getText().length);
    require(await editor.edit(builder => builder.insert(end, addition)), '请求期间写作失败'); await operation;
    require(document.getText() === prefix + original + tail + addition, '迟到翻译覆盖了新灵感'); require(await document.save(), '正常保存失败');
    require(await readProjectText(store.state.rootEntry!, '正文/第一章.md') === document.getText(), '磁盘与正文不一致');
    require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md'] === uuid, 'Code 原 UUID 丢失');
    const settings = (await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!;
    require(settings.includes('// Code 原工程注释') && settings.includes('futureUnknown'), 'Code JSONC 注释或未知设置丢失');
    if (!passed.value.includes(backend)) passed.value = [...passed.value, backend];
    status.value = `${backend} 全部通过：原命令/真实SSE/一次撤销/迟到结果拒绝/灵感实际保存/Code UUID/原JSONC。已验证：${passed.value.join('、')}`;
  };
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:18px;line-height:1.4;margin:0 0 8px' }, 'Code → ANH Lite · 原翻译命令 / JSON 与 SQLite 工程接续'),
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [h('button', { disabled: running.value, onClick: safely(translate) }, '翻译原选区'),
      h('button', { disabled: running.value, onClick: safely(verifyUndo) }, '核对一次撤销'), h('button', { disabled: running.value, onClick: safely(staleAndSave) }, '验证等待期间写作与保存'),
      h('button', { disabled: running.value, onClick: safely(() => prepare('sqlite')) }, '准备 SQLite 工程')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77;white-space:pre-wrap' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]), h(CodeStatusBar),
  ]), h(CodeQuickInput)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
