import { createApp, h, nextTick, onMounted, ref } from 'vue';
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
  window as codeWindow,
  Uri,
  attachCodeEditor,
  activateCodeEditor,
} from '../../src/services/codeApi';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { editorInstanceId } from '../../src/services/editorTabIdentity';
import { statusBarItems } from '../../src/services/codeStatusBar';
import { codeConfiguration } from '../../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { registerLiteDocumentContext } from '../../../andrea-novel-helper/src/lite/documentContext';
import { registerLiteDocumentRoles } from '../../../andrea-novel-helper/src/lite/documentRoles';
import { registerLiteWritingStats } from '../../../andrea-novel-helper/src/lite/writingStats';
import {
  getEffectiveSourceDocument,
  onDidChangeSourceDocument,
} from '../../../andrea-novel-helper/src/context/effectiveDocument';
import { commentDocumentRedirect } from '../../../andrea-novel-helper/src/context/commentRedirect';
import { createAnhRoleTreeHost } from '../../src/anh/roleTree';
import { createAnhWritingStatsHost } from '../../src/anh/writingStats';
import MilkdownEditorWrapper from '../../src/components/editors/MilkdownEditorWrapper.vue';
import CodeTreeViewsPanel from '../../src/components/CodeTreeViewsPanel.vue';
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
createApp({
  setup() {
    const left = ref<HTMLDivElement>(),
      rightFile = ref<OpenFile>(),
      current = ref('初始化…'),
      error = ref(''),
      disk = ref('');
    const tabs = ref('');
    const rebuildRichView = async () => {
      const source = rightFile.value;
      if (!source) return;
      for (let index = 0; index < 3; index++) {
        rightFile.value = undefined;
        await nextTick();
        rightFile.value = source;
        await nextTick();
      }
    };
    let leftFocus = () => {},
      rightFocus = () => {},
      comment = () => {},
      close = () => {},
      save = () => Promise.resolve(),
      undo = () => Promise.resolve(),
      redo = () => Promise.resolve();
    onMounted(async () => {
      try {
        const store = useWorkspaceStore(),
          name = `anh-source-${Date.now()}`;
        const handle = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle(name, { create: true });
        const root = { kind: 'directory' as const, name, path: name, webHandle: handle };
        store.state.workspaceId = name;
        store.setRootEntry(root);
        const write = async (dir: FileSystemDirectoryHandle, file: string, value: string) => {
          const writer = await (await dir.getFileHandle(file, { create: true })).createWritable();
          await writer.write(value);
          await writer.close();
        };
        await write(handle, '桌面正文.md', '安娜整理桌面正文。');
        await write(handle, '手机灵感.md', '# 手机灵感\n\n贝拉记录手机上的灵感，回家继续写作。');
        const library = await handle.getDirectoryHandle('novel-helper', { create: true });
        await write(
          library,
          'character-gallery.json5',
          '[{name:"安娜",type:"角色"},{name:"贝拉",type:"角色"}]',
        );
        const config = await handle.getDirectoryHandle('.vscode', { create: true });
        await write(
          config,
          'settings.json',
          '{"AndreaNovelHelper.database.backend":"json","AndreaNovelHelper.docRoles.groupBy":"none"}',
        );
        codeConfigurationRegistry.registerManifest('anh.fixture', {
          contributes: CODE_CONFIGURATION_CONTRIBUTIONS,
        });
        await codeConfiguration.setRoot(store.state.rootEntry);
        const first = await workspace.openTextDocument(Uri.file(`${name}/桌面正文.md`));
        const second = await workspace.openTextDocument(Uri.file(`${name}/手机灵感.md`));
        const group = store.state.editorGroups.activeGroupId;
        const firstFile = store.state.openFiles.find((file) => file.path === first.fileName)!;
        const secondFile = store.state.openFiles.find((file) => file.path === second.fileName)!;
        store.openFileInGroup(firstFile.uid, group);
        const other = store.splitEditorGroup(group, 'right')!;
        store.openFileInGroup(secondFile.uid, other);
        const firstTab = store.getGroupFiles(group).find((file) => file.uid === firstFile.uid)!;
        const secondTab = store.getGroupFiles(other).find((file) => file.uid === secondFile.uid)!;
        secondTab.editorMode = 'milkdown';
        secondTab.activeEditorId = 'milkdown';
        rightFile.value = secondTab;
        const editor = monaco.editor.create(left.value!, {
          model: getMonacoDocument(firstFile, first.languageId),
          theme: 'vs',
          fontSize: 16,
          minimap: { enabled: false },
          automaticLayout: true,
        });
        attachCodeEditor(editor, () => firstTab);
        const context = {
          subscriptions: [],
          workspaceState: {
            get: (_key: string, fallback: unknown) => fallback,
            update: async () => {},
          },
        } as unknown as vscode.ExtensionContext;
        registerLiteDocumentContext(context);
        const roles = createAnhRoleTreeHost();
        registerLiteDocumentRoles(context, () => Promise.resolve(roles));
        commands.registerCommand('_anh.host.writingStats', createAnhWritingStatsHost);
        registerLiteWritingStats(context);
        const refresh = () => {
          current.value = getEffectiveSourceDocument()?.fileName.split('/').at(-1) ?? '无源文档';
          tabs.value = JSON.stringify(
            codeWindow.tabGroups.all.map((group) => ({
              active: group.isActive,
              tabs: group.tabs.map((tab) => ({
                label: tab.label,
                active: tab.isActive,
                kind: tab.input?.constructor.name,
              })),
            })),
          );
        };
        onDidChangeSourceDocument(refresh);
        codeWindow.onDidChangeActiveTextEditor(refresh);
        codeWindow.tabGroups.onDidChangeTabs(refresh);
        codeWindow.tabGroups.onDidChangeTabGroups(refresh);
        let binding: vscode.Disposable | undefined;
        leftFocus = () => {
          binding?.dispose();
          store.focusEditorGroup(group);
          activateCodeEditor(editorInstanceId(firstTab), true);
          refresh();
        };
        rightFocus = () => {
          binding?.dispose();
          store.focusEditorGroup(other);
          activateCodeEditor();
          refresh();
        };
        comment = () => {
          const previous = binding;
          binding = commentDocumentRedirect.bind(first.uri.toString());
          previous?.dispose();
          refresh();
        };
        save = async () => {
          if (!(await second.save())) throw new Error('未保存');
          disk.value = await (await (await handle.getFileHandle('手机灵感.md')).getFile()).text();
        };
        undo = async () => {
          await getMonacoDocument(secondFile, second.languageId).undo();
        };
        redo = async () => {
          await getMonacoDocument(secondFile, second.languageId).redo();
        };
        close = () => {
          store.setRootEntry(null);
          rightFile.value = undefined;
          refresh();
        };
        rightFocus();
      } catch (reason) {
        error.value = String(reason);
      }
    });
    return () =>
      h('main', { style: 'padding:14px;font:15px sans-serif' }, [
        h('h2', '原 Code 源文档规则 / 真实富文本与分屏'),
        h('div', { style: 'display:flex;gap:8px;margin-bottom:12px' }, [
          h('button', { onClick: () => leftFocus() }, '聚焦左侧正文'),
          h('button', { onClick: () => rightFocus() }, '聚焦右侧富文本'),
          h('button', { onClick: () => comment() }, '聚焦左侧批注源'),
          h(
            'button',
            {
              onClick: () =>
                save().catch((reason) => {
                  error.value = String(reason);
                }),
            },
            '保存并读取手机原文',
          ),
          h('button', { onClick: () => undo() }, '共享文档撤销'),
          h('button', { onClick: () => redo() }, '共享文档重做'),
          h('button', { onClick: () => rebuildRichView() }, '快速重建富文本'),
          h('button', { onClick: () => close() }, '关闭工程'),
        ]),
        h('p', `有效源文档：${current.value}`),
        h('p', { style: 'color:red' }, error.value),
        h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:12px;height:270px' }, [
          h('div', {
            ref: left,
            style: 'border:1px solid #aaa;min-width:0',
            onPointerdown: () => leftFocus(),
          }),
          h(
            'div',
            {
              style: 'border:1px solid #aaa;min-width:0;overflow:auto',
              onPointerdown: () => rightFocus(),
            },
            rightFile.value
              ? [
                  h(MilkdownEditorWrapper, {
                    file: rightFile.value,
                    'onUpdate:content': (text: string) =>
                      useWorkspaceStore().updateFileContent(rightFile.value!.uid, text),
                  }),
                ]
              : [],
          ),
        ]),
        h('div', { style: 'margin-top:12px;max-width:550px' }, [
          h(CodeTreeViewsPanel, { active: true }),
        ]),
        h(
          'p',
          statusBarItems.value
            .filter((item) => item.id === 'andrea.timeStats' && item.visible)
            .map((item) => item.text)
            .join(' '),
        ),
        h('pre', { style: 'white-space:pre-wrap' }, tabs.value),
        h('pre', disk.value),
      ]);
  },
})
  .use(createPinia())
  .use(Quasar, { plugins: { Dialog, Notify } })
  .mount('#q-app');
