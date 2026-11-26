import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify, QLayout } from 'quasar';
import 'quasar/dist/quasar.css';
import '../../src/css/app.scss';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import JSON5 from 'json5';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CodeStatusBar from '../../src/components/CodeStatusBar.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, Range, workspace, window as codeWindow, commands } from '../../src/services/codeApi';
import { registerAnhLookupKeys } from '../../src/anh/lookupKeys';
import { registerAnhClientLLM } from '../../src/anh/clientLLM';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { createAnhRoleCardEditor } from '../../src/anh/roleCardEditor';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
const original = '// Code 原角色库，保留注释\r\n{schema:{v:2},characters:[{名称:"张三",uuid:"Code-Role-UUID",别名:["三哥"],vendor:{n:Infinity},children:[{name:"サクラ",uuid:"Code-Child-UUID"}]}]}\r\n';
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('准备原工程…'), error = ref(''), running = ref(false), waiting = ref(false), passed = ref<string[]>([]);
  let subscriptions: vscode.Disposable[] = [], document: vscode.TextDocument, backend: 'json' | 'sqlite' = 'json', uuid: string | undefined, pending: Thenable<unknown> | undefined;
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => void | Promise<void>) => () => { if (running.value) return; running.value = true; error.value = ''; void Promise.resolve().then(task).catch(reason => { error.value = String(reason); }).finally(() => { running.value = false; }); };
  const prepare = async (format: 'json' | 'sqlite') => {
    subscriptions.reverse().forEach(item => item.dispose()); subscriptions = []; backend = format;
    const name = `anh-lookup-${format}-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    const settings = { 'AndreaNovelHelper.database.backend': format, 'AndreaNovelHelper.lookupKeys.useLlmRomanization': false,
      'AndreaNovelHelper.typo.clientLLM.enabled': false, 'AndreaNovelHelper.typo.clientLLM.apiBase': 'http://127.0.0.1:9014/v1', 'AndreaNovelHelper.typo.clientLLM.model': 'lookup-fixture',
      futureUnknown: { retain: true } };
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', `{ // Code 原工程注释\n${JSON.stringify(settings, null, 2).slice(1, -1)},\n}`);
    await writeProjectText(store.state.rootEntry!, '角色/人物.ojson5', original); await writeProjectText(store.state.rootEntry!, '正文/第一章.md', '# 第一章\n手机灵感🌙');
    await codeConfiguration.setRoot(store.state.rootEntry);
    const context = { subscriptions } as vscode.ExtensionContext; registerAnhLookupKeys(context); registerAnhClientLLM(context); subscriptions.push(registerAnhDocumentSave());
    const prose = await workspace.openTextDocument(Uri.file(`${name}/正文/第一章.md`)); await codeWindow.showTextDocument(prose); require(await prose.save(), '正文首次保存失败');
    uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md']; require(uuid, '原文档UUID缺失');
    document = await workspace.openTextDocument(Uri.file(`${name}/角色/人物.ojson5`)); await codeWindow.showTextDocument(document);
    status.value = `${format} 就绪：原嵌套 OJSON5 角色库。先生成，再在编辑器 Ctrl+Z 一次。`;
  };
  onMounted(safely(() => prepare('json'))); onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  const generate = async () => {
    await codeWindow.showTextDocument(document); await commands.executeCommand('AndreaNovelHelper.generateLookupKeysForCurrentFile');
    const raw = JSON5.parse(document.getText());
    require(raw.characters[0]!.lookupKeys_pinyin.includes('zhang san') && raw.characters[0]!.children[0]!.lookupKeys_romanized.includes('sakura'), '原算法没有实际写入');
    require(document.getText().includes('vendor:{n:Infinity}') && document.getText().includes('// Code 原角色库'), '原源文件字节丢失');
    status.value = `${backend} 批量生成通过；请在源编辑器 Ctrl+Z 一次，再核对撤销与保存。`;
  };
  const verify = async () => {
    require(document.getText() === original, '一次 Ctrl+Z 未精确还原原文件'); await generate(); const generated = document.getText();
    await commands.executeCommand('AndreaNovelHelper.generateLookupKeysForCurrentFile'); require(document.getText() === generated, '重复生成不是无变化'); require(await document.save(), '角色保存失败');
    require(await readProjectText(store.state.rootEntry!, '角色/人物.ojson5') === generated, '磁盘文件不匹配');
    require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md'] === uuid, 'Code 文档UUID丢失');
    const settings = (await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!; require(settings.includes('// Code 原工程注释') && settings.includes('futureUnknown'), 'JSONC 原设置损坏');
    if (!passed.value.includes(backend)) passed.value = [...passed.value, backend];
    status.value = `${backend} 通过：原算法、嵌套角色、注释/Infinity/角色UUID、一次撤销、幂等、真实保存、Code文档UUID与JSONC。已验证 ${passed.value.join('、')}`;
  };
  const startNetwork = async () => {
    // Return to the exact source through a normal undoable editor operation.
    const editor = await codeWindow.showTextDocument(document); require(await editor.edit(builder => builder.replace(new Range(document.positionAt(0), document.positionAt(document.getText().length)), original)), '重置失败');
    await workspace.getConfiguration('AndreaNovelHelper').update('lookupKeys.useLlmRomanization', true, 2);
    const before = (await (await fetch('http://127.0.0.1:9014/state')).json() as { count: number }).count;
    waiting.value = true; pending = commands.executeCommand('AndreaNovelHelper.generateLookupKeysForCurrentFile');
    void Promise.resolve(pending).finally(() => { waiting.value = false; });
    let entered = false; for (let i = 0; i < 100; i++) { if ((await (await fetch('http://127.0.0.1:9014/state')).json() as { count: number }).count > before) { entered = true; break; } await new Promise(resolve => setTimeout(resolve, 10)); }
    require(entered, '真实本地 LLM 未收到请求'); status.value = '真实请求已进入本地服务；请点击进度通知的取消，或「停止全部请求」，或继续输入。';
  };
  const verifyCancel = async () => {
    await pending; require(!document.getText().includes('lookupKeys_'), '取消后仍然写入查询键'); require(document.getText().startsWith(original.trimEnd()), '原角色结构改变');
    require(await document.save(), '取消后的正文保存失败'); status.value = `${backend} 取消通过：真实网络已停止，迟到结果未覆盖，源文件可继续编辑保存。`;
  };
  const card = async () => {
    await workspace.getConfiguration('AndreaNovelHelper').update('lookupKeys.useLlmRomanization', false, 2);
    const file = store.state.openFiles.find(value => value.workspaceRoot === store.state.rootEntry && value.path.endsWith('角色/人物.ojson5'))!;
    const adapter = createAnhRoleCardEditor(file);
    try { await adapter.generateLookupKeys(adapter.session.cards[0]!.id, 'pinyin'); status.value = '原单角色候选菜单已确认，源模型已更新。'; } finally { adapter.dispose(); }
  };
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:18px;line-height:1.4;margin:0 0 8px' }, 'Code → ANH Lite · 角色查询键 / 原工作区接续'),
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
      h('button', { disabled: running.value || waiting.value, onClick: safely(generate) }, '生成当前角色查询键'),
      h('button', { disabled: running.value || waiting.value, onClick: safely(verify) }, '核对撤销与保存'),
      h('button', { disabled: running.value || waiting.value, onClick: safely(() => prepare('sqlite')) }, '准备 SQLite 工程'),
      h('button', { disabled: running.value || waiting.value, onClick: safely(startNetwork) }, '启动可取消生成'),
      h('button', { onClick: () => { void commands.executeCommand('andrea.typo.stopAllRequests'); } }, '停止全部请求'),
      h('button', { disabled: running.value, onClick: safely(verifyCancel) }, '核对取消与保存'),
      h('button', { disabled: running.value || waiting.value, onClick: safely(card) }, '原单角色候选菜单'),
    ]), h('p', { role: 'status', style: 'overflow-wrap:anywhere' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77;white-space:pre-wrap' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]), h(CodeStatusBar),
  ]), h(CodeQuickInput)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
