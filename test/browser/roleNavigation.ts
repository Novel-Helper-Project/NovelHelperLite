/** Development-only Monaco fixture. Real original-format I/O is tested in codeWorkspace.test.ts. */
import { createApp, h, onMounted, ref } from 'vue';
import { createPinia } from 'pinia';
import * as monaco from 'monaco-editor';
import { Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '@quasar/extras/mdi-v7/mdi-v7.css';
import '@vscode/codicons/dist/codicon.css';
import '../../src/css/app.scss';
import type * as vscode from 'vscode';
import JSON5 from 'json5';
import type { Role } from '../../../andrea-novel-helper/src/compat-core/role';
import { createPortableTagRoleCreator } from '../../../andrea-novel-helper/src/commands/portableTagRoleCreation';
import { appendRoleToText, includeCreatedRoleFile } from '@anh/compat-core/role-creation';
import { TAG_ROLE_BINDINGS_FILE } from '../../../andrea-novel-helper/src/compat-core/tagRoleBindings';
import { languages, workspace, Location, Range, Position } from '../../src/services/codeApi';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { getMonacoDocument } from '../../src/services/monacoDocuments';
import { buildAnhRoleMarkdown } from '../../src/anh/roleMarkdown';
import { bindCodeEditorNavigation } from '../../src/services/codeEditorNavigation';
import CodeTreeViewsPanel from '../../src/components/CodeTreeViewsPanel.vue';
import { createCodeTreeView } from '../../src/services/codeTreeViews';
import CodeQuickInput from '../../src/components/CodeQuickInput.vue';
import { commands } from '../../src/services/codeApi';
import {
  registerPortableTagExplorerView,
  type TagTreeItem,
} from '../../../andrea-novel-helper/src/Provider/view/portableTagExplorerView';
import {
  PortableTagRoleBindingStore,
  resolvePortableTagRole,
} from '../../../andrea-novel-helper/src/compat-core/tagRoleBindings';
import {
  scanObsidianContent,
  type ObsidianTagEntry,
} from '../../../andrea-novel-helper/src/compat-core/obsidian';
import {
  createPortableTagReferenceProvider,
  getPortableReferencesForTag,
  type TagReferencesHost,
} from '../../../andrea-novel-helper/src/Provider/portableTagReferences';
import {
  showCodeReferences,
  executeMonacoBuiltinCommand,
} from '../../src/services/codeReferenceCommands';
import { EventEmitter } from '../../src/services/codeApi';
import { PortableRoleTrackingTreeProvider } from '../../../andrea-novel-helper/src/Provider/view/portableRoleTrackingView';
import { PortableRoleTrackingStore } from '../../../andrea-novel-helper/src/compat-core/roleTracking';
import { collectRoleReferenceLocations } from '../../../andrea-novel-helper/src/Provider/portableRoleReferences';
import { roleDefinitionOffset } from '@anh/compat-core';
import {
  createPortableRoleReferenceProvider,
  type RoleReferencesHost,
} from '../../../andrea-novel-helper/src/Provider/portableRoleReferences';
import { RoleUsageStore } from '../../../andrea-novel-helper/src/context/portableRoleUsageStore';
import {
  createPortableRoleHoverProvider,
  createPortableRoleDefinitionProvider,
  roleHitAtPosition,
  type RoleNavigationHost,
} from '../../../andrea-novel-helper/src/Provider/portableRoleNavigation';

createApp({
  setup() {
    const target = ref<HTMLDivElement>(),
      title = ref('载入中'),
      status = ref(''),
      createdResult = ref('');
    let editor: monaco.editor.IStandaloneCodeEditor,
      chapter: vscode.TextDocument,
      nextChapter: vscode.TextDocument,
      library: vscode.TextDocument;
    let showReferences = () => Promise.resolve();
    let showTagReferences = () => Promise.resolve(),
      bindTag = () => Promise.resolve<unknown>(undefined),
      unbindTag = () => Promise.resolve<unknown>(undefined);
    let createTagRole = () => Promise.resolve<unknown>(undefined);
    const modelFor = (document: vscode.TextDocument) =>
      getMonacoDocument(
        useWorkspaceStore().state.openFiles.find((file) => file.path === document.fileName)!,
        document.languageId,
      );
    const show = (document: vscode.TextDocument) => {
      editor.setModel(modelFor(document));
      title.value =
        document === chapter
          ? 'chapter.md'
          : document === nextChapter
            ? 'chapter-2.md'
            : '角色库.ojson5';
      editor.focus();
      editor.setPosition({ lineNumber: 1, column: 2 });
    };
    onMounted(async () => {
      chapter = await workspace.openTextDocument({
        language: 'markdown',
        content: '安娜走进了北城。 #阵营/灵感 #abc\n\n在角色上按 F12，打开同一工程的定义。',
      });
      library = await workspace.openTextDocument({
        language: 'plaintext',
        content:
          '// 原始 JSON5 注释保留\n[\n  { name: "安娜", type: "主角", description: "一、冷静\\n二、勇敢", future: { x: 1 } }\n]',
      });
      nextChapter = await workspace.openTextDocument({
        language: 'markdown',
        content: '小安站在城门。\n安娜回头了。 #阵营/灵感',
      });
      const role = {
        uuid: '019aa000-0000-7000-8000-000000000001',
        name: '安娜',
        type: '主角',
        sourcePath: '/fixture/角色库.ojson5',
        description: '一、冷静\n二、勇敢',
        affiliation: '北方',
        aliases: ['小安'],
        custom: '扩展字段保持原样',
      };
      const usage = new RoleUsageStore();
      const fixtureRoles: Role[] = [role];
      usage.updateFromDocument(chapter, new Map([[role, [new Range(0, 0, 0, 2)]]]));
      usage.updateFromDocument(
        nextChapter,
        new Map([[role, [new Range(0, 0, 0, 2), new Range(1, 0, 1, 2)]]]),
      );
      const definition = () =>
        new Location(
          library.uri,
          library.positionAt(roleDefinitionOffset(role.name, role.sourcePath, library.getText())!),
        );
      const host: RoleNavigationHost & RoleReferencesHost = {
        getRoles: () => [role],
        getReferenceHits: (current) => Promise.resolve(usage.getRoleReferences(current)),
        getHit: (document, position) =>
          document === chapter
            ? roleHitAtPosition([{ role, range: new Range(0, 0, 0, 2) }], position)
            : undefined,
        roleMarkdown: buildAnhRoleMarkdown,
        findDefinition: definition,
      };
      let trackingText: string | null = JSON.stringify({
        version: 1,
        future: true,
        groups: [
          { id: 'default', name: '默认追踪', order: 0, roleUuids: [role.uuid, 'missing-role'] },
        ],
      });
      const tracking = new PortableRoleTrackingTreeProvider({
        store: new PortableRoleTrackingStore({
          isCurrent: () => true,
          read: () => Promise.resolve(trackingText),
          write: (text, expected) => {
            if (trackingText !== expected) throw new Error('conflict');
            trackingText = text;
            return Promise.resolve();
          },
        }),
        isCurrent: () => true,
        getRoles: () => Promise.resolve([role]),
        getReferences: (_role, token) =>
          Promise.resolve(
            collectRoleReferenceLocations(
              usage.getRoleReferences(role),
              [definition()],
              true,
              token,
            ) ?? undefined,
          ),
        roleMarkdown: buildAnhRoleMarkdown,
        ensureUuid: (current) => Promise.resolve(current),
        findDefinition: () => Promise.resolve(definition()),
        onDidChange: new EventEmitter<void>().event,
        dispose() {},
      });
      const tree = createCodeTreeView('test.roleTracking', {
        treeDataProvider: tracking,
        showCollapseAll: true,
      });
      tree.title = 'Code 原版角色追踪';
      showReferences = async () => {
        const references = collectRoleReferenceLocations(
          usage.getRoleReferences(role),
          [definition()],
          true,
        )!;
        await showCodeReferences(chapter.uri, new Position(0, 0), references, {
          resolve: async (uri) => modelFor(await workspace.openTextDocument(uri)).uri,
          show: async (uri) => {
            const document = await workspace.openTextDocument(uri);
            show(document);
            return modelFor(document).uri;
          },
          execute: executeMonacoBuiltinCommand,
          isCurrent: () => true,
        });
      };
      const tags = new Map<string, ObsidianTagEntry>();
      for (const document of [chapter, nextChapter])
        for (const occurrence of scanObsidianContent(document.getText()).tags) {
          let entry = tags.get(occurrence.tag);
          if (!entry) {
            entry = { tag: occurrence.tag, isColor: occurrence.isColor, files: new Map() };
            tags.set(occurrence.tag, entry);
          }
          const hit = entry.files.get(document.uri.toString());
          if (hit) hit.count++;
          else
            entry.files.set(document.uri.toString(), {
              uri: document.uri,
              count: 1,
              firstLine: occurrence.line,
              firstCharacter: occurrence.character,
            });
        }
      let bindingText: string | null = '{"version":1,"future":true,"bindings":{}}';
      const tagChanges = new EventEmitter<void>();
      const bindings = new PortableTagRoleBindingStore({
        isCurrent: () => true,
        read: () => Promise.resolve(bindingText),
        write: (text, expected) => {
          if (bindingText !== expected) throw new Error('conflict');
          bindingText = text;
          tagChanges.fire();
          return Promise.resolve();
        },
      });
      const tagHost: TagReferencesHost = {
        isCurrent: () => true,
        resolveRole: async (tag) =>
          resolvePortableTagRole(tag, fixtureRoles, (await bindings.read()).data).role,
        tagOccurrences: (tag) =>
          Promise.resolve(
            [chapter, nextChapter].flatMap((document) =>
              scanObsidianContent(document.getText())
                .tags.filter((occurrence) => occurrence.tag === tag)
                .map((occurrence) => ({ ...occurrence, uri: document.uri })),
            ),
          ),
        roleReferences: (_role, token, _document, include) =>
          Promise.resolve(
            collectRoleReferenceLocations(
              usage.getRoleReferences(role),
              [definition()],
              include,
              token,
            ) ?? undefined,
          ),
      };
      const createdFiles = new Map<string, string>([
        ['project-config.json5', '// 原版资源声明\n{resourceDiscovery:"explicit",futureRoot:true}'],
      ]);
      const createRole = createPortableTagRoleCreator({
        text: { appendRoleToText, includeCreatedRoleFile },
        isCurrent: () => true,
        snapshot: async () => ({ roles: fixtureRoles, bindings: await bindings.read() }),
        files: () => Promise.resolve([]),
        read: (paths) =>
          Promise.resolve(
            new Map(
              paths.map((path) => [
                path,
                path === TAG_ROLE_BINDINGS_FILE ? bindingText : (createdFiles.get(path) ?? null),
              ]),
            ),
          ),
        uuid: () => '019aa000-0000-7000-8000-000000000002',
        commit(changes, expected) {
          for (const [path, before] of expected)
            if (
              (path === TAG_ROLE_BINDINGS_FILE ? bindingText : (createdFiles.get(path) ?? null)) !==
              before
            )
              throw new Error('conflict');
          for (const [path, text] of changes) {
            if (path === TAG_ROLE_BINDINGS_FILE) bindingText = text;
            else createdFiles.set(path, text);
          }
          return Promise.resolve();
        },
        reload() {
          const config = JSON5.parse<{ includes: { path: string }[] }>(
            createdFiles.get('project-config.json5')!,
          );
          for (const include of config.includes) {
            const created = JSON5.parse<Role[]>(createdFiles.get(include.path)!);
            fixtureRoles.push(...created);
            createdResult.value = JSON.stringify(
              { config, role: created[0], binding: JSON.parse(bindingText!) },
              null,
              2,
            );
          }
          tagChanges.fire();
          return Promise.resolve();
        },
        open: () => Promise.resolve(),
      });
      registerPortableTagExplorerView({ subscriptions: [] } as unknown as vscode.ExtensionContext, {
        ...tagHost,
        enabled: () => true,
        bindings,
        snapshot: async () => ({
          entries: [...tags.values()],
          roles: fixtureRoles,
          bindings: await bindings.read(),
        }),
        refresh: () => Promise.resolve(),
        ensureUuid: (current) => Promise.resolve(current),
        roleMarkdown: buildAnhRoleMarkdown,
        findDefinition: () => Promise.resolve(definition()),
        references: (tag, token) => getPortableReferencesForTag(tagHost, tag, token),
        createRole,
        onDidChange: tagChanges.event,
        dispose() {},
      });
      const tagNode = { tagEntry: tags.get('#阵营/灵感') } as TagTreeItem;
      bindTag = () => commands.executeCommand('andrea.tags.bindRole', tagNode);
      unbindTag = () => commands.executeCommand('andrea.tags.unbindRole', tagNode);
      createTagRole = () => commands.executeCommand('andrea.tags.createRoleFromTag', tagNode);
      showTagReferences = async () => {
        const result = await getPortableReferencesForTag(tagHost, '#阵营/灵感', {
          isCancellationRequested: false,
        } as vscode.CancellationToken);
        await showCodeReferences(chapter.uri, new Position(0, 11), result.locations, {
          resolve: async (uri) => modelFor(await workspace.openTextDocument(uri)).uri,
          show: async (uri) => {
            const document = await workspace.openTextDocument(uri);
            show(document);
            return modelFor(document).uri;
          },
          execute: executeMonacoBuiltinCommand,
          isCurrent: () => true,
        });
      };
      languages.registerReferenceProvider('markdown', createPortableTagReferenceProvider(tagHost));
      languages.registerHoverProvider('markdown', createPortableRoleHoverProvider(host));
      languages.registerDefinitionProvider('markdown', createPortableRoleDefinitionProvider(host));
      languages.registerReferenceProvider('markdown', createPortableRoleReferenceProvider(host));
      editor = monaco.editor.create(target.value!, {
        model: modelFor(chapter),
        theme: 'vs-dark',
        fontSize: 18,
        minimap: { enabled: false },
        automaticLayout: true,
      });
      bindCodeEditorNavigation(async (uri, options) => {
        const document = await workspace.openTextDocument(uri);
        show(document);
        if (options.selection)
          editor.setSelection({
            startLineNumber: options.selection.start.line + 1,
            startColumn: options.selection.start.character + 1,
            endLineNumber: options.selection.end.line + 1,
            endColumn: options.selection.end.character + 1,
          });
        return { revealRange: () => {}, document } as unknown as vscode.TextEditor;
      });
      editor.onDidChangeCursorPosition((event) => {
        status.value = `第 ${event.position.lineNumber} 行，第 ${event.position.column} 列`;
      });
      show(chapter);
    });
    return () =>
      h('main', { style: 'padding:24px;background:#171921;color:#eee;min-height:100vh' }, [
        h('h1', { style: 'font-size:24px' }, 'Code 原版角色说明、定义与跨文件引用'),
        h('p', '标准 Hover / Definition / Reference Provider → Lite Editor → Monaco'),
        h('div', { style: 'display:flex;gap:12px;margin:16px 0' }, [
          h('button', { onClick: () => show(chapter) }, '返回正文'),
          h(
            'button',
            {
              onClick: () => {
                editor.focus();
                editor.trigger('fixture', 'editor.action.referenceSearch.trigger', {});
              },
            },
            '查看跨文件引用 Shift+F12',
          ),
          h(
            'button',
            {
              onClick: () => {
                editor.focus();
                editor.trigger('fixture', 'editor.action.showHover', {});
              },
            },
            '显示角色说明',
          ),
          h(
            'button',
            {
              onClick: () => {
                editor.focus();
                editor.trigger('fixture', 'editor.action.revealDefinition', {});
              },
            },
            '跳转定义 F12',
          ),
        ]),
        h('button', { onClick: () => showReferences() }, '追踪角色：显示全部引用'),
        h('button', { onClick: () => bindTag() }, '绑定灵感标签到角色'),
        h('button', { onClick: () => unbindTag() }, '解除灵感标签绑定'),
        h('button', { onClick: () => showTagReferences() }, '查看标签及角色合并引用'),
        h('button', { onClick: () => createTagRole() }, '从灵感标签创建角色'),
        h(CodeQuickInput),
        h('p', `${title.value} · ${status.value}`),
        h(
          'aside',
          {
            style:
              'float:left;width:300px;height:500px;padding:8px;margin-right:16px;background:#252830',
          },
          [h(CodeTreeViewsPanel, { active: true })],
        ),
        h('div', { ref: target, style: 'height:500px;margin-left:316px;border:1px solid #444' }),
        createdResult.value
          ? h(
              'pre',
              { 'aria-label': '创建角色的原版工程数据', style: 'clear:both;padding:16px' },
              createdResult.value,
            )
          : null,
      ]);
  },
})
  .use(createPinia())
  .use(Quasar)
  .mount('#q-app');
