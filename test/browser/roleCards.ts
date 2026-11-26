/** Actual Web filesystem, original Code component and one shared Monaco document. */
import { createApp, computed, h, markRaw, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { Quasar, Dialog, Notify } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import type * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import messages from '../../../andrea-novel-helper/packages/webview/src/i18n';
import EditorContainer from '../../src/components/EditorContainer.vue';
import RoleCardEditor from '../../src/anh/RoleCardEditor.vue';
import MonacoEditor from '../../src/components/editors/MonacoEditor.vue';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { editorRegistry } from '../../src/types/editorProvider';
import { commands, workspace, Uri } from '../../src/services/codeApi';
import { getMonacoDocument } from '../../src/services/monacoDocuments';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
editorRegistry.register({
  id: 'monaco',
  name: '源文件',
  component: markRaw(MonacoEditor),
  priority: 1,
  supportedFileTypes: [{ extensions: ['.json5'] }],
});
editorRegistry.register({
  id: 'andrea.roleJson5Editor',
  name: 'ANH 角色表格',
  component: markRaw(RoleCardEditor),
  priority: 10,
  supportedFileTypes: [{ matcher: (file) => file.editorMode === 'andrea.roleJson5Editor' }],
});
const app = createApp({
  setup() {
    const store = useWorkspaceStore(),
      ready = ref(false),
      status = ref('准备真实工作区…'),
      disk = ref('');
    const file = computed(() => store.getGroupFiles(store.state.editorGroups.activeGroupId)[0]);
    const readDisk = async () => {
      disk.value = new TextDecoder().decode(
        await workspace.fs.readFile(Uri.file(file.value!.path)),
      );
    };
    onMounted(async () => {
      const privateRoot = await navigator.storage.getDirectory(),
        name = `anh-role-card-fixture-${Date.now()}`;
      const handle = await privateRoot.getDirectoryHandle(name, { create: true });
      const entry = await handle.getFileHandle('角色.json5', { create: true }),
        writer = await entry.createWritable();
      await writer.write(
        '// 保留 Code 工程注释\r\n{schema:{version:2},characters:[{name:"安娜",type:"主角",children:[{name:"安娜",description:"嵌套同名角色",wordSegmentFilter:false,details:{skills:["剑术",{level:3}],optional:null,bound:Infinity}}]}]}\r\n',
      );
      await writer.close();
      store.state.workspaceId = name;
      store.setRootEntry({ kind: 'directory', name, path: name, webHandle: handle });
      await commands.executeCommand(
        'vscode.openWith',
        Uri.file(`${name}/角色.json5`),
        'andrea.roleJson5Editor',
      );
      await readDisk();
      ready.value = true;
      status.value = '真实工程已载入：characters 容器 / 嵌套同名角色 / JSON5 复杂值';
    });
    const undo = async () => {
      await getMonacoDocument(file.value!, 'plaintext').undo();
    };
    const redo = async () => {
      await getMonacoDocument(file.value!, 'plaintext').redo();
    };
    return () =>
      h('main', { style: 'height:100vh;display:flex;flex-direction:column;font:14px sans-serif' }, [
        h(CodeQuickInput),
        h(
          'header',
          { style: 'padding:10px;background:#e8edf4;display:flex;gap:12px;align-items:center' },
          [
            h('strong', status.value),
            h('button', { onClick: undo }, '撤销'),
            h('button', { onClick: redo }, '重做'),
            h('button', { onClick: readDisk }, '读取磁盘'),
            h(
              'button',
              {
                onClick: () =>
                  commands.executeCommand(
                    'vscode.openWith',
                    Uri.file(file.value!.path),
                    'andrea.roleJson5Editor',
                  ),
              },
              '角色表格',
            ),
          ],
        ),
        ready.value && file.value
          ? h('div', { style: 'flex:1;min-height:0' }, [h(EditorContainer, { file: file.value })])
          : null,
        h(
          'aside',
          {
            style:
              'height:160px;overflow:auto;border-top:1px solid #999;padding:8px;background:#f4f5f6',
          },
          [
            h('strong', '当前文档：'),
            h('pre', { id: 'current-text' }, file.value?.content ?? ''),
            h('strong', '上次读取的磁盘内容：'),
            h('pre', { id: 'disk-text' }, disk.value),
          ],
        ),
      ]);
  },
});
app
  .use(createPinia())
  .use(Quasar, { plugins: { Dialog, Notify } })
  .use(createI18n({ legacy: false, locale: 'zh-CN', messages }));
app.mount('#q-app');
