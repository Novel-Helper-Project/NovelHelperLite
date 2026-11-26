/** Real Monaco split editors + standard Code events/diagnostics + the original shared controller. */
import { createApp, h, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Notify } from 'quasar';
import 'quasar/dist/quasar.css';
import '../../src/css/app.scss';
import type * as vscode from 'vscode';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { EventEmitter, type Role } from '@anh/compat-core';
import {
  attachCodeEditor,
  getCodeEditor,
  commands,
  languages,
  workspace,
} from '../../src/services/codeApi';
import type { CodeDecorationType } from '../../src/services/codeDecorations';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { AnhRoleSearch } from '../../src/anh/roleSearch';
import { registerLiteRoleDecorations } from '../../../andrea-novel-helper/src/lite/roleDecorations';
import { resolveRoleUsageRanges } from '../../../andrea-novel-helper/src/utils/portableRoleUsage';
import type { LiteRoleDecorationsHost } from '../../../andrea-novel-helper/src/lite/roleDecorations';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

createApp({
  setup() {
    const leftTarget = ref<HTMLDivElement>(),
      rightTarget = ref<HTMLDivElement>(),
      status = ref('载入中'),
      diagnosticText = ref(''),
      appliedText = ref(''),
      closed = ref(false);
    let refresh = () => {},
      append = () => {},
      protect = () => {},
      unsupported = () => {},
      recolor = () => {},
      closeRight = () => {};
    onMounted(async () => {
      const store = useWorkspaceStore(),
        root = { kind: 'directory' as const, path: '/decoration-fixture', name: '高亮工程' };
      store.state.rootEntry = root;
      const file = {
        uid: 92001,
        path: `${root.path}/chapter.md`,
        name: 'chapter.md',
        content: '安娜走进北城。 坏词\n#手机灵感 #abc #绑定\n\n在任意一侧编辑，两边同步更新。',
        savedContent: '',
        workspaceRoot: root,
      };
      store.state.openFiles = [file];
      const document = await workspace.openTextDocument(monaco.Uri.file(file.path)),
        model = getMonacoDocument(store.state.openFiles[0]!, 'markdown');
      const options: monaco.editor.IStandaloneEditorConstructionOptions = {
        model,
        theme: 'vs-dark',
        fontSize: 18,
        minimap: { enabled: false },
        automaticLayout: true,
        wordWrap: 'on',
      };
      const left = monaco.editor.create(leftTarget.value!, options),
        right = monaco.editor.create(rightTarget.value!, options);
      attachCodeEditor(left, () => store.state.openFiles[0]!);
      const rightFile = { ...store.state.openFiles[0]!, editorInstanceId: 92002 };
      const rightAttachment = attachCodeEditor(right, () => rightFile);
      const applied = new Map<string, string>();
      for (const [label, uid] of [
        ['左侧', 92001],
        ['右侧', 92002],
      ] as const) {
        const facade = getCodeEditor(uid)!,
          original = facade.setDecorations.bind(facade);
        facade.setDecorations = (type, ranges) => {
          original(type, ranges);
          const options = (type as unknown as CodeDecorationType).options;
          if (options.fontWeight || options.fontStyle) {
            applied.set(
              label,
              `${label}：${typeof options.color === 'string' ? options.color : (options.color?.id ?? '默认色')} / ${options.fontStyle ?? options.fontWeight}`,
            );
            appliedText.value = [...applied.values()].join('；');
          }
        };
      }
      let roles: Role[] = [
        {
          name: '安娜',
          type: '主角',
          uuid: 'hero',
          lookupKeys_boundTags: ['#绑定'],
          style: { color: '#ffd700', bold: true },
        },
        {
          name: '背景',
          type: '正则表达式',
          regex: '安娜走进北城',
          style: { backgroundColor: '#214b50' },
        },
        { name: '坏词', type: '敏感词', fixes: ['替换词'], color: '#ff8999' },
      ];
      let revision = 1,
        threshold = 50000,
        fileTypes = ['markdown'];
      let search = new AnhRoleSearch(roles, { enableWordSegmentFilter: false });
      const changes = new EventEmitter<void>(),
        settings: Record<string, unknown> = {
          defaultColor: '#c4b5fd',
          'sensitiveWords.warningLevel': 'warning',
        };
      const host: LiteRoleDecorationsHost = {
        snapshot: () => ({
          roles,
          key: revision,
          isCurrent: () => true,
          configuration: {
            get: <T>(key: string, fallback?: T) =>
              (key === 'hugeFile.thresholdBytes'
                ? threshold
                : key === 'supportedFileTypes'
                  ? fileTypes
                  : (settings[key] ?? fallback)) as T,
          },
        }),
        async collect(document, text, _snapshot, token) {
          const abort = new AbortController(),
            listener = token.onCancellationRequested(() => abort.abort());
          try {
            return resolveRoleUsageRanges(document, await search.search(text, abort.signal), text);
          } finally {
            listener.dispose();
          }
        },
        isSensitiveDefinition: () => false,
        error: (error) => {
          console.error(error);
          status.value = String(error);
        },
        updated: (event) => {
          status.value = `共享控制器：${event.rolesHighlighted} 个角色，${event.ranges} 处匹配；${closed.value ? '一个' : '两个'}视图`;
        },
        onDidChangeSources: changes.event,
        dispose() {
          search.dispose();
          changes.dispose();
        },
      };
      commands.registerCommand('_anh.host.roleDecorations', () => host);
      languages.onDidChangeDiagnostics(() => {
        diagnosticText.value =
          languages
            .getDiagnostics(document.uri)
            .map((diagnostic) => diagnostic.message)
            .join('\n') || '无敏感词诊断';
      });
      await registerLiteRoleDecorations({ subscriptions: [] } as unknown as vscode.ExtensionContext)
        .ready;
      refresh = () => {
        threshold = 50000;
        fileTypes = ['markdown'];
        changes.fire();
        status.value = '正在恢复高亮…';
      };
      protect = () => {
        threshold = 1;
        changes.fire();
        status.value = '大文件保护：高亮和敏感词诊断已清除';
      };
      unsupported = () => {
        fileTypes = ['typescript'];
        changes.fire();
        status.value = '不支持的文件类型：装饰和诊断已清除';
      };
      append = () => model.setValue(model.getValue() + '\n安娜又记下一条手机灵感。 坏词');
      recolor = () => {
        roles = roles.map((role) =>
          role.uuid === 'hero' ? { ...role, style: { color: '#73d9ff', italic: true } } : role,
        );
        search.dispose();
        search = new AnhRoleSearch(roles, { enableWordSegmentFilter: false });
        revision++;
        changes.fire();
      };
      closeRight = () => {
        if (closed.value) return;
        rightAttachment.dispose();
        right.dispose();
        closed.value = true;
        status.value = '右侧视图关闭；左侧诊断继续保留';
      };
    });
    return () =>
      h('main', { style: 'background:#171921;color:#eee;padding:20px;min-height:100vh' }, [
        h('h1', { style: 'font-size:22px' }, 'Code 共享高亮控制器：分屏与诊断'),
        h('p', '同一份角色／标签装饰与敏感词规则，通过标准编辑器事件驱动。'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin:16px 0' }, [
          ...[
            ['增加正文', () => append()],
            ['角色改色', () => recolor()],
            ['启用大文件保护', () => protect()],
            ['不支持的类型', () => unsupported()],
            ['恢复高亮', () => refresh()],
            ['关闭右侧分屏', () => closeRight()],
          ].map(([label, action]) =>
            h('button', { onClick: action as () => void }, label as string),
          ),
        ]),
        h('p', { role: 'status' }, status.value),
        h('p', { 'aria-label': '装饰应用状态' }, appliedText.value),
        h('section', { style: 'display:flex;gap:12px;height:420px' }, [
          h('div', {
            ref: leftTarget,
            'aria-label': '左侧编辑器',
            style: 'width:50%;border:1px solid #555',
          }),
          h(
            'div',
            {
              ref: rightTarget,
              'aria-label': '右侧编辑器',
              style: 'width:50%;border:1px solid #555',
            },
            closed.value ? '右侧已关闭' : undefined,
          ),
        ]),
        h(
          'pre',
          { 'aria-label': '敏感词诊断', style: 'padding:16px;white-space:pre-wrap' },
          diagnosticText.value,
        ),
      ]);
  },
})
  .use(createPinia())
  .use(Quasar, { plugins: { Notify } })
  .mount('#q-app');
