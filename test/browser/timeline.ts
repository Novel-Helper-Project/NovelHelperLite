/** Real OPFS documents, original Code visual editors, and Lite Editor's tab/split host. */
import { createApp, h, markRaw, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { Dialog, Notify, Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@vscode/codicons/dist/codicon.css';
import type * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import EditorWorkbench from '../../src/components/EditorWorkbench.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import { editorRegistry } from '../../src/types/editorProvider';
import { registerAnhTimelineEditors } from '../../src/anh/timelineContributions';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { commands, Uri, workspace } from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
registerAnhTimelineEditors();
createApp({
  setup() {
    const store = useWorkspaceStore(), status = ref('正在打开 Code 原工程…'), error = ref('');
    let timeline: monaco.Uri | undefined, handle: FileSystemDirectoryHandle | undefined;
    const originals = new Map([
      ['plot.tjson5', '// Code 原时间线，保留 CRLF 与扩展字段\r\n{version:0xAA, future:[Infinity,NaN,-0],events:[{id:"parent",title:"旅途开始",group:"主线",type:"main",date:"2026-11-19",description:"安娜与贝拉启程",data:{type:"main",future:false},position:{x:50,y:60},/* 原注释 */extra:{keep:null}},{id:"child",title:"岔路选择",group:"支线",type:"side",date:"2026-11-20T12:00:00+08:00",description:"两条故事分支",data:{type:"condition",future:Infinity},position:{x:360,y:60},bindings:[{uuid:"anna",type:"character",label:"安娜",future:NaN},{uuid:"chapter",type:"article",documentTitle:"第一章",future:false}],expandParent:false}],connections:[{id:"c",source:"parent",target:"child",sourceHandle:"right",label:"相遇",connectionType:"normal",future:0xFF}]}\r\n'],
      ['novel-helper/cast.ojson5', '// 原角色\r\n{roles:[{name:"安娜",uuid:"anna",type:"主角",description:"故事的主人公"}],future:false}\r\n'],
      ['novel-helper/file-tracking.json', JSON.stringify({ version: '1.0', files: { chapter: { uuid: 'chapter', filePath: 'C:/other-device/第一章.md', fileName: '第一章.md', fileExtension: '.md' } }, pathToUuid: { '第一章.md': 'chapter' } })],
      ['第一章.md', '# 第一章\n安娜走向岔路。\n'],
    ]);
    const safely = (work: () => unknown) => () => { void Promise.resolve().then(work).catch(reason => { error.value = String(reason); }); };
    const read = async () => {
      const changed: string[] = [];
      for (const [path, original] of originals) {
        const parts = path.split('/'); let folder = handle!;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
        const text = await (await (await folder.getFileHandle(parts.at(-1)!)).getFile()).text();
        if (text !== original) changed.push(path);
      }
      const file = store.state.openFiles.find(file => file.name === 'plot.tjson5');
      const source = file?.content ?? '';
      const retained = ['version:0xAA', 'future:[Infinity,NaN,-0]', '/* 原注释 */', 'future:NaN', 'future:0xFF', '2026-11-20T12:00:00+08:00'].every(text => source.includes(text));
      status.value = `磁盘变更：${changed.join('、') || '无'}；原注释／扩展字段／日期${retained ? '完整保留' : '校验失败'}；未保存：${file && file.content !== file.savedContent ? '是' : '否'}`;
    };
    const open = (gantt = false, side = false) => timeline && commands.executeCommand('vscode.openWith', timeline,
      gantt ? 'andrea.timelineGanttJson5Editor' : 'andrea.timelineJson5Editor', side ? { viewColumn: -2 } : undefined);
    onMounted(safely(async () => {
      const name = `anh-timeline-${Date.now()}`;
      handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of originals) {
        const parts = path.split('/'); let folder = handle;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
        const writer = await (await folder.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writer.write(text); await writer.close();
      }
      store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      await codeConfiguration.setRoot(store.state.rootEntry);
      timeline = Uri.file(`${name}/plot.tjson5`);
      await workspace.openTextDocument(timeline);
      await open(); await read();
    }));
    return () => h('main', { style: 'height:100vh; display:flex; flex-direction:column; background:white' }, [
      h('div', { style: 'padding:8px;flex:none' }, [
        h('strong', 'Code 原时间线 · 实际工作区验收'), h('div', status.value),
        ...[
          ['核对源文件', read], ['流程图', () => open()], ['甘特图', () => open(true)],
          ['分屏同一时间线', () => open(false, true)],
          ['撤销时间线', () => { const file = store.state.openFiles.find(file => file.name === 'plot.tjson5'); if (file) return getMonacoDocument(file, 'plaintext').undo(); }],
          ['关闭工作区', async () => { await store.switchWorkspace(''); store.setRootEntry(null); }],
        ].map(([label, work]) => h('button', { style: 'margin:4px', onClick: safely(work as () => unknown) }, label as string)),
        error.value ? h('p', { role: 'alert' }, error.value) : undefined,
      ]),
      h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
