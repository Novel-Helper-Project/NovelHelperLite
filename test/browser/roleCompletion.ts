/** Development-only fixture using the real Monaco adapter and original Code provider. */
import { createApp, h, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import * as monaco from 'monaco-editor';
import { Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@vscode/codicons/dist/codicon.css';
import '../../src/css/app.scss';
import {
  languages,
  workspace,
  CompletionItem,
  CompletionItemKind,
  SnippetString,
  CompletionList,
} from '../../src/services/codeApi';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { buildAnhRoleMarkdown } from '../../src/anh/roleMarkdown';
import { segmentCompletionText, containsCompletionPrefix } from '@anh/compat-core';
import { createPortableRoleCompletionProvider } from '../../../andrea-novel-helper/src/Provider/portableRoleCompletion';
const roles = [
  {
    name: '安娜',
    type: '主角',
    aliases: ['Anna'],
    description: '一、冷静\n二、勇敢',
    affiliation: '北方',
    lookupKeys_pinyin: ['anna'],
  },
  { name: '坏词', type: '敏感词', fixes: ['安宁'] },
];
const provider = createPortableRoleCompletionProvider({
  getRoles: () => roles,
  segmentText: (text) => segmentCompletionText(text),
  containsPrefix: (target, prefix, type) =>
    containsCompletionPrefix(target, prefix, type, segmentCompletionText),
  roleMarkdown: buildAnhRoleMarkdown,
});
languages.registerCompletionItemProvider(
  { language: 'markdown', scheme: 'untitled' },
  provider,
  '@',
);
languages.registerCompletionItemProvider('markdown', {
  provideCompletionItems() {
    const item = new CompletionItem('示例片段', CompletionItemKind.Snippet);
    item.insertText = new SnippetString('角色：${1:姓名}，灵感：${2:内容}。$0');
    return new CompletionList([item]);
  },
});
createApp({
  setup() {
    const target = ref<HTMLDivElement>(),
      content = ref('载入中');
    let editor: monaco.editor.IStandaloneCodeEditor | undefined;
    const suggest = () => {
      editor?.focus();
      editor?.trigger('fixture', 'editor.action.triggerSuggest', {});
    };
    onMounted(async () => {
      await codeConfiguration
        .getConfiguration('AndreaNovelHelper')
        .update('completion.triggerMode', 'symbolStartsWith', 1);
      await codeConfiguration.getConfiguration('AndreaNovelHelper').update('minChars', 1, 1);
      const document = await workspace.openTextDocument({ language: 'markdown', content: '@安' });
      const file = useWorkspaceStore().state.openFiles.find(
        (file) => file.path === document.fileName,
      )!;
      const model = getMonacoDocument(file, document.languageId);
      editor = monaco.editor.create(target.value!, {
        model,
        theme: 'vs-dark',
        fontSize: 18,
        minimap: { enabled: false },
        automaticLayout: true,
        wordBasedSuggestions: 'off',
      });
      content.value = document.getText();
      model.onDidChangeContent(() => {
        content.value = model.getValue();
      });
      editor.setPosition({ lineNumber: 1, column: 3 });
    });
    return () =>
      h(
        'main',
        { style: 'padding:20px;background:#1b1f26;color:#dfe3ea;max-width:900px;margin:auto;' },
        [
          h('h1', { style: 'font-size:22px;line-height:1.5' }, '原版 Code 角色补全 → Lite Editor'),
          h('p', '开发夹具：验证原版候选筛选、替换范围、说明与 Monaco 片段。'),
          h('button', { onClick: suggest }, '显示补全'),
          h(
            'button',
            {
              onClick: () => {
                editor?.getModel()?.setValue('');
                editor?.setPosition({ lineNumber: 1, column: 1 });
                suggest();
              },
            },
            '测试片段',
          ),
          h('div', { ref: target, style: 'height:460px;margin-top:12px;border:1px solid #444' }),
          h('output', { 'aria-label': '当前文档内容' }, content.value),
        ],
      );
  },
})
  .use(createPinia())
  .use(Quasar)
  .mount('#q-app');
