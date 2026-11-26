/** Disposable real OPFS + production script runtime + Monaco split acceptance. */
import { createApp, h, markRaw, onMounted, onBeforeUnmount, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify } from 'quasar';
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
import { Uri, workspace, window as codeWindow, WorkspaceEdit, Position } from '../../src/services/codeApi';
import { createCodeExtensionContext } from '../../src/services/codeExtensionContext';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { registerAnhScripts } from '../../src/anh/scripts';
import { registerAnhFileOperations } from '../../src/anh/fileOperations';
import { readTrackingDatabase } from '../../src/services/trackingDatabase';
import { readProjectText, resolveProjectEntry, writeProjectText } from '../../src/services/projectCompatibility';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import Fs from '../../src/services/filesystem';
import sample from '../../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/06-file-transactions.js?raw';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
createApp({ setup() {
  const store = useWorkspaceStore(), status = ref('建立一次性 OPFS 工程…'), error = ref('');
  let context: vscode.ExtensionContext | undefined, controller: ReturnType<typeof registerAnhScripts> | undefined;
  let current = 'draft.md', uid = 0, identity = '';
  const require = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const safely = (task: () => Promise<void>) => () => { error.value = ''; void task().catch(reason => { error.value = String(reason); }); };
  const uri = (path: string) => Uri.file(`${store.state.rootEntry!.path}/${path}`);
  const snapshot = async () => (await readTrackingDatabase(store.state.rootEntry!)).snapshot;
  onMounted(safely(async () => {
    const name = `anh-script-mutations-${Date.now()}`, webHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle });
    await writeProjectText(store.state.rootEntry!, '.vscode/settings.json', '{ // Code 原工程注释\n "AndreaNovelHelper.database.backend":"json", }');
    await writeProjectText(store.state.rootEntry!, 'novel-helper/scripts/06-file-transactions.js', sample);
    await writeProjectText(store.state.rootEntry!, 'novel-helper/scripts/resource.js', `export async function run(ctx,args) {
      if(args.operation==='rename') await ctx.fs.promises.rename(args.from,args.to);
      if(args.operation==='copy') await ctx.fs.promises.copyFile(args.from,args.to);
      if(args.operation==='remove') await ctx.fs.promises.unlink(args.from);
    }`);
    await codeConfiguration.setRoot(store.state.rootEntry);
    context = await createCodeExtensionContext({ id: 'anh.script-mutations-fixture', extensionUri: Uri.parse('anh-extension://script-mutations/'), extensionPath: '/' } as vscode.Extension<unknown>, name);
    context.subscriptions.push(registerAnhFileOperations());
    const edit = new WorkspaceEdit(); edit.createFile(uri(current)); edit.insert(uri(current), new Position(0, 0), '# 手机灵感\n\n回家继续写作。\n');
    require(await workspace.applyEdit(edit), '创建正文失败');
    const doc = await workspace.openTextDocument(uri(current)); require(await doc.save(), '初次保存失败');
    await codeWindow.showTextDocument(doc, 1);
    uid = store.state.openFiles.find(file => file.path === doc.fileName)!.uid;
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    identity = (await snapshot()).pathMappings[current]!; require(identity, '没有 Code UUID');
    controller = registerAnhScripts(context); await controller.whenReady();
    status.value = '就绪：真实 OPFS、Code UUID、Worker、双 Monaco；可在正文输入未保存灵感';
  }));
  onBeforeUnmount(() => { for (const item of [...(context?.subscriptions ?? [])].reverse()) item.dispose(); });
  const actions: [string, () => Promise<void>][] = [
    ['1 运行原样06脚本', async () => {
      const result = await controller!.run('06-file-transactions.js', { directory: 'sample-output' });
      const expected = { text: '\ufeff手机灵感\r\n回家继续😀', asset: [0, 255, 128, 13, 10], kept: '保留目标原有内容', files: ['merged', 'novel.md'] };
      require(JSON.stringify(result) === JSON.stringify(expected), `原样脚本结果不匹配：${JSON.stringify(result)}`);
      const novel = await resolveProjectEntry(store.state.rootEntry!, 'sample-output/novel.md');
      const actualTextBytes = new Uint8Array(await (await Fs.getBlob(novel!)).arrayBuffer());
      require(JSON.stringify([...actualTextBytes]) === JSON.stringify([...new TextEncoder().encode(expected.text)]), 'BOM/CRLF 字节不匹配');
      const asset = await resolveProjectEntry(store.state.rootEntry!, 'sample-output/merged/asset.bin');
      require(JSON.stringify([...new Uint8Array(await (await Fs.getBlob(asset!)).arrayBuffer())]) === JSON.stringify(expected.asset), '二进制字节不一致');
      status.value = '原样 Code 06 脚本通过：rename/copy/cp/unlink/rm/rmdir；BOM/CRLF 与二进制落盘；目标无关文件保留';
    }],
    ['2 脚本重命名正文', async () => {
      const file = store.state.openFiles.find(file => file.uid === uid)!, model = getMonacoDocument(file, 'markdown'), before = model.getValue(), dirty = (await workspace.openTextDocument(uri(current))).isDirty;
      await controller!.run('resource.js', { operation: 'rename', from: current, to: 'novel.md' }); current = 'novel.md';
      const doc = await workspace.openTextDocument(uri(current));
      require(getMonacoDocument(file, 'markdown') === model && doc.getText() === before && doc.isDirty === dirty, '模型或未保存内容丢失');
      require((await snapshot()).pathMappings[current] === identity, '重命名丢失 Code UUID');
      require(Object.values(store.state.editorGroups.groups).every(group => group.tabs.some(tab => tab.fileUid === uid)), '分屏标签未迁移');
      status.value = `脚本重命名通过：原 UUID、双分屏、同一模型和未保存正文保留；dirty=${doc.isDirty}`;
    }],
    ['3 检查未保存删除保护', async () => {
      const doc = await workspace.openTextDocument(uri(current)); require(doc.isDirty, '请先在正文输入未保存灵感');
      let failed = false; try { await controller!.run('resource.js', { operation: 'remove', from: current }); } catch (reason) { failed = /请先保存/.test(String(reason)); }
      require(failed && await resolveProjectEntry(store.state.rootEntry!, current), '脚本没有保护未保存正文');
      status.value = '未保存保护通过：脚本删除被拒绝，磁盘原稿与编辑器灵感均保留';
    }],
    ['4 保存后复制删除', async () => {
      const doc = await workspace.openTextDocument(uri(current)); require(await doc.save(), '新路径保存失败');
      require(await readProjectText(store.state.rootEntry!, current) === doc.getText(), '新路径磁盘不匹配');
      await controller!.run('resource.js', { operation: 'copy', from: current, to: 'backup.md' });
      const copied = (await snapshot()).pathMappings['backup.md']; require(copied && copied !== identity, '副本没有独立身份');
      require(await readProjectText(store.state.rootEntry!, 'backup.md') === doc.getText(), '复制的磁盘内容不匹配');
      await controller!.run('resource.js', { operation: 'remove', from: 'backup.md' });
      const final = await snapshot(); require(!final.files[copied!] && !final.pathMappings['backup.md'], '删除没有同步数据库');
      require(final.pathMappings[current] === identity, '原 UUID 丢失');
      require((await readProjectText(store.state.rootEntry!, '.vscode/settings.json'))!.includes('// Code 原工程注释'), '设置注释丢失');
      status.value = '全部通过：原样 Code 脚本、OPFS 实际字节、dirty 重命名/保护、新路径保存、独立复制身份和删除同步；JSONC 注释保留';
    }],
  ];
  return () => h('main', { style: 'height:100vh;display:flex;flex-direction:column;padding:12px;background:#191919;color:#ddd' }, [
    h('h1', { style: 'font-size:20px;margin:0 0 8px' }, 'Code → ANH Lite · 脚本文件事务验收'),
    h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, actions.map(([label, work]) => h('button', { onClick: safely(work) }, label))),
    h('p', { role: 'status' }, status.value), error.value ? h('pre', { role: 'alert', style: 'color:#f77' }, error.value) : null,
    h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
  ]);
} }).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
