/** Explicit OPFS test workspace for Code samples and live resource reconciliation. */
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
import CodeOutputPanel from '../../src/components/CodeOutputPanel.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CodeTreeViewsPanel from '../../src/components/CodeTreeViewsPanel.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { commands, Uri, workspace, window as codeWindow } from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { createCodeExtensionContext } from '../../src/services/codeExtensionContext';
import { registerEditorContributions } from '../../src/services/codeMenus';
import { registerAnhScripts } from '../../src/anh/scripts';
import { registerAnhTypst } from '../../src/anh/typst';
import { registerAnhPreview } from '../../src/anh/preview';
import { CODE_EDITOR_CONTRIBUTIONS, CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import basic from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/01-runnable-basic.js?raw';
import hook from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/02-hook-extension.js?raw';
import processor from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/03-plain-text-processor.js?raw';
import typst from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/04-hybrid-typst-renderer.js?raw';
import fileEdit from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/05-async-file-edit.js?raw';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({
  setup() {
    const store = useWorkspaceStore(), status = ref('加载 Code 原脚本…'), error = ref(''), tree = ref(false);
    let context: vscode.ExtensionContext | undefined, controller: ReturnType<typeof registerAnhScripts> | undefined, handle: FileSystemDirectoryHandle | undefined;
    let generatedMemory: vscode.TextDocument | undefined;
    let typstHost: ReturnType<typeof registerAnhTypst> | undefined;
    const originals = new Map([
      ['正文.md', '# 第一章\n\nhello mobile\n\n\n回家继续写作。\n'],
      ['novel-helper/scripts/01-runnable-basic.js', basic], ['novel-helper/scripts/02-hook-extension.js', hook],
      ['novel-helper/scripts/03-plain-text-processor.js', processor], ['novel-helper/scripts/04-hybrid-typst-renderer.js', typst],
      ['novel-helper/scripts/05-async-file-edit.js', fileEdit],
      ['.vscode/settings.json', '{\n  // Code 原工程的设置注释\n  "AndreaNovelHelper.scripts.defaultPlainTextProcessor": "internal"\n}\n'],
    ]);
    const safely = (work: () => unknown) => () => { void Promise.resolve().then(() => { error.value = ''; return work(); }).catch(reason => { error.value = String(reason); }); };
    const externalWrite = async (path: string, text: string) => {
      const parts = path.split('/'); let directory = handle!;
      for (const name of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(name, { create: true });
      const writer = await (await directory.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await writer.write(text); await writer.close();
    };
    const liveScript = (label: string) => `export function activate(ctx) { ctx.processors.registerPlainText({ id: 'live-phone', label: '${label}' }, input => input.text); }`;
    const liveState = ref('');
    const reportLive = () => { liveState.value = `外部脚本：${controller?.registry.listPlainTextProcessors().find(p => p.id === 'live-phone')?.label ?? '无'}；外部模板：${typstHost?.templates().some(pack => pack.name === 'live-phone') ? '存在' : '无'}；正文dirty：${codeWindow.activeTextEditor?.document.isDirty ?? false}`; };
    const liveTimer = setInterval(reportLive, 200);
    const open = async () => {
      const doc = await workspace.openTextDocument(Uri.file(`${store.state.rootEntry!.path}/正文.md`));
      await codeWindow.showTextDocument(doc, 1);
      return doc;
    };
    const read = async (path: string) => {
      const parts = path.split('/'); let directory = handle!;
      for (const name of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(name);
      return (await (await directory.getFileHandle(parts.at(-1)!)).getFile()).text();
    };
    const verify = async () => {
      const changed = [];
      for (const [path, text] of originals) if (path !== '.vscode/settings.json' && await read(path) !== text) changed.push(path);
      const settings = await read('.vscode/settings.json');
      const writing = workspace.textDocuments.find(doc => /正文\.md$/.test(doc.fileName));
      status.value = `工程内容变更：${changed.join('、') || '无'}；磁盘正文：${JSON.stringify(await read('正文.md'))}；dirty：${writing?.isDirty ?? false}；设置注释：${settings.includes('// Code 原工程的设置注释') ? '保留' : '丢失'}；处理器：${workspace.getConfiguration('AndreaNovelHelper').get('scripts.defaultPlainTextProcessor', 'internal')}；注册：${controller?.registry.listPlainTextProcessors().length ?? 0}`;
    };
    onMounted(safely(async () => {
      const name = `anh-scripts-${Date.now()}`;
      handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of originals) {
        const parts = path.split('/'); let directory = handle;
        for (const name of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(name, { create: true });
        const writer = await (await directory.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writer.write(text); await writer.close();
      }
      store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      await codeConfiguration.setRoot(store.state.rootEntry);
      context = await createCodeExtensionContext({ id: 'anh.scripts-fixture', extensionUri: Uri.parse('anh-extension://scripts-fixture/'), extensionPath: '/' } as vscode.Extension<unknown>, name);
      context.subscriptions.push(registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS), codeConfigurationRegistry.registerManifest('anh.scripts-fixture', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
      await open();
      controller = registerAnhScripts(context);
      registerAnhPreview(context, controller);
      typstHost = registerAnhTypst(context, controller);
      await controller.whenReady();
      await verify();
    }));
    onBeforeUnmount(() => { clearInterval(liveTimer); for (const item of [...(context?.subscriptions ?? [])].reverse()) item.dispose(); });
    const actions: [string, () => unknown][] = [
      ['运行原样脚本', async () => { await open(); await commands.executeCommand('andrea.scripts.run', Uri.file(`${store.state.rootEntry!.path}/novel-helper/scripts/01-runnable-basic.js`)); await verify(); }],
      ['运行文件读写脚本', async () => { await open(); await commands.executeCommand('andrea.scripts.run', Uri.file(`${store.state.rootEntry!.path}/novel-helper/scripts/05-async-file-edit.js`)); await verify(); }],
      ['选择默认处理器', async () => { await commands.executeCommand('andrea.scripts.selectPlainTextProcessor'); await verify(); }],
      ['处理正文', async () => { const doc = await open(); const result = await controller!.renderPlainTextWithProcessor(doc, '  hello mobile\n\n\n回家继续写作。  '); status.value = `处理结果：${result}`; }],
      ['生成 Typst 源文档', async () => { await open(); await commands.executeCommand('andrea.typst.generateSource'); await verify(); }],
      ['生成 Typst 内存源文档', async () => { await open(); generatedMemory = await commands.executeCommand<vscode.TextDocument>('andrea.typst.generateMemorySource'); await verify(); status.value += `；内存源：${generatedMemory.uri.toString()}；语言：${generatedMemory.languageId}`; }],
      ['检查内存保存', async () => {
        if (!generatedMemory) throw new Error('请先生成内存源文档');
        const edit = new (await import('../../src/services/codeRuntimePrimitives')).WorkspaceEdit();
        const { Position } = await import('@anh/compat-core');
        edit.insert(generatedMemory.uri, new Position(0, 0), '// 手机内存编辑\n');
        if (!await workspace.applyEdit(edit as unknown as vscode.WorkspaceEdit) || !await generatedMemory.save()) throw new Error('内存源保存失败');
        const text = new TextDecoder().decode(await workspace.fs.readFile(generatedMemory.uri));
        if (!text.startsWith('// 手机内存编辑\n')) throw new Error('内存源保存内容不匹配');
        if (generatedMemory.languageId !== 'typst') throw new Error(`内存源语言错误：${generatedMemory.languageId}`);
        await verify(); status.value += `；内存保存：通过；语言：${generatedMemory.languageId}；dirty：${generatedMemory.isDirty}；恢复记录：${store.serializeEditorGroups().groups.flatMap(group => group.tabs).some(tab => tab.path.startsWith('andrea-typst:')) ? '错误' : '已排除'}`;
      }],
      ['处理为新标签', async () => { await open(); await commands.executeCommand('andrea.scripts.runPlainTextProcessor'); }],
      ['保存事件', async () => { const doc = await open(); await doc.save(); status.value = '已保存正文，检查原钩子的输出'; }],
      ['脚本树', () => { tree.value = !tree.value; }],
      ['重新加载脚本', async () => { await commands.executeCommand('andrea.scripts.reloadExtensions'); await verify(); }],
      ['打开预览', async () => { await open(); await commands.executeCommand('myPreview.open'); }],
      ['核对工程', verify],
      ['外部新增脚本', () => externalWrite('novel-helper/scripts/live-phone.js', liveScript('手机灵感 V1'))],
      ['外部修改脚本', () => externalWrite('novel-helper/scripts/live-phone.js', liveScript('手机灵感 V2'))],
      ['外部删除脚本', async () => { const directory = await (await handle!.getDirectoryHandle('novel-helper')).getDirectoryHandle('scripts'); await directory.removeEntry('live-phone.js'); }],
      ['外部新增模板', async () => { await externalWrite('novel-helper/templates/typst/live-phone/template.json', '{"name":"live-phone","entry":"entry.typ.liquid"}'); await externalWrite('novel-helper/templates/typst/live-phone/entry.typ.liquid', '= live phone'); }],
      ['外部删除模板', async () => { const directory = await (await (await handle!.getDirectoryHandle('novel-helper')).getDirectoryHandle('templates')).getDirectoryHandle('typst'); await directory.removeEntry('live-phone', { recursive: true }); }],
      ['卸载脚本', () => { for (const item of [...(context?.subscriptions ?? [])].reverse()) item.dispose(); context = undefined; status.value = `脚本已卸载；剩余处理器：${controller!.registry.listPlainTextProcessors().length}`; }],
    ];
    return () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;background:white' }, [
      h('div', { style: 'padding:8px;flex:none' }, [h('strong', 'Code 原脚本 · OPFS / Worker / WASM 验收'), h('div', { id: 'status' }, status.value), h('div', { id: 'live-state' }, liveState.value),
        ...actions.map(([label, work]) => h('button', { style: 'margin:4px', onClick: safely(work) }, label)),
        error.value ? h('p', { role: 'alert' }, error.value) : undefined]),
      h('div', { style: 'flex:1;min-height:0;display:flex' }, [tree.value ? h('aside', { style: 'width:240px;overflow:auto' }, [h(CodeTreeViewsPanel, { active: true })]) : undefined,
        h('div', { style: 'flex:1;min-width:0;min-height:0' }, [h(EditorWorkbench)])]),
      h(CodeOutputPanel), h(CodeQuickInput),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
