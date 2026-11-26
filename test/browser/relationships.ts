/** Original Code graph page, real OPFS relationship formats and a real Monaco source view. */
import { createApp, h, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type * as vscode from 'vscode';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { attachCodeEditor } from '../../src/services/codeApi';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { loadRoleLibrarySnapshot } from '../../src/services/roleCompatibility';
import RelationshipGraphDialog from '../../src/anh/RelationshipGraphDialog.vue';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { createAnhRoleTreeHost } from '../../src/anh/roleTree';
import { PortableRoleTreeDataProvider } from '../../../andrea-novel-helper/src/Provider/view/portableRoleTree';
import { createCodeTreeView } from '../../src/services/codeTreeViews';
import CodeTreeViewsPanel from '../../src/components/CodeTreeViewsPanel.vue';
import CodeMarkdown from '../../src/components/CodeMarkdown.vue';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = { getWorker: () => new EditorWorker() };
createApp({
  setup() {
    const store = useWorkspaceStore(), source = ref<HTMLDivElement>(), status = ref('正在读取原工程…'), disk = ref(''), error = ref('');
    const tooltip = shallowRef<vscode.MarkdownString>();
    let read = () => Promise.resolve(), switchWorkspace = () => {}, changeTables: (remove: boolean) => Promise<void> = () => Promise.resolve();
    let releaseTree = () => {};
    onBeforeUnmount(() => releaseTree());
    let editor: monaco.editor.IStandaloneCodeEditor | undefined, detach: { dispose(): void } | undefined;
    const open = () => window.dispatchEvent(new CustomEvent('anh-open-relationship-graph'));
    watch(() => store.state.currentFile, async file => {
      if (!file) return;
      await nextTick(); detach?.dispose(); editor?.dispose();
      if (!source.value) return;
      const group = store.state.editorGroups.activeGroupId;
      const tab = store.getGroupFiles(group).find(value => value.uid === file.uid)!;
      editor = monaco.editor.create(source.value, { model: getMonacoDocument(file, 'plaintext'), automaticLayout: true, minimap: { enabled: false } });
      detach = attachCodeEditor(editor, () => tab);
    }, { flush: 'post' });
    onMounted(async () => {
      try {
        const name = `anh-relations-${Date.now()}`, handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
        store.state.workspaceId = name;
        store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
        const folder = await handle.getDirectoryHandle('novel-helper', { create: true });
        const originals = new Map([
          ['character-gallery.ojson5', '// 原 Code 角色库\r\n{roles:[{name:"安娜",uuid:"anna",type:"主角",description:"贝拉是安娜的旅伴",relations:[{target:"贝拉",type:"朋友",label:"多年好友"}]},{name:"贝拉",uuid:"bella",type:"配角",parentRole:"安娜"},{name:"继承者",uuid:"heir",type:"角色",super:"贝拉"}],future:{unknown:[null,false,Infinity]}}\r\n'],
          ['canvas.rjson5', '// 原画布\n{nodes:[{id:"a",text:"安娜",data:{text:"安娜",roleUuid:"anna"}},{id:"b",text:"贝拉",data:{text:"贝拉",roleUuid:"bella"}}],lines:[{id:"friend",from:"a",to:"b",text:"共同旅行",data:{type:"朋友",isDirectional:true,strength:2}}],future:99}'],
          ['关系.json5', '{relationships:[{from:"bella",to:"heir",type:"师生",label:"传授技艺",metadata:{future:false}}]}'],
        ]);
        for (const [path, content] of originals) {
          const writer = await (await folder.getFileHandle(path, { create: true })).createWritable(); await writer.write(content); await writer.close();
        }
        await codeConfiguration.setRoot(store.state.rootEntry);
        const treeHost = createAnhRoleTreeHost();
        const provider = new PortableRoleTreeDataProvider(treeHost);
        const tree = createCodeTreeView('roleHierarchyView', { treeDataProvider: provider });
        tree.title = 'Code 原版角色树';
        releaseTree = () => { tree.dispose(); provider.dispose(); treeHost.dispose(); tooltip.value = undefined; };
        read = async () => {
          const library = await loadRoleLibrarySnapshot(store.state.rootEntry!);
          await treeHost.refresh(); provider.refresh();
          const first = treeHost.getRoles()[0];
          tooltip.value = first ? treeHost.roleTooltip(first) as vscode.MarkdownString : undefined;
          const unchanged = await Promise.all([...originals].map(async ([path, content]) => {
            try { return (await (await (await folder.getFileHandle(path)).getFile()).text()) === content; }
            catch { return false; }
          }));
          status.value = `原格式读取：${library.roles.length} 个角色，${library.relationships.length} 条关系；源文件${unchanged.every(Boolean) ? '逐字节未变' : '已变化'}`;
          disk.value = `角色：${library.roles.map(role => role.name).join('、')}\n${library.relationships.map(rel => `${rel.sourceRole} → ${rel.targetRole}：${rel.type}`).join('\n')}\n关系增强属性：${library.roles.reduce((sum, role) => sum + Object.keys(role).filter(key => /^关系-\d+（/.test(key)).length, 0)}`;
        };
        changeTables = async remove => {
          for (const name of ['canvas.rjson5', '关系.json5']) {
            if (remove) await folder.removeEntry(name);
            else {
              const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
              await writer.write(originals.get(name)!); await writer.close();
            }
          }
          await read();
        };
        switchWorkspace = () => { releaseTree(); store.state.workspaceId = 'closed'; store.setRootEntry(null); };
        await read();
      } catch (reason) { error.value = String(reason); }
    });
    return () => h('main', { style: 'padding:16px; background:#f5f5f5; min-height:100vh' }, [
      h('h1', { style: 'font-size:22px' }, 'Code 原版关系图谱 · ANH Lite'),
      h('p', status.value), h('button', { onClick: open }, '打开 Code 原版图谱'),
      h('button', { onClick: read, style: 'margin-left:12px' }, '核对原文件'),
      h('button', { onClick: switchWorkspace, style: 'margin-left:12px' }, '关闭工作区'),
      h('button', { onClick: () => changeTables(true), style: 'margin:4px' }, '移除关系表（测试）'),
      h('button', { onClick: () => changeTables(false), style: 'margin:4px' }, '恢复原关系表'),
      h('pre', { style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, disk.value),
      h('section', { 'aria-label': '真实角色树', style: 'max-width:600px' }, [h(CodeTreeViewsPanel, { active: true })]),
      tooltip.value ? h('section', { 'aria-label': '原版角色悬浮信息', style: 'max-width:600px' }, [h(CodeMarkdown, { content: tooltip.value })]) : undefined,
      h('p', { role: 'status' }, `当前源文件：${store.state.currentFile?.name ?? '未打开'}`),
      h('div', { ref: source, style: 'height:380px;border:1px solid #ccc' }),
      error.value ? h('pre', { role: 'alert' }, error.value) : undefined,
      h(RelationshipGraphDialog),
    ]);
  },
}).use(createPinia()).use(Quasar, { plugins: { Dialog, Notify } }).mount('#q-app');
