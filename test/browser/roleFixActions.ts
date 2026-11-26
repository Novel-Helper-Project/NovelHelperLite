/** Real Monaco menus/bulk edits/undo and QuickInput, running the Code-owned provider. */
import { createApp, h, onMounted, ref, watch } from 'vue';
import { createPinia } from 'pinia';
import { Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@vscode/codicons/dist/codicon.css';
import '../../src/css/app.scss';
import type * as vscode from 'vscode';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { type Role, Range } from '@anh/compat-core';
import { attachCodeEditor, workspace, languages, Diagnostic } from '../../src/services/codeApi';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { useWorkspaceStore } from '../../src/stores/workspace';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import { quickInput } from '../../src/services/codeQuickInput';
import { AnhRoleSearch } from '../../src/anh/roleSearch';
import { resolveRoleUsageRanges } from '../../../andrea-novel-helper/src/utils/portableRoleUsage';
import {
  PortableRoleFixActions,
  registerPortableRoleFixActions,
} from '../../../andrea-novel-helper/src/Provider/portableRoleFixActions';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
const initial = '😀小安 坏词\n在两侧任意编辑；替换与撤销同步更新。';
createApp({
  setup() {
    const leftTarget = ref<HTMLDivElement>(),
      rightTarget = ref<HTMLDivElement>(),
      text = ref('载入中'),
      status = ref('载入中'),
      stalePicker = ref(false);
    let sensitive = () => {},
      alias = () => {},
      reset = () => {},
      undo = () => {};
    onMounted(async () => {
      const store = useWorkspaceStore(),
        root = { kind: 'directory' as const, path: '/fix-actions-fixture', name: '修复验收工程' };
      store.state.rootEntry = root;
      const file = store.loadDocument({
        path: `${root.path}/chapter.md`,
        name: 'chapter.md',
        content: initial,
        savedContent: initial,
        workspaceRoot: root,
      })!;
      store.openFileInGroup(file.uid);
      const leftTab = store.getGroupFiles(store.state.editorGroups.activeGroupId)[0]!;
      const rightGroup = store.splitEditorGroup(
        store.state.editorGroups.activeGroupId,
        'right',
        true,
      )!;
      store.openFileInGroup(file.uid, rightGroup);
      const rightTab = store.getGroupFiles(rightGroup)[0]!;
      const document = await workspace.openTextDocument(monaco.Uri.file(file.path)),
        model = getMonacoDocument(file, 'markdown');
      const options: monaco.editor.IStandaloneEditorConstructionOptions = {
        model,
        theme: 'vs-dark',
        fontSize: 20,
        minimap: { enabled: false },
        automaticLayout: true,
        wordWrap: 'on',
      };
      const left = monaco.editor.create(leftTarget.value!, options),
        right = monaco.editor.create(rightTarget.value!, options);
      attachCodeEditor(left, () => leftTab);
      attachCodeEditor(right, () => rightTab);
      const roles: Role[] = [
        {
          name: '安娜',
          type: '主角',
          aliases: ['小安', 'Anna', '阿娜', '安安'],
          fixs: ['安娜·李'],
        },
        { name: '坏词', type: '敏感词', fixes: ['好词', '佳词', '善词'] },
      ];
      const search = new AnhRoleSearch(roles, { enableWordSegmentFilter: false });
      const provider = new PortableRoleFixActions({
        async getHits(doc, _range, token) {
          const version = doc.version,
            content = doc.getText();
          const hits = resolveRoleUsageRanges(
            doc,
            await search.search(content),
            content,
          ).hoverEntries;
          return {
            hits,
            isCurrent: () =>
              !token.isCancellationRequested && doc.version === version && !doc.isClosed,
          };
        },
      });
      registerPortableRoleFixActions(
        { subscriptions: [] } as unknown as vscode.ExtensionContext,
        provider,
      );
      const diagnostics = languages.createDiagnosticCollection('ANH fixture');
      const refresh = () => {
        text.value = model.getValue();
        const start = text.value.indexOf('坏词');
        diagnostics.set(
          document.uri,
          start < 0
            ? []
            : [
                Object.assign(
                  new Diagnostic(
                    new Range(document.positionAt(start), document.positionAt(start + 2)),
                    '敏感词：坏词',
                    1,
                  ),
                  { anhFixs: ['好词', '佳词', '善词'], anhSensitiveWord: '坏词', source: 'ANH' },
                ),
              ],
        );
      };
      model.onDidChangeContent(refresh);
      refresh();
      const menu = (word: string) => {
        const start = model.getValue().indexOf(word);
        if (start < 0) return;
        left.focus();
        left.setPosition(model.getPositionAt(start + 1));
        left.trigger('fixture', 'editor.action.quickFix', {});
      };
      sensitive = () => menu('坏词');
      alias = () => menu('小安');
      reset = () => {
        model.setValue(initial);
        status.value = '正文已恢复';
      };
      undo = () => {
        left.focus();
        left.trigger('fixture', 'undo', {});
      };
      watch(
        quickInput,
        (request) => {
          if (request && stalePicker.value) {
            stalePicker.value = false;
            model.setValue('新正文：选择框打开期间已编辑。');
            status.value = '正文已变化；此时选择旧别名应保持新正文';
          }
        },
        { flush: 'post' },
      );
      status.value = 'Code 原版 Provider → 标准 CodeAction → Monaco 原生编辑与撤销';
    });
    return () =>
      h('main', { style: 'background:#171921;color:#eee;padding:22px;min-height:100vh' }, [
        h('h1', { style: 'font-size:22px' }, 'Code 原版角色修复与别名切换'),
        h('p', '敏感词上按 Ctrl+.；角色上可直接切换主名／别名，或打开原版选择框。'),
        h('div', { style: 'display:flex;gap:10px;margin:18px 0' }, [
          ...[
            ['敏感词菜单', () => sensitive()],
            ['别名菜单', () => alias()],
            ['撤销', () => undo()],
            ['恢复正文', () => reset()],
          ].map(([label, action]) =>
            h('button', { onClick: action as () => void }, label as string),
          ),
          h('label', [
            h('input', {
              type: 'checkbox',
              checked: stalePicker.value,
              onChange: (event: Event) => {
                stalePicker.value = (event.target as HTMLInputElement).checked;
              },
            }),
            '下次选择期间修改正文',
          ]),
        ]),
        h('p', { role: 'status' }, status.value),
        h('section', { style: 'display:flex;gap:14px;height:360px' }, [
          h('div', { ref: leftTarget, style: 'width:50%;border:1px solid #555' }),
          h('div', { ref: rightTarget, style: 'width:50%;border:1px solid #555' }),
        ]),
        h(
          'pre',
          { 'aria-label': '当前正文', style: 'padding:18px;white-space:pre-wrap' },
          text.value,
        ),
        h(CodeQuickInput),
      ]);
  },
})
  .use(createPinia())
  .use(Quasar)
  .mount('#q-app');
