/** Development-only fixture. Mounts real Lite Editor components and Code-owned role content. */
import { createApp, h, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@quasar/extras/mdi-v7/mdi-v7.css';
import '../../src/css/app.scss';
import CodeTreeViewsPanel from '../../src/components/CodeTreeViewsPanel.vue';
import { createCodeTreeView, type CodeTreeView } from '../../src/services/codeTreeViews';
import { commands, MarkdownString } from '../../src/services/codeApi';
import { buildAnhRoleMarkdown } from '../../src/anh/roleMarkdown';
const clicked = ref('等待命令链接');
commands.registerCommand('test.markdown.link', (...args) => {
  clicked.value = JSON.stringify(args);
});
const role = {
  name: '安娜',
  type: '主角',
  description: '一、冷静\n二、勇敢',
  affiliation: '北方',
  aliases: ['Anna', '小安'],
  fixes: ['安娜·李'],
  style: { color: '#a5b4fc', backgroundColor: '#24304a', bold: true, underline: true },
  sourcePath: 'C:\\book\\novel-helper\\人物.md',
  packagePath: 'novel-helper/角色',
  生平: '**出生**于北城。\n\n- 旅行\n- 记录',
  lookupKeys_boundTags: ['角色/安娜'],
};
const markdown = buildAnhRoleMarkdown(role);
const command = 'command:test.markdown.link?' + encodeURIComponent(JSON.stringify(['人物', 2]));
const message = new MarkdownString(
  markdown.value + `\n\n[允许的命令](${command}) · [未授权命令](command:test.other)`,
  true,
);
message.isTrusted = { enabledCommands: ['test.markdown.link'] };
const provider = {
  getChildren: () => [role],
  getTreeItem: () => ({ label: '安娜', tooltip: markdown, collapsibleState: 0 }),
};
// The host also supports Markdown view messages beyond the stable Code string-only API.
const view = createCodeTreeView('test-role-markdown', {
  treeDataProvider: provider,
}) as unknown as CodeTreeView<typeof role>;
view.title = 'Code 共用角色说明';
view.message = message;
createApp({
  render: () =>
    h(
      'main',
      { style: 'padding:16px; max-width:600px; margin:auto; background:#1b1f26; color:#dfe3ea' },
      [
        h('h1', { style: 'font-size:20px;line-height:1.5' }, '角色说明与标准 MarkdownString'),
        h('output', { 'aria-label': '命令执行结果' }, clicked.value),
        h(CodeTreeViewsPanel, { active: true }),
      ],
    ),
})
  .use(createPinia())
  .use(Quasar, { config: { dark: true } })
  .mount('#q-app');
