/** Actual OPFS comment metadata + original Code controller + two real Monaco views. */
import { createApp, h, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Dialog, Notify } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { useWorkspaceStore, type OpenFile } from '../../src/stores/workspace';
import {
  workspace,
  commands,
  attachCodeEditor,
  getCodeEditor,
  executeCodeCommandForFile,
  languages,
  Selection,
  Uri,
} from '../../src/services/codeApi';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { codeConfiguration, ConfigurationTarget } from '../../src/services/codeConfiguration';
import { createAnhCommentsHost } from '../../src/anh/comments';
import {
  loadDocumentComments,
  loadDeletedDocumentComments,
} from '../../src/services/commentsCompatibility';
import { registerLiteComments } from '../../../andrea-novel-helper/src/lite/comments';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import CommentsPanel from '../../src/components/DocumentCommentsPanel.vue';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

createApp({
  setup() {
    const left = ref<HTMLDivElement>(),
      right = ref<HTMLDivElement>(),
      file = ref<OpenFile>(),
      status = ref('正在创建真实 Code 格式工程…'),
      diagnostics = ref(''),
      disk = ref(''),
      metadata = ref('');
    const marks = ref<Record<string, number>>({}),
      errors = ref('');
    let append = () => {},
      replaceText = () => {},
      read = () => Promise.resolve(),
      add = () => Promise.resolve(),
      resolve = () => Promise.resolve(),
      reopen = () => Promise.resolve(),
      style = () => Promise.resolve(),
      closeRight = () => {},
      closeWorkspace = () => {};
    onMounted(async () => {
      try {
        const store = useWorkspaceStore(),
          name = `anh-comments-${Date.now()}`,
          rootHandle = await (
            await navigator.storage.getDirectory()
          ).getDirectoryHandle(name, { create: true });
        const root = { kind: 'directory' as const, name, path: name, webHandle: rootHandle };
        store.state.workspaceId = name;
        store.setRootEntry(root);
        const entry = await rootHandle.getFileHandle('正文.md', { create: true }),
          writer = await entry.createWritable();
        await writer.write('第一段：安娜记下手机上的灵感。\n\n第二段：回家继续在 Code 写作。');
        await writer.close();
        const configDir = await rootHandle.getDirectoryHandle('.vscode', { create: true }),
          settings = await (
            await configDir.getFileHandle('settings.json', { create: true })
          ).createWritable();
        await settings.write('{"AndreaNovelHelper.database.backend":"json"}');
        await settings.close();
        codeConfigurationRegistry.registerManifest('anh.fixture', {
          contributes: CODE_CONFIGURATION_CONTRIBUTIONS,
        });
        const doc = await workspace.openTextDocument(Uri.file(`${name}/正文.md`));
        file.value = store.state.openFiles.find((item) => item.path === doc.fileName);
        if (!file.value) throw new Error('未打开批注测试文档');
        const model = getMonacoDocument(file.value, 'markdown'),
          options = {
            model,
            theme: 'vs',
            fontSize: 16,
            minimap: { enabled: false },
            automaticLayout: true,
            wordWrap: 'on' as const,
          };
        const first = monaco.editor.create(left.value!, options),
          second = monaco.editor.create(right.value!, options);
        attachCodeEditor(first, () => file.value!);
        const secondFile = { ...file.value, editorInstanceId: 98002 };
        const rightAttach = attachCodeEditor(second, () => secondFile);
        for (const [label, instance] of [
          ['左侧', file.value.uid],
          ['右侧', 98002],
        ] as const) {
          const facade = getCodeEditor(instance)!,
            original = facade.setDecorations.bind(facade);
          facade.setDecorations = (type, ranges) => {
            original(type, ranges);
            if (
              'options' in type &&
              (type.options as vscode.DecorationRenderOptions).textDecoration
            )
              marks.value = { ...marks.value, [label]: ranges.length };
          };
        }
        languages.onDidChangeDiagnostics(() => {
          diagnostics.value =
            languages
              .getDiagnostics(doc.uri)
              .map((value) => value.message)
              .join('；') || '无批注诊断';
        });
        commands.registerCommand('_anh.host.comments', createAnhCommentsHost);
        registerLiteComments({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        first.setSelection(new monaco.Selection(1, 5, 1, 7));
        getCodeEditor(file.value.uid)!.selection = new Selection(0, 4, 0, 6);
        const run = async (id: string) => {
          try {
            await executeCodeCommandForFile(file.value!, id);
          } catch (error) {
            errors.value = String(error);
          }
        };
        add = () => run('andrea.comments.add');
        resolve = () => run('andrea.comments.resolve');
        reopen = () => run('andrea.comments.reopen');
        append = () => model.setValue('新增段落。\n' + model.getValue());
        replaceText = () => model.setValue('完全不同的新稿。');
        let mode = 'underline';
        style = async () => {
          mode = mode === 'underline' ? 'highlight' : 'underline';
          await codeConfiguration
            .getConfiguration('AndreaNovelHelper.comments', { root: store.state.rootEntry })
            .update('style.mode', mode, ConfigurationTarget.Workspace);
        };
        read = async () => {
          const data = await loadDocumentComments(root, '正文.md');
          const aggregate = data.docUuid
            ? await workspace.fs.readFile(
                Uri.file(`${name}/novel-helper/comments/content/${data.docUuid}.md`),
              )
            : new Uint8Array();
          disk.value = new TextDecoder().decode(aggregate);
          const deleted = await loadDeletedDocumentComments(root, '正文.md');
          const ids = [...data.threads, ...deleted.threads].map((thread) => thread.id);
          const raw = await Promise.all(
            ids.map(async (id) =>
              new TextDecoder().decode(
                await workspace.fs.readFile(
                  Uri.file(`${name}/novel-helper/comments/data/${id}.json`),
                ),
              ),
            ),
          );
          const index = data.docUuid
            ? new TextDecoder().decode(
                await workspace.fs.readFile(
                  Uri.file(`${name}/novel-helper/comments/${data.docUuid}.json`),
                ),
              )
            : '';
          metadata.value = `实际元数据：\n${raw.join('\n')}\n实际索引：\n${index}`;
        };
        closeRight = () => {
          rightAttach.dispose();
          second.dispose();
        };
        closeWorkspace = () => {
          store.setRootEntry(null);
          file.value = undefined;
        };
        status.value = '原 Code 批注控制器 / 双视图 / 真实 OPFS 工程';
      } catch (error) {
        errors.value = String(error);
      }
    });
    return () =>
      h('main', { style: 'font:14px sans-serif;padding:8px' }, [
        h(CodeQuickInput),
        h('strong', status.value),
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;margin:10px 0' }, [
          h('button', { onClick: () => add() }, '原命令添加批注'),
          h('button', { onClick: append }, '原文前插一段'),
          h('button', { onClick: replaceText }, '替换全文以触发清理'),
          h('button', { onClick: () => resolve() }, '原命令解决'),
          h('button', { onClick: () => reopen() }, '原命令重开'),
          h('button', { onClick: () => style() }, '切换批注样式'),
          h('button', { onClick: () => read() }, '读取批注文件'),
          h('button', { onClick: closeRight }, '关闭右侧'),
          h('button', { onClick: closeWorkspace }, '关闭工程'),
        ]),
        h('p', { id: 'marks' }, JSON.stringify(marks.value)),
        h('p', { id: 'diagnostics' }, diagnostics.value),
        h('p', { style: 'color:red' }, errors.value),
        h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px;height:260px' }, [
          h('div', { ref: left, style: 'border:1px solid #aaa;min-width:0' }),
          h('div', { ref: right, style: 'border:1px solid #aaa;min-width:0' }),
        ]),
        file.value ? h(CommentsPanel, { file: file.value }) : null,
        h('pre', { id: 'disk', style: 'white-space:pre-wrap' }, disk.value),
        h('pre', { style: 'white-space:pre-wrap' }, metadata.value),
      ]);
  },
})
  .use(createPinia())
  .use(Quasar, { plugins: { Dialog, Notify } })
  .mount('#q-app');
