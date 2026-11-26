/** Real browser-private files through the Web adapter, standard Code APIs and Monaco renderers. */
import { createApp, h, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '../../src/css/app.scss';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import {
  attachCodeEditor,
  getCodeEditor,
  Hover,
  languages,
  Range,
  workspace,
} from '../../src/services/codeApi';
import { createTextEditorDecorationType } from '../../src/services/codeDecorations';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { buildAnhRoleMarkdown } from '../../src/anh/roleMarkdown';
import CodeMarkdown from '../../src/components/CodeMarkdown.vue';
import { MarkdownString } from '../../src/services/codeRuntimePrimitives';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
createApp({
  setup() {
    const target = ref<HTMLDivElement>(),
      content = ref(new MarkdownString('正在创建验收文件…'));
    const status = ref('载入中');
    let editor: monaco.editor.IStandaloneCodeEditor | undefined;
    let showDecoration = () => {};
    const store = useWorkspaceStore();
    onMounted(async () => {
      const privateRoot = await navigator.storage.getDirectory();
      const name = `anh-image-fixture-${Date.now()}`;
      const handle = await privateRoot.getDirectoryHandle(name, { create: true });
      const roles = await handle.getDirectoryHandle('角色', { create: true });
      const images = await handle.getDirectoryHandle('图片', { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, text: string) => {
        const file = await dir.getFileHandle(name, { create: true });
        const writer = await file.createWritable();
        await writer.write(text);
        await writer.close();
      };
      await write(
        images,
        '头像 一.svg',
        '<svg xmlns="http://www.w3.org/2000/svg" width="176" height="112" viewBox="0 0 176 112"><rect width="176" height="112" rx="12" fill="#24495b"/><circle cx="88" cy="35" r="20" fill="#eec9a7"/><path d="M49 91c0-33 78-33 78 0" fill="#9bcaaf"/><text x="88" y="106" text-anchor="middle" fill="white" font-size="12">ANH · 安娜</text></svg>',
      );
      await write(roles, '人物.md', '# 安娜\n\n![头像](../图片/头像%20一.svg)');
      const root = { kind: 'directory' as const, name, path: name, webHandle: handle };
      store.state.workspaceId = name;
      store.setRootEntry(root);
      const file = store.loadDocument({
        path: `${name}/正文.md`,
        name: '正文.md',
        content: '安娜',
        savedContent: '安娜',
        workspaceRoot: root,
      })!;
      store.openFileInGroup(file.uid);
      const document = await workspace.openTextDocument(monaco.Uri.file(file.path));
      const model = getMonacoDocument(file, 'markdown');
      editor = monaco.editor.create(target.value!, {
        model,
        theme: 'vs-dark',
        fontSize: 24,
        automaticLayout: true,
        minimap: { enabled: false },
        hover: { enabled: true, delay: 100 },
      });
      attachCodeEditor(editor, () => file);
      content.value = buildAnhRoleMarkdown({
        name: '安娜',
        type: '角色',
        sourcePath: monaco.Uri.file(`${name}/角色/人物.md`).fsPath,
        description: '![头像](../图片/头像%20一.svg)\n\n同一工程里的中文路径与空格。',
      });
      const hover = languages.registerHoverProvider('markdown', {
        provideHover: () => new Hover(content.value, new Range(0, 0, 0, 2)),
      });
      languages.registerCompletionItemProvider('markdown', {
        provideCompletionItems: () => [{ label: '安娜', documentation: content.value }],
      });
      const type = createTextEditorDecorationType({ textDecoration: 'underline' });
      showDecoration = () => {
        hover.dispose();
        getCodeEditor(file.uid)?.setDecorations(type, [
          { range: new Range(0, 0, 0, 2), hoverMessage: content.value },
        ]);
        status.value = '仅保留标准装饰提示；独立 HoverProvider 已释放';
      };
      // Reads should not add a binary tab/model beside the single original text document.
      status.value = `工程已加载；${store.state.openFiles.length} 个文本文件；${document.uri.scheme} 资源`;
    });
    return () =>
      h(
        'main',
        {
          style:
            'max-width:1100px;margin:auto;padding:24px;color:#e5e7eb;background:#171b25;min-height:100vh',
        },
        [
          h('h1', { style: 'font-size:24px' }, 'Code 工程里的角色图片'),
          h('p', '使用浏览器真实 OPFS 文件与现有 Web 文件适配器；未替换文件读取 API。'),
          h('p', { id: 'image-status' }, status.value),
          h('div', { style: 'display:flex;gap:10px;margin:16px 0;flex-wrap:wrap' }, [
            h(
              'button',
              {
                onClick: () => {
                  editor?.focus();
                  editor?.setPosition({ lineNumber: 1, column: 2 });
                  editor?.trigger('fixture', 'editor.action.showHover', {});
                },
              },
              '显示角色悬浮提示',
            ),
            h(
              'button',
              {
                onClick: () => {
                  editor?.focus();
                  editor?.setPosition({ lineNumber: 1, column: 3 });
                  editor?.trigger('fixture', 'editor.action.triggerSuggest', {});
                },
              },
              '显示角色补全',
            ),
            h(
              'button',
              {
                onMousedown: (event: MouseEvent) => event.preventDefault(),
                onClick: () => editor?.trigger('fixture', 'toggleSuggestionDetails', {}),
              },
              '展开补全文档',
            ),
            h('button', { onClick: showDecoration }, '加入装饰提示'),
            h(
              'button',
              {
                onClick: () => {
                  store.setRootEntry(null);
                  status.value = '已关闭工程；图片不得继续从旧工程读取';
                },
              },
              '关闭工程',
            ),
          ]),
          h('div', { style: 'display:grid;grid-template-columns:340px 1fr;gap:24px' }, [
            h('section', { style: 'border:1px solid #485163;padding:16px;border-radius:8px' }, [
              h('h2', { style: 'font-size:18px;margin-top:0' }, '侧栏角色说明'),
              h(CodeMarkdown, { content: content.value }),
            ]),
            h('section', [
              h('h2', { style: 'font-size:18px;margin-top:0' }, '原生 Monaco 悬浮／补全文档'),
              h('div', { ref: target, style: 'height:600px;border:1px solid #485163' }),
            ]),
          ]),
        ],
      );
  },
})
  .use(createPinia())
  .use(Quasar, { config: { dark: true } })
  .mount('#q-app');
