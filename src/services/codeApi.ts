/** Runtime target for imports from 'vscode' in portable Code modules (Vite alias). */
import * as monaco from 'monaco-editor';
export { IndentAction, SyntaxTokenType } from './codeLanguageConfiguration';
import type * as vscode from 'vscode';
import { Selection, Range, Disposable, EventEmitter } from '@anh/compat-core';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { workspaceApi } from './codeWorkspace';
import { FileSystemError } from './codeFileSystems';
import { revealCodeResourceInExplorer } from './codeExplorer';
import { getCodeTextDocument, codeModelForDocument } from './codeTextDocuments';
import { groupIds } from './editorGroupLayout';
import { ensureCodeEditorGroupColumn } from './codeEditorGroupColumns';
import { nextTick, watch, effectScope } from 'vue';
import { applyCodeWorkspaceEditOperations } from './codeWorkspaceEdits';
import { codeDocumentUri } from './codeDocumentUri';
import { messageApi } from './codeWindowUi';
import { withCodeProgress } from './codeProgress';
export { ProgressLocation } from './codeProgress';
import { createCodeStatusBarItem, setCodeStatusBarMessage } from './codeStatusBar';
import { createCodeOutputChannel } from './codeOutputChannels';
import { createCodeTreeView, registerCodeTreeDataProvider, setCodeTreeViewCommandRegistrar } from './codeTreeViews';
import { editorInstanceId } from './editorTabIdentity';
import { setCodeContext } from './codeContext';
import {
  showCodeQuickPick,
  showCodeInputBox,
  createCodeQuickPick,
  createCodeInputBox,
} from './codeQuickInput';
import { codeConfiguration } from './codeConfiguration';
import { getCodeWindowState, onDidChangeCodeWindowState } from './codeWindowState';
import { TextEditorRevealType } from './codeRuntimePrimitives';
import { getCodeTabGroups } from './codeTabGroups';
import { showCodeSaveDialog } from './codeSaveDialog';
import { openCodeExternal } from './codeEnvironment';
import { isTouchViewportDevice } from 'src/utils/mobileViewport';
import { showCodeOpenDialog } from './codeWorkspaceFolders';
import { getCodeColorTheme, onDidChangeCodeColorTheme } from './codeColorTheme';
export { ColorThemeKind } from './codeColorTheme';
import { createCodeWebviewPanel, registerCodeWebviewPanelSerializer, setCodeWebviewCommandExecutor } from './codeWebviews';
import { registerCodeWebviewViewProvider, setCodeWebviewViewCommandRegistrar } from './codeWebviewViews';
export { TabInputText, TabInputCustom, TabInputWebview } from './codeTabGroups';
import { createCodeLanguages } from './codeLanguages';
import { setCodeMarkdownResourceHost } from './codeMarkdownResources';
import { showCodeReferences, executeMonacoBuiltinCommand } from './codeReferenceCommands';
import { insertCodeSnippet } from './codeSnippets';
import { executeCodeInsertSnippet } from './codeSnippetCommands';
import type { ConfigurationScope } from './codeConfiguration';
import {
  CodeEditorDecorations,
  createTextEditorDecorationType,
  toMonacoRange,
  type CodeDecorationType,
  type DecorationInput,
} from './codeDecorations';
export {
  Position,
  Range,
  Selection,
  Disposable,
  EventEmitter,
  ThemeColor,
  DecorationRangeBehavior,
  OverviewRulerLane,
  EndOfLine,
  ConfigurationTarget,
} from '@anh/compat-core';
export const Uri = monaco.Uri;
export { extensions } from './codeExtensions';
export * from './codeRuntimePrimitives';
export { DataTransfer, DataTransferItem } from '@anh/compat-core';
export { TreeItem, TreeItemCollapsibleState, TreeItemCheckboxState } from './codeTreeViews';
export { FileType, FileSystemError, RelativePattern } from './codeWorkspace';
export { FilePermission, FileChangeType } from './codeFileSystems';
export const env = {
  openExternal: openCodeExternal,
  appName: 'ANH Lite',
  appHost: 'web',
  uiKind: 2,
  language: 'zh-cn',
  clipboard: {
    readText: () => navigator.clipboard.readText(),
    writeText: (text: string) => navigator.clipboard.writeText(text),
  },
};
interface CustomEditorController {
  getModel: () => monaco.editor.ITextModel | null;
  focus: () => void;
  getContext: () => Record<string, unknown>;
  insertText?: (text: string) => void;
}
const editors = new Map<number, vscode.TextEditor>();
const editorViews = new Map<number, monaco.editor.IStandaloneCodeEditor>();
const editorControllers = new Map<number, CustomEditorController>();
const visibleEditors = new Set<number>();
function editorModel(uid: number): monaco.editor.ITextModel | null {
  return editorViews.get(uid)?.getModel() ?? editorControllers.get(uid)?.getModel() ?? null;
}
const resources = new Map<string, Map<number, () => ConfigurationScope>>();
function resourceScope(uri: string) {
  return resources.get(uri)?.values().next().value?.();
}
function bindResource(uri: string, uid: number, scope: () => ConfigurationScope) {
  const owners = resources.get(uri) ?? new Map<number, () => ConfigurationScope>();
  owners.set(uid, scope);
  resources.set(uri, owners);
}
function unbindResource(uri: string, uid: number) {
  const owners = resources.get(uri);
  owners?.delete(uid);
  if (!owners?.size) resources.delete(uri);
}
let active: vscode.TextEditor | undefined;
let commandEditor: vscode.TextEditor | undefined;
let commandFile: OpenFile | undefined;
let commandScopeActive = false;
const commandChanges = new EventEmitter<void>();
const editorContextChanges = new EventEmitter<void>();
export const onDidChangeCodeCommands = commandChanges.event;
export const onDidChangeCodeEditorContext = editorContextChanges.event;
export function hasCodeCommand(id: string) {
  return (
    id === 'setContext' ||
    id === 'default:type' ||
    id === 'editor.action.insertSnippet' ||
    id === 'editor.action.showReferences' ||
    id === 'vscode.open' ||
    id === 'vscode.openWith' ||
    id === 'explorer.openWith' ||
    id === 'revealInExplorer' ||
    handlers.has(id)
  );
}
export function getCodeCommandFile() {
  return commandFile;
}
const activeChange = new EventEmitter<vscode.TextEditor | undefined>();
const visibleChange = new EventEmitter<readonly vscode.TextEditor[]>();
const visibleRangesChange = new EventEmitter<vscode.TextEditorVisibleRangesChangeEvent>();
const selectionsChange = new EventEmitter<vscode.TextEditorSelectionChangeEvent>();
const handlers = new Map<string, (...args: unknown[]) => unknown>();
let commandQueue: Promise<unknown> = Promise.resolve();
export const workspace = Object.assign(workspaceApi, {
  getConfiguration(
    section?: string,
    resource?: ConfigurationScope | { uri?: monaco.Uri; languageId?: string } | monaco.Uri | null,
  ) {
    const candidate =
      resource && 'uri' in resource
        ? resource.uri
        : resource && 'scheme' in resource
          ? resource
          : undefined;
    const uri = candidate?.toString();
    const scope = uri ? resourceScope(uri) : undefined;
    return codeConfiguration.getConfiguration(
      section,
      scope ?? (resource as ConfigurationScope | undefined),
    );
  },
  onDidChangeConfiguration: codeConfiguration.onDidChangeConfiguration,
});
export const window = {
  get activeColorTheme() { return getCodeColorTheme(); },
  onDidChangeActiveColorTheme: onDidChangeCodeColorTheme,
  showOpenDialog: showCodeOpenDialog,
  createOutputChannel: createCodeOutputChannel,
  showSaveDialog: showCodeSaveDialog,
  createWebviewPanel: createCodeWebviewPanel,
  registerWebviewPanelSerializer: registerCodeWebviewPanelSerializer,
  registerWebviewViewProvider: registerCodeWebviewViewProvider,
  get tabGroups() { return getCodeTabGroups(); },
  get state() {
    return getCodeWindowState();
  },
  onDidChangeWindowState: onDidChangeCodeWindowState,
  createTreeView: createCodeTreeView,
  registerTreeDataProvider: registerCodeTreeDataProvider,
  ...messageApi,
  withProgress: withCodeProgress,
  createStatusBarItem: createCodeStatusBarItem,
  setStatusBarMessage: setCodeStatusBarMessage,
  showQuickPick: showCodeQuickPick,
  showInputBox: showCodeInputBox,
  createQuickPick: createCodeQuickPick,
  createInputBox: createCodeInputBox,
  async showTextDocument(
    resource: vscode.TextDocument | vscode.Uri | string,
    options?: vscode.TextDocumentShowOptions | vscode.ViewColumn,
    preserveFocus?: boolean,
  ): Promise<vscode.TextEditor> {
    const currentScope = captureWorkspaceScope();
    const document =
      typeof resource === 'object' && 'getText' in resource
        ? resource
        : await workspace.openTextDocument(resource);
    if (!currentScope()) throw FileSystemError.Unavailable('打开文档请求已失效');
    const store = useWorkspaceStore();
    const file = store.state.openFiles.find((file) => codeDocumentUri(file).toString() === document.uri.toString());
    if (!file) throw new Error('Document is closed');
    const settings =
      typeof options === 'number'
        ? { viewColumn: options, preserveFocus: preserveFocus ?? false }
        : (options ?? {});
    const workspaceId = store.state.workspaceId,
      previousGroup = store.state.editorGroups.activeGroupId,
      previousEditor = active;
    let id = store.state.editorGroups.activeGroupId;
    if (Number(settings.viewColumn) === -2) id = store.splitEditorGroup(id, 'right', false) ?? id;
    else if (settings.viewColumn && Number(settings.viewColumn) > 0)
      id = ensureCodeEditorGroupColumn(Number(settings.viewColumn)) ?? id;
    id = store.openFileInGroup(file.uid, settings.viewColumn === undefined ? undefined : id, !settings.preserveFocus) ?? id;
    if (settings.preserveFocus) store.focusEditorGroup(previousGroup);
    const tab = store.getGroupFiles(id).find((tab) => tab.uid === file.uid)!;
    if (tab.editorMode !== 'milkdown') tab.editorMode = 'monaco';
    if (typeof globalThis.window !== 'undefined')
      globalThis.window.dispatchEvent(new CustomEvent('open-editor'));
    for (let attempt = 0; attempt < 30; attempt++) {
      await nextTick();
      if (
        !currentScope() || store.state.workspaceId !== workspaceId ||
        !store
          .getGroupFiles(id)
          .some((candidate) => editorInstanceId(candidate) === editorInstanceId(tab))
      )
        throw new Error('Document view is closed or workspace changed');
      const editor = getCodeEditor(editorInstanceId(tab));
      if (editor) {
        if (settings.selection)
          editor.selection = new Selection(
            settings.selection.start.line,
            settings.selection.start.character,
            settings.selection.end.line,
            settings.selection.end.character,
          );
        if (!settings.preserveFocus) activateCodeEditor(editorInstanceId(tab), true);
        else {
          active =
            previousEditor && [...editors.values()].includes(previousEditor)
              ? previousEditor
              : undefined;
          activeChange.fire(active);
        }
        return editor;
      }
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    throw new Error('Text editor view did not mount');
  },
  get activeTextEditor() {
    const candidate = commandScopeActive ? commandEditor : active;
    if (!candidate) return undefined;
    const entry = [...editors.entries()].find(([, value]) => value === candidate);
    if (!entry) return undefined;
    const m = editorModel(entry[0]);
    return m && !m.isDisposed() ? candidate : undefined;
  },
  get visibleTextEditors() {
    return [...editors.entries()]
      .filter(([uid]) => {
        if (!visibleEditors.has(uid)) return false;
        const m = editorModel(uid);
        return !!m && !m.isDisposed();
      })
      .map(([, editor]) => editor);
  },
  onDidChangeActiveTextEditor: activeChange.event,
  onDidChangeVisibleTextEditors: visibleChange.event,
  onDidChangeTextEditorVisibleRanges: visibleRangesChange.event,
  onDidChangeTextEditorSelection: selectionsChange.event,
  createTextEditorDecorationType,
};
export const commands = {
  registerCommand(id: string, callback: (...args: unknown[]) => unknown, thisArg?: unknown) {
    if (hasCodeCommand(id)) throw new Error(`Command already registered: ${id}`);
    const bound = (...args: unknown[]) => callback.apply(thisArg, args);
    handlers.set(id, bound);
    commandChanges.fire(undefined);
    return new Disposable(() => {
      if (handlers.get(id) === bound) {
        handlers.delete(id);
        commandChanges.fire(undefined);
      }
    });
  },
  registerTextEditorCommand(
    id: string,
    callback: (editor: vscode.TextEditor, edit: vscode.TextEditorEdit, ...args: unknown[]) => void,
    thisArg?: unknown,
  ) {
    return commands.registerCommand(id, async (...args) => {
      const editor = window.activeTextEditor;
      if (!editor) throw new Error('没有活动的文本编辑器');
      return await editor.edit((builder) => callback.call(thisArg, editor, builder, ...args));
    });
  },
  getCommands(filterInternal = false): Promise<string[]> {
    return Promise.resolve(
      ['setContext', 'default:type', 'editor.action.insertSnippet', 'vscode.open', 'vscode.openWith', 'explorer.openWith', 'revealInExplorer', 'editor.action.showReferences', ...handlers.keys()].filter(
        (key) => !filterInternal || !key.startsWith('_'),
      ),
    );
  },
  async executeCommand<T = unknown>(id: string, ...args: unknown[]): Promise<T> {
    if (id === 'explorer.openWith') {
      const current = captureWorkspaceScope(), store = useWorkspaceStore();
      const file = getCodeCommandFile(), groupId = file?.editorGroupId ?? store.state.editorGroups.activeGroupId;
      const group = store.state.editorGroups.groups[groupId];
      const activeFile = file ?? store.getGroupFiles(groupId).find(file => file.uid === group?.activeFileUid);
      const resource = args[0] as vscode.Uri | undefined ?? (activeFile ? codeDocumentUri(activeFile) : undefined);
      const { showCodeOpenWith } = await import('./codeEditorViews');
      if (!current() || store.state.editorGroups.groups[groupId] !== group)
        throw FileSystemError.Unavailable('打开方式请求已失效');
      await showCodeOpenWith(resource, groupId);
      return undefined as T;
    }
    if (id === 'revealInExplorer') {
      await revealCodeResourceInExplorer(args[0] as vscode.Uri);
      return undefined as T;
    }
    if (id === 'editor.action.insertSnippet') {
      const editor = window.activeTextEditor, current = captureWorkspaceScope();
      const instance = [...editors.entries()].find(([, value]) => value === editor)?.[0];
      const result = await executeCodeInsertSnippet(editor, args[0], () => current() && (instance === undefined || editors.get(instance) === editor),
        items => showCodeQuickPick(items, { title: '插入代码片段', matchOnDescription: true, matchOnDetail: true }).then(value => Array.isArray(value) ? undefined : value));
      if (result && instance !== undefined) editorViews.get(instance)?.focus();
      return result as T;
    }
    if (id === 'vscode.open') {
      const resource = args[0] as vscode.Uri;
      if (!resource || typeof resource.scheme !== 'string' || typeof resource.toString !== 'function') throw new Error('open requires a URI');
      if (['http', 'https', 'mailto', 'tel'].includes(resource.scheme)) return await openCodeExternal(resource) as T;
      await window.showTextDocument(resource, args[1] as vscode.TextDocumentShowOptions | vscode.ViewColumn | undefined);
      return undefined as T;
    }
    if (id === 'vscode.openWith') {
      const current = captureWorkspaceScope();
      const { openCodeEditorWith } = await import('./codeEditorViews');
      if (!current()) throw FileSystemError.Unavailable('打开编辑器请求已失效');
      await openCodeEditorWith(args[0] as vscode.Uri, args[1] as string, args[2] as vscode.TextDocumentShowOptions | vscode.ViewColumn, undefined, current);
      if (!current()) throw FileSystemError.Unavailable('打开编辑器请求已失效');
      return undefined as T;
    }
    if (id === 'editor.action.showReferences') {
      const [uri, position, locations] = args as [vscode.Uri, vscode.Position, vscode.Location[]];
      if (
        !uri ||
        typeof uri.toString !== 'function' ||
        !position ||
        !Number.isInteger(position.line) ||
        !Number.isInteger(position.character) ||
        position.line < 0 ||
        position.character < 0 ||
        !Array.isArray(locations)
      )
        throw new Error('showReferences requires a URI, position and locations');
      const store = useWorkspaceStore(),
        root = store.state.rootEntry,
        workspaceId = store.state.workspaceId;
      return (await showCodeReferences(uri, position, locations, {
        resolve: resolveCodeResource,
        async show(uri, position) {
          const editor = await window.showTextDocument(uri, {
            preview: true,
            selection: new Selection(
              position.line,
              position.character,
              position.line,
              position.character,
            ),
          });
          return codeModelForDocument(editor.document)?.uri;
        },
        execute: executeMonacoBuiltinCommand,
        isCurrent: () => store.state.rootEntry === root && store.state.workspaceId === workspaceId,
      })) as T;
    }
    if (id === 'setContext') {
      if (typeof args[0] !== 'string') throw new Error('setContext requires a context key');
      setCodeContext(args[0], args[1]);
      return undefined as T;
    }
    if (id === 'default:type') {
      const argument = args[0];
      if (
        !argument ||
        typeof argument !== 'object' ||
        !('text' in argument) ||
        typeof argument.text !== 'string'
      )
        throw new Error('default:type requires text');
      const target = window.activeTextEditor;
      const uid = [...editors].find(([, facade]) => facade === target)?.[0];
      const view = uid === undefined ? undefined : editorViews.get(uid);
      if (view && !view.getOption(monaco.editor.EditorOption.readOnly)) {
        view.trigger('code-api', 'type', { text: argument.text });
      } else if (uid !== undefined) {
        editorControllers.get(uid)?.insertText?.(argument.text);
      }
      return undefined as T;
    }
    const handler = handlers.get(id);
    if (!handler) throw new Error(`Lite 尚未实现命令：${id}`);
    return (await handler(...args)) as T;
  },
};
export function executeCodeCommand(uid: number, id: string, ...args: unknown[]): Promise<unknown> {
  return queueCodeCommand(uid, id, args, undefined, true);
}
/** Keyboard dispatch must not outlive its original editor, workspace or declaration. */
export function executeCodeCommandGuarded(uid: number, id: string, args: unknown[], valid: () => boolean): Promise<unknown> {
  const editor = editors.get(uid), current = captureWorkspaceScope();
  return queueCodeCommand(uid, id, args, undefined, true, () => current() && valid() && !!editor && editors.get(uid) === editor);
}
setCodeWebviewCommandExecutor((command, ...args) => commands.executeCommand(command, ...args));
setCodeWebviewViewCommandRegistrar((id, action) => commands.registerCommand(id, action));
setCodeTreeViewCommandRegistrar((id, action) => commands.registerCommand(id, action));
const workspaceScopeVersions = new WeakMap<object, { value: number }>();
function captureWorkspaceScope() {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  let revision = workspaceScopeVersions.get(store.state);
  if (!revision) {
    revision = { value: 0 }; workspaceScopeVersions.set(store.state, revision);
    const tracked = revision;
    effectScope(true).run(() => watch(() => [store.state.rootEntry, store.state.workspaceId] as const, () => { tracked.value++; }, { flush: 'sync' }));
  }
  const version = revision.value;
  return () => revision.value === version && store.state.rootEntry === root && store.state.workspaceId === id;
}
setCodeMarkdownResourceHost({
  readFile: (uri) => workspaceApi.fs.readFile(monaco.Uri.parse(uri)),
  stat: (uri) => workspaceApi.fs.stat(monaco.Uri.parse(uri)),
  renderedImageUri(src, markdown) {
    if (/^\w[\w\d+.-]*:/.test(src) || !markdown.baseUri) return src;
    const base = monaco.Uri.parse(markdown.baseUri.toString());
    if (src.startsWith('/')) return base.with({ path: src }).toString();
    const directory = base.path.endsWith('/')
      ? base
      : base.with({ path: base.path.slice(0, base.path.lastIndexOf('/') + 1) });
    return monaco.Uri.joinPath(directory, src).toString();
  },
  captureScope: captureWorkspaceScope,
});
export const languages = createCodeLanguages(
  (id, ...args) => commands.executeCommand(id, ...args),
  resolveCodeResource,
  captureWorkspaceScope,
  applyCodeWorkspaceEditOperations,
);
async function resolveCodeResource(uri: vscode.Uri) {
  try {
    return codeModelForDocument(await workspace.openTextDocument(uri))?.uri;
  } catch {
    return undefined;
  }
}
export function executeCodeCommandForFile(
  file: OpenFile | null,
  id: string,
  ...args: unknown[]
): Promise<unknown> {
  return queueCodeCommand(file ? editorInstanceId(file) : -1, id, args, file ?? undefined, false);
}
function queueCodeCommand(
  uid: number,
  id: string,
  args: unknown[],
  file: OpenFile | undefined,
  requireEditor: boolean,
  guard?: () => boolean,
): Promise<unknown> {
  const run = async () => {
    if (guard && !guard()) return;
    const editor = editors.get(uid);
    if (!editor && requireEditor) throw new Error('请先切换到文本编辑器');
    const scope = editor ? resourceScope(editor.document.uri.toString()) : undefined;
    await codeConfiguration.load(file?.workspaceRoot ?? scope?.root ?? null);
    if (guard && !guard()) return;
    commandEditor = editor;
    commandFile = file;
    commandScopeActive = true;
    try {
      return await commands.executeCommand(id, ...args);
    } finally {
      commandEditor = undefined;
      commandFile = undefined;
      commandScopeActive = false;
    }
  };
  const job = commandQueue.then(run, run);
  commandQueue = job.catch(() => undefined);
  return job;
}
export function getCodeEditor(uid: number) {
  return editors.get(uid);
}
export async function runActiveMonacoAction(actionId: string): Promise<boolean> {
  const target = window.activeTextEditor;
  const uid = [...editors].find(([, facade]) => facade === target)?.[0];
  const view = uid === undefined ? undefined : editorViews.get(uid);
  if (!view) return false;
  view.focus();
  const action = view.getAction(actionId);
  if (action) {
    await action.run();
    return true;
  }
  view.trigger('workbench-menubar', actionId, undefined);
  return true;
}
export function getCodeEditorContext(uid: number): Record<string, unknown> {
  const view = editorViews.get(uid),
    facade = editors.get(uid);
  if (!facade) return {};
  if (!view) return editorControllers.get(uid)?.getContext() ?? {};
  return {
    editorLangId: view.getModel()?.getLanguageId(),
    editorTextFocus: view.hasTextFocus?.() ?? false,
    editorHasSelection: facade.selections.some((selection) => !selection.isEmpty),
    editorHasMultipleSelections: facade.selections.length > 1,
    editorReadonly: !!view.getOption(monaco.editor.EditorOption.readOnly),
  };
}
export function activateCodeEditor(uid?: number, focus = false) {
  const next = uid === undefined ? undefined : editors.get(uid);
  if (active !== next) {
    active = next;
    activeChange.fire(active);
  }
  if (focus && uid !== undefined && !isTouchViewportDevice()) {
    const view = editorViews.get(uid);
    if (view) view.focus();
    else editorControllers.get(uid)?.focus();
  }
}
export function setCodeEditorVisible(uid: number, visible: boolean) {
  const editor = editors.get(uid);
  const changed = visibleEditors.has(uid) !== (visible && !!editor);
  if (visible && editor) {
    visibleEditors.add(uid);
    if (active !== editor) {
      active = editor;
      activeChange.fire(editor);
    }
  } else {
    visibleEditors.delete(uid);
    if (active === editor) {
      active = undefined;
      activeChange.fire(undefined);
    }
  }
  if (changed) visibleChange.fire(window.visibleTextEditors);
}

export function attachCodeEditor(
  editor: monaco.editor.IStandaloneCodeEditor,
  file: () => OpenFile,
): Disposable {
  const uid = editorInstanceId(file());
  const readonlyChanged = watch(() => file().isReadonly, value => { if (value !== undefined) editor.updateOptions({ readOnly: value }); }, { immediate: true });
  const decorations = new CodeEditorDecorations(editor);
  const model = () => {
    const model = editor.getModel();
    if (!model || model.isDisposed()) throw new Error('Editor document is closed');
    return model;
  };
  let uri = getCodeTextDocument(file, model()).uri.toString();
  const scope = () => ({ root: file().workspaceRoot ?? null, languageId: model().getLanguageId() });
  bindResource(uri, uid, scope);
  const facade = {
    get document() {
      return getCodeTextDocument(file, model());
    },
    get viewColumn() {
      const ids = groupIds(useWorkspaceStore().state.editorGroups.root);
      const id = file().editorGroupId;
      return id ? ids.indexOf(id) + 1 : 1;
    },
    get visibleRanges() {
      return (editor.getVisibleRanges?.() ?? []).map(range => new Range(
        range.startLineNumber - 1, range.startColumn - 1, range.endLineNumber - 1, range.endColumn - 1));
    },
    get options() {
      return model().getOptions();
    },
    set options(value: vscode.TextEditorOptions) {
      const options: monaco.editor.ITextModelUpdateOptions = {};
      if (typeof value.tabSize === 'number') options.tabSize = value.tabSize;
      if (typeof value.indentSize === 'number') options.indentSize = value.indentSize;
      if (typeof value.insertSpaces === 'boolean') options.insertSpaces = value.insertSpaces;
      model().updateOptions(options);
      if (value.cursorStyle !== undefined)
        editor.updateOptions({
          cursorStyle:
            (
              [
                'line',
                'line',
                'block',
                'underline',
                'line-thin',
                'block-outline',
                'underline-thin',
              ] as const
            )[Number(value.cursorStyle)] ?? 'line',
        });
      if (value.lineNumbers !== undefined)
        editor.updateOptions({
          lineNumbers: (['off', 'on', 'relative'] as const)[Number(value.lineNumbers)] ?? 'on',
        });
      editorContextChanges.fire(undefined);
    },
    get selection() {
      const s = editor.getSelection();
      return s
        ? new Selection(
            s.selectionStartLineNumber - 1,
            s.selectionStartColumn - 1,
            s.positionLineNumber - 1,
            s.positionColumn - 1,
          )
        : new Selection(0, 0, 0, 0);
    },
    set selection(s: vscode.Selection) {
      editor.setSelection(
        new monaco.Selection(
          s.anchor.line + 1,
          s.anchor.character + 1,
          s.active.line + 1,
          s.active.character + 1,
        ),
      );
    },
    get selections() {
      return (editor.getSelections() ?? []).map(
        (s) =>
          new Selection(
            s.selectionStartLineNumber - 1,
            s.selectionStartColumn - 1,
            s.positionLineNumber - 1,
            s.positionColumn - 1,
          ),
      );
    },
    set selections(values: readonly vscode.Selection[]) {
      editor.setSelections(
        values.map(
          (s) =>
            new monaco.Selection(
              s.anchor.line + 1,
              s.anchor.character + 1,
              s.active.line + 1,
              s.active.character + 1,
            ),
        ),
      );
    },
    setDecorations: decorations.setDecorations.bind(decorations),
    insertSnippet(snippet: vscode.SnippetString, location?: Parameters<vscode.TextEditor['insertSnippet']>[1], options?: Parameters<vscode.TextEditor['insertSnippet']>[2]) {
      const currentScope = captureWorkspaceScope();
      return insertCodeSnippet(editor, snippet, location, options,
        () => currentScope() && editors.get(uid) === facade && visibleEditors.has(uid) && !file().isReadonly
          && Object.values(useWorkspaceStore().state.editorGroups.groups).some(group => group.tabs.some(tab => tab.instanceId === uid)),
        env.clipboard.readText);
    },
    edit(
      callback: (builder: vscode.TextEditorEdit) => void,
      options?: { undoStopBefore?: boolean; undoStopAfter?: boolean },
    ) {
      if (file().isReadonly || editor.getOption(monaco.editor.EditorOption.readOnly)) return Promise.resolve(false);
      const captured = model();
      const version = captured.getVersionId();
      const edits: monaco.editor.IIdentifiedSingleEditOperation[] = [];
      const builder = {
        replace: (range: vscode.Range, text: string) =>
          edits.push({ range: toMonacoRange(range), text, forceMoveMarkers: true }),
        insert: (p: vscode.Position, text: string) =>
          edits.push({
            range: new monaco.Range(p.line + 1, p.character + 1, p.line + 1, p.character + 1),
            text,
            forceMoveMarkers: true,
          }),
        delete: (range: vscode.Range) =>
          edits.push({ range: toMonacoRange(range), text: '', forceMoveMarkers: true }),
      };
      callback(builder as unknown as vscode.TextEditorEdit);
      if (captured !== editor.getModel() || captured.getVersionId() !== version)
        return Promise.resolve(false);
      if (options?.undoStopBefore !== false) editor.pushUndoStop();
      const result = editor.executeEdits('anh-code-api', edits);
      if (options?.undoStopAfter !== false) editor.pushUndoStop();
      return Promise.resolve(result);
    },
    revealRange: (range: vscode.Range, revealType: number = TextEditorRevealType.Default) => {
      const target = toMonacoRange(range);
      switch (revealType) {
        case TextEditorRevealType.InCenter:
          editor.revealRangeInCenter(target);
          break;
        case TextEditorRevealType.InCenterIfOutsideViewport:
          editor.revealRangeInCenterIfOutsideViewport(target);
          break;
        case TextEditorRevealType.AtTop:
          editor.revealRangeAtTop(target);
          break;
        default:
          editor.revealRange(target);
      }
    },
  } as unknown as vscode.TextEditor;
  editors.set(uid, facade);
  editorViews.set(uid, editor);
  setCodeEditorVisible(uid, true);
  const computeContextSignature = () => {
    const currentFile = file();
    const selections = facade.selections;
    const hasSelection = selections.some((selection) => !selection.isEmpty);
    const hasMulti = selections.length > 1;
    const textFocus = editor.hasTextFocus?.() ?? false;
    const readOnly = !!editor.getOption(monaco.editor.EditorOption.readOnly);
    const langId = editor.getModel()?.getLanguageId() ?? '';
    const isDirty = currentFile.content !== (currentFile.savedContent ?? '');
    return `${langId}|${textFocus ? 1 : 0}|${hasSelection ? 1 : 0}|${hasMulti ? 1 : 0}|${readOnly ? 1 : 0}|${isDirty ? 1 : 0}`;
  };
  let lastContextSignature = computeContextSignature();
  const fireContextIfChanged = () => {
    const nextSignature = computeContextSignature();
    if (nextSignature === lastContextSignature) return;
    lastContextSignature = nextSignature;
    editorContextChanges.fire(undefined);
  };
  editorContextChanges.fire(undefined);
  const focus = editor.onDidFocusEditorWidget(() => {
    if (active !== facade) {
      active = facade;
      activeChange.fire(facade);
    }
    fireContextIfChanged();
  });
  const emitVisibleRanges = () => {
    if (visibleEditors.has(uid)) visibleRangesChange.fire({ textEditor: facade, visibleRanges: facade.visibleRanges });
  };
  const contextListeners = [
    editor.onDidChangeCursorSelection?.(event => {
      fireContextIfChanged();
      if (!visibleEditors.has(uid)) return;
      const kind = event.source === 'keyboard' ? 1 : event.source === 'mouse' ? 2 : event.source === 'api' ? 3 : undefined;
      selectionsChange.fire({ textEditor: facade, selections: facade.selections, kind });
    }),
    editor.onDidScrollChange?.(emitVisibleRanges),
    editor.onDidLayoutChange?.(emitVisibleRanges),
    editor.onDidBlurEditorWidget?.(fireContextIfChanged),
    editor.onDidChangeModelContent?.(fireContextIfChanged),
    editor.onDidChangeConfiguration?.(fireContextIfChanged),
  ];
  const change = editor.onDidChangeModel(() => {
    unbindResource(uri, uid);
    const nextModel = editor.getModel();
    if (nextModel && !nextModel.isDisposed()) {
      uri = getCodeTextDocument(file, nextModel).uri.toString();
      bindResource(uri, uid, scope);
      if (active === facade) activeChange.fire(facade);
    } else {
      visibleEditors.delete(uid);
      if (active === facade) {
        active = undefined;
        activeChange.fire(undefined);
      }
    }
    visibleChange.fire(window.visibleTextEditors);
  });
  return new Disposable(() => {
    contextListeners.forEach((listener) => listener?.dispose());
    focus.dispose();
    change.dispose();
    decorations.dispose();
    readonlyChanged();
    unbindResource(uri, uid);
    visibleEditors.delete(uid);
    if (editors.get(uid) === facade) {
      editors.delete(uid);
      editorViews.delete(uid);
    }
    if (active === facade) {
      active = undefined;
      activeChange.fire(undefined);
    }
    editorContextChanges.fire(undefined);
    visibleChange.fire(window.visibleTextEditors);
  });
}

export interface CustomCodeEditorAdapter {
  file: () => OpenFile;
  getModel: () => monaco.editor.ITextModel;
  getSelection: () => vscode.Selection;
  getSelections: () => readonly vscode.Selection[];
  setSelections: (selections: readonly vscode.Selection[]) => void;
  getVisibleRanges: () => readonly vscode.Range[];
  hasTextFocus: () => boolean;
  isReadonly: () => boolean;
  focus: () => void;
  setDecorations: (type: CodeDecorationType, ranges: DecorationInput) => void;
  clearDecorations: () => void;
  applyEdits: (edits: readonly { range: vscode.Range; text: string }[]) => boolean;
  revealRange: (range: vscode.Range, revealType?: number) => void;
  insertText?: (text: string) => void;
}

export interface CustomCodeEditorHandle extends Disposable {
  editor: vscode.TextEditor;
  notifySelectionChange(kind?: number): void;
  notifyFocusChange(focused: boolean): void;
  notifyVisibleRangesChange(): void;
  notifyContentChange(): void;
}

function expandPlainSnippet(value: string): string {
  return value
    .replace(/\$\{\d+:([^}]*)\}/g, '$1')
    .replace(/\$\{\d+\|([^,|}]*)[^}]*\|\}/g, '$1')
    .replace(/\$\d+/g, '')
    .replace(/\\([$}\\] )/g, '$1');
}

export function attachCustomCodeEditor(adapter: CustomCodeEditorAdapter): CustomCodeEditorHandle {
  const uid = editorInstanceId(adapter.file());
  const model = () => {
    const current = adapter.getModel();
    if (!current || current.isDisposed()) throw new Error('Editor document is closed');
    return current;
  };
  const uri = getCodeTextDocument(adapter.file, model()).uri.toString();
  const scope = () => ({ root: adapter.file().workspaceRoot ?? null, languageId: model().getLanguageId() });
  bindResource(uri, uid, scope);

  const facade = {
    get document() {
      return getCodeTextDocument(adapter.file, model());
    },
    get viewColumn() {
      const ids = groupIds(useWorkspaceStore().state.editorGroups.root);
      const id = adapter.file().editorGroupId;
      return id ? ids.indexOf(id) + 1 : 1;
    },
    get visibleRanges() {
      return [...adapter.getVisibleRanges()];
    },
    get options() {
      return model().getOptions();
    },
    set options(value: vscode.TextEditorOptions) {
      const options: monaco.editor.ITextModelUpdateOptions = {};
      if (typeof value.tabSize === 'number') options.tabSize = value.tabSize;
      if (typeof value.indentSize === 'number') options.indentSize = value.indentSize;
      if (typeof value.insertSpaces === 'boolean') options.insertSpaces = value.insertSpaces;
      model().updateOptions(options);
      editorContextChanges.fire(undefined);
    },
    get selection() {
      return adapter.getSelection();
    },
    set selection(value: vscode.Selection) {
      adapter.setSelections([value]);
    },
    get selections() {
      return [...adapter.getSelections()];
    },
    set selections(values: readonly vscode.Selection[]) {
      adapter.setSelections(values);
    },
    setDecorations(type: CodeDecorationType, ranges: DecorationInput) {
      adapter.setDecorations(type, ranges);
    },
    insertSnippet(
      snippet: vscode.SnippetString,
      location?: Parameters<vscode.TextEditor['insertSnippet']>[1],
    ) {
      if (adapter.isReadonly()) return Promise.resolve(false);
      const text = expandPlainSnippet(snippet.value);
      const targets: vscode.Range[] = [];
      if (!location) {
        const sels = adapter.getSelections();
        targets.push(...(sels.length ? sels : [adapter.getSelection()]));
      } else if (Array.isArray(location)) {
        for (const item of location as readonly (vscode.Range | vscode.Position)[]) {
          targets.push('start' in item ? item : new Range(item, item));
        }
      } else {
        const single = location as vscode.Range | vscode.Position;
        targets.push('start' in single ? single : new Range(single, single));
      }
      return Promise.resolve(adapter.applyEdits(targets.map((range) => ({ range, text }))));
    },
    edit(callback: (builder: vscode.TextEditorEdit) => void) {
      if (adapter.isReadonly()) return Promise.resolve(false);
      const captured = model();
      const version = captured.getVersionId();
      const edits: { range: vscode.Range; text: string }[] = [];
      const builder = {
        replace: (range: vscode.Range, text: string) => edits.push({ range, text }),
        insert: (p: vscode.Position, text: string) =>
          edits.push({ range: new Range(p, p), text }),
        delete: (range: vscode.Range) => edits.push({ range, text: '' }),
      };
      callback(builder as unknown as vscode.TextEditorEdit);
      if (captured.isDisposed() || captured.getVersionId() !== version) {
        return Promise.resolve(false);
      }
      return Promise.resolve(adapter.applyEdits(edits));
    },
    revealRange(range: vscode.Range, revealType?: number) {
      adapter.revealRange(range, revealType);
    },
  } as unknown as vscode.TextEditor;

  const getContext = (): Record<string, unknown> => {
    const selections = adapter.getSelections();
    return {
      editorLangId: model().getLanguageId(),
      editorTextFocus: adapter.hasTextFocus(),
      editorHasSelection: selections.some((selection) => !selection.isEmpty),
      editorHasMultipleSelections: selections.length > 1,
      editorReadonly: adapter.isReadonly(),
    };
  };

  const computeContextSignature = () => {
    const currentFile = adapter.file();
    const selections = adapter.getSelections();
    const hasSelection = selections.some((selection) => !selection.isEmpty);
    const hasMulti = selections.length > 1;
    const textFocus = adapter.hasTextFocus();
    const readOnly = adapter.isReadonly();
    const langId = adapter.getModel()?.getLanguageId() ?? '';
    const isDirty = currentFile.content !== (currentFile.savedContent ?? '');
    return `${langId}|${textFocus ? 1 : 0}|${hasSelection ? 1 : 0}|${hasMulti ? 1 : 0}|${readOnly ? 1 : 0}|${isDirty ? 1 : 0}`;
  };
  let lastContextSignature = computeContextSignature();
  const fireContextIfChanged = () => {
    const nextSignature = computeContextSignature();
    if (nextSignature === lastContextSignature) return;
    lastContextSignature = nextSignature;
    editorContextChanges.fire(undefined);
  };

  editors.set(uid, facade);
  editorControllers.set(uid, {
    getModel: () => adapter.getModel(),
    focus: adapter.focus,
    getContext,
    ...(adapter.insertText ? { insertText: adapter.insertText } : {}),
  });
  setCodeEditorVisible(uid, true);
  editorContextChanges.fire(undefined);

  const handle = new Disposable(() => {
    adapter.clearDecorations();
    unbindResource(uri, uid);
    visibleEditors.delete(uid);
    if (editors.get(uid) === facade) {
      editors.delete(uid);
      editorControllers.delete(uid);
    }
    if (active === facade) {
      active = undefined;
      activeChange.fire(undefined);
    }
    editorContextChanges.fire(undefined);
    visibleChange.fire(window.visibleTextEditors);
  }) as CustomCodeEditorHandle;

  Object.assign(handle, {
    editor: facade,
    notifySelectionChange(kind?: number) {
      fireContextIfChanged();
      if (!visibleEditors.has(uid)) return;
      selectionsChange.fire({ textEditor: facade, selections: facade.selections, kind });
    },
    notifyFocusChange(focused: boolean) {
      if (focused && active !== facade) {
        active = facade;
        activeChange.fire(facade);
      }
      fireContextIfChanged();
    },
    notifyVisibleRangesChange() {
      if (visibleEditors.has(uid)) {
        visibleRangesChange.fire({ textEditor: facade, visibleRanges: facade.visibleRanges });
      }
    },
    notifyContentChange() {
      fireContextIfChanged();
    },
  });

  return handle;
}
