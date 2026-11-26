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
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { Uri, workspace, window as codeWindow, commands, Selection } from '../../src/services/codeApi';
import { registerAnhBatchExport } from '../../src/anh/batchExport';
import { registerAnhDocumentSave } from '../../src/anh/documentSave';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { writeProjectText, readProjectText } from '../../src/services/projectCompatibility';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { parseMarkdownDoc, getObsidianInlineRenderOptions } from '@anh/compat-core/typst';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('准备原 Code 工程…'), error = ref(''), passed = ref<string[]>([]), running = ref(false);
  let subscriptions: vscode.Disposable[] = [], document: vscode.TextDocument, backend: 'json' | 'sqlite' = 'json', uuid: string;
  const sources = { '正文/第一章.md': '&Def Title=手机灵感\n# 第一章\n\n手机记录 [[角色|别名]]，回家继续写作。\n\n> 保留引言\n', '正文/第二章.txt': '第二章\r\n\r\n原工程格式与 emoji 🌙 接续。\r\n' };
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => void | Promise<void>) => () => {
    if (running.value) return;
    running.value = true; error.value = '';
    void Promise.resolve().then(task).catch(reason => { error.value = String(reason); }).finally(() => { running.value = false; });
  };
  const prepare = async (format: 'json' | 'sqlite') => {
    subscriptions.reverse().forEach(item => item.dispose()); subscriptions = []; backend = format;
    const name = `anh-batch-${format}-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', `{ // Code 原工程注释\n "AndreaNovelHelper.database.backend":"${format}", "futureUnknown":17, }`);
    for (const [path, text] of Object.entries(sources)) await writeProjectText(store.state.rootEntry!, path, text);
    await codeConfiguration.setRoot(store.state.rootEntry);
    await workspace.fs.createDirectory(Uri.file(`${name}/导出`));
    const context = { subscriptions } as vscode.ExtensionContext; registerAnhBatchExport(context); subscriptions.push(registerAnhDocumentSave());
    document = await workspace.openTextDocument(Uri.file(`${name}/正文/第一章.md`));
    const editor = await codeWindow.showTextDocument(document); require(await document.save(), '原正文首次保存失败');
    uuid = (await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md']!;
    const end = document.positionAt(document.getText().length); editor.selection = new Selection(end, end);
    await editor.edit(builder => builder.insert(end, '未保存的手机灵感。'));
    status.value = `${format} 就绪；打开原批量导出，浏览并输入「导出」，全选后开始。原正文仍有未保存灵感。`;
  };
  onMounted(safely(() => prepare('json')));
  onBeforeUnmount(() => subscriptions.reverse().forEach(item => item.dispose()));
  const verify = async () => {
    for (const [path, text] of Object.entries(sources)) {
      const expected = parseMarkdownDoc(text, getObsidianInlineRenderOptions(Uri.file(`${store.state.rootEntry!.path}/${path}`))).blocks.map(block => 'text' in block ? block.text : '').filter(Boolean).join('\n\n');
      require(await readProjectText(store.state.rootEntry!, `导出/${path.replace(/\.[^.]+$/, '.txt')}`) === expected, `导出内容不符合Code原解析器：${path}`);
      require(await readProjectText(store.state.rootEntry!, path) === text, `导出改动了原章节：${path}`);
    }
    require(document.isDirty && document.getText().includes('未保存的手机灵感。'), '原未保存灵感丢失');
    require(await document.save(), '原灵感保存失败');
    require((await readTrackingDatabase(store.state.rootEntry!)).snapshot.pathMappings['正文/第一章.md'] === uuid, 'Code 原UUID丢失');
    require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 原工程注释'), 'Code JSONC注释丢失');
    if (!passed.value.includes(backend)) passed.value = [...passed.value, backend];
    status.value = `${backend} 通过：原面板／章节树／原解析器／真实OPFS导出／未保存灵感与Code UUID接续／原JSONC。已验证：${passed.value.join('、')}`;
  };
  return () => h(QLayout, { style: 'height:100vh;background:#191919;color:#ddd' }, () => [h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;box-sizing:border-box' }, [
    h('h1', { style: 'font-size:18px;line-height:1.4;margin:0 0 8px' }, 'Code → ANH Lite · 原批量导出 / JSON 与 SQLite 工程接续'),
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [h('button', { disabled: running.value, onClick: safely(() => commands.executeCommand('andrea.batchExport.open').then(() => undefined)) }, '打开原批量导出'),
      h('button', { disabled: running.value, onClick: safely(verify) }, '核对实际导出与保存'), h('button', { disabled: running.value, onClick: safely(() => prepare('sqlite')) }, '准备 SQLite 工程'),
      h('button', { onClick: () => { globalThis.document.body.classList.toggle('theme-light'); } }, '切换面板主题')]),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]), h(CodeQuickInput)]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
