/** Development fixture: actual Monaco, Code providers and Lite Editor navigation APIs. */
import { createApp, h, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import type * as vscode from 'vscode';
import * as monaco from 'monaco-editor';
import '@vscode/codicons/dist/codicon.css';
import '../../src/css/app.scss';
import { workspace, attachCodeEditor, getCodeEditor } from '../../src/services/codeApi';
import { bindCodeEditorNavigation } from '../../src/services/codeEditorNavigation';
import { useWorkspaceStore, type OpenFile } from '../../src/stores/workspace';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import {
  scanObsidianContent,
  stripKnownExtension,
} from '../../../andrea-novel-helper/src/compat-core/obsidian';
import { registerPortableObsidianCompat } from '../../../andrea-novel-helper/src/language/portableObsidianCompat';

createApp({
  setup() {
    const target = ref<HTMLDivElement>(),
      status = ref('加载中'),
      content = ref('');
    let editor: monaco.editor.IStandaloneCodeEditor;
    let current: OpenFile;
    let attachment: vscode.Disposable | undefined;
    let files: OpenFile[];
    const sourceText = '# 灵感\n[[Chapters/B#终点|别名]]\n![[Chapters/B#终点]]\n#阵营/安娜';
    const select = (file: OpenFile) => {
      attachment?.dispose();
      current = file;
      editor.setModel(getMonacoDocument(file, 'markdown'));
      attachment = attachCodeEditor(editor, () => current);
      status.value = file.path;
      content.value = editor.getValue();
      editor.focus();
    };
    const scenario = (text: string, column: number) => {
      select(files[0]!);
      editor.getModel()!.setValue(text);
      editor.setPosition({ lineNumber: 1, column });
      editor.trigger('fixture', 'editor.action.triggerSuggest', {});
    };
    onMounted(async () => {
      const store = useWorkspaceStore();
      const root = { kind: 'directory' as const, path: '/wiki-fixture', name: '双链工程' };
      store.state.rootEntry = root;
      files = [
        { uid: 91001, path: root.path + '/a.md', name: 'a.md', content: sourceText },
        {
          uid: 91002,
          path: root.path + '/Chapters/B.md',
          name: 'B.md',
          content: '# 开场\r\n\r\n## 终点\r\n正文。',
        },
        { uid: 91003, path: root.path + '/Other/B.md', name: 'B.md', content: '# 另一个' },
      ].map((file) => ({ ...file, savedContent: file.content, workspaceRoot: root }));
      store.state.openFiles = files;
      for (const file of files) await workspace.openTextDocument(monaco.Uri.file(file.path));
      const subscriptions: vscode.Disposable[] = [];
      const findFile = (uri: vscode.Uri) =>
        files.find((file) => monaco.Uri.file(file.path).toString() === uri.toString());
      const index = {
        getWikiFiles: () => Promise.resolve(files.map((file) => monaco.Uri.file(file.path))),
        resolveWikiFileByName: (name: string) =>
          Promise.resolve(files.find((file) => stripKnownExtension(file.name) === name)?.path).then(
            (path) => (path ? monaco.Uri.file(path) : undefined),
          ),
        getTags: () => Promise.resolve(['#阵营/安娜']),
        getHeadings: (uri: vscode.Uri) =>
          Promise.resolve(scanObsidianContent(findFile(uri)?.savedContent ?? '').headings),
        isIndexableUri: () => true,
      };
      registerPortableObsidianCompat({ subscriptions } as vscode.ExtensionContext, () => ({
        isCurrent: () => true,
        enabled: () => true,
        getIndex: () => Promise.resolve(index),
        pathKey: (uri) => uri.toString(),
        resolvePath: (base, value) => Promise.resolve(monaco.Uri.joinPath(base, value)),
        existsFile: (uri) => Promise.resolve(!!findFile(uri)),
      }));
      editor = monaco.editor.create(target.value!, {
        theme: 'vs-dark',
        fontSize: 17,
        automaticLayout: true,
        minimap: { enabled: false },
        wordBasedSuggestions: 'off',
      });
      editor.onDidChangeModelContent(() => {
        content.value = editor.getValue();
      });
      editor.onDidChangeCursorPosition((event) => {
        status.value = `${current.path} · ${event.position.lineNumber}:${event.position.column}`;
      });
      bindCodeEditorNavigation(async (uri, options) => {
        const doc = await workspace.openTextDocument(uri);
        const file = files.find((file) => file.path === doc.fileName)!;
        select(file);
        const facade = getCodeEditor(current.uid)!;
        if (options.selection)
          editor.setSelection(
            new monaco.Range(
              options.selection.start.line + 1,
              options.selection.start.character + 1,
              options.selection.end.line + 1,
              options.selection.end.character + 1,
            ),
          );
        return facade;
      });
      select(files[0]!);
      editor.setPosition({ lineNumber: 2, column: 5 });
    });
    return () =>
      h('main', { style: 'padding:16px;background:#1b1f26;color:#dfe3ea;min-height:100vh' }, [
        h('h1', { style: 'font-size:21px' }, 'Code 双链 → Lite Editor'),
        h('p', '共享双链、标题、标签补全；真实 Monaco F12 / 打开链接。内存工程夹具。'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
          h(
            'button',
            {
              onClick: () => {
                select(files[0]!);
                editor.getModel()!.setValue(sourceText);
                editor.setPosition({ lineNumber: 2, column: 5 });
              },
            },
            '恢复双链',
          ),
          h(
            'button',
            {
              onClick: () => {
                editor.focus();
                editor.trigger('fixture', 'editor.action.openLink', {});
              },
            },
            '打开光标双链',
          ),
          h('button', { onClick: () => scenario('[[Chapters/B#终|别名]]', 15) }, '标题补全'),
          h('button', { onClick: () => scenario('[[B]]', 4) }, '同名文件补全'),
          h('button', { onClick: () => scenario('正文 #阵营。', 7) }, '标签补全'),
          h(
            'button',
            {
              onClick: () => {
                editor.focus();
                editor.trigger('fixture', 'undo', {});
              },
            },
            '撤销',
          ),
        ]),
        h('div', { ref: target, style: 'height:400px;margin-top:12px;border:1px solid #555' }),
        h('p', { role: 'status' }, status.value),
        h('pre', { 'aria-label': '文档实际内容', style: 'white-space:pre-wrap' }, content.value),
      ]);
  },
})
  .use(createPinia())
  .mount('#q-app');
