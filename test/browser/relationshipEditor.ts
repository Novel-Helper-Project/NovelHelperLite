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
import { registerAnhRelationshipEditor } from '../../src/anh/relationshipContributions';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { commands, Uri, workspace } from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
editorRegistry.register({ id: 'monaco', name: '源文件', priority: 1, component: markRaw(MonacoEditor), supportedFileTypes: [{ matcher: () => true }] });
registerAnhRelationshipEditor();
createApp({
  setup() {
    const store = useWorkspaceStore(), status = ref('正在打开 Code 原工程…'), error = ref('');
    let timeline: monaco.Uri | undefined, handle: FileSystemDirectoryHandle | undefined;
    const originals = new Map([
      ['cast.rjson5', '// Code 原关系表，注释和扩展字段\r\n{version:0xAA,future:[Infinity,NaN,-0],nodes:[{id:"a",text:"安娜",x:50,y:50,data:{roleUuid:"anna",future:null,_hidden:false},unknown:{keep:0xFF}},{id:"b",text:"贝拉",x:260,y:50}],lines:[/* 原连线 */{from:"a",to:"b",text:"挚友",data:{type:"朋友",extra:false},future:NaN}]}\r\n'],
      ['novel-helper/cast.ojson5', '// 原角色\r\n{roles:[{name:"安娜",uuid:"anna",type:"主角",description:"故事的主人公"}],future:false}\r\n'],
      ['正文.md', '# 第一章\n安娜与贝拉。\n'],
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
      const file = store.state.openFiles.find(file => file.name === 'cast.rjson5');
      const source = file?.content ?? '';
      const retained = ['version:0xAA', 'future:[Infinity,NaN,-0]', '/* 原连线 */', 'future:NaN', 'keep:0xFF', 'future:null', '_hidden:false'].every(text => source.includes(text));
      status.value = `磁盘变更：${changed.join('、') || '无'}；原注释／扩展字段／数值${retained ? '完整保留' : '校验失败'}；未保存：${file && file.content !== file.savedContent ? '是' : '否'}`;
    };
    const open = (side = false) => timeline && commands.executeCommand('vscode.openWith', timeline,
      'andrea.relationshipJson5Editor', side ? { viewColumn: -2 } : undefined);
    onMounted(safely(async () => {
      const name = `anh-relation-editor-${Date.now()}`;
      handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of originals) {
        const parts = path.split('/'); let folder = handle;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
        const writer = await (await folder.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writer.write(text); await writer.close();
      }
      store.state.workspaceId = name; store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      await codeConfiguration.setRoot(store.state.rootEntry);
      timeline = Uri.file(`${name}/cast.rjson5`);
      await workspace.openTextDocument(timeline);
      await open(); await read();
    }));
    return () => h('main', { style: 'height:100vh; display:flex; flex-direction:column; background:white' }, [
      h('div', { style: 'padding:8px;flex:none' }, [
        h('strong', 'Code 原关系表 · 实际工作区验收'), h('div', status.value),
        ...[
          ['核对源文件', read], ['关系画布', () => open()],
          ['分屏同一关系表', () => open(true)],
          ['撤销关系表', () => { const file = store.state.openFiles.find(file => file.name === 'cast.rjson5'); if (file) return getMonacoDocument(file, 'plaintext').undo(); }],
          ['关闭工作区', async () => { await store.switchWorkspace(''); store.setRootEntry(null); }],
        ].map(([label, work]) => h('button', { style: 'margin:4px', onClick: safely(work as () => unknown) }, label as string)),
        error.value ? h('p', { role: 'alert' }, error.value) : undefined,
      ]),
      h('div', { style: 'flex:1;min-height:0' }, [h(EditorWorkbench)]),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
