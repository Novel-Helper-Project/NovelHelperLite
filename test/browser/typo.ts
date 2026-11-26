import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '../../src/css/app.scss';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands, languages, Selection } from '../../src/services/codeApi';
import { registerAnhTypoFeature } from '../../src/anh/typo';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { createAnhRoleNavigationHost } from '../../src/anh/roleNavigation';
import { registerLiteRoleFixActions } from '../../../andrea-novel-helper/src/lite/roleFixActions';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { codeDocumentForModel } from '../../src/services/codeTextDocuments';
import type { TypoDocumentData } from '@anh/compat-core/client-llm';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
const original = '# 第一章\r\n\r\n🌙今天到附进散步。\r\n\r\n这是正确段落。';
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('准备原工程…'), error = ref(''), passed = ref<string[]>([]), running = ref(false);
  let subscriptions: vscode.Disposable[] = [], document: vscode.TextDocument, editor: vscode.TextEditor, backend: 'json' | 'sqlite' = 'json', uuid: string;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const count = async () => (await (await fetch('http://127.0.0.1:9014/state')).json() as { count: number }).count;
  const safely = (task: () => void | Promise<void>) => () => { if (running.value) return; running.value = true; error.value = ''; void Promise.resolve().then(task).catch(reason => { error.value = String(reason); }).finally(() => { running.value = false; }); };
  const prepare = async (format: 'json' | 'sqlite') => {
    subscriptions.reverse().forEach(item => item.dispose()); subscriptions = []; backend = format;
    const name = `anh-typo-${format}-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    const settings = { 'AndreaNovelHelper.database.backend': format, 'AndreaNovelHelper.typo.enabled': true, 'AndreaNovelHelper.typo.clientLLM.enabled': false,
      'AndreaNovelHelper.typo.service.baseUrl': 'http://127.0.0.1:9014', 'AndreaNovelHelper.typo.mode': 'macro', 'AndreaNovelHelper.typo.autoIdentifyOnOpen': false,
      'AndreaNovelHelper.typo.autoScanOnChange': false, 'AndreaNovelHelper.typo.persistence.enabled': true, futureUnknown: 17 };
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', `{ // Code 原工程注释\n${JSON.stringify(settings, null, 2).slice(1, -1)},\n}`);
    await writeProjectText(store.state.rootEntry!, '正文/第一章.md', original); await codeConfiguration.setRoot(store.state.rootEntry);
    const context = { subscriptions } as vscode.ExtensionContext; registerAnhTypoFeature(context); subscriptions.push(registerAnhDocumentSave());
    const roleHost = createAnhRoleNavigationHost(); registerLiteRoleFixActions(context, () => Promise.resolve(roleHost)); subscriptions.push(roleHost);
    document = await workspace.openTextDocument(Uri.file(`${name}/正文/第一章.md`)); editor = await codeWindow.showTextDocument(document); require(await document.save(), '首次保存失败');
    uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md']!;
    status.value = `${format} 就绪；点击扫描。仅发送夹具正文到本地原 /correct 服务。`;
  };
  onMounted(safely(() => prepare('json'))); onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  const cachePath = () => `novel-helper/typo/data/${uuid}.json`;
  const scan = async () => {
    editor = await codeWindow.showTextDocument(document); const before = await count(); await commands.executeCommand('andrea.typo.scanDocument');
    const diagnostics = languages.getDiagnostics(document.uri); require(diagnostics.length === 1 && diagnostics[0]!.message.includes('附进 → 附近'), '真实诊断不匹配');
    const model = monaco.editor.getModels().find(value => codeDocumentForModel(value)?.uri.toString() === document.uri.toString());
    require(model && monaco.editor.getModelMarkers({ resource: model.uri }).some(marker => marker.source === 'AndreaNovelHelper Typo'), 'Monaco 没有真实诊断标记');
    const data = JSON.parse((await readProjectText(store.state.rootEntry!, cachePath()))!) as TypoDocumentData;
    require(data.version === '1.0' && data.docUuid === uuid && Object.values(data.paragraphResults).some(value => value.errors.some(error => error.wrong === '附进')), '不是 Code 原UUID扫描缓存');
    const after = await count(); await commands.executeCommand('andrea.typo.scanDocument'); require(await count() === after && after > before, '缓存没有阻止重复请求');
    editor.selection = new Selection(diagnostics[0]!.range.start, diagnostics[0]!.range.end);
    status.value = `${backend} 原扫描/真实诊断/原UUID缓存/干净段落缓存通过。请在编辑器按 Ctrl+.，选择「替换为: 附近」。`;
  };
  const verifyFix = () => { require(document.getText() === original.replace('附进', '附近'), '原快捷修复未实际修改选区'); status.value = '原快捷修复通过；请按 Ctrl+Z 一次撤销，然后核对取消与实际保存。'; };
  const cancelAndSave = async () => {
    require(document.getText() === original, '原快捷修复的一次撤销不匹配'); editor = await codeWindow.showTextDocument(document);
    const baseline = await readProjectText(store.state.rootEntry!, cachePath()), before = await count(), operation = commands.executeCommand('andrea.typo.rescanCurrentFile');
    let entered = false; for (let i = 0; i < 100; i++) { if (await count() > before) { entered = true; break; } await new Promise(resolve => setTimeout(resolve, 10)); }
    require(entered, '本地服务未收到重扫'); const extra = '\r\n手机新增灵感🌙';
    require(await editor.edit(builder => builder.insert(document.positionAt(document.getText().length), extra)), '等待期间不能继续写作'); await operation;
    require(document.getText() === original + extra, '过期扫描影响了新灵感'); require((await readProjectText(store.state.rootEntry!, cachePath())) === baseline, '取消后写入了迟到扫描缓存');
    require(languages.getDiagnostics(document.uri).length === 0, '旧诊断没有失效'); require(await document.save(), '正常保存失败');
    const afterSave = await count(); await new Promise(resolve => setTimeout(resolve, 700)); require(await count() === afterSave, '手动模式在保存后自动发送扫描');
    require(await readProjectText(store.state.rootEntry!, '正文/第一章.md') === document.getText(), '磁盘正文不匹配'); require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md'] === uuid, '原UUID丢失');
    const settings = (await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!; require(settings.includes('// Code 原工程注释') && settings.includes('futureUnknown'), '原设置被破坏');
    if (!passed.value.includes(backend)) passed.value = [...passed.value, backend];
    status.value = `${backend} 全部通过：原扫描/真实标记/快捷修复/一次撤销/取消与继续写作/真实保存/Code UUID与原JSONC。已验证：${passed.value.join('、')}`;
  };
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:18px;line-height:1.4;margin:0 0 8px' }, 'Code → ANH Lite · 原错别字扫描 / JSON 与 SQLite 工程接续'),
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [h('button', { disabled: running.value, onClick: safely(scan) }, '扫描当前文档'), h('button', { disabled: running.value, onClick: safely(verifyFix) }, '核对原快捷修复'),
      h('button', { disabled: running.value, onClick: safely(cancelAndSave) }, '核对取消与保存'), h('button', { disabled: running.value, onClick: safely(() => prepare('sqlite')) }, '准备 SQLite 工程'),
      h('button', { disabled: running.value, onClick: safely(() => commands.executeCommand('andrea.typo.quickSettings').then(() => undefined)) }, '原扫描快速设置')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77;white-space:pre-wrap' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]), h(CodeStatusBar),
  ]), h(CodeQuickInput)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
