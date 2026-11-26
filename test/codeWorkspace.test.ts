/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Host mocks intentionally return promises; assertions inspect spy methods. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir, readFile, utimes, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import JSON5 from 'json5';
import { Selection } from '@anh/compat-core';
import { RoleCardDocument } from '@anh/compat-core/role-card-document';
import { parseJsonRoleData } from '../../andrea-novel-helper/src/compat-core/jsonRoleParser';
import { nextTick, watch } from 'vue';
import { workspaceDocumentContentChanging } from '../src/services/codeDocumentSignals';
import { createPinia, setActivePinia } from 'pinia';
import { useSettingsStore } from '../src/stores/settings';
import type { DatabaseConfig, IDatabaseBackend, TrackedFile, Role, CirclePackingDataset, FlatCommentThread } from '@anh/compat-core';
import type { PortableWordCountProvider } from '@anh/compat-core/word-count-provider';
import type * as vscode from 'vscode';
import { registerAnhOutlines } from '../src/anh/outlines';
import { registerAnhNotesTrees, ANH_NOTES_VIEW_IDS } from '../src/anh/notesTrees';
import { createTrackedOutlineSource, notesRelativePath, notesTargetUri, revealNotesPath, type TrackedOutlineActionHost } from '../../andrea-novel-helper/src/commands/trackedOutlineActions';
import { createAnhTrackedOutlineActionHost } from '../src/anh/trackedOutlineActions';
import { ensureRegisterOpenWith, showOpenWith } from '../../andrea-novel-helper/src/commands/openWith';
import { registerAnhTimelineEditors } from '../src/anh/timelineContributions';
import { registerAnhRelationshipEditor } from '../src/anh/relationshipContributions';
import type * as Monaco from 'monaco-editor';
import type { AnhScriptController } from '../src/anh/scriptController';
const control = vi.hoisted(() => ({
  failOn: '',
  beforeRead: undefined as ((entry: { name: string }) => Promise<void>) | undefined,
  beforeBlob: undefined as (() => void) | undefined,
  completions: [] as { provider: Monaco.languages.CompletionItemProvider; disposed: boolean }[],
  hovers: [] as { provider: Monaco.languages.HoverProvider; disposed: boolean }[],
  definitions: [] as { provider: Monaco.languages.DefinitionProvider; disposed: boolean }[],
  references: [] as { provider: Monaco.languages.ReferenceProvider; disposed: boolean }[],
  links: [] as { provider: Monaco.languages.LinkProvider; disposed: boolean }[],
  actions: [] as { provider: Monaco.languages.CodeActionProvider; disposed: boolean }[],
  models: new Map<string, Monaco.editor.ITextModel>(),
  actionCommands: new Map<string, (...args: unknown[]) => unknown>(),
}));
vi.mock('src/services/storage', () => ({
  storage: { get: async () => null, set: async () => {}, remove: async () => {} },
}));
vi.mock('src/services/workspaceState', () => ({
  readWorkspaceState: async () => null,
  saveWorkspaceState: async () => {},
}));
vi.mock('src/services/fileTracking', () => ({
  recordWritingEdit: vi.fn(),
  recordWritingSession: vi.fn(),
  discardWritingEdits: vi.fn(),
  pendingWritingEdits: () => [],
  acknowledgeWritingEdits: vi.fn(),
  isTrackableDocument: () => false,
  workspaceRelativePath: (root: { path: string }, path: string) =>
    path.slice(root.path.length + 1).replace(/\\/g, '/'),
  trackDocument: vi.fn(),
}));
vi.mock('src/services/roleHighlight', () => ({ invalidateRoleHighlights: vi.fn() }));
vi.mock('src/services/filesystem', async () => {
  const adapter = await import('../src/services/filesystem/adapters/node');
  return {
    default: {
      ...adapter,
      getPlatform: () => 'node',
      readText: async (entry: Parameters<typeof adapter.readText>[0]) => {
        await control.beforeRead?.(entry);
        return adapter.readText(entry);
      },
      getBlob: async (entry: Parameters<typeof adapter.getBlob>[0]) => {
        const blob = await adapter.getBlob(entry);
        control.beforeBlob?.();
        return blob;
      },
    },
  };
});
vi.mock('monaco-editor', async () => {
  // Use the editor URI implementation so capability IDs survive percent encoding and reloads.
  const { URI: Uri } = await import('monaco-editor/esm/vs/base/common/uri.js');
  type Uri = Monaco.Uri;
  class Range {
    constructor(
      readonly startLineNumber: number,
      readonly startColumn: number,
      readonly endLineNumber: number,
      readonly endColumn: number,
    ) {}
    getStartPosition() {
      return { lineNumber: this.startLineNumber, column: this.startColumn };
    }
    getEndPosition() {
      return { lineNumber: this.endLineNumber, column: this.endColumn };
    }
    equalsRange(other: Range) {
      return JSON.stringify(this) === JSON.stringify(other);
    }
  }
  return {
    Uri,
    Range,
    languages: {
      setLanguageConfiguration: () => ({ dispose() {} }),
      getLanguages: () => [{ id: 'markdown' }, { id: 'plaintext' }],
      register: vi.fn(),
      CodeActionTriggerType: { Invoke: 1, Auto: 2 },
      registerCodeActionProvider: (_selector: unknown, provider: Monaco.languages.CodeActionProvider) => {
        const item = { provider, disposed: false }; control.actions.push(item);
        return { dispose: () => { item.disposed = true; } };
      },
      registerLinkProvider: vi.fn((_selector: unknown, provider: Monaco.languages.LinkProvider) => {
        const item = { provider, disposed: false }; control.links.push(item);
        return { dispose: () => { item.disposed = true; } };
      }),
      registerReferenceProvider: vi.fn(
        (_selector: unknown, provider: Monaco.languages.ReferenceProvider) => {
          const item = { provider, disposed: false };
          control.references.push(item);
          return {
            dispose: () => {
              item.disposed = true;
            },
          };
        },
      ),
      registerHoverProvider: vi.fn(
        (_selector: unknown, provider: Monaco.languages.HoverProvider) => {
          const item = { provider, disposed: false };
          control.hovers.push(item);
          return {
            dispose: () => {
              item.disposed = true;
            },
          };
        },
      ),
      registerDefinitionProvider: vi.fn(
        (_selector: unknown, provider: Monaco.languages.DefinitionProvider) => {
          const item = { provider, disposed: false };
          control.definitions.push(item);
          return {
            dispose: () => {
              item.disposed = true;
            },
          };
        },
      ),
      CompletionItemKind: { Text: 18, Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4, KeepWhitespace: 1 },
      CompletionTriggerKind: { Invoke: 0, TriggerCharacter: 1, TriggerForIncompleteCompletions: 2 },
      registerCompletionItemProvider: vi.fn(
        (_selector: unknown, provider: Monaco.languages.CompletionItemProvider) => {
          const item = { provider, disposed: false };
          control.completions.push(item);
          return {
            dispose: () => {
              item.disposed = true;
            },
          };
        },
      ),
    },
    editor: {
      getModel: (uri: Uri) => control.models.get(uri.toString()),
      getModels: () => [...control.models.values()],
      setModelMarkers: vi.fn(),
      registerCommand: (id: string, callback: (...args: unknown[]) => unknown) => {
        control.actionCommands.set(id, callback); return { dispose: () => control.actionCommands.delete(id) };
      },
      createModel: (initial: string, language: string, uri: Uri) => {
        let text = initial,
          disposed = false,
          version = 1;
        const history: string[] = [],
          listeners = new Set<(event: unknown) => void>();
        const offset = (p: { lineNumber: number; column: number }) =>
          text
            .split('\n')
            .slice(0, p.lineNumber - 1)
            .reduce((sum, line) => sum + line.length + 1, 0) +
          p.column -
          1;
        const change = (value: string, undo = false) => {
          const length = text.length;
          text = value;
          version++;
          for (const listener of listeners)
            listener({
              changes: [
                {
                  range: new Range(1, 1, 1, length + 1),
                  rangeOffset: 0,
                  rangeLength: length,
                  text,
                },
              ],
              isUndoing: undo,
            });
        };
        const model = {
          uri,
          getValue: () => text,
          getValueInRange: (range: Range) => text.slice(offset(range.getStartPosition()), offset(range.getEndPosition())),
          getLanguageId: () => language,
          getLineCount: () => text.split('\n').length,
          getLineContent: (line: number) => text.split('\n')[line - 1]!.replace(/\r$/, ''),
          getFullModelRange: () => new Range(1, 1, text.split('\n').length, text.split('\n').at(-1)!.length + 1),
          getEOL: () => text.includes('\r\n') ? '\r\n' : '\n',
          isDisposed: () => disposed,
          dispose: () => {
            disposed = true;
          },
          getVersionId: () => version,
          getWordUntilPosition: (position: { lineNumber: number; column: number }) => {
            const value = text.split('\n')[position.lineNumber - 1]!.slice(0, position.column - 1);
            const word = /[\p{L}\p{N}_]+$/u.exec(value)?.[0] ?? '';
            return { word, startColumn: position.column - word.length, endColumn: position.column };
          },
          setValue: (value: string) => change(value),
          getOffsetAt: offset,
          getPositionAt: (value: number) => {
            const lines = text.slice(0, Math.max(0, Math.min(value, text.length))).split('\n');
            return { lineNumber: lines.length, column: lines.at(-1)!.length + 1 };
          },
          validateRange: (range: Range) => range,
          pushStackElement: () => {},
          pushEditOperations: (_selection: unknown, edits: { range: Range; text: string }[]) => {
            if (control.failOn && text === control.failOn) throw new Error('Injected model failure');
            const changes = edits
              .map((edit, index) => ({
                index,
                start: offset(edit.range.getStartPosition()),
                end: offset(edit.range.getEndPosition()),
                text: edit.text,
              }))
              .sort((a, b) => b.start - a.start || b.index - a.index);
            history.push(text);
            let next = text;
            for (const edit of changes)
              next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
            change(next);
          },
          pushEOL: (eol: number) => {
            history.push(text); change(text.replace(/\r\n|\n/g, eol === 1 ? '\r\n' : '\n'));
          },
          undo: () => {
            if (history.length) change(history.pop()!, true);
          },
          onDidChangeContent: (listener: (event: unknown) => void) => {
            listeners.add(listener);
            return { dispose: () => listeners.delete(listener) };
          },
        };
        control.models.set(uri.toString(), model as unknown as Monaco.editor.ITextModel);
        return model;
      },
    },
  };
});
import { Uri, Range as MonacoRange } from 'monaco-editor';
import { workspaceApi, RelativePattern, codeFilesystem, resolveCodeWorkspacePath } from '../src/services/codeWorkspace';
import { registerCodeExplorerRevealer, type CodeExplorerRevealRequest } from '../src/services/codeExplorer';
import { WorkspaceEdit, TextEdit, CancellationTokenSource } from '../src/services/codeRuntimePrimitives';
import { TypstMemoryProvider } from '@anh/compat-core/typst';
import { FileChangeType, FilePermission } from '../src/services/codeFileSystems';
import { Range, Position, saveWorkspaceFile, createTrackedMetadata } from '@anh/compat-core';
import { registerAnhFileOperations } from '../src/anh/fileOperations';
import { messageApi } from '../src/services/codeWindowUi';
import { useWorkspaceStore } from '../src/stores/workspace';
import { getMonacoDocument } from '../src/services/monacoDocuments';
import { createAnhRoleCardEditor, takeAnhRoleCardReveal } from '../src/anh/roleCardEditor';
import { editorRegistry } from '../src/types/editorProvider';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import { performCodeWorkspaceFileGesture } from '../src/services/codeWorkspaceEdits';
import { registerAnhHost } from '../src/anh/host';
import { createWcignoreSettingsHost } from '../src/anh/wcignore';
import { commands, window as codeWindow, activateCodeEditor, languages, Hover, MarkdownString } from '../src/services/codeApi';
import { prepareCodeMarkdownImages, markdownImageResource } from '../src/services/codeMarkdownResources';
import { createDiagnosticCollection, Diagnostic, diagnosticMarker } from '../src/services/codeDiagnostics';
import {
  activate as activateAnh,
  deactivate as deactivateAnh,
} from '../../andrea-novel-helper/src/lite/extension';
import { quickInput } from '../src/services/codeQuickInput';
import { codeConfiguration } from '../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../src/services/codeConfigurationRegistry';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { bindCodeEditorSettings } from '../src/services/codeEditorSettings';
import { codeTreeViews, type CodeTreeView } from '../src/services/codeTreeViews';
import type { AnyNode } from '../../andrea-novel-helper/src/Provider/view/portableRoleTree';
import type { AnyNode as DocumentRoleNode } from '../../andrea-novel-helper/src/Provider/view/portableDocRolesTree';
import type { TagTreeItem } from '../../andrea-novel-helper/src/Provider/view/portableTagExplorerView';
import type { RoleTrackingTreeItem } from '../../andrea-novel-helper/src/Provider/view/portableRoleTrackingView';
import { statusBarItems } from '../src/services/codeStatusBar';
import { collectNewMilestones, EventEmitter, type WritingSessionInterval } from '@anh/compat-core';
import { updateCodeWindowState } from '../src/services/codeWindowState';
import { segmentCompletionText, containsCompletionPrefix } from '@anh/compat-core';
import { buildAnhRoleMarkdown } from '../src/anh/roleMarkdown';
import { loadRoleLibrarySnapshot } from '../src/services/roleCompatibility';
import { invalidateRoleHighlights } from '../src/services/roleHighlight';
import { getEffectiveSourceDocument } from '../../andrea-novel-helper/src/context/effectiveDocument';
import { commentDocumentRedirect } from '../../andrea-novel-helper/src/context/commentRedirect';
import { previewDocumentRedirect } from '../../andrea-novel-helper/src/context/previewRedirect';
import { createAnhObsidianIndex } from '../src/anh/obsidianIndex';
import { registerAnhScripts } from '../src/anh/scripts';
import { bindCodeWorkspaceSnippets } from '../src/services/codeWorkspaceSnippets';
import { codeSnippetRegistry } from '../src/services/codeSnippetRegistry';
import Fs from '../src/services/filesystem';
import type { LiteRoleCompletionHost } from '../../andrea-novel-helper/src/lite/completion';
const originalShowCodeTextDocument = codeWindow.showTextDocument;
const store = useWorkspaceStore();
let directory = '';
const databaseSource = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = (await import(databaseSource + 'JSONShardedBackend.ts')) as {
  JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend;
};
const { SQLiteBackend } = (await import(databaseSource + 'SQLiteBackend.ts')) as {
  SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend;
};
const uri = (path: string) => Uri.file(join(directory, path)) as unknown as vscode.Uri;
beforeEach(async () => {
  control.completions.length = 0;
  setActivePinia(createPinia());
  useSettingsStore().tabs.enableGC = false;
  directory = await mkdtemp(join(tmpdir(), 'anh-code-api-'));
  store.state.openFiles = [];
  store.state.currentFile = null;
  store.restoreEditorGroups();
  store.state.workspaceId = directory;
  store.setRootEntry({ kind: 'directory', path: directory, name: 'Book' });
  control.failOn = '';
  control.beforeRead = undefined;
  control.beforeBlob = undefined;
  await nextTick();
});

describe('standard revealInExplorer workspace transport', () => {
  it('reports every root and workspace-identity transition synchronously through the standard folders event', () => {
    const events: vscode.WorkspaceFoldersChangeEvent[] = [];
    const subscription = workspaceApi.onDidChangeWorkspaceFolders(event => events.push(event));
    try {
      const root = store.state.rootEntry, id = store.state.workspaceId;
      store.setRootEntry(null); store.setRootEntry(root);
      store.state.workspaceId = 'temporary-id'; store.state.workspaceId = id;
      expect(events).toHaveLength(4);
      expect(events[0]!.removed[0]!.uri.path).toBe(uri('').path);
      expect(events[1]!.added[0]!.uri.path).toBe(uri('').path);
      expect(events[2]!.removed[0]!.uri.path).toBe(events[2]!.added[0]!.uri.path);
    } finally { subscription.dispose(); }
  });
  it('exposes the builtin and reveals the real percent-named resource without opening or changing it', async () => {
    await mkdir(join(directory, '章节'));
    await writeFile(join(directory, '章节/Scene%2F #.md'), '手机灵感\r\nCode 继续');
    const reveal = vi.fn<(request: CodeExplorerRevealRequest) => Promise<void>>().mockResolvedValue();
    const binding = registerCodeExplorerRevealer(reveal);
    try {
      expect(await commands.getCommands()).toContain('revealInExplorer');
      expect(() => commands.registerCommand('revealInExplorer', () => {})).toThrow('already registered');
      // Native Windows resources compare without case sensitivity, then use actual FS names.
      const resource = Uri.file(join(directory, '章节/scene%2f #.md')) as unknown as vscode.Uri;
      await commands.executeCommand('revealInExplorer', resource);
      expect(reveal).toHaveBeenCalledTimes(1);
      const request = reveal.mock.calls[0]![0];
      expect(request.parts).toEqual(['章节', 'Scene%2F #.md']);
      expect(request.entry.name).toBe('Scene%2F #.md');
      expect(store.state.openFiles).toEqual([]);
      expect(await readFile(join(directory, '章节/Scene%2F #.md'), 'utf8')).toBe('手机灵感\r\nCode 继续');
    } finally { binding.dispose(); }
  });

  it('reveals directories and the root, rejecting unavailable, missing, outside and virtual resources', async () => {
    await mkdir(join(directory, '目录'));
    await expect(commands.executeCommand('revealInExplorer', uri('目录'))).rejects.toMatchObject({ code: 'Unavailable' });
    const reveal = vi.fn<(request: CodeExplorerRevealRequest) => Promise<void>>().mockResolvedValue();
    const binding = registerCodeExplorerRevealer(reveal);
    try {
      expect(() => registerCodeExplorerRevealer(reveal)).toThrow('已注册');
      await commands.executeCommand('revealInExplorer', uri('目录'));
      expect(reveal.mock.calls[0]![0].entry.kind).toBe('directory');
      await commands.executeCommand('revealInExplorer', uri(''));
      expect(reveal.mock.calls[1]![0].parts).toEqual([]);
      expect(reveal.mock.calls[1]![0].entry).toBe(store.state.rootEntry);
      await expect(commands.executeCommand('revealInExplorer', uri('不存在.md'))).rejects.toMatchObject({ code: 'FileNotFound' });
      await expect(commands.executeCommand('revealInExplorer', uri('../other.md'))).rejects.toMatchObject({ code: 'NoPermissions' });
      await expect(commands.executeCommand('revealInExplorer', Uri.parse('andrea-outline:/outline.md'))).rejects.toMatchObject({ code: 'NoPermissions' });
      await expect(commands.executeCommand('revealInExplorer')).rejects.toMatchObject({ code: 'NoPermissions' });
      expect(reveal).toHaveBeenCalledTimes(2);
    } finally { binding.dispose(); binding.dispose(); }
  });

  it('recognizes UNC authority and root casing while preserving segment boundaries', () => {
    store.setRootEntry({ kind: 'directory', path: '\\\\Server\\Share\\Book', name: 'Book' });
    expect(resolveCodeWorkspacePath(Uri.parse('file://server/share/book/章节/scene.md') as unknown as vscode.Uri).parts)
      .toEqual(['章节', 'scene.md']);
    expect(() => resolveCodeWorkspacePath(Uri.parse('file://server/share/book-other/scene.md') as unknown as vscode.Uri))
      .toThrow('URI 不属于');
    expect(() => resolveCodeWorkspacePath(Uri.parse('file://other/share/book/scene.md') as unknown as vscode.Uri))
      .toThrow('URI 不属于');
  });

  it.each(['/storage/emulated/0/Book', 'Book'])('preserves case-sensitive Android/browser names under %s', async base => {
    store.setRootEntry({ kind: 'directory', name: 'Book', path: base });
    const entry = { kind: 'file' as const, name: 'Scene%2F.md', path: base + '/Scene%2F.md' };
    const listing = vi.spyOn(Fs, 'list').mockResolvedValue([entry]);
    const reveal = vi.fn<(request: CodeExplorerRevealRequest) => Promise<void>>().mockResolvedValue();
    const binding = registerCodeExplorerRevealer(reveal);
    try {
      await commands.executeCommand('revealInExplorer', Uri.file(entry.path));
      expect(reveal.mock.calls[0]![0].parts).toEqual(['Scene%2F.md']);
      await expect(commands.executeCommand('revealInExplorer', Uri.file(base + '/scene%2F.md')))
        .rejects.toMatchObject({ code: 'FileNotFound' });
      expect(reveal).toHaveBeenCalledTimes(1);
    } finally { listing.mockRestore(); binding.dispose(); }
  });

  it.each(['root', 'identity', 'renderer'] as const)('retires pending FS reads across %s leave-and-return', async change => {
    await writeFile(join(directory, 'scene.md'), '正文');
    const original = Fs.list;
    let release!: () => void, started!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const began = new Promise<void>(resolve => { started = resolve; });
    const listing = vi.spyOn(Fs, 'list').mockImplementationOnce(async entry => {
      started(); await waiting; return original(entry);
    });
    const reveal = vi.fn<(request: CodeExplorerRevealRequest) => Promise<void>>().mockResolvedValue();
    let binding = registerCodeExplorerRevealer(reveal);
    try {
      const result = commands.executeCommand('revealInExplorer', uri('scene.md')).catch(error => error as Error);
      await began;
      if (change === 'root') { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); }
      else if (change === 'identity') { const id = store.state.workspaceId; store.state.workspaceId = 'other'; store.state.workspaceId = id; }
      else { binding.dispose(); binding = registerCodeExplorerRevealer(reveal); }
      release();
      expect(await result).toMatchObject({ code: 'Unavailable' });
      expect(reveal).not.toHaveBeenCalled();
    } finally { release(); binding.dispose(); listing.mockRestore(); }
  });

  it('lets the latest request win while an older directory lookup is pending', async () => {
    await writeFile(join(directory, 'a.md'), 'a'); await writeFile(join(directory, 'b.md'), 'b');
    const original = Fs.list;
    let release!: () => void, started!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const began = new Promise<void>(resolve => { started = resolve; });
    const listing = vi.spyOn(Fs, 'list').mockImplementationOnce(async entry => { started(); await waiting; return original(entry); });
    const reveal = vi.fn<(request: CodeExplorerRevealRequest) => Promise<void>>().mockResolvedValue();
    const binding = registerCodeExplorerRevealer(reveal);
    try {
      const first = commands.executeCommand('revealInExplorer', uri('a.md')).catch(error => error as Error);
      await began;
      await commands.executeCommand('revealInExplorer', uri('b.md'));
      release();
      expect(await first).toMatchObject({ code: 'Unavailable' });
      expect(reveal.mock.calls.map(([request]) => request.entry.name)).toEqual(['b.md']);
    } finally { release(); listing.mockRestore(); binding.dispose(); }
  });

  it('executes the Code-owned smart reveal fallback through the real builtin', async () => {
    await writeFile(join(directory, 'scene.md'), 'Code original');
    const reveal = vi.fn<(request: CodeExplorerRevealRequest) => Promise<void>>().mockResolvedValue();
    const binding = registerCodeExplorerRevealer(reveal);
    const host = createAnhTrackedOutlineActionHost()!;
    try {
      expect(await revealNotesPath(host, uri('scene.md'))).toBe(true);
      expect(reveal.mock.calls[0]![0].parts).toEqual(['scene.md']);
      expect(store.state.openFiles).toEqual([]);
    } finally { host.dispose?.(); binding.dispose(); }
  });
});

describe('shared Code open-with commands in a real workspace', () => {
  let context: vscode.ExtensionContext;
  let timelines: ReturnType<typeof registerAnhTimelineEditors>;
  beforeEach(async () => {
    vi.stubGlobal('window', browserEventTarget());
    context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    timelines = registerAnhTimelineEditors();
    context.subscriptions.push(timelines, registerAnhRelationshipEditor());
    await ensureRegisterOpenWith(context);
  });
  afterEach(() => {
    quickInput.value?.cancel();
    for (const subscription of context.subscriptions.reverse()) subscription.dispose();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });
  async function pickerFor(resource: vscode.Uri | { resourceUri: vscode.Uri } | undefined, command = 'AndreaNovelHelper.openWith') {
    const pending = commands.executeCommand(command, resource).catch(error => error as Error);
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('打开方式'), { timeout: 10000 });
    return { pending, picker: quickInput.value! };
  }
  async function select(picker: NonNullable<typeof quickInput.value>, label: string) {
    const index = picker.items.findIndex(item => item.label === label);
    expect(index).toBeGreaterThanOrEqual(0); picker.choose(index); await picker.accept();
  }

  it('runs the original Code command and lists real opt-in timeline views without altering source bytes', async () => {
    const text = '// Code 原工程\r\n{events:[], future:{keep:true}}';
    await writeFile(join(directory, '场景%2F.tjson5'), text);
    expect(await commands.getCommands()).toContain('explorer.openWith');
    expect(() => commands.registerCommand('explorer.openWith', () => {})).toThrow('already registered');
    const { pending, picker } = await pickerFor({ resourceUri: uri('场景%2F.tjson5') });
    expect(picker.items.map(item => item.label)).toEqual(['文本编辑器', 'ANH 时间线流程图', 'ANH 时间线甘特图']);
    await select(picker, 'ANH 时间线甘特图'); expect(await pending).toBeUndefined();
    const file = store.getGroupFiles(store.state.editorGroups.activeGroupId)[0]!;
    expect(file.name).toBe('场景%2F.tjson5'); expect(file.editorMode).toBe('andrea.timelineGanttJson5Editor');
    expect(await readFile(join(directory, '场景%2F.tjson5'), 'utf8')).toBe(text);
  });

  it('uses the current custom tab without a TextEditor and switches only the captured split tab back to text', async () => {
    await writeFile(join(directory, 'timeline.tjson5'), '{events:[]}');
    const first = store.state.editorGroups.activeGroupId;
    await commands.executeCommand('vscode.openWith', uri('timeline.tjson5'), 'andrea.timelineJson5Editor');
    const uid = store.getGroupFiles(first)[0]!.uid;
    const second = store.splitEditorGroup(first, 'right', false)!;
    await commands.executeCommand('vscode.openWith', uri('timeline.tjson5'), 'andrea.timelineGanttJson5Editor');
    store.focusEditorGroup(first);
    const document = await workspaceApi.openTextDocument(uri('timeline.tjson5'));
    getMonacoDocument(store.state.openFiles.find(file => file.uid === uid)!, document.languageId).setValue('{events:[], unsaved:true}');
    const { pending, picker } = await pickerFor(undefined);
    expect(picker.items.find(item => item.label === 'ANH 时间线流程图')?.picked).toBe(true);
    store.focusEditorGroup(second);
    await select(picker, '文本编辑器'); expect(await pending).toBeUndefined();
    expect(store.getGroupFiles(first)[0]!.editorMode).toBe('monaco');
    expect(store.getGroupFiles(second)[0]!.editorMode).toBe('andrea.timelineGanttJson5Editor');
    expect(document.getText()).toBe('{events:[], unsaved:true}'); expect(document.isDirty).toBe(true);
    expect(await readFile(join(directory, 'timeline.tjson5'), 'utf8')).toBe('{events:[]}');
  });

  it('keeps the captured group beyond ViewColumn.Nine instead of switching another split', async () => {
    await writeFile(join(directory, 'many.tjson5'), '{}');
    let group = store.state.editorGroups.activeGroupId;
    for (let index = 0; index < 10; index++) group = store.splitEditorGroup(group, 'right', false)!;
    const target = group;
    const { pending, picker } = await pickerFor(uri('many.tjson5'), 'explorer.openWith');
    store.focusEditorGroup(Object.keys(store.state.editorGroups.groups)[0]!);
    await select(picker, 'ANH 时间线流程图'); expect(await pending).toBeUndefined();
    expect(store.state.editorGroups.activeGroupId).toBe(target);
    expect(store.getGroupFiles(target)[0]!.editorMode).toBe('andrea.timelineJson5Editor');
    const text = await pickerFor(undefined);
    store.focusEditorGroup(Object.keys(store.state.editorGroups.groups)[0]!);
    await select(text.picker, '文本编辑器'); expect(await text.pending).toBeUndefined();
    expect(store.state.editorGroups.activeGroupId).toBe(target);
    expect(store.getGroupFiles(target)[0]!.editorMode).toBe('monaco');
  });

  it.each([false, true])('prepares actual image bytes for a registered media editor and rejects retired blob reads (%s)', async retire => {
    const bytes = Buffer.from('89504e470d0a1a0a', 'hex');
    await writeFile(join(directory, 'asset.png'), bytes);
    context.subscriptions.push(editorRegistry.register({ id: 'test.media', name: '图片查看器', priority: 1,
      component: {}, supportedFileTypes: [{ extensions: ['.png'] }] }));
    const { pending, picker } = await pickerFor(uri('asset.png'), 'explorer.openWith');
    if (retire) control.beforeBlob = () => { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); };
    await select(picker, '图片查看器');
    const result = await pending;
    const file = store.state.openFiles.find(file => file.name === 'asset.png')!;
    try {
      if (retire) { expect(result).toMatchObject({ code: 'Unavailable' }); expect(file.mediaUrl).toBeUndefined(); }
      else {
        expect(result).toBeUndefined(); expect(file.mime).toBe('image/png'); expect(file.isImage).toBe(true);
        expect(Buffer.from(await (await fetch(file.mediaUrl!)).arrayBuffer())).toEqual(bytes);
      }
      expect(await readFile(join(directory, 'asset.png'))).toEqual(bytes);
    } finally { if (file.mediaUrl) URL.revokeObjectURL(file.mediaUrl); }
  });

  it('cancels without creating a tab or changing the current editor', async () => {
    await writeFile(join(directory, 'cancel.tjson5'), '{}');
    const before = JSON.stringify(store.state.editorGroups);
    const { pending, picker } = await pickerFor(uri('cancel.tjson5'));
    picker.cancel(); expect(await pending).toBeUndefined();
    expect(JSON.stringify(store.state.editorGroups)).toBe(before);
    expect(codeWindow.tabGroups.all.flatMap(group => group.tabs)).toEqual([]);
  });

  it.each(['root', 'identity', 'group', 'provider', 'tab'] as const)('rejects a pending standard choice after %s retirement without showing the native fallback', async action => {
    await writeFile(join(directory, 'retire.tjson5'), '{}');
    const group = store.state.editorGroups.activeGroupId;
    await commands.executeCommand('vscode.openWith', uri('retire.tjson5'), 'andrea.timelineJson5Editor');
    const tab = store.getGroupFiles(group)[0]!;
    const { pending, picker } = await pickerFor(uri('retire.tjson5'), 'explorer.openWith');
    if (action === 'root') { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); }
    else if (action === 'identity') { const id = store.state.workspaceId; store.state.workspaceId = 'other'; store.state.workspaceId = id; }
    else if (action === 'group') { const other = store.splitEditorGroup(group, 'right', false)!; store.joinEditorGroup(group, other); }
    else if (action === 'provider') timelines.dispose();
    else store.closeEditorTab(group, tab.uid);
    if (quickInput.value === picker) await select(picker, 'ANH 时间线甘特图');
    expect(await pending).toMatchObject({ code: 'Unavailable' });
    expect(quickInput.value).toBeNull();
    expect(store.state.openFiles.find(file => file.uid === tab.uid)?.editorMode).not.toBe('andrea.timelineGanttJson5Editor');
  });

  it('retains the Code native fallback and cancels it on unload instead of opening after disposal', async () => {
    await writeFile(join(directory, 'fallback.md'), 'source');
    const execute = commands.executeCommand.bind(commands);
    vi.spyOn(commands, 'executeCommand').mockImplementation((command, ...args) => {
      if (command === 'explorer.openWith') return Promise.reject(new Error('command not found'));
      return execute(command, ...args);
    });
    const pending = commands.executeCommand('AndreaNovelHelper.openWith', uri('fallback.md'));
    await vi.waitFor(() => expect(quickInput.value?.items[0]?.label).toBe('VS Code 编辑器'));
    for (const subscription of context.subscriptions) subscription.dispose();
    await pending;
    expect(quickInput.value).toBeNull();
    expect(store.getGroupFiles(store.state.editorGroups.activeGroupId)).toEqual([]);
  });

  it('does not mask a standard filesystem rejection with another picker', async () => {
    await expect(showOpenWith(uri('missing.tjson5'))).rejects.toMatchObject({ code: 'FileNotFound' });
    expect(quickInput.value).toBeNull();
  });
});

describe('standard workspace snippet files', () => {
  it('reads real JSONC files in .vscode, refreshes external changes and retires the old workspace cache', async () => {
    await mkdir(join(directory, '.vscode'));
    const path = join(directory, '.vscode/writing.code-snippets');
    await writeFile(path, '{ // 原Code工程\n "灵感": {"scope":"markdown", "prefix":"lg", "body":["${1:手机灵感}","$1"],},}');
    await writeFile(join(directory, '.vscode/ignored.json'), '{"不应加载":{"body":"wrong"}}');
    const binding = bindCodeWorkspaceSnippets();
    try {
      const old = await codeSnippetRegistry.list('markdown'); expect(old.map(snippet => snippet.body)).toEqual(['${1:手机灵感}\n$1']);
      expect(await codeSnippetRegistry.list('plaintext')).toEqual([]);
      await writeFile(path, '{"新灵感":{"prefix":"lg","body":"回家Code继续"}}');
      // This also verifies command-time refresh; the filesystem scanner owns ongoing suggestions.
      expect((await codeSnippetRegistry.list('markdown', true)).map(snippet => snippet.body)).toEqual(['回家Code继续']);
      expect(codeSnippetRegistry.has(old[0]!)).toBe(false);
      await rm(path);
      expect(await codeSnippetRegistry.list('markdown', true)).toEqual([]);
      store.setRootEntry(null); expect(await codeSnippetRegistry.list('markdown')).toEqual([]);
    } finally { binding.dispose(); }
    expect((await readFile(join(directory, '.vscode/ignored.json'), 'utf8'))).toContain('不应加载');
  });
});

function browserEventTarget() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  return {
    addEventListener(type: string, listener: (event: Event) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: Event) => void) { listeners.get(type)?.delete(listener); },
    dispatchEvent(event: Event) { for (const listener of listeners.get(event.type) ?? []) listener(event); return true; },
  };
}

describe('shared Code notes trees in a real workspace', () => {
  let context: vscode.ExtensionContext;
  let feature: NonNullable<ReturnType<typeof registerAnhNotesTrees>>;
  let outlines: NonNullable<ReturnType<typeof registerAnhOutlines>>;
  beforeEach(async () => {
    vi.stubGlobal('window', browserEventTarget());
    await codeConfiguration.setRoot(store.state.rootEntry);
    for (const path of ['novel-helper/notes', 'novel-helper/free-outline', 'novel-helper/dashboard/plan']) await mkdir(join(directory, path), { recursive: true });
    vi.spyOn(codeWindow, 'showTextDocument').mockImplementation(async resource => {
      if (typeof resource === 'string' || !('getText' in resource)) await workspaceApi.openTextDocument(resource);
      return {} as vscode.TextEditor;
    });
    context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    outlines = registerAnhOutlines(context)!;
    feature = registerAnhNotesTrees(context)!;
  });
  afterEach(async () => {
    for (const subscription of context.subscriptions.reverse()) await subscription.dispose();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });
  const provider = (index: number) => feature.trees[index]!.provider;
  it('resolves original target shapes, drive/UNC casing and cyclic virtual targets without decoding paths twice', () => {
    expect(notesTargetUri({ fsPath: uri('章节 %25.md').fsPath })?.toString()).toBe(uri('章节 %25.md').toString());
    expect(notesTargetUri({ entry: { path: uri('正文').fsPath } })?.toString()).toBe(uri('正文').toString());
    expect(notesRelativePath(Uri.file('C:/Book'), Uri.file('c:/book/正文/scene.md'))).toBe('正文/scene.md');
    expect(notesRelativePath(Uri.file('//Server/Share/Book'), Uri.file('//server/share/book/scene.md'))).toBe('scene.md');
    expect(notesRelativePath(uri(''), Uri.file('D:/foreign/source.md'))).toBeUndefined();
    const cycle: { entry?: unknown } = {}; cycle.entry = cycle;
    expect(notesTargetUri(cycle)).toBeUndefined();
    expect(notesTargetUri({ nodeKind: 'group', fullPath: directory })).toBeUndefined();
  });
  it.each(['file', 'folder'] as const)('creates tracked %s with the shared Code workflow and opens only its original virtual outline', async kind => {
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue(kind === 'file' ? '章节 %25' : '第一卷');
    const source = await commands.executeCommand<vscode.Uri>(kind === 'file' ? 'andrea.notes.createTrackedOutlineChapter' : 'andrea.notes.createTrackedOutlineFolder');
    const relative = kind === 'file' ? '章节 %25_outline.md' : '第一卷/第一卷_dir_outline.md';
    const text = await readFile(join(directory, 'novel-helper/outline', relative), 'utf8');
    expect(text).toBe(kind === 'file' ? '# 📄文件大纲\n> 文件：章节 %25.md\n' : '# 📁目录大纲\n> 目录：第一卷\n');
    expect(codeWindow.showTextDocument).toHaveBeenCalledTimes(1);
    expect(codeWindow.showTextDocument).toHaveBeenCalledWith(expect.objectContaining({ scheme: 'andrea-outline', path: `/direct/${relative}` }), { preview: false });
    if (kind === 'file') expect(await readFile(source.fsPath, 'utf8')).toBe('# 章节 %25\n\n');
    // Execute Code's real native physical adapter against the same provider and project format.
    const modulePath = '../../andrea-novel-helper/src/commands/nativeTrackedOutlineActions.ts';
    const native = await import(modulePath) as { createNativeTrackedOutlineActionHost(options: {
      root: vscode.Uri; outlineRoot: vscode.Uri; isCurrent(): boolean; follow(relative: string): Promise<unknown>; refresh(): void;
    }): TrackedOutlineActionHost };
    await mkdir(join(directory, '原生'));
    const host = native.createNativeTrackedOutlineActionHost({ root: uri(''), outlineRoot: uri('novel-helper/outline'), isCurrent: () => true,
      follow: relative => outlines.provider.follow(relative), refresh: feature.refresh });
    await createTrackedOutlineSource(host, kind, uri('原生'));
    expect(await readFile(join(directory, 'novel-helper/outline/原生', relative), 'utf8')).toBe(text);
  });
  it('keeps an existing tracked source intact on duplicate creation and rejects stale creation prompts', async () => {
    await writeFile(join(directory, '章节.md'), 'Code 原文');
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('章节');
    vi.spyOn(codeWindow, 'showWarningMessage').mockResolvedValue(undefined);
    expect(await commands.executeCommand('andrea.notes.createTrackedOutlineChapter')).toBeUndefined();
    expect(await readFile(join(directory, '章节.md'), 'utf8')).toBe('Code 原文');
    expect(codeWindow.showTextDocument).not.toHaveBeenCalled();
    let release!: (value: string) => void;
    vi.mocked(codeWindow.showInputBox).mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const pending = expect(commands.executeCommand('andrea.notes.createTrackedOutlineFolder')).rejects.toThrow('切换');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
    release('过期目录'); await pending;
    await expect(readFile(join(directory, '过期目录'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('uses original smart explorer fallback for tracked source and storage locations', async () => {
    await writeFile(join(directory, 'chapter.md'), '# 正文');
    await mkdir(join(directory, 'novel-helper/outline'), { recursive: true });
    await writeFile(join(directory, 'novel-helper/outline/chapter_outline.md'), '# 大纲');
    const calls: string[] = [];
    context.subscriptions.push(commands.registerCommand('AndreaNovelHelper.wordCount.revealPath', (_target, options) => { expect(options).toEqual({ silent: true }); calls.push('writing'); return false; }));
    context.subscriptions.push(commands.registerCommand('AndreaNovelHelper.package.revealPath', (_target, options) => { expect(options).toEqual({ silent: true }); calls.push('package'); return true; }));
    const item = (await provider(0).getChildren()).find(item => item.label === 'chapter.md')!;
    await commands.executeCommand('andrea.notes.revealTrackedInWritingExplorer', item);
    expect(calls).toEqual(['writing', 'package']); calls.length = 0;
    await commands.executeCommand('andrea.notes.revealTrackedOutlineStorage', item);
    expect(calls).toEqual(['package']);
    await commands.executeCommand('andrea.notes.revealTrackedInOutlineTree', { entry: { path: item.fullPath } });
    expect(feature.trees[0]!.view.selection[0]?.fullPath).toBe(item.fullPath);
  });
  it('retires an in-flight tracked creation when its extension resources are disposed', async () => {
    let release!: (value: string) => void;
    vi.spyOn(codeWindow, 'showInputBox').mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const pending = expect(commands.executeCommand('andrea.notes.createTrackedOutlineChapter')).rejects.toThrow('切换');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    for (const subscription of context.subscriptions.splice(0).reverse()) await subscription.dispose();
    release('卸载后的章节'); await pending;
    await expect(readFile(join(directory, '卸载后的章节.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  async function seedOutlineMetadata(format: 'json' | 'sqlite', outlineRoot = 'novel-helper/outline') {
    await codeConfiguration.getConfiguration('AndreaNovelHelper.database').update('backend', format, 2);
    if (outlineRoot !== 'novel-helper/outline') await codeConfiguration.getConfiguration('AndreaNovelHelper').update('outlinePath', outlineRoot.replace(/\//g, '\\'), 2);
    const outline = `${outlineRoot}/开场_outline.md`;
    await mkdir(join(directory, outlineRoot), { recursive: true });
    await writeFile(join(directory, '开场.md'), '# 正文');
    await writeFile(join(directory, outline), '# 大纲');
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    await backend.initialize();
    try {
      for (const [index, file] of ['开场.md', outline].entries()) {
        const uuid = `ab123456-0000-4000-8000-12345678901${index}`;
        const metadata: TrackedFile = {
          uuid, filePath: join(directory, file), fileName: file.split('/').at(-1)!, fileExtension: '.md',
          size: 31 + index, mtime: 1000 + index, hash: 'original', createdAt: 1, lastTrackedAt: 1, updatedAt: 1,
          wordCountStats: { cjkChars: 10, asciiChars: 0, words: 0, nonWSChars: 12500 + index, nonWSNoPunct: 12000 + index, total: 11000 + index },
          futureMetadata: { keep: ['Code', 'Lite'] },
        };
        await backend.saveFileMetadata(uuid, metadata);
        await backend.savePathMapping(metadata.filePath, uuid);
      }
      await backend.saveIndex({ version: '1.0.0+idx1', futureIndex: true });
    } finally { await backend.close(); }
    feature.refresh();
    return outline;
  }
  async function fileSnapshot(base = directory): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    for (const entry of await readdir(base, { withFileTypes: true })) {
      const path = join(base, entry.name);
      if (entry.isDirectory()) Object.assign(result, await fileSnapshot(path));
      else result[path] = (await readFile(path)).toString('base64');
    }
    return result;
  }
  const tooltipValue = (item: vscode.TreeItem) => typeof item.tooltip === 'string' ? item.tooltip : item.tooltip?.value || '';
  it.each(['json', 'sqlite'] as const)('reads original Code %s outline UUIDs/counts in the actual TreeView without changing project bytes', async format => {
    await seedOutlineMetadata(format, format === 'sqlite' ? '自定义/跟随大纲' : undefined);
    await codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount').update('primaryUnit', 'includePunct', 2);
    await codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount').update('displayFormat', 'wan', 2);
    const before = await fileSnapshot();
    // This assertion measures sharing within one refresh. Real notifications from seeding
    // legitimately start another refresh; watcher-driven invalidation is tested below.
    for (const subscription of context.subscriptions) {
      if ('ignoreCreateEvents' in subscription) subscription.dispose();
    }
    const database = await import('../src/services/trackingDatabase');
    const read = vi.spyOn(database, 'readTrackingDatabase');
    feature.refresh();
    const view = codeTreeViews.value.find(view => view.id === ANH_NOTES_VIEW_IDS[0])!;
    await view.refresh();
    const item = view.roots.find(node => node.item.label === '开场.md')!.item;
    const text = tooltipValue(item);
    expect(text).toContain('**跟随大纲元数据**');
    expect(text).toContain(new MarkdownString().appendText('ab123456-0000-4000-8000-123456789010').value);
    expect(text).toContain(new MarkdownString().appendText('ab123456-0000-4000-8000-123456789011').value);
    expect(text).toContain('**字数（含标点）**: ' + new MarkdownString().appendText('1.250万').value);
    expect(text).toContain('**大纲大小**: 32 B');
    expect(text).toContain(new MarkdownString().appendText(new Date(1001).toLocaleString('zh-CN', { hour12: false })).value);
    const entries = await provider(0).getChildren();
    await Promise.all(entries.map(item => provider(0).getTreeItem(item)));
    expect(read).toHaveBeenCalledTimes(1);
    expect(typeof item.tooltip === 'object' && item.tooltip.isTrusted).toBeFalsy();
    expect(typeof item.tooltip === 'object' && item.tooltip.supportHtml).toBeFalsy();
    expect(await fileSnapshot()).toEqual(before);
  });
  it.each(['json', 'sqlite'] as const)('ignores stale %s metadata for a missing outline and invalidates counts on refresh', async format => {
    const outline = await seedOutlineMetadata(format);
    await rm(join(directory, outline));
    const database = await import('../src/services/trackingDatabase');
    const read = vi.spyOn(database, 'readTrackingDatabase');
    feature.refresh();
    const source = (await provider(0).getChildren()).find(item => item.label === '开场.md')!;
    let text = '';
    // The real deletion notification may retire the first metadata read. Assert
    // the current refresh's result rather than requiring a retired read to publish.
    await vi.waitFor(async () => {
      text = tooltipValue(await provider(0).getTreeItem(source));
      expect(text).toContain('**大纲 UUID**: 未追踪');
      expect(text).toContain('**字数（词计）**: 11000');
      expect(text).not.toContain('**大纲大小**');
    });
    const reads = read.mock.calls.length;
    await database.updateTrackingDatabase(store.state.rootEntry!, snapshot => {
      snapshot.files['ab123456-0000-4000-8000-123456789010']!.wordCountStats!.total = 777;
    });
    // Real filesystem notifications may already have refreshed the JSON shards.
    provider(0).refresh();
    await vi.waitFor(async () => {
      text = tooltipValue(await provider(0).getTreeItem(source));
      expect(text).toContain('**字数（词计）**: 777');
    });
    expect(read.mock.calls.length).toBeGreaterThan(reads);
  });
  it('drops delayed database results after leaving and returning to the same workspace', async () => {
    await seedOutlineMetadata('json');
    const source = (await provider(0).getChildren()).find(item => item.label === '开场.md')!;
    const database = await import('../src/services/trackingDatabase');
    const original = database.readTrackingDatabase;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(database, 'readTrackingDatabase').mockImplementation(async (...args) => { await gate; return original(...args); });
    feature.refresh();
    const pending = provider(0).getTreeItem(source);
    const old = store.state.rootEntry;
    store.setRootEntry(null); store.setRootEntry(old);
    release(); await pending;
    expect(source.tooltip).toBe(source.fullPath);
    expect(await provider(0).getChildren()).toEqual([]);
  });
  it('reports broken metadata as escaped untrusted text while preserving the database', async () => {
    await seedOutlineMetadata('json');
    const path = join(directory, 'novel-helper/.anh-fsdb/index.json');
    await writeFile(path, '{broken'); feature.refresh();
    const before = await fileSnapshot();
    const source = (await provider(0).getChildren()).find(item => item.label === '开场.md')!;
    expect(tooltipValue(await provider(0).getTreeItem(source))).toContain('**元数据读取失败**');
    expect(await fileSnapshot()).toEqual(before);
    const { buildTrackedOutlineTooltip } = await import('../../andrea-novel-helper/src/Provider/view/trackedOutlineTooltip');
    const unsafe = buildTrackedOutlineTooltip({ sourcePath: '[click](command:evil)', readError: '<script>evil()</script>' });
    expect(unsafe.value).not.toContain('[click](command:evil)');
    expect(unsafe.value).not.toContain('<script>');
    expect(unsafe.isTrusted).toBeFalsy();
  });
  it('preserves original unit/format selection and zero-count fallback in the shared Code formatter', async () => {
    const { buildTrackedOutlineTooltip } = await import('../../andrea-novel-helper/src/Provider/view/trackedOutlineTooltip');
    const sourceMeta = { uuid: 'source', size: 0, mtime: 0,
      wordCountStats: { cjkChars: 0, asciiChars: 0, words: 0, nonWSChars: 0, nonWSNoPunct: 12500, total: 11000 } };
    for (const [unit, format, expected] of [
      ['includePunct', 'k', '**字数（含标点）**: 11k'],
      ['nonWSNoPunct', 'qian', '**字数（不含标点）**: 12\\.500千'],
      ['unsupported', 'raw', '**字数（词计）**: 11000'],
    ]) {
      await codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount').update('primaryUnit', unit, 2);
      await codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount').update('displayFormat', format, 2);
      const result = buildTrackedOutlineTooltip({ sourcePath: '/Book/source.md', sourceMeta });
      expect(result.value).toContain(expected);
      expect(result.value).not.toContain('**最近更新**');
    }
  });
  it('does not create a tracking database when an untracked project is browsed', async () => {
    await writeFile(join(directory, '未追踪.md'), '# 手机灵感');
    const before = await fileSnapshot();
    feature.refresh();
    const source = (await provider(0).getChildren()).find(item => item.label === '未追踪.md')!;
    const result = tooltipValue(await provider(0).getTreeItem(source));
    expect(result).toContain('**源 UUID**: 未追踪');
    expect(result).toContain('**字数（词计）**: 未统计');
    expect(await fileSnapshot()).toEqual(before);
  });
  it('registers the four original Code views, original item commands and stable identities with lazy children', async () => {
    const { NotesTreeProvider } = await import('../../andrea-novel-helper/src/Provider/view/portableNotesTree');
    await mkdir(join(directory, 'novel-helper/notes/资料'));
    await writeFile(join(directory, 'novel-helper/notes/灵感.md'), '# 灵感');
    await writeFile(join(directory, 'novel-helper/notes/资料/场景.MD'), '# 场景');
    await writeFile(join(directory, 'novel-helper/notes/忽略.txt'), 'text');
    expect(feature.trees.every(tree => tree.provider instanceof NotesTreeProvider)).toBe(true);
    expect(codeTreeViews.value.filter(tree => (ANH_NOTES_VIEW_IDS as readonly string[]).includes(tree.id)).map(tree => tree.id)).toEqual(ANH_NOTES_VIEW_IDS);
    const roots = await provider(3).getChildren();
    expect(roots.map(item => item.label)).toEqual(['资料', '灵感.md']);
    expect(roots[0]!.contextValue).toBe('andreaNotesFolder');
    expect(roots[1]!.command?.command).toBe('andrea.notes.open');
    expect((await provider(3).getChildren())[1]!.id).toBe(roots[1]!.id);
    const children = await provider(3).getChildren(roots[0]);
    expect(children.map(item => item.label)).toEqual(['场景.MD']);
    expect((await provider(3).getParent(children[0]!))?.id).toBe(roots[0]!.id);
    await expect(provider(0).getChildren(roots[0])).resolves.toEqual([]);
    expect(await provider(3).getParent(roots[0]!)).toBeUndefined();
  });
  it('uses the original tracked-source and ignore rules while retaining hidden project resources', async () => {
    await mkdir(join(directory, '正文'));
    await writeFile(join(directory, '正文/开场.md'), '# 开场');
    await writeFile(join(directory, '正文/跳过.md'), '# 跳过');
    await writeFile(join(directory, '正文/image.png'), 'binary');
    await writeFile(join(directory, '.wcignore'), '正文/跳过.md\n');
    const roots = await provider(0).getChildren();
    expect(roots.some(item => item.label === '.git')).toBe(false);
    const folder = roots.find(item => item.label === '正文')!;
    expect(folder.command?.command).toBe('andrea.notes.openTrackedDirectoryOutline');
    const children = await provider(0).getChildren(folder);
    expect(children.map(item => item.label)).toEqual(['开场.md']);
    expect(children[0]!.command?.command).toBe('andrea.notes.openTrackedChapterOutline');
  });
  it('groups daily plans by original filename/frontmatter/mtime precedence and restores flat folders when disabled', async () => {
    const base = 'novel-helper/dashboard/plan';
    await writeFile(join(directory, base, '2026-01-03.md'), 'date: 2025-02-01\n');
    await writeFile(join(directory, base, '自定义.md'), '---\ndate: 2025-02-04\n---\n');
    await writeFile(join(directory, base, '无日期.md'), '# 计划');
    await utimes(join(directory, base, '无日期.md'), new Date(2024, 5, 1), new Date(2024, 5, 1));
    await mkdir(join(directory, base, '子目录'));
    const groups = await provider(2).getChildren();
    expect(groups.map(item => item.label)).toEqual(['2026年01月', '2025年02月', '2024年06月']);
    const children = await provider(2).getChildren(groups[0]);
    expect(children[0]!.label).toBe('2026-01-03.md');
    expect((await provider(2).getParent(children[0]!))?.id).toBe(groups[0]!.id);
    const config = codeConfiguration.getConfiguration('AndreaNovelHelper.writingDashboard', { root: store.state.rootEntry });
    await config.update('planSidebar.groupByTime', false, 2);
    expect((await provider(2).getChildren()).map(item => item.label)).toContain('子目录');
  });
  it('renames through the shared Code action, relocates the actual document and protects dirty content before deletion', async () => {
    await writeFile(join(directory, 'novel-helper/notes/旧名.md'), '# 手机灵感');
    const item = (await provider(3).getChildren())[0]!;
    const document = await workspaceApi.openTextDocument(Uri.file(item.fullPath));
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('新名');
    await commands.executeCommand('andrea.notes.rename', item);
    expect(await readFile(join(directory, 'novel-helper/notes/新名.md'), 'utf8')).toBe('# 手机灵感');
    expect(document.fileName.replace(/\\/g, '/')).toBe(join(directory, 'novel-helper/notes/新名.md').replace(/\\/g, '/'));
    const renamed = (await provider(3).getChildren())[0]!;
    const file = store.state.openFiles.find(file => file.name === '新名.md')!;
    getMonacoDocument(file, 'markdown').setValue('尚未保存');
    expect(document.isDirty).toBe(true);
    await expect(commands.executeCommand('andrea.notes.delete', renamed)).rejects.toThrow('未保存');
    expect(await readFile(join(directory, 'novel-helper/notes/新名.md'), 'utf8')).toBe('# 手机灵感');
    expect(await document.save()).toBe(true);
    vi.spyOn(codeWindow, 'showWarningMessage').mockImplementation(() => Promise.resolve('删除') as never);
    await commands.executeCommand('andrea.notes.delete', renamed);
    await expect(readFile(join(directory, 'novel-helper/notes/新名.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('refuses a stale rename after leaving and returning to the same root', async () => {
    await writeFile(join(directory, 'novel-helper/notes/保留.md'), '原内容');
    const item = (await provider(3).getChildren())[0]!;
    let release!: (value: string) => void;
    vi.spyOn(codeWindow, 'showInputBox').mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const renaming = expect(commands.executeCommand('andrea.notes.rename', item)).rejects.toThrow('切换');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
    release('错误的新名'); await renaming;
    expect(await readFile(join(directory, 'novel-helper/notes/保留.md'), 'utf8')).toBe('原内容');
    expect(await provider(3).getChildren()).toEqual([]);
  });
  it('creates original daily-plan templates and selected layout state without overwriting an existing file', async () => {
    vi.spyOn(codeWindow, 'showQuickPick').mockImplementation(() => Promise.resolve({ value: 'date' }) as never);
    const created = await commands.executeCommand<vscode.Uri>('andrea.notes.createDailyPlan');
    const first = await readFile(created.fsPath, 'utf8');
    expect(first).toContain('date:');
    const second = await commands.executeCommand<vscode.Uri>('andrea.notes.createDailyPlan');
    expect(second.fsPath).not.toBe(created.fsPath);
    expect(await readFile(created.fsPath, 'utf8')).toBe(first);
    const layout = JSON.parse(await readFile(join(directory, 'novel-helper/dashboard/layout.json'), 'utf8')) as { selectedPlanFile: string };
    expect(layout.selectedPlanFile).toBe(second.path.split('/').at(-1));
  });
  it('creates a nested note and folder through original workflow templates and rejects virtual/foreign targets', async () => {
    await mkdir(join(directory, 'novel-helper/notes/资料'));
    const item = (await provider(3).getChildren())[0]!;
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('场景');
    const note = await commands.executeCommand<vscode.Uri>('andrea.notes.createInFolder', item);
    expect(await readFile(note.fsPath, 'utf8')).toBe('# 场景\n\n');
    await commands.executeCommand('andrea.notes.createFolderInFolder', item);
    expect((await provider(3).getChildren(item)).map(item => item.label)).toEqual(['场景', '场景.md']);
    const { NotesItem } = await import('../../andrea-novel-helper/src/Provider/view/portableNotesTree');
    const info = new NotesItem(ANH_NOTES_VIEW_IDS[3], '信息', false, 'info', true);
    expect(await commands.executeCommand('andrea.notes.delete', info)).toBeUndefined();
    expect(await commands.executeCommand('andrea.notes.createInFolder', new NotesItem(ANH_NOTES_VIEW_IDS[3], directory, true))).toBeUndefined();
  });
  it('rejects external note changes during a rename prompt', async () => {
    const path = join(directory, 'novel-helper/notes/灵感.md');
    await writeFile(path, '初始文字');
    const item = (await provider(3).getChildren())[0]!;
    let release!: (value: string) => void;
    vi.spyOn(codeWindow, 'showInputBox').mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const renaming = expect(commands.executeCommand('andrea.notes.rename', item)).rejects.toThrow('已被修改');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await writeFile(path, '桌面端新补充的文字'); release('新名'); await renaming;
    expect(await readFile(path, 'utf8')).toBe('桌面端新补充的文字');
  });
  it('keeps directory collisions and corrupted layout content intact when creating plans', async () => {
    vi.spyOn(codeWindow, 'showQuickPick').mockImplementation(() => Promise.resolve({ value: 'custom' }) as never);
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('灵感计划');
    await mkdir(join(directory, 'novel-helper/dashboard/plan/灵感计划.md'));
    const created = await commands.executeCommand<vscode.Uri>('andrea.notes.createDailyPlan');
    expect(created.path).toMatch(/灵感计划-2\.md$/);
    await writeFile(join(directory, 'novel-helper/dashboard/layout.json'), '{broken');
    await expect(commands.executeCommand('andrea.notes.createDailyPlan')).rejects.toThrow();
    expect(await readFile(join(directory, 'novel-helper/dashboard/layout.json'), 'utf8')).toBe('{broken');
    await expect(readFile(join(directory, 'novel-helper/dashboard/plan/灵感计划-3.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('migrates the original legacy plan and keeps unknown layout fields when creating from the daily-plan tree', async () => {
    const base = 'novel-helper/dashboard';
    const legacy = '\uFEFF# 电脑上的旧计划\r\n\r\n- 手机接续\r\n';
    await writeFile(join(directory, base, 'plan.md'), legacy);
    await writeFile(join(directory, base, 'layout.json'), '\uFEFF{"selectedPlanFile":"plan.md","future":{"keep":true},"windows":[{"id":"desktop","x":900}]}');
    vi.spyOn(codeWindow, 'showQuickPick').mockImplementation(() => Promise.resolve({ value: 'custom' }) as never);
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('手机灵感');
    const created = await commands.executeCommand<vscode.Uri>('andrea.notes.createDailyPlan');
    expect(created.path).toMatch(/手机灵感\.md$/);
    expect(await readFile(join(directory, base, 'plan/plan.md'), 'utf8')).toBe(legacy);
    expect(await readFile(join(directory, base, 'plan.md'), 'utf8')).toBe(legacy);
    expect(JSON.parse(await readFile(join(directory, base, 'layout.json'), 'utf8'))).toEqual({
      selectedPlanFile: '手机灵感.md', future: { keep: true }, windows: [{ id: 'desktop', x: 900 }],
    });
    const { createDashboardModel } = await import('@anh/compat-core/writing-dashboard-model');
    const { createAnhDashboardModelHost } = await import('../src/anh/writingDashboardHost');
    const reloaded = await createDashboardModel(createAnhDashboardModelHost(() => {})).load();
    expect(reloaded.selectedPlanFile).toBe('手机灵感.md');
    expect(reloaded.planMarkdown).toBe(await readFile(created.fsPath, 'utf8'));
  });
  it('protects a dirty layout and refreshes its clean editor after daily-plan creation', async () => {
    const path = 'novel-helper/dashboard/layout.json', original = '{"future":42}';
    await writeFile(join(directory, path), original);
    const document = await workspaceApi.openTextDocument(uri(path));
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    const model = getMonacoDocument(file, 'jsonc');
    model.setValue('{"future":43}');
    vi.spyOn(codeWindow, 'showQuickPick').mockImplementation(() => Promise.resolve({ value: 'custom' }) as never);
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('待创建');
    await expect(commands.executeCommand('andrea.notes.createDailyPlan')).rejects.toThrow('未保存');
    expect(await readFile(join(directory, path), 'utf8')).toBe(original);
    expect(document.getText()).toBe('{"future":43}');
    expect(await readdir(join(directory, 'novel-helper/dashboard/plan'))).toEqual([]);
    model.setValue(original);
    await commands.executeCommand('andrea.notes.createDailyPlan');
    const saved = await readFile(join(directory, path), 'utf8');
    expect(document.getText()).toBe(saved);
    expect(document.isDirty).toBe(false);
    expect(JSON.parse(saved)).toEqual({ future: 42, selectedPlanFile: '待创建.md' });
  });
  it('rolls back migrated and new plans when the final daily-plan layout write fails', async () => {
    const base = 'novel-helper/dashboard', legacy = '# 原来的日计划\r\n';
    await writeFile(join(directory, base, 'plan.md'), legacy);
    await writeFile(join(directory, base, 'layout.json'), '{"future":true}');
    vi.spyOn(codeWindow, 'showQuickPick').mockImplementation(() => Promise.resolve({ value: 'custom' }) as never);
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('失败计划');
    const write = Fs.writeText;
    let failed = false;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (dir, name, text) => {
      if (name === 'layout.json' && !failed) { failed = true; throw new Error('layout storage failure'); }
      return write(dir, name, text);
    });
    await expect(commands.executeCommand('andrea.notes.createDailyPlan')).rejects.toThrow('layout storage failure');
    expect(failed).toBe(true);
    expect(await readdir(join(directory, base, 'plan'))).toEqual([]);
    expect(await readFile(join(directory, base, 'plan.md'), 'utf8')).toBe(legacy);
    expect(await readFile(join(directory, base, 'layout.json'), 'utf8')).toBe('{"future":true}');
  });
  it('retires plan creation queued behind the workspace file gate', async () => {
    const plans = await import('../src/anh/writingDashboardHost');
    const queued = vi.spyOn(plans, 'createAnhDashboardPlan');
    vi.spyOn(codeWindow, 'showQuickPick').mockImplementation(() => Promise.resolve({ value: 'date' }) as never);
    let release!: () => void;
    const held = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const creating = expect(commands.executeCommand('andrea.notes.createDailyPlan')).rejects.toThrow('切换');
    await vi.waitFor(() => expect(queued).toHaveBeenCalledOnce());
    const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
    release(); await held; await creating;
    await expect(readFile(join(directory, 'novel-helper/dashboard/layout.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('shared Code following outlines in a real workspace', () => {
  let context: vscode.ExtensionContext;
  let feature: NonNullable<ReturnType<typeof registerAnhOutlines>>;
  let active: vscode.TextEditor | undefined;
  let visible: vscode.TextEditor[];
  beforeEach(async () => {
    vi.stubGlobal('window', browserEventTarget());
    active = undefined; visible = [];
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockImplementation(() => active);
    vi.spyOn(codeWindow, 'visibleTextEditors', 'get').mockImplementation(() => visible);
    vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showTextDocument').mockImplementation(async (resource, options) => {
      const document = typeof resource !== 'string' && 'getText' in resource ? resource : await workspaceApi.openTextDocument(resource);
      const { ensureCodeEditorGroupColumn } = await import('../src/services/codeEditorGroupColumns');
      const settings = typeof options === 'number' ? { viewColumn: options } : options;
      const column = Number(settings?.viewColumn);
      const group = column > 0 ? ensureCodeEditorGroupColumn(column) : store.state.editorGroups.activeGroupId;
      const file = store.state.openFiles.find(file => file.resourceUri === document.uri.toString() || file.path === document.fileName)!;
      store.openFileInGroup(file.uid, group, true);
      active = { document, viewColumn: codeWindow.tabGroups.activeTabGroup.viewColumn } as vscode.TextEditor;
      visible = [...visible.filter(editor => editor.document.uri.toString() !== document.uri.toString()), active];
      return active;
    });
    await codeConfiguration.setRoot(store.state.rootEntry);
    context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    const { registerAnhOutlines } = await import('../src/anh/outlines');
    feature = registerAnhOutlines(context)!;
  });
  afterEach(async () => {
    for (const item of context.subscriptions.reverse()) await item.dispose();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });
  const selectSource = async (path: string) => {
    await mkdir(join(directory, path, '..'), { recursive: true });
    await writeFile(join(directory, path), '# 正文');
    const document = await workspaceApi.openTextDocument(uri(path));
    active = { document, viewColumn: 1 } as vscode.TextEditor;
    visible = [active];
  };
  const double = async () => {
    const { registerCodeGroupCommands } = await import('../src/services/codeGroupCommands');
    const groups = registerCodeGroupCommands();
    try { await commands.executeCommand('AndreaNovelHelper.openDoubleOutline'); }
    finally { groups.dispose(); }
  };
  it('opens the original directory/file alias documents in three actual groups and writes their Code paths', async () => {
    await selectSource('第一卷/开场.md');
    await double();
    const { groupIds } = await import('../src/services/editorGroupLayout');
    expect(groupIds(store.state.editorGroups.root)).toHaveLength(3);
    expect(feature.provider.currentRelative('dir')).toBe('第一卷/第一卷_dir_outline.md');
    expect(feature.provider.currentRelative('file')).toBe('第一卷/开场_outline.md');
    expect(await readFile(join(directory, 'novel-helper/outline/第一卷/开场_outline.md'), 'utf8')).toBe('# 📄文件大纲\n> 文件：开场.md\n');
    const bottom = store.getGroupFiles(store.state.editorGroups.activeGroupId);
    expect(bottom.some(file => file.resourceUri && Uri.parse(file.resourceUri).path === '/文件大纲.md')).toBe(true);
    expect(bottom.some(file => file.resourceUri && Uri.parse(file.resourceUri).path === '/目录大纲.md')).toBe(false);
  });
  it('pins a dirty alias to its old chapter, saves there, then follows the new chapter after save', async () => {
    await selectSource('one.md'); await double();
    const { outlineAliasUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    const document = await workspaceApi.openTextDocument(outlineAliasUri('file'));
    const tab = store.state.openFiles.find(file => file.resourceUri === document.uri.toString())!;
    getMonacoDocument(tab, 'markdown').setValue('手机记录的旧章灵感');
    await selectSource('two.md');
    await expect(double()).rejects.toThrow('未保存');
    expect(feature.provider.currentRelative('file')).toBe('one_outline.md');
    expect(await document.save()).toBe(true);
    expect(await readFile(join(directory, 'novel-helper/outline/one_outline.md'), 'utf8')).toBe('手机记录的旧章灵感');
    expect(await readFile(join(directory, 'novel-helper/outline/two_outline.md'), 'utf8')).toBe('# 📄文件大纲\n> 文件：two.md\n');
    await double();
    expect(feature.provider.currentRelative('file')).toBe('two_outline.md');
  });
  it('rejects external file changes and physical dirty buffers instead of overwriting either one', async () => {
    await selectSource('chapter.md'); await double();
    const { outlineAliasUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    const document = await workspaceApi.openTextDocument(outlineAliasUri('file'));
    const tab = store.state.openFiles.find(file => file.resourceUri === document.uri.toString())!;
    getMonacoDocument(tab, 'markdown').setValue('未保存灵感');
    const physical = 'novel-helper/outline/chapter_outline.md';
    await writeFile(join(directory, physical), '外部的新版本');
    expect(await document.save()).toBe(false);
    expect(document.getText()).toBe('未保存灵感');
    expect(await readFile(join(directory, physical), 'utf8')).toBe('外部的新版本');
    await writeFile(join(directory, physical), '# 📄文件大纲\n> 文件：chapter.md\n');
    const physicalDocument = await workspaceApi.openTextDocument(uri(physical));
    const physicalTab = store.state.openFiles.find(file => file.path === physicalDocument.fileName)!;
    getMonacoDocument(physicalTab, 'markdown').setValue('原文件尚未保存');
    expect(await document.save()).toBe(false);
    expect(physicalDocument.getText()).toBe('原文件尚未保存');
    expect(document.getText()).toBe('未保存灵感');
  });
  it('uses literal percent/pipe/equal names without double decoding and refuses traversal', async () => {
    const { outlineDirectUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    // Pipe is not a legal native Windows filename; query values still test '=' and '%'.
    const relative = '中文%2F=100%_outline.md';
    await mkdir(join(directory, 'novel-helper/outline'), { recursive: true });
    await writeFile(join(directory, 'novel-helper/outline', relative), '原内容');
    const target = outlineDirectUri(relative), document = await workspaceApi.openTextDocument(target);
    expect(document.getText()).toBe('原内容');
    const tab = store.state.openFiles.find(file => file.resourceUri === target.toString())!;
    getMonacoDocument(tab, 'markdown').setValue('百分号接续'); await document.save();
    expect(await readFile(join(directory, 'novel-helper/outline', relative), 'utf8')).toBe('百分号接续');
    await expect(feature.provider.readFile(Uri.parse('andrea-outline://outline/?rel=..%2Fescape.md'))).rejects.toThrow();
    await expect(feature.provider.readFile(Uri.parse('andrea-outline://other/direct/file.md'))).rejects.toThrow();
  });
  it('allows choosing a fixed outline without an active document and respects the original ignore rules', async () => {
    await mkdir(join(directory, 'draft'), { recursive: true });
    await writeFile(join(directory, 'draft/scene.md'), '正文');
    await writeFile(join(directory, 'ignored.md'), '不展示');
    await writeFile(join(directory, '.wcignore'), 'ignored.md\n');
    const opening = commands.executeCommand('AndreaNovelHelper.openOutlinePicker');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
    quickInput.value!.active = 2; await quickInput.value!.accept();
    await vi.waitFor(() => expect(quickInput.value?.items.some(item => item.label === '$(folder) draft/')).toBe(true));
    expect(quickInput.value!.items.some(item => item.label.includes('ignored.md'))).toBe(false);
    const index = quickInput.value!.items.findIndex(item => item.label === '$(folder) draft/');
    quickInput.value!.active = index; await quickInput.value!.accept();
    await vi.waitFor(() => expect(quickInput.value?.items.some(item => item.label === '$(file) scene.md')).toBe(true));
    quickInput.value!.active = quickInput.value!.items.findIndex(item => item.label === '$(file) scene.md'); await quickInput.value!.accept();
    await opening;
    expect(active?.document.uri.path).toBe('/direct/draft/scene_outline.md');
    expect(await readFile(join(directory, 'novel-helper/outline/draft/scene_outline.md'), 'utf8')).toBe('# 📄文件大纲\n> 文件：scene.md\n');
  });
  it('retires queued alias writes when leaving and returning to the same workspace', async () => {
    await selectSource('chapter.md'); await double();
    const { outlineAliasUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    const root = store.state.rootEntry;
    store.setRootEntry(null); store.setRootEntry(root);
    await expect(workspaceApi.fs.writeFile(outlineAliasUri('file'), new TextEncoder().encode('错误的旧会话'))).rejects.toThrow();
    expect(await readFile(join(directory, 'novel-helper/outline/chapter_outline.md'), 'utf8')).toBe('# 📄文件大纲\n> 文件：chapter.md\n');
  });
  it('runs the native provider as the same shared class against the real physical workspace', async () => {
    const { MemoryOutlineFSProvider } = await import('../../andrea-novel-helper/src/Provider/fileSystem/MemoryOutlineFSProvider');
    const { PortableOutlineFSProvider, outlineAliasUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    const root = join(directory, 'novel-helper/outline'); await mkdir(root, { recursive: true });
    await writeFile(join(root, 'native_outline.md'), 'Code原生大纲');
    const provider = new MemoryOutlineFSProvider(root);
    try {
      expect(provider).toBeInstanceOf(PortableOutlineFSProvider);
      await provider.follow('native_outline.md');
      expect(new TextDecoder().decode(await provider.readFile(outlineAliasUri('file')))).toBe('Code原生大纲');
      await provider.writeFile(outlineAliasUri('file'), new TextEncoder().encode('Lite接续同一个文件'));
      expect(await readFile(join(root, 'native_outline.md'), 'utf8')).toBe('Lite接续同一个文件');
      await writeFile(join(root, 'native_outline.md'), '外部修改');
      await expect(provider.writeFile(outlineAliasUri('file'), new TextEncoder().encode('不应覆盖'))).rejects.toThrow('已被修改');
    } finally { provider.dispose(); }
  });
  it('focuses the spatial group below and creates explicit columns without replacing unrelated groups', async () => {
    const { registerCodeGroupCommands } = await import('../src/services/codeGroupCommands');
    const { groupIds } = await import('../src/services/editorGroupLayout');
    const registration = registerCodeGroupCommands();
    try {
      const first = store.state.editorGroups.activeGroupId;
      await commands.executeCommand('workbench.action.focusSecondEditorGroup');
      const upper = store.state.editorGroups.activeGroupId;
      await commands.executeCommand('workbench.action.splitEditorDown');
      const lower = store.state.editorGroups.activeGroupId;
      store.focusEditorGroup(upper);
      await commands.executeCommand('workbench.action.focusBelowGroup');
      expect(store.state.editorGroups.activeGroupId).toBe(lower);
      expect(groupIds(store.state.editorGroups.root)).toEqual([first, upper, lower]);
      await commands.executeCommand('workbench.action.focusFourthEditorGroup');
      expect(groupIds(store.state.editorGroups.root)).toHaveLength(4);
    } finally { registration.dispose(); }
  });
  it('continues the same custom-path outline through the real native controller and the Lite transaction adapter', async () => {
    for (const item of context.subscriptions.splice(0).reverse()) await item.dispose();
    await mkdir(join(directory, '.vscode'), { recursive: true });
    await writeFile(join(directory, '.vscode/settings.json'), '{"AndreaNovelHelper.outlinePath":"资料/大纲"}');
    await codeConfiguration.load(store.state.rootEntry, true);
    const { registerNativeOutlineFeatures } = await import('../../andrea-novel-helper/src/commands/nativeOutlineFeatures');
    feature = registerNativeOutlineFeatures(context)!;
    await selectSource('章节.md'); await double();
    const path = join(directory, '资料/大纲/章节_outline.md');
    expect(await readFile(path, 'utf8')).toBe('# 📄文件大纲\n> 文件：章节.md\n');
    for (const item of context.subscriptions.splice(0).reverse()) await item.dispose();
    // Closing old provider views is deliberate: unloaded providers retire their buffers.
    store.state.openFiles = []; store.restoreEditorGroups(); active = undefined; visible = [];
    const { registerAnhOutlines } = await import('../src/anh/outlines');
    feature = registerAnhOutlines(context)!;
    await selectSource('章节.md'); await double();
    const { outlineAliasUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    const document = await workspaceApi.openTextDocument(outlineAliasUri('file'));
    const tab = store.state.openFiles.find(file => file.resourceUri === document.uri.toString())!;
    getMonacoDocument(tab, 'markdown').setValue('手机记录，桌面接续');
    expect(await document.save()).toBe(true);
    expect(await readFile(path, 'utf8')).toBe('手机记录，桌面接续');
    await expect(readFile(join(directory, 'novel-helper/outline/章节_outline.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('uses the effective Code user setting for both tracked notes and following-outline views', async () => {
    const config = codeConfiguration.getConfiguration('AndreaNovelHelper', { root: store.state.rootEntry });
    await config.update('outlinePath', '用户设置的大纲', 1);
    try {
      const { getOutlineRootPath } = await import('../src/services/notesOutlineCompatibility');
      expect(await getOutlineRootPath(store.state.rootEntry!)).toBe('用户设置的大纲');
      for (const item of context.subscriptions.splice(0).reverse()) await item.dispose();
      const { registerAnhOutlines } = await import('../src/anh/outlines');
      feature = registerAnhOutlines(context)!;
      await selectSource('chapter.md'); await double();
      expect(await readFile(join(directory, '用户设置的大纲/chapter_outline.md'), 'utf8')).toContain('chapter.md');
    } finally { await config.update('outlinePath', undefined, 1); }
  });
  it.each(['canonical', 'legacy'])('refreshes an open %s fixed outline from the physical workspace watcher', async address => {
    const notified = vi.spyOn(feature.provider, 'notifyPhysicalChange');
    const relative = 'novel-helper/outline/fixed_outline.md';
    await mkdir(join(directory, 'novel-helper/outline'), { recursive: true });
    await writeFile(join(directory, relative), '初始内容');
    const { outlineDirectUri } = await import('../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider');
    const target = outlineDirectUri('fixed_outline.md');
    const document = await workspaceApi.openTextDocument(address === 'legacy' ? target.with({ path: '/', query: 'rel=fixed_outline.md' }) : target);
    expect(document.getText()).toBe('初始内容');
    await writeFile(join(directory, relative), '外部接续后的内容');
    window.dispatchEvent(new Event('workspace-files-changed'));
    await vi.waitFor(() => expect(notified).toHaveBeenCalledWith('fixed_outline.md'));
    await vi.waitFor(() => expect(document.getText()).toBe('外部接续后的内容'));
    expect(document.isDirty).toBe(false);
    const tab = store.state.openFiles.find(file => file.resourceUri === document.uri.toString())!;
    getMonacoDocument(tab, 'markdown').setValue('手机尚未保存的文字');
    notified.mockClear();
    await writeFile(join(directory, relative), '桌面后续修改');
    window.dispatchEvent(new Event('workspace-files-changed'));
    await vi.waitFor(() => expect(notified).toHaveBeenCalledWith('fixed_outline.md'));
    expect(await document.save()).toBe(false);
    expect(document.getText()).toBe('手机尚未保存的文字');
    expect(await readFile(join(directory, relative), 'utf8')).toBe('桌面后续修改');
  });
});

describe('bundled ANH extension lifecycle in a real workspace', () => {
  beforeEach(async () => {
    vi.stubGlobal('window', browserEventTarget());
    updateCodeWindowState(true);
    await codeConfiguration.setRoot(store.state.rootEntry);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const install = async () => {
    const { createAnhExtensionDescriptor } = await import('../src/anh/manifest');
    const host = await import('../src/services/codeExtensions');
    const descriptor = createAnhExtensionDescriptor();
    const registration = host.registerPortableExtension(descriptor);
    return { ...host, descriptor, registration, extension: host.extensions.getExtension(descriptor.id)! };
  };
  it('owns all adapters, menus and custom editors, and reloads Code core without duplicate commands', async () => {
    const { workbenchOverlays } = await import('../src/services/workbenchOverlays');
    const baselineCommands = await commands.getCommands();
    const baselineEditors = editorRegistry.getAllEditors().map(editor => editor.id);
    const baselineTrees = codeTreeViews.value.map(tree => tree.id);
    const installed = await install();
    try {
      for (let attempt = 0; attempt < 2; ++attempt) {
        expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
        const current = await commands.getCommands();
        expect(current).toContain('_anh.host.comments');
        expect(current).toContain('AndreaNovelHelper.openCommentsManager');
        expect(current).toContain('andrea.commentsManagerView.focus');
        expect(current).toContain('andrea.openProjectSettings');
        expect(current).toContain('andrea.openGraphicalQuickSettings');
        expect(current).toContain('andrea.openFullSettings');
        expect(current).toContain('andrea.openSettingsWizard');
        expect(current).toContain('andrea.openWritingDashboard');
        expect(current).toContain('andrea.openWritingDashboardWidget');
        expect(current).toContain('AndreaNovelHelper.projectInitWizard.graphical');
        expect(current).toContain('andrea.notes.open');
        expect(current).toContain('andrea.openRoleRelationshipGraph');
        for (const command of ['showRelationshipTable', 'parseCurrentFileRelationships', 'clearRelationshipTable', 'exportRelationships', 'importRelationships', 'queryRelationshipsByRole'])
          expect(current).toContain(`andrea.${command}`);
        for (const command of ['generateRandomNames', 'quickGenerateName', 'showNameGeneratorStats', 'generateRandomCharacter', 'generateStepByStepCharacter'])
          expect(current).toContain(`andrea-novel-helper.${command}`);
        for (const command of ['addRoleFromSelection', 'addVocabulary', 'addSensitiveWord'])
          expect(current).toContain(`AndreaNovelHelper.${command}`);
        for (const command of ['createCharacterGallery', 'createSensitiveWords', 'createVocabulary', 'createRoleFile', 'createRelationshipFile', 'createTimelineFile', 'createRegexPatterns'])
          expect(current).toContain(`AndreaNovelHelper.${command}`);
        for (const command of ['openFile', 'openFileWithDefault', 'openProjectConfigFile', 'package.revealPath', 'package.copy', 'package.cut', 'package.paste'])
          expect(current).toContain(`AndreaNovelHelper.${command}`);
        for (const command of ['renamePackage', 'deleteNode', 'createSubPackage', 'showReferenceMaintenance', 'showExternalResourceManage', 'package.rescanExternalFolders', 'package.showExternalScanReport'])
          expect(current).toContain(`AndreaNovelHelper.${command}`);
        expect(codeTreeViews.value.some(tree => tree.id === 'packageManagerView')).toBe(true);
        expect(workbenchOverlays.value).toHaveLength(0);
        expect(editorRegistry.getEditorById('andrea.timelineGanttJson5Editor')).not.toBeNull();
        await installed.deactivatePortableExtension(installed.descriptor.id);
        expect((await commands.getCommands()).sort()).toEqual([...baselineCommands].sort());
        expect(editorRegistry.getAllEditors().map(editor => editor.id)).toEqual(baselineEditors);
        expect(codeTreeViews.value.map(tree => tree.id)).toEqual(baselineTrees);
        expect(workbenchOverlays.value).toEqual([]);
      }
    } finally {
      await installed.deactivatePortableExtension(installed.descriptor.id);
      installed.registration.dispose();
    }
  });
  it('releases a partially registered package tree when a navigation command collides, then permits retry', async () => {
    const collision = commands.registerCommand('AndreaNovelHelper.openFile', () => 'external');
    const baseline = await commands.getCommands(), trees = codeTreeViews.value.map(tree => tree.id), installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort()); expect(codeTreeViews.value.map(tree => tree.id)).toEqual(trees);
      expect(await commands.executeCommand('AndreaNovelHelper.openFile')).toBe('external'); collision.dispose();
      expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally { collision.dispose(); await installed.deactivatePortableExtension(installed.descriptor.id); installed.registration.dispose(); }
  });
  it('releases partial package clipboard registration on a cut command collision and permits activation retry', async () => {
    const collision = commands.registerCommand('AndreaNovelHelper.package.cut', () => 'external');
    const baseline = await commands.getCommands(), trees = codeTreeViews.value.map(tree => tree.id), installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort()); expect(codeTreeViews.value.map(tree => tree.id)).toEqual(trees);
      expect(await commands.executeCommand('AndreaNovelHelper.package.cut')).toBe('external'); collision.dispose();
      expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally { collision.dispose(); await installed.deactivatePortableExtension(installed.descriptor.id); installed.registration.dispose(); }
  });
  it('releases partial package management registration and its new view on a later rename collision', async () => {
    const collision = commands.registerCommand('AndreaNovelHelper.renamePackage', () => 'external');
    const baseline = await commands.getCommands(), trees = codeTreeViews.value.map(tree => tree.id), installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort()); expect(codeTreeViews.value.map(tree => tree.id)).toEqual(trees);
      expect(await commands.executeCommand('AndreaNovelHelper.renamePackage')).toBe('external'); collision.dispose(); expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally { collision.dispose(); await installed.deactivatePortableExtension(installed.descriptor.id); installed.registration.dispose(); }
  });
  it('releases partial package maintenance registration and its new view on an external-manage collision', async () => {
    const collision = commands.registerCommand('AndreaNovelHelper.showExternalResourceManage', () => 'external');
    const baseline = await commands.getCommands(), trees = codeTreeViews.value.map(tree => tree.id), installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort()); expect(codeTreeViews.value.map(tree => tree.id)).toEqual(trees);
      expect(await commands.executeCommand('AndreaNovelHelper.showExternalResourceManage')).toBe('external'); collision.dispose(); expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally { collision.dispose(); await installed.deactivatePortableExtension(installed.descriptor.id); installed.registration.dispose(); }
  });
  it('cleans already registered writing-tree commands and background subscriptions when a later command collides', async () => {
    const collision = commands.registerCommand('AndreaNovelHelper.wordCount.forceRecountHere', () => 'external');
    const baseline = await commands.getCommands(), trees = codeTreeViews.value.map(tree => tree.id), installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort()); expect(codeTreeViews.value.map(tree => tree.id)).toEqual(trees);
      collision.dispose(); expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally { collision.dispose(); await installed.deactivatePortableExtension(installed.descriptor.id); installed.registration.dispose(); }
  });
  it('releases new resource commands and adapters if an original creation command collides during activation', async () => {
    const collision = commands.registerCommand('AndreaNovelHelper.createTimelineFile', () => 'external');
    const baseline = await commands.getCommands(), installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort());
      expect(await commands.executeCommand('AndreaNovelHelper.createTimelineFile')).toBe('external');
      collision.dispose(); expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally { await installed.deactivatePortableExtension(installed.descriptor.id); installed.registration.dispose(); collision.dispose(); }
  });
  it('rolls back partially registered host commands and can retry after a real command collision', async () => {
    const collision = commands.registerCommand('_anh.host.comments', () => 'external');
    const baseline = await commands.getCommands();
    const installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('Command already registered');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort());
      expect(await commands.executeCommand('_anh.host.comments')).toBe('external');
      collision.dispose();
      expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally {
      await installed.deactivatePortableExtension(installed.descriptor.id);
      installed.registration.dispose(); collision.dispose();
    }
  });
  it('rolls back the first timeline editor if the second collides, preserving the external registration', async () => {
    const collision = editorRegistry.register({
      id: 'andrea.timelineGanttJson5Editor', name: 'External', priority: 0,
      component: {}, supportedFileTypes: [],
    });
    const baseline = await commands.getCommands();
    const installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('编辑器已注册');
      expect(editorRegistry.getEditorById('andrea.timelineJson5Editor')).toBeNull();
      expect(editorRegistry.getEditorById('andrea.roleJson5Editor')).toBeNull();
      expect(editorRegistry.getEditorById('andrea.timelineGanttJson5Editor')?.name).toBe('External');
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort());
      collision.dispose();
      expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally {
      await installed.deactivatePortableExtension(installed.descriptor.id);
      installed.registration.dispose(); collision.dispose();
    }
  });
  it('retires Hello startup when the workspace leaves and returns while Code core is activating', async () => {
    const core = await import('../../andrea-novel-helper/src/lite/extension');
    const activate = core.activate;
    let release!: () => void;
    vi.spyOn(core, 'activate').mockImplementationOnce(async context => {
      const api = await activate(context);
      await new Promise<void>(resolve => { release = resolve; });
      return api;
    });
    const installed = await install();
    try {
      const pending = installed.extension.activate();
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const root = store.state.rootEntry;
      store.setRootEntry(null); store.setRootEntry(root);
      release(); await pending;
      expect(store.state.openFiles.filter(file => file.webviewId)).toEqual([]);
    } finally {
      release?.();
      await installed.deactivatePortableExtension(installed.descriptor.id);
      installed.registration.dispose();
    }
  });
  it('shuts down partially activated Code core before disposing the real ANH host adapters', async () => {
    const core = await import('../../andrea-novel-helper/src/lite/extension');
    const originalActivate = core.activate, originalDeactivate = core.deactivate;
    const baseline = await commands.getCommands();
    vi.spyOn(core, 'activate').mockImplementationOnce(async context => {
      await originalActivate(context); throw new Error('late Core activation failure');
    });
    const shutdown = vi.spyOn(core, 'deactivate').mockImplementation(async () => {
      expect(await commands.getCommands()).toContain('_anh.host.writingStats');
      await originalDeactivate();
    });
    const installed = await install();
    try {
      await expect(installed.extension.activate()).rejects.toThrow('late Core activation failure');
      expect(shutdown).toHaveBeenCalledOnce();
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort());
      expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally {
      await installed.deactivatePortableExtension(installed.descriptor.id);
      installed.registration.dispose();
    }
  });
  it('still flushes writing statistics if Code navigation shutdown fails, then permits reactivation', async () => {
    const navigation = await import('../../andrea-novel-helper/src/lite/roleNavigation');
    const writing = await import('../../andrea-novel-helper/src/lite/writingStats');
    const originalNavigation = navigation.registerLiteRoleNavigation;
    const originalWriting = writing.registerLiteWritingStats;
    const flushed = vi.fn();
    vi.spyOn(navigation, 'registerLiteRoleNavigation').mockImplementationOnce(context => {
      const controller = originalNavigation(context);
      return { ...controller, shutdown: async () => {
        await controller.shutdown(); throw new Error('navigation shutdown failure');
      } };
    });
    vi.spyOn(writing, 'registerLiteWritingStats').mockImplementationOnce(context => {
      const controller = originalWriting(context);
      return { deactivate: async () => { await controller.deactivate(); flushed(); } };
    });
    const baseline = await commands.getCommands(), installed = await install();
    try {
      await installed.extension.activate();
      await expect(installed.deactivatePortableExtension(installed.descriptor.id)).rejects.toThrow('navigation shutdown failure');
      expect(flushed).toHaveBeenCalledOnce();
      expect((await commands.getCommands()).sort()).toEqual([...baseline].sort());
      expect(await installed.extension.activate()).toMatchObject({ apiVersion: 1 });
    } finally {
      await installed.deactivatePortableExtension(installed.descriptor.id);
      installed.registration.dispose();
    }
  });
});

describe('Code note commands in a real workspace', () => {
  let subscriptions: vscode.Disposable[];
  let workspaceValues: Record<string, unknown>;
  beforeEach(async () => {
    updateCodeWindowState(true);
    const events = new Map<string, Set<() => void>>();
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn((event: { type: string }) => {
        events.get(event.type)?.forEach((listener) => listener());
      }),
      addEventListener: (name: string, listener: () => void) => {
        if (!events.has(name)) events.set(name, new Set());
        events.get(name)!.add(listener);
      },
      removeEventListener: (name: string, listener: () => void) =>
        events.get(name)?.delete(listener),
    });
    vi.stubGlobal(
      'CustomEvent',
      class {
        readonly detail: unknown;
        constructor(
          readonly type: string,
          options?: { detail?: unknown },
        ) {
          this.detail = options?.detail;
        }
      },
    );
    await codeConfiguration.setRoot(store.state.rootEntry);
    subscriptions = [codeConfigurationRegistry.registerManifest('anh-test', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }), registerAnhHost()];
    workspaceValues = {};
    await activateAnh({
      subscriptions,
      workspaceState: {
        get: (key: string, fallback: unknown) => workspaceValues[key] ?? fallback,
        update: async (key: string, value: unknown) => {
          workspaceValues[key] = value;
        },
      },
    } as unknown as vscode.ExtensionContext);
    vi.spyOn(codeWindow, 'showTextDocument').mockResolvedValue(undefined as never);
    vi.spyOn(codeWindow, 'showWarningMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
  });
  afterEach(async () => {
    await deactivateAnh();
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const submit = async (name: string) => {
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    quickInput.value!.change(name);
    await quickInput.value!.accept();
  };
  it('permanently retires the script host after leaving and returning to the same root and workspace id', async () => {
    const scripts = registerAnhScripts({ subscriptions } as vscode.ExtensionContext);
    await scripts.whenReady();
    const root = store.state.rootEntry, id = store.state.workspaceId;
    store.setRootEntry({kind:'directory',path:directory,name:'Another root instance'});
    store.setRootEntry(root);
    expect(store.state.workspaceId).toBe(id);
    await expect(scripts.run('old.js')).rejects.toThrow(/workspace changed|disposed/);
    expect(scripts.registry.listPlainTextProcessors()).toEqual([]);
  });
  it('uses the shared project validators on real Code files, updates split headings and preserves source through undo/save', async () => {
    const source = '# Code 工程\r\n## 项目名称\r\n小说\r\n## 项目描述\r\n接续写作\r\n## 作者\r\n作者\r\n## 项目UUID\r\n12345678-1234-4123-8123-123456789012\r\n## 标签\r\n奇幻, 冒险\r\n## 封面\r\n![封面](cover.png)\r\n';
    const json5 = '// 保留原注释\r\n{ rolesFile: "cast.ojson5", includes: ["cast.ojson5"], future: { keep: 0xAA } }\r\n';
    await writeFile(join(directory, 'anhproject.md'), source);
    await writeFile(join(directory, 'project-config.json5'), json5);
    await writeFile(join(directory, 'cover.png'), new Uint8Array([137, 80, 78, 71]));
    const document = await workspaceApi.openTextDocument(uri('anhproject.md'));
    const first = { document, setDecorations: vi.fn() } as unknown as vscode.TextEditor;
    const second = { document, setDecorations: vi.fn() } as unknown as vscode.TextEditor;
    vi.spyOn(codeWindow, 'visibleTextEditors', 'get').mockReturnValue([first, second]);
    await workspaceApi.openTextDocument(uri('project-config.json5'));
    await vi.waitFor(() => {
      expect(languages.getDiagnostics(document.uri)).toEqual([]);
      expect(first.setDecorations).toHaveBeenCalledWith(expect.anything(), expect.arrayContaining([new Range(1, 7, 1, 7)]));
      expect(second.setDecorations).toHaveBeenCalledWith(expect.anything(), expect.arrayContaining([new Range(1, 7, 1, 7)]));
      expect(languages.getDiagnostics(uri('project-config.json5'))).toContainEqual(expect.objectContaining({ message: '未知配置项: future' }));
    });
    const edit = new WorkspaceEdit(); edit.replace(document.uri, new Range(8, 0, 8, 36), '错误 UUID');
    expect(await workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit)).toBe(true);
    expect(languages.getDiagnostics(document.uri)).toEqual([]);
    await vi.waitFor(() => expect(languages.getDiagnostics(document.uri)).toContainEqual(expect.objectContaining({ code: 'invalid-uuid-format' })));
    expect(second.setDecorations).toHaveBeenCalledWith(expect.anything(), [new Range(7, 9, 7, 9)]);
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    await getMonacoDocument(file, 'markdown').undo();
    await vi.waitFor(() => expect(languages.getDiagnostics(document.uri)).toEqual([]));
    expect(document.getText()).toBe(source); expect(await document.save()).toBe(true);
    expect(await readFile(join(directory, 'anhproject.md'), 'utf8')).toBe(source);
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(json5);
    store.setRootEntry(null); await nextTick();
    expect(languages.getDiagnostics(document.uri)).toEqual([]);
    expect(languages.getDiagnostics(uri('project-config.json5'))).toEqual([]);
  });
  it('formats a real Code workspace document, preserves undo/save and rejects a stale menu after switching splits', async () => {
    const { Selection, Range } = await import('@anh/compat-core');
    const { WorkspaceEdit } = await import('../src/services/codeRuntimePrimitives');
    const source = '手机灵感\r\n回家继续写作。\r\n';
    await writeFile(join(directory, 'writing.md'), source);
    const document = await workspaceApi.openTextDocument(uri('writing.md'));
    const selection = new Selection(0, 0, 0, 4);
    const editor = {
      document, selection, options: {}, setDecorations: vi.fn(),
      edit: async (callback: (builder: vscode.TextEditorEdit) => void) => {
        const edit = new WorkspaceEdit();
        callback({ replace: (range: vscode.Range, text: string) => edit.replace(document.uri, range, text) } as vscode.TextEditorEdit);
        return workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit);
      },
    } as unknown as vscode.TextEditor;
    let active = editor;
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockImplementation(() => active);
    vi.spyOn(codeWindow, 'visibleTextEditors', 'get').mockImplementation(() => [active]);
    expect(await commands.executeCommand('AndreaNovelHelper.applyMarkdownFormat', 'bold', selection, document.uri.toString(), document.version)).toBe(true);
    expect(document.getText()).toBe('**手机灵感**\r\n回家继续写作。\r\n');
    expect(await readFile(join(directory, 'writing.md'), 'utf8')).toBe(source);
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    await getMonacoDocument(file, document.languageId).undo();
    expect(document.getText()).toBe(source);
    expect(await commands.executeCommand('AndreaNovelHelper.applyMarkdownFormat', 'quote', new Range(0, 0, 1, 0))).toBe(true);
    expect(await document.save()).toBe(true);
    expect(await readFile(join(directory, 'writing.md'), 'utf8')).toBe('> 手机灵感\r\n回家继续写作。\r\n');
    const menu = commands.executeCommand('AndreaNovelHelper.showMarkdownFormatMenu');
    await vi.waitFor(() => expect(quickInput.value?.items.length).toBeGreaterThan(10));
    await writeFile(join(directory, 'other-writing.md'), '另一分屏');
    const other = await workspaceApi.openTextDocument(uri('other-writing.md'));
    active = { ...editor, document: other };
    quickInput.value!.choose(0);
    expect(await menu).toBe(false);
    expect(other.getText()).toBe('另一分屏');
    expect(document.isDirty).toBe(false);
  });
  it('edits original nested role libraries through the shared dirty document, undo and save', async () => {
    const path = 'roles.ojson5', source = '// keep\r\n{version:2,roles:[{name:"甲",children:[{name:"子",data:[null,{x:1}]}]}]}\r\n';
    await writeFile(join(directory, path), source);
    const doc = await workspaceApi.openTextDocument(uri(path)), file = store.state.openFiles.find(file => file.path === doc.fileName)!;
    const editor = createAnhRoleCardEditor(file), cards = editor.session.cards;
    cards[1]!.custom!.data = [null, { x: 2 }];
    editor.update(cards);
    expect(doc.isDirty).toBe(true);
    expect(JSON5.parse(doc.getText()).roles[0].children[0].data).toEqual([null, { x: 2 }]);
    expect(await readFile(join(directory, path), 'utf8')).toBe(source);
    const model = getMonacoDocument(file, doc.languageId);
    await model.undo();
    expect(doc.getText()).toBe(source);
    expect(() => editor.update(cards)).toThrow('已修改');
    const reloaded = editor.reload().cards; reloaded[1]!.custom!.data = [null, { x: 2 }]; editor.update(reloaded);
    expect(await editor.save()).toBe(true);
    expect(await readFile(join(directory, path), 'utf8')).toBe(doc.getText());
    expect(doc.isDirty).toBe(false);
    editor.dispose();
    expect(() => editor.reload()).toThrow('已关闭');
  });
  it.each((['json', 'sqlite'] as const).flatMap(format => ['json5', 'ojson5'].map(extension => ({ format, extension }))))('edits legal JSON5 tokens through real $extension role cards, undo and explicit save in a $format workspace', async ({ format, extension }) => {
    await codeConfiguration.getConfiguration('AndreaNovelHelper.database').update('backend', format, 2);
    const path = `设定.${extension}`, record = '{na\\u006de:\'安"娜\',description:"旧",future:{escaped:"\\v\\0",number:0x0F}}';
    const source = '// 手机与 Code 📝\r\n' + (extension === 'ojson5' ? `{父:{name:"父",子角色:{角色:${record}}},schema:1}` : `{roles:[${record}],schema:1}`) + '\r\n';
    await writeFile(join(directory, path), source);
    const doc = await workspaceApi.openTextDocument(uri(path)), file = store.state.openFiles.find(file => file.path === doc.fileName)!;
    const editor = createAnhRoleCardEditor(file), cards = editor.session.cards;
    const card = cards.find(card => card.base.name === '安"娜')!;
    card.base.description = '手机"灵感';
    editor.update(cards);
    expect(doc.isDirty).toBe(true);
    expect(doc.getText()).toContain('na\\u006de:\'安"娜\'');
    expect(doc.getText()).toContain('future:{escaped:"\\v\\0",number:0x0F}');
    expect(editor.session.cards.find(item => item.id === card.id)?.base.description).toBe('手机"灵感');
    expect(await readFile(join(directory, path), 'utf8')).toBe(source);
    await getMonacoDocument(file, doc.languageId).undo();
    expect(doc.getText()).toBe(source);
    expect(() => editor.update(cards)).toThrow('已修改');
    const reloaded = editor.reload().cards;
    reloaded.find(item => item.base.name === '安"娜')!.base.description = '手机"灵感';
    editor.update(reloaded);
    expect(await editor.save()).toBe(true);
    expect(await readFile(join(directory, path), 'utf8')).toBe(doc.getText());
    expect(doc.getText()).toContain('future:{escaped:"\\v\\0",number:0x0F}');
    expect(doc.isDirty).toBe(false);
    editor.dispose();
  });
  it.each(['json', 'sqlite'] as const)('keeps original mapped role names through real card edits, undo and save with %s configured', async format => {
    await codeConfiguration.getConfiguration('AndreaNovelHelper.database').update('backend', format, 2);
    const source = '\uFEFF// 📝 Code 与手机\r\n{安娜:\'无关"文字\',旁注:"安娜",父:{子角色:{小宁:{na\\u006de:"",raw:0x0F}}},隐藏:{name:null},数字:0x0F}\r\n';
    await writeFile(join(directory, 'mapped.ojson5'), source);
    const document = await workspaceApi.openTextDocument(uri('mapped.ojson5'));
    const file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, document.languageId);
    const editor = createAnhRoleCardEditor(file), cards = editor.session.cards;
    const expected = ['安娜', '旁注', '父', '小宁', '数字'];
    expect(cards.map(card => card.base.name)).toEqual(expected);
    const check = (text: string) => {
      expect(new RoleCardDocument(text).cards.map(card => card.base.name)).toEqual(expected);
      expect(parseJsonRoleData(JSON5.parse(text), '角色').map(role => role.name)).toEqual(expected);
      expect(text).toContain('旁注:"安娜"'); expect(text).toContain('na\\u006de:""');
      expect(text).toContain('raw:0x0F'); expect(text).toContain('隐藏:{name:null}'); expect(text).toContain('数字:0x0F');
    };
    try {
      cards[0]!.base.description = '手机记录'; cards[3]!.base.description = '回家继续';
      editor.update(cards); check(document.getText());
      expect(editor.session.cards.map(card => card.id)).toEqual(cards.map(card => card.id));
      expect(document.isDirty).toBe(true); expect(await readFile(join(directory, 'mapped.ojson5'), 'utf8')).toBe(source);
      await model.undo(); expect(document.getText()).toBe(source);
      expect(() => editor.update(cards)).toThrow('已修改');
      const current = editor.reload().cards; current[0]!.base.description = '手机记录'; current[3]!.base.description = '回家继续';
      editor.update(current); expect(await editor.save()).toBe(true);
      const saved = await readFile(join(directory, 'mapped.ojson5'), 'utf8'); check(saved);
      expect(saved.startsWith('\uFEFF// 📝 Code 与手机\r\n')).toBe(true); expect(saved.endsWith('\r\n')).toBe(true);
      expect(document.isDirty).toBe(false); expect(editor.reload().cards.map(card => card.base.name)).toEqual(expected);
    } finally { editor.dispose(); }
  });
  it('keeps card sessions isolated and refuses edits after the workspace changes', async () => {
    await writeFile(join(directory, 'a.json5'), '[{name:"甲"}]');
    await writeFile(join(directory, 'b.json5'), '{name:"乙"}');
    const a = await workspaceApi.openTextDocument(uri('a.json5')), b = await workspaceApi.openTextDocument(uri('b.json5'));
    const editor = createAnhRoleCardEditor(store.state.openFiles.find(file => file.path === a.fileName)!);
    const cards = editor.session.cards;
    cards[0]!.base.name = '改甲'; editor.update(cards);
    expect(b.getText()).toBe('{name:"乙"}');
    store.state.workspaceId += '-switched';
    expect(() => editor.reload()).toThrow('工作区已切换');
    expect(() => editor.update(cards)).toThrow('工作区已切换');
    editor.dispose();
  });
  it('generates original Code role cards, adds a batch to the original container, and preserves undo and stable name identity', async () => {
    const source = '// keep\r\n{schema:0xEF,characters:[{name:"原角色",future:[Infinity,NaN]}]}\r\n';
    await writeFile(join(directory, 'generated.json5'), source);
    const doc = await workspaceApi.openTextDocument(uri('generated.json5'));
    const file = store.state.openFiles.find(file => file.path === doc.fileName)!;
    const editor = createAnhRoleCardEditor(file);
    const batch = await editor.generateRoles({ culture: 'ja', gender: 'female', count: 2, affiliation: '原阵营', color: '#abc' });
    expect(batch.candidates).toHaveLength(2);
    expect(doc.getText()).toBe(source);
    const original = batch.candidates[0]!, second = batch.candidates[1]!;
    const generatedName = original.base.name;
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(generatedName, 'utf8').digest('hex');
    expect(original.base.uuid).toBe([hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-'));
    original.base.name = 'client mutation';
    const next = batch.add(original.id);
    expect(next.cards.at(-1)?.base.name).toBe(generatedName);
    expect(() => batch.add(original.id)).toThrow('已添加');
    batch.add(second.id);
    const data = JSON5.parse(doc.getText());
    expect(data.characters).toHaveLength(3);
    expect(data.characters[0].future).toEqual([Infinity, NaN]);
    expect(data.characters[1]).toMatchObject({ name: generatedName, affiliation: '原阵营', color: '#abc', generation_culture: 'ja' });
    expect(doc.getText()).toContain('schema:0xEF');
    expect(await editor.save()).toBe(true);
    expect(await readFile(join(directory, 'generated.json5'), 'utf8')).toBe(doc.getText());
    await getMonacoDocument(file, doc.languageId).undo();
    await getMonacoDocument(file, doc.languageId).undo();
    expect(doc.getText()).toBe(source);
    expect(() => batch.add(second.id)).toThrow('已变化');
    editor.dispose();
  });
  it('rejects generated roles after source changes and prevents older requests from replacing newer batches', async () => {
    const generator = await import('../src/anh/nameGenerator');
    for (const action of ['source', 'dispose', 'workspace', 'supersede']) {
      await writeFile(join(directory, 'generation-' + action + '.json5'), '[{name:"原角色"}]');
      const doc = await workspaceApi.openTextDocument(uri('generation-' + action + '.json5'));
      const file = store.state.openFiles.find(file => file.path === doc.fileName)!;
      const editor = createAnhRoleCardEditor(file);
      let release!: () => void;
      const generate = generator.generateRoleCandidates;
      const spy = vi.spyOn(generator, 'generateRoleCandidates').mockImplementationOnce(async raw => {
        await new Promise<void>(resolve => { release = resolve; });
        return generate(raw);
      });
      const result = editor.generateRoles({ culture: 'fantasy', count: 1 }).then(() => null, error => error as Error);
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      if (action === 'source') getMonacoDocument(file, doc.languageId).setValue('[{name:"新原文"}]');
      if (action === 'dispose') editor.dispose();
      if (action === 'workspace') store.state.workspaceId += '-switched';
      if (action === 'supersede') {
        const batch = await editor.generateRoles({ culture: 'fantasy', count: 1 });
        batch.add(batch.candidates[0]!.id);
      }
      const baseline = doc.getText();
      release();
      expect(await result).toBeInstanceOf(Error);
      expect(doc.getText()).toBe(baseline);
      spy.mockRestore();
      editor.dispose();
    }
  });
  it('generates Code lookup candidates with multi-selection and writes only to the captured role', async () => {
    const source = '// keep\r\n{roles:[{name:"张三",lookupKeys_pinyin:["custom"],future:[Infinity,NaN]},{name:"李四"}]}';
    await writeFile(join(directory, 'keys.json5'), source);
    const doc = await workspaceApi.openTextDocument(uri('keys.json5'));
    const editor = createAnhRoleCardEditor(store.state.openFiles.find(file => file.path === doc.fileName)!);
    const pending = editor.generateLookupKeys(editor.session.cards[0]!.id, 'pinyin').then(() => undefined, error => error as Error);
    // The shared transliteration module loads on first use; allow its cold import under CI load.
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'), { timeout: 10000 });
    expect(quickInput.value!.canPickMany).toBe(true);
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === 'zhangsan'));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === 'zs'));
    await quickInput.value!.accept();
    expect(await pending).toBeUndefined();
    const data = JSON5.parse(doc.getText());
    expect(data.roles[0].lookupKeys_pinyin).toEqual(['custom', 'zhangsan', 'zs']);
    expect(data.roles[0].future).toEqual([Infinity, NaN]);
    expect(data.roles[1]).toEqual({ name: '李四' });
    expect(doc.isDirty).toBe(true);
    await getMonacoDocument(store.state.openFiles.find(file => file.path === doc.fileName)!, doc.languageId).undo();
    expect(doc.getText()).toBe(source);
    editor.dispose();
  });
  it('rejects pending lookup selections after edits, source changes, closure and workspace switches; cancellation is inert', async () => {
    for (const action of ['edit', 'source', 'dispose', 'workspace', 'cancel']) {
      await writeFile(join(directory, 'keys-' + action + '.json5'), '[{name:"张三"}]');
      const doc = await workspaceApi.openTextDocument(uri('keys-' + action + '.json5'));
      const file = store.state.openFiles.find(file => file.path === doc.fileName)!;
      const editor = createAnhRoleCardEditor(file);
      const pending = editor.generateLookupKeys(editor.session.cards[0]!.id, 'pinyin');
      // Attach a rejection handler before resolving any deferred UI.
      const result = pending.then(() => null, error => error as Error);
      await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'), { timeout: 10000 });
      const picker = quickInput.value!;
      if (action === 'edit') { const cards = editor.session.cards; cards[0]!.base.description = 'new'; editor.update(cards); }
      if (action === 'source') getMonacoDocument(file, doc.languageId).setValue('[{name:"李四"}]');
      if (action === 'dispose') editor.dispose();
      if (action === 'workspace') store.state.workspaceId += '-other';
      const before = doc.getText();
      if (action === 'cancel') picker.cancel();
      else { picker.choose(picker.items.findIndex(item => item.label === 'zs')); await picker.accept(); }
      const error = await result;
      expect(error === null).toBe(action === 'cancel');
      expect(doc.getText()).toBe(before);
      editor.dispose();
    }
  });
  it('opens extension editors using vscode.openWith per tab and unregisters their viewType', async () => {
    await writeFile(join(directory, 'roles.json5'), '[{name:"甲"}]');
    const registration = editorRegistry.register({ id: 'andrea.roleJson5Editor', name: '角色', component: {}, priority: 10, supportedFileTypes: [{ extensions: ['.json5'] }] });
    subscriptions.push(registration);
    await commands.executeCommand('vscode.openWith', uri('roles.json5'), 'andrea.roleJson5Editor');
    const group = store.state.editorGroups.activeGroupId, first = store.getGroupFiles(group)[0]!;
    expect(first.editorMode).toBe('andrea.roleJson5Editor');
    await commands.executeCommand('andrea.roleJson5Editor.def', '甲', join(directory, 'roles.json5'));
    expect(takeAnhRoleCardReveal(first)).toBe('甲');
    await commands.executeCommand('vscode.openWith', uri('roles.json5'), 'andrea.roleJson5Editor', -2);
    const other = store.state.editorGroups.activeGroupId;
    expect(other).not.toBe(group);
    expect(store.getGroupFiles(other)[0]!.uid).toBe(first.uid);
    store.getGroupFiles(other)[0]!.editorMode = 'monaco';
    expect(store.getGroupFiles(group)[0]!.editorMode).toBe('andrea.roleJson5Editor');
    registration.dispose();
    await expect(commands.executeCommand('vscode.openWith', uri('roles.json5'), 'andrea.roleJson5Editor')).rejects.toThrow('未注册');
  });
  it('uses the shared role source workflow for real tree commands, the original card preference and dirty text fallback', async () => {
    const relative = '角色 %2F.json5', source = '// {name:"安娜"}\n[{description:"安娜",name:"安娜",future:{keep:7}}]';
    await writeFile(join(directory, relative), source);
    expect(codeConfiguration.getConfiguration('andrea').get('roleJson5.openWithRoleManager')).toBe(true);
    const registration = editorRegistry.register({ id: 'andrea.roleJson5Editor', name: '角色', component: {}, priority: 10, supportedFileTypes: [{ extensions: ['.json5'] }] });
    subscriptions.push(registration);
    const role = { name: '安娜', sourcePath: join(directory, relative) };
    for (const id of ['AndreaNovelHelper.openRoleSource', 'AndreaNovelHelper.openDocRoleDefinition']) {
      await commands.executeCommand(id, role);
      const tab = store.getGroupFiles(store.state.editorGroups.activeGroupId).find(file => file.path === role.sourcePath)!;
      expect(tab.editorMode).toBe('andrea.roleJson5Editor');
      expect(takeAnhRoleCardReveal(tab)).toBe('安娜');
    }
    expect(codeWindow.showTextDocument).not.toHaveBeenCalled();
    const doc = await workspaceApi.openTextDocument(uri(relative));
    const file = store.state.openFiles.find(file => file.path === doc.fileName)!;
    const dirty = '// 手机未保存的灵感\n' + source;
    getMonacoDocument(file, doc.languageId).setValue(dirty);
    const shown = { revealRange: vi.fn() } as unknown as vscode.TextEditor;
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue(shown);
    await codeConfiguration.getConfiguration('andrea').update('roleJson5.openWithRoleManager', false, 2);
    await commands.executeCommand('AndreaNovelHelper.openRoleSource', role);
    expect(shown.selection.active).toEqual(doc.positionAt(dirty.lastIndexOf('安娜')));
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(doc, { preview: true });
    await commands.executeCommand('andrea.openRoleSource', JSON.stringify([role.name, role.sourcePath]));
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(doc, { preview: false });
    expect(shown.selection.active).toEqual(doc.positionAt(dirty.lastIndexOf('安娜')));
    await codeConfiguration.getConfiguration('andrea').update('roleJson5.openWithRoleManager', true, 2);
    registration.dispose();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { await commands.executeCommand('AndreaNovelHelper.openDocRoleDefinition', role); }
    finally { warning.mockRestore(); }
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(doc, { preview: true });
    expect(doc.getText()).toBe(dirty); expect(doc.isDirty).toBe(true);
    expect(await readFile(join(directory, relative), 'utf8')).toBe(source);
  });
  it.each([
    ['root', 'andrea.openRoleSource'], ['identity', 'andrea.openRoleSource'],
    ['root', 'andrea.openFileAt'], ['identity', 'andrea.openFileAt'],
    ['root', 'AndreaNovelHelper.openRoleSource'], ['identity', 'AndreaNovelHelper.openRoleSource'],
    ['root', 'vscode.openWith'], ['identity', 'vscode.openWith'],
    ['root', 'window.showTextDocument'], ['identity', 'window.showTextDocument'],
  ])('retires a real shared role source read after leaving and returning to the same %s through %s', async (action, id) => {
    const graphic = id === 'AndreaNovelHelper.openRoleSource' || id === 'vscode.openWith';
    const relative = graphic ? 'source-role.json5' : 'source-role.md';
    const source = graphic ? '[{name:"安娜",future:7}]' : '# 安娜\n\n## 类型\n角色';
    if (graphic) subscriptions.push(editorRegistry.register({ id: 'andrea.roleJson5Editor', name: '角色', component: {}, priority: 10, supportedFileTypes: [{ extensions: ['.json5'] }] }));
    await writeFile(join(directory, relative), source);
    let release!: () => void, reading = false;
    const gate = new Promise<void>(done => { release = done; });
    control.beforeRead = entry => {
      if (entry.name === relative) { reading = true; return gate; }
      return Promise.resolve();
    };
    const pending = id === 'vscode.openWith'
      ? commands.executeCommand(id, uri(relative), 'andrea.roleJson5Editor')
      : id === 'window.showTextDocument' ? originalShowCodeTextDocument(uri(relative))
      : id === 'andrea.openFileAt'
      ? commands.executeCommand(id, join(directory, relative), 0, 2)
      : graphic ? commands.executeCommand(id, { name: '安娜', sourcePath: join(directory, relative) })
        : commands.executeCommand(id, '安娜', join(directory, relative));
    const observed = pending.then(() => undefined, (error: unknown) => error);
    await vi.waitFor(() => expect(reading).toBe(true));
    if (action === 'root') { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); }
    else { const id = store.state.workspaceId; store.state.workspaceId = 'another'; store.state.workspaceId = id; }
    control.beforeRead = undefined; release();
    const error = await observed;
    if (id === 'vscode.openWith' || id === 'window.showTextDocument') expect(error).toMatchObject({ code: 'Unavailable' });
    else expect(error).toBeUndefined();
    expect(codeWindow.showTextDocument).not.toHaveBeenCalled(); expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
    expect(store.getGroupFiles(store.state.editorGroups.activeGroupId).some(file => file.path === join(directory, relative))).toBe(false);
    expect(await readFile(join(directory, relative), 'utf8')).toBe(source);
  });
  const invokeRoleCompletion = (
    document: vscode.TextDocument,
    token = new CancellationTokenSource(),
    at?: Monaco.Position,
  ) => {
    const file = store.state.openFiles.find((file) => file.path === document.fileName)!;
    const model = getMonacoDocument(file, document.languageId);
      const position = at ?? model.getPositionAt(model.getValue().length);
    return {
      model,
      token,
      pending: Promise.all(control.completions.filter(item => !item.disposed).map(item => Promise.resolve(item.provider.provideCompletionItems(model, position, { triggerKind: 0 }, token.token)))).then(results => {
        const provided = results.filter((result): result is Monaco.languages.CompletionList => !!result);
        return provided.length ? { suggestions: provided.flatMap(result => result.suggestions), incomplete: provided.some(result => result.incomplete) } : undefined;
      }),
    };
  };
  const invokeRoleNavigation = (
    document: vscode.TextDocument,
    kind: 'hover' | 'definition',
    column = 2,
    token = new CancellationTokenSource(),
  ) => {
    const file = store.state.openFiles.find((file) => file.path === document.fileName)!;
    const model = getMonacoDocument(file, document.languageId);
    const position = { lineNumber: 1, column } as Monaco.Position;
    const pending =
      kind === 'hover'
        ? control.hovers
            .filter((item) => !item.disposed)
            .at(-1)!
            .provider.provideHover(model, position, token.token)
        : Promise.all(control.definitions.filter(item => !item.disposed).map(item => Promise.resolve(item.provider.provideDefinition(model, position, token.token)))).then(results => {
          const provided = results.filter(result => !!result);
          return provided.length ? provided.flatMap(result => Array.isArray(result) ? result : result ? [result] : []) : undefined;
        });
    return { model, token, pending };
  };
  const invokeRoleReferences = (
    document: vscode.TextDocument,
    includeDeclaration = false,
    token = new CancellationTokenSource(),
  ) => {
    const file = store.state.openFiles.find((file) => file.path === document.fileName)!;
    const model = getMonacoDocument(file, document.languageId);
    return {
      model,
      token,
      pending: Promise.all(
        control.references
          .filter((item) => !item.disposed)
          .map((item) =>
            Promise.resolve(
              item.provider.provideReferences(
                model,
                { lineNumber: 1, column: 2 } as Monaco.Position,
                { includeDeclaration },
                token.token,
              ),
            ),
          ),
      ).then((results) => {
        const provided = results.filter(
          (result): result is Monaco.languages.Location[] => !!result,
        );
        return provided.length ? provided.flat() : undefined;
      }),
    };
  };
  const seedReferenceWorkspace = async (format: 'json' | 'sqlite') => {
    await mkdir(join(directory, 'novel-helper'));
    await mkdir(join(directory, 'Chapters'));
    await mkdir(join(directory, '.git'));
    const library =
      '[{name:"安娜",uuid:"hero-1",type:"主角",aliases:["小安"],wordSegmentFilter:false,unknown:{keep:true}}]';
    await writeFile(join(directory, 'novel-helper/character-gallery.json5'), library);
    await writeFile(join(directory, 'Chapters/a.md'), '安娜来到了北城。');
    await writeFile(join(directory, 'Chapters/b.md'), '小安\r\n安娜。');
    await writeFile(join(directory, 'Chapters/untracked.md'), '安娜');
    await writeFile(join(directory, '.git/secret.md'), '安娜');
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.database')
      .update('backend', format, 2);
    const backend: IDatabaseBackend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({
      backend: format,
      workspaceRoot: directory,
      sqlite: { enableWAL: false },
    });
    await backend.initialize();
    try {
      for (const [index, path] of ['Chapters/a.md', 'Chapters/b.md', '.git/secret.md'].entries()) {
        const uuid = `ab123456-0000-4000-8000-12345678901${index}`;
        const absolute = join(directory, path);
        const metadata: TrackedFile = {
          uuid,
          filePath: absolute,
          fileName: path.split('/').at(-1)!,
          fileExtension: '.md',
          size: 10,
          mtime: 1,
          hash: 'old',
          createdAt: 1,
          lastTrackedAt: 1,
          updatedAt: 1,
          futureField: { keep: true },
        };
        await backend.saveFileMetadata(uuid, metadata);
        await backend.savePathMapping(absolute, uuid);
      }
      await backend.saveIndex({ version: '1.0.0+idx1', futureIndex: true });
    } finally {
      await backend.close();
    }
    return {
      library,
      document: await workspaceApi.openTextDocument(uri('Chapters/a.md')),
      database: join(
        directory,
        format === 'sqlite'
          ? 'novel-helper/.anh-fsdb/tracking.db'
          : 'novel-helper/.anh-fsdb/index.json',
      ),
    };
  };
  it.each(['json', 'sqlite'] as const)('runs original fixes and alias actions with the %s database and keeps original files intact', async format => {
    const seeded = await seedReferenceWorkspace(format), database = await readFile(seeded.database);
    const source = '// original metadata\n[{name:"安娜",uuid:"hero-1",type:"主角",aliases:["小安","Anna","阿娜"],fixs:["安娜·李"],wordSegmentFilter:false,unknown:{keep:true}},{name:"坏词",type:"敏感词",fixs:["好词","佳词","善词"],wordSegmentFilter:false}]';
    await writeFile(join(directory, 'novel-helper/character-gallery.json5'), source);
    window.dispatchEvent(new CustomEvent('workspace-files-changed'));
    const document = seeded.document, file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, document.languageId);
    model.setValue('😀安娜 坏词');
    const diagnostic = Object.assign(new Diagnostic(new Range(0, 5, 0, 7), '发现敏感词：坏词', 1), { anhFixs: ['好词', '佳词', '善词'], anhSensitiveWord: '坏词' });
    const owner = createDiagnosticCollection('original'); subscriptions.push(owner); owner.set(document.uri, [diagnostic]);
    const provider = control.actions.filter(item => !item.disposed).at(-1)!.provider;
    const list = await provider.provideCodeActions(model, { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 8 } as Monaco.Range, { markers: [diagnosticMarker(diagnostic)], trigger: 1 }, new CancellationTokenSource().token);
    expect(list?.actions.map(action => action.title)).toEqual(expect.arrayContaining(['🔧 替换为: 好词', '💡 替换为: 安娜·李', '🔄 替换为: 小安', '🔄 选择别名…']));
    const quick = list!.actions.find(action => action.title === '🔧 替换为: 好词')!;
    const resolved = await provider.resolveCodeAction!(quick, new CancellationTokenSource().token);
    const replacement = resolved!.edit!.edits[0] as Monaco.languages.IWorkspaceTextEdit;
    expect(replacement.resource).toBe(model.uri); expect(replacement.versionId).toBe(model.getVersionId());
    model.pushEditOperations(null, [replacement.textEdit], () => null);
    expect(document.getText()).toBe('😀安娜 好词');
    await model.undo(); expect(document.getText()).toBe('😀安娜 坏词');
    expect(await readFile(seeded.database)).toEqual(database);
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(source);
    list!.dispose();
  });
  it('runs the original replacement picker and rejects its result if the document changes while choosing', async () => {
    const seeded = await seedReferenceWorkspace('json');
    await writeFile(join(directory, 'novel-helper/character-gallery.json5'), '[{name:"安娜",type:"主角",aliases:["小安","Anna","阿娜"],wordSegmentFilter:false}]');
    window.dispatchEvent(new CustomEvent('workspace-files-changed'));
    const document = seeded.document, file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, document.languageId);
    const provider = control.actions.filter(item => !item.disposed).at(-1)!.provider;
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue({ document, edit: async (callback: (builder: vscode.TextEditorEdit) => void) => {
      callback({ replace: (range: vscode.Range, text: string) => model.pushEditOperations(null, [{ range: new MonacoRange(range.start.line + 1, range.start.character + 1, range.end.line + 1, range.end.character + 1), text }], () => null) } as unknown as vscode.TextEditorEdit);
      return true;
    } } as unknown as vscode.TextEditor);
    const run = async (change: boolean) => {
      const list = await provider.provideCodeActions(model, { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 3 } as Monaco.Range, { markers: [], trigger: 1 }, new CancellationTokenSource().token);
      const action = list!.actions.find(action => action.title === '🔄 选择别名…')!;
      const command = action.command!, job = control.actionCommands.get(command.id)!(undefined, ...command.arguments!) as Promise<unknown>;
      await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
      if (change) model.setValue('新正文');
      const index = quickInput.value!.items.findIndex(item => item.label === 'Anna');
      const picker = quickInput.value!;
      picker.choose(index); if (quickInput.value === picker) await picker.accept(); await job;
      list!.dispose();
    };
    await run(false); expect(document.getText()).toBe('Anna来到了北城。');
    await model.undo(); await run(true); expect(document.getText()).toBe('新正文');
  });
  it.each(['json', 'sqlite'] as const)('runs original wiki links, headings and file/tag completion against the %s workspace without altering its database or libraries', async format => {
    const seeded = await seedReferenceWorkspace(format), original = await readFile(seeded.database);
    await writeFile(join(directory, 'Chapters/b.md'), '开场\r\n\r\n## 终点\r\n#阵营/安娜');
    await mkdir(join(directory, 'Other'));
    await writeFile(join(directory, 'Other/b.md'), '# 另一终点');
    await writeFile(join(directory, 'Chapters/links.md'), '[[b#终点|后续]] ![[b.md#终点]] [[../Other/b#另一终点]] [[#本页]]\n# 本页');
    const document = await workspaceApi.openTextDocument(uri('Chapters/links.md'));
    const file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, document.languageId);
    const open = store.state.openFiles.length, token = new CancellationTokenSource();
    const links = await control.links.filter(item => !item.disposed).at(-1)!.provider.provideLinks(model, token.token);
    expect(links?.links).toHaveLength(4);
    expect(store.state.openFiles).toHaveLength(open);
    expect((links!.links[0]!.url as Monaco.Uri).fsPath).toBe(Uri.file(join(directory, 'Chapters/b.md')).fsPath);
    expect((links!.links[0]!.url as Monaco.Uri).fragment).toBe('L3,4');
    expect((links!.links[3]!.url as Monaco.Uri).fragment).toBe('L2,3');
    const found = await invokeRoleNavigation(document, 'definition', 4).pending as Monaco.languages.LocationLink[];
    expect(found).toHaveLength(1); expect(found[0]!.range).toMatchObject({ startLineNumber: 3, startColumn: 4 });
    const b = await workspaceApi.openTextDocument(uri('Chapters/b.md')), bFile = store.state.openFiles.find(file => file.path === b.fileName)!;
    getMonacoDocument(bFile, b.languageId).setValue('\n\n### 新终点');
    model.setValue('[[b#新终点|别名]]');
    expect((await invokeRoleNavigation(document, 'definition', 4).pending as Monaco.languages.LocationLink[])[0]!.range).toMatchObject({ startLineNumber: 3, startColumn: 5 });
    const heading = await invokeRoleCompletion(document, token, { lineNumber: 1, column: 6 } as Monaco.Position).pending;
    expect(heading?.suggestions[0]).toMatchObject({ insertText: '新终点', range: { startColumn: 5, endColumn: 8 } });
    model.setValue('[[b]]');
    const files = await invokeRoleCompletion(document, token, { lineNumber: 1, column: 4 } as Monaco.Position).pending;
    expect(files?.suggestions.filter(item => item.label === 'b').map(item => item.insertText)).toEqual(['Chapters/b', 'Other/b']);
    model.setValue('#阵营/安娜。');
    const tags = await invokeRoleCompletion(document, token, { lineNumber: 1, column: 4 } as Monaco.Position).pending;
    const tag = tags!.suggestions.find(item => item.detail === 'Obsidian 标签')!;
    expect(tag.range).toMatchObject({ startColumn: 1, endColumn: 7 });
    model.pushEditOperations([], [{ range: tag.range as Monaco.Range, text: tag.insertText }], () => []);
    expect(document.getText()).toBe('#阵营/安娜。');
    expect(await readFile(seeded.database)).toEqual(original);
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(seeded.library);
    token.dispose(); links?.dispose?.();
  });
  it.each(['cancel', 'edit', 'root', 'unload'] as const)('rejects wiki results when a background index read meets %s', async action => {
    await seedReferenceWorkspace('json');
    await writeFile(join(directory, 'Chapters/links.md'), '[[b]]');
    const document = await workspaceApi.openTextDocument(uri('Chapters/links.md'));
    let reading = false, release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    control.beforeRead = entry => { if (entry.name !== 'b.md') return Promise.resolve(); reading = true; return gate; };
    const invocation = invokeRoleNavigation(document, 'definition', 3);
    await vi.waitFor(() => expect(reading).toBe(true));
    if (action === 'cancel') invocation.token.cancel(); else if (action === 'edit') invocation.model.setValue('修改了双链');
    else if (action === 'root') store.state.rootEntry = null;
    else { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
    release(); expect(await invocation.pending).toBeUndefined();
  });
  const trackingView = () =>
    codeTreeViews.value.find(
      (view) => view.id === 'andrea.roleTrackingView',
    ) as unknown as CodeTreeView<RoleTrackingTreeItem>;
  const tagsView = () =>
    codeTreeViews.value.find(
      (view) => view.id === 'andrea.tagsView',
    ) as unknown as CodeTreeView<TagTreeItem>;
  const openTags = async () => {
    const view = tagsView();
    await view.refresh();
    const normal = view.roots.find((node) => node.element.groupKind === 'normal')!;
    await view.toggle(normal, true);
    await vi.waitFor(() =>
      expect(
        view.roots
          .find((node) => node.element.groupKind === 'normal')
          ?.children?.some((node) => node.element.tagEntry),
      ).toBe(true),
    );
    return view;
  };
  const beginTagRoleCreation = async (format: 'json' | 'sqlite', extension = 'json5') => {
    const seeded = await seedReferenceWorkspace(format);
    const config = '// 原项目配置\n{resourceDiscovery:"explicit",includes:[{path:"novel-helper/character-gallery.json5",kind:"role",future:9}],futureRoot:true}';
    await writeFile(join(directory, 'project-config.json5'), config);
    const binding = '{"version":1,"futureRoot":7,"bindings":{}}';
    await writeFile(join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json'), binding);
    await writeFile(join(directory, 'Chapters/untracked.md'), '#阵营/灵感');
    window.dispatchEvent(new Event('workspace-files-changed'));
    const view = await openTags();
    const tag = view.roots.find(node => node.element.groupKind === 'normal')!.children!.find(node => node.element.tagEntry?.tag === '#阵营/灵感')!.element;
    const pending = commands.executeCommand('andrea.tags.createRoleFromTag', tag);
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('角色文件选择'));
    const index = quickInput.value!.items.findIndex(item => item.detail === 'new');
    quickInput.value!.choose(index);
    await submit(`手机灵感.${extension}`);
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('基于标签创建角色'));
    return { ...seeded, pending, config, binding, target: join(directory, `novel-helper/手机灵感.${extension}`), view };
  };
  const chooseGeneratedNameOption = async (placeholder: string, select: string) => {
    await vi.waitFor(() => expect(quickInput.value?.placeholder, JSON.stringify(vi.mocked(codeWindow.showErrorMessage).mock.calls)).toBe(placeholder));
    const request = quickInput.value!, index = request.items.findIndex(item => item.label.includes(select));
    expect(index).toBeGreaterThanOrEqual(0); request.choose(index);
  };
  const selectionKinds = [
    { kind: 'role', command: 'addRoleFromSelection', label: '角色', type: '主角' },
    { kind: 'vocabulary', command: 'addVocabulary', label: '词汇', type: '词汇' },
    { kind: 'sensitive', command: 'addSensitiveWord', label: '敏感词', type: '敏感词' },
  ] as const;
  const startSelectionCreation = async (document: vscode.TextDocument, kind: typeof selectionKinds[number], extension = 'json5') => {
    const { registerAnhSelectionRoleCreation } = await import('../src/anh/selectionRoleCreation');
    registerAnhSelectionRoleCreation({ subscriptions } as vscode.ExtensionContext);
    const editor = { document, selection: new Selection(0, 3, 0, 5), options: { insertSpaces: true, tabSize: 4 } } as vscode.TextEditor;
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue(editor);
    const pending = commands.executeCommand(`AndreaNovelHelper.${kind.command}`);
    await chooseGeneratedNameOption(`选择${kind.label}文件或创建新文件`, '创建新文件');
    await submit(`手机${kind.label}.${extension}`);
    if (kind.kind === 'role') await chooseGeneratedNameOption('选择角色类型', '主角');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe(kind.kind === 'role' ? '输入从属标签（可选）' : `输入${kind.label}简介（可选）`));
    return { pending, editor, target: join(directory, `novel-helper/手机${kind.label}.${extension}`) };
  };
  const finishSelectionCreation = async (kind: typeof selectionKinds[number]) => {
    if (kind.kind === 'role') await submit('手机阵营');
    await submit('选中文字记录的灵感'); await submit(kind.kind === 'sensitive' ? '' : '#123456');
  };
  it.each((['json', 'sqlite'] as const).flatMap(format => selectionKinds.flatMap(kind => ['json5', 'ojson5', 'md', 'csv', 'toml'].map(extension => ({ format, ...kind, extension })))) )('creates an original selected-text $kind record in $extension with a $format database', async test => {
    const seeded = await seedReferenceWorkspace(test.format), database = await readFile(seeded.database);
    const config = '// 原Code清单\n{resourceDiscovery:"explicit",includes:[{path:"novel-helper/character-gallery.json5",kind:"role",future:9}],futureRoot:true}';
    await writeFile(join(directory, 'project-config.json5'), config);
    const flow = await startSelectionCreation(seeded.document, test, test.extension);
    await finishSelectionCreation(test); await flow.pending;
    expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
    const { hashGeneratedName } = await import('../src/anh/nameGenerator'), uuid = await hashGeneratedName('到了');
    const library = await loadRoleLibrarySnapshot(store.state.rootEntry!);
    expect(library.issues).toEqual([]);
    expect(library.roles.find(role => role.uuid === uuid)).toMatchObject({ name: '到了', type: test.type, description: '选中文字记录的灵感', color: test.kind === 'sensitive' ? '#FF0000' : '#123456', ...(test.kind === 'role' ? { affiliation: '手机阵营' } : {}) });
    expect(library.roles.some(role => role.uuid === 'hero-1')).toBe(true);
    const after = await readFile(join(directory, 'project-config.json5'), 'utf8');
    expect(after).toContain('// 原Code清单'); expect(JSON5.parse(after)).toMatchObject({ futureRoot: true, includes: expect.arrayContaining([{ path: `novel-helper/手机${test.label}.${test.extension}`, kind: test.kind }]) });
    expect(await readFile(flow.target, 'utf8')).toContain(uuid);
    expect(await readFile(seeded.database)).toEqual(database); expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(seeded.library);
    expect(seeded.document.getText()).toBe('安娜来到了北城。'); expect(seeded.document.isDirty).toBe(false);
    expect(await readFile(join(directory, 'Chapters/a.md'), 'utf8')).toBe('安娜来到了北城。');
  });
  it.each(['cancel', 'dirty', 'config', 'workspace', 'unload', 'source'] as const)('does not create a selected-text library record after %s interruption', async action => {
    const seeded = await seedReferenceWorkspace('json'), kind = selectionKinds[1];
    const configPath = join(directory, 'project-config.json5'); await writeFile(configPath, '{future:true}');
    const flow = await startSelectionCreation(seeded.document, kind);
    if (action === 'cancel') quickInput.value!.cancel();
    else if (action === 'workspace') store.state.rootEntry = null;
    else if (action === 'unload') { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
    else {
      if (action === 'dirty') {
        const config = await workspaceApi.openTextDocument(uri('project-config.json5'));
        getMonacoDocument(store.state.openFiles.find(file => file.path === config.fileName)!, 'json5').setValue('{future:"dirty"}');
      } else if (action === 'config') await writeFile(configPath, '{future:"external"}');
      else flow.editor.selection = new Selection(0, 0, 0, 2);
      await submit('描述');
      if (action !== 'source') await submit('');
    }
    await flow.pending; await expect(readFile(flow.target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(configPath, 'utf8')).toBe(action === 'config' ? '{future:"external"}' : '{future:true}');
    if (['dirty', 'config', 'source'].includes(action)) expect(codeWindow.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/未保存|已被修改|选区已变化/));
    else expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
  });
  it.each(['write-failure', 'workspace', 'unload'] as const)('rolls back selected-text persistence after %s during a write', async action => {
    const seeded = await seedReferenceWorkspace('json'), kind = selectionKinds[2];
    const configPath = join(directory, 'project-config.json5'), config = '{future:true}'; await writeFile(configPath, config);
    const flow = await startSelectionCreation(seeded.document, kind), write = Fs.writeText;
    let release!: () => void, paused = false, fail = true;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(Fs, 'writeText').mockImplementation(async (entry, name, text) => {
      if (action === 'write-failure' && name === 'project-config.json5' && fail) { fail = false; throw new Error('Injected selection config failure'); }
      const result = await write(entry, name, text);
      if (action !== 'write-failure' && name === '手机敏感词.json5') { paused = true; await gate; }
      return result;
    });
    try {
      await finishSelectionCreation(kind);
      if (action !== 'write-failure') {
        await vi.waitFor(() => expect(paused).toBe(true));
        if (action === 'workspace') store.state.rootEntry = null;
        else { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
      }
    } finally { release(); }
    await flow.pending; await expect(readFile(flow.target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(configPath, 'utf8')).toBe(config);
    if (action === 'write-failure') expect(codeWindow.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('Injected selection config failure'));
    else expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
  });
  const startGeneratedCharacter = async (extension: string) => {
    // This filesystem host has no mounted Quasar notification plugin.
    vi.spyOn(codeWindow, 'withProgress').mockImplementation(async (_options, task) => {
      const cancellation = new CancellationTokenSource();
      try { return await task({ report() {} }, cancellation.token); }
      finally { cancellation.dispose(); }
    });
    const { registerAnhNameGeneratorCommands } = await import('../src/anh/nameGeneratorCommands');
    registerAnhNameGeneratorCommands({ subscriptions } as vscode.ExtensionContext);
    const pending = commands.executeCommand('andrea-novel-helper.generateRandomCharacter');
    await chooseGeneratedNameOption('选择角色的文化背景', '(fantasy)');
    await chooseGeneratedNameOption('选择角色性别', '女性');
    await chooseGeneratedNameOption('选择名字风格', '奇幻');
    await chooseGeneratedNameOption('是否为生成的名字添加本地化翻译别名？', '否');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('选择要创建的角色名字（第一项可重新生成）'));
    const generated = quickInput.value!.items[1]!.label; quickInput.value!.choose(1);
    await chooseGeneratedNameOption('选择如何处理选中的名字', '创建角色文件');
    await chooseGeneratedNameOption('选择角色文件或创建新文件', '创建新文件');
    await submit(`手机生成.${extension}`);
    await chooseGeneratedNameOption('选择角色类型', '主角');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('输入从属标签（可选）'));
    return { pending, generated };
  };
  const finishGeneratedCharacter = async () => {
    await submit('手机阵营'); await submit('手机记录的灵感'); await submit('#123456');
    await chooseGeneratedNameOption('选择要插入的名字版本', '不插入');
  };
  it.each((['json', 'sqlite'] as const).flatMap(format => ['json5', 'ojson5', 'md', 'csv', 'toml'].map(extension => ({ format, extension }))))('creates an original generated $extension character through real Lite prompts in a $format workspace', async ({ format, extension }) => {
    const seeded = await seedReferenceWorkspace(format), database = await readFile(seeded.database);
    const config = '// 原Code生成项目\n{resourceDiscovery:"explicit",includes:[{path:"novel-helper/character-gallery.json5",kind:"role",future:9}],futureRoot:true}';
    await writeFile(join(directory, 'project-config.json5'), config);
    const { pending, generated } = await startGeneratedCharacter(extension);
    await finishGeneratedCharacter(); await pending;
    const { hashGeneratedName } = await import('../src/anh/nameGenerator'), uuid = await hashGeneratedName(generated);
    const library = await loadRoleLibrarySnapshot(store.state.rootEntry!);
    expect(library.issues).toEqual([]);
    const cultureKey = extension === 'md' || extension === 'toml' ? 'generation_culture' : 'generation_Culture';
    expect(library.roles.find(role => role.uuid === uuid)).toMatchObject({ name: generated, type: '主角', color: '#123456', affiliation: '手机阵营', description: '手机记录的灵感', origin: 'Andrea Novel Helper - 随机生成', [cultureKey]: 'fantasy' });
    expect(await readFile(join(directory, `novel-helper/手机生成.${extension}`), 'utf8')).toContain('generation_Culture');
    expect(library.roles.find(role => role.uuid === 'hero-1')).toBeDefined();
    const after = await readFile(join(directory, 'project-config.json5'), 'utf8');
    expect(after).toContain('// 原Code生成项目'); expect(JSON5.parse(after)).toMatchObject({ futureRoot: true, includes: expect.arrayContaining([{ path: `novel-helper/手机生成.${extension}`, kind: 'role' }]) });
    expect(await readFile(seeded.database)).toEqual(database);
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(seeded.library);
    expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
  });
  it.each(['cancel', 'dirty', 'config', 'workspace', 'unload'] as const)('does not create a generated character after %s interruption in the real Lite host', async action => {
    await seedReferenceWorkspace('json');
    const configPath = join(directory, 'project-config.json5'); await writeFile(configPath, '{future:true}');
    const { pending } = await startGeneratedCharacter('json5');
    if (action === 'cancel') { quickInput.value!.cancel(); await pending; }
    else if (action === 'workspace' || action === 'unload') {
      if (action === 'workspace') store.state.rootEntry = null;
      else { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
      await pending; expect(quickInput.value).toBeNull();
    } else {
      if (action === 'dirty') {
        const document = await workspaceApi.openTextDocument(uri('project-config.json5'));
        getMonacoDocument(store.state.openFiles.find(file => file.path === document.fileName)!, 'json5').setValue('{future:"dirty"}');
      } else await writeFile(configPath, '{future:"external"}');
      await submit('阵营'); await submit('描述'); await submit(''); await pending;
      expect(codeWindow.showErrorMessage).toHaveBeenCalledWith(expect.stringMatching(/未保存|已被修改/));
    }
    await expect(readFile(join(directory, 'novel-helper/手机生成.json5'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(configPath, 'utf8')).toBe(action === 'config' ? '{future:"external"}' : '{future:true}');
  });
  it.each(['write-failure', 'workspace', 'unload'] as const)('rolls back generated role persistence after %s in the real Lite host', async action => {
    const seeded = await seedReferenceWorkspace('json'), database = await readFile(seeded.database);
    const configPath = join(directory, 'project-config.json5'), config = '{future:true}';
    await writeFile(configPath, config);
    const { pending } = await startGeneratedCharacter('json5');
    const target = join(directory, 'novel-helper/手机生成.json5'), write = Fs.writeText;
    let release!: () => void, paused = false, fail = true;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(Fs, 'writeText').mockImplementation(async (entry, name, text) => {
      if (action === 'write-failure' && name === 'project-config.json5' && fail) { fail = false; throw new Error('Injected generated config failure'); }
      const result = await write(entry, name, text);
      if (action !== 'write-failure' && name === '手机生成.json5') { paused = true; await gate; }
      return result;
    });
    try {
      await submit('阵营'); await submit('描述'); await submit('');
      if (action !== 'write-failure') {
        await vi.waitFor(() => expect(paused).toBe(true), { timeout: 10000 });
        expect(await readFile(target, 'utf8')).toContain('generation_Culture');
        if (action === 'workspace') store.state.rootEntry = null;
        else { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
      }
    } finally { release(); }
    await pending;
    await expect(readFile(target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(configPath, 'utf8')).toBe(config); expect(await readFile(seeded.database)).toEqual(database);
    if (action === 'write-failure') expect(codeWindow.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('Injected generated config failure'));
    else expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
  });
  const finishTagRoleCreation = async () => {
    await submit('灵感');
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('选择角色类型'));
    quickInput.value!.choose(3);
    await submit('阵营');
    await submit('手机上记录的设定');
    await submit('#123456');
  };
  it.each((['json', 'sqlite'] as const).flatMap(format => ['json5', 'ojson5', 'md', 'csv', 'toml'].map(extension => ({ format, extension }))))('creates and binds an original $extension role in a $format workspace and declares it for Code explicit discovery', async ({ format, extension }) => {
    const seeded = await beginTagRoleCreation(format, extension), before = await readFile(seeded.database);
    await finishTagRoleCreation(); await seeded.pending;
    const content = await readFile(seeded.target, 'utf8');
    const binding = JSON.parse(await readFile(join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json'), 'utf8'));
    const uuid = binding.bindings['阵营/灵感'].roleUuid as string;
    expect(uuid).toMatch(/^[0-9a-f-]{36}$/); expect(content).toContain(uuid); expect(binding.futureRoot).toBe(7);
    const config = await readFile(join(directory, 'project-config.json5'), 'utf8'), data = JSON5.parse(config);
    expect(config).toContain('// 原项目配置'); expect(data.futureRoot).toBe(true); expect(data.includes[0].future).toBe(9);
    expect(data.includes).toContainEqual({ path: `novel-helper/手机灵感.${extension}`, kind: 'role' });
    const library = await loadRoleLibrarySnapshot(store.state.rootEntry!), created = library.roles.find(role => role.uuid === uuid);
    expect(library.issues).toEqual([]);
    expect(created).toMatchObject({ name: '灵感', type: '组织', color: '#123456', affiliation: '阵营', description: '手机上记录的设定', lookupKeys_boundTags: ['#阵营/灵感'] });
    expect(library.roles.some(role => role.uuid === 'hero-1')).toBe(true);
    expect(await readFile(seeded.database)).toEqual(before);
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(seeded.library);
    await seeded.view.refresh();
    const normal = seeded.view.roots.find(node => node.element.groupKind === 'normal')!; await seeded.view.toggle(normal, true);
    await vi.waitFor(() => expect(seeded.view.roots.find(node => node.element.groupKind === 'normal')?.children?.find(node => node.element.tagEntry?.tag === '#阵营/灵感')?.item.description).toContain('角色: 灵感'));
    expect(invalidateRoleHighlights).toHaveBeenCalled();
  });
  it.each(['config', 'binding', 'cancel', 'workspace', 'unload'] as const)('does not create files when the captured tag wizard sees %s changes', async action => {
    const seeded = await beginTagRoleCreation('json');
    const config = join(directory, 'project-config.json5'), binding = join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json');
    let rejection: Promise<unknown> | undefined;
    if (action === 'config' || action === 'binding') {
      await writeFile(action === 'config' ? config : binding, action === 'config' ? seeded.config + '\n' : seeded.binding + '\n');
      rejection = expect(seeded.pending).rejects.toThrow('已被修改');
      await finishTagRoleCreation(); await rejection;
    } else {
      if (action === 'cancel') quickInput.value!.cancel();
      else if (action === 'workspace') store.state.rootEntry = null;
      else { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
      await seeded.pending;
      expect(quickInput.value).toBeNull();
    }
    await expect(readFile(seeded.target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(config, 'utf8')).toBe(seeded.config + (action === 'config' ? '\n' : ''));
    expect(await readFile(binding, 'utf8')).toBe(seeded.binding + (action === 'binding' ? '\n' : ''));
  });
  it('rejects dirty project buffers and rolls back earlier role writes when project configuration persistence fails', async () => {
    const seeded = await beginTagRoleCreation('json');
    const document = await workspaceApi.openTextDocument(uri('project-config.json5'));
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    const model = getMonacoDocument(file, document.languageId); model.setValue(seeded.config + '\n');
    const rejected = expect(seeded.pending).rejects.toThrow('未保存');
    await finishTagRoleCreation(); await rejected;
    await expect(readFile(seeded.target)).rejects.toMatchObject({ code: 'ENOENT' });
    model.setValue(seeded.config);
    const tags = await openTags(), tag = tags.roots.find(node => node.element.groupKind === 'normal')!.children!.find(node => node.element.tagEntry?.tag === '#阵营/灵感')!.element;
    const pending = commands.executeCommand('andrea.tags.createRoleFromTag', tag);
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('角色文件选择'));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.detail === 'new'));
    await submit('手机灵感.json5');
    const write = Fs.writeText; let fail = true;
    vi.spyOn(Fs, 'writeText').mockImplementation((dir, name, content) => {
      if (name === 'project-config.json5' && fail) { fail = false; return Promise.reject(new Error('Injected config write failure')); }
      return write(dir, name, content);
    });
    const failure = expect(pending).rejects.toThrow('Injected config write failure');
    await finishTagRoleCreation(); await failure;
    await expect(readFile(seeded.target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(seeded.config);
    expect(await readFile(join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json'), 'utf8')).toBe(seeded.binding);
  });
  it.each(['workspace', 'unload'] as const)('rolls back a pending role write when %s changes after persistence starts', async action => {
    const seeded = await beginTagRoleCreation('json');
    const write = Fs.writeText;
    let release!: () => void, paused = false;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(Fs, 'writeText').mockImplementation(async (entry, name, text) => {
      const result = await write(entry, name, text);
      if (name === '手机灵感.json5') { paused = true; await gate; }
      return result;
    });
    const result = seeded.pending.then(() => undefined, error => error as Error);
    try {
      await finishTagRoleCreation();
      await vi.waitFor(() => expect(paused).toBe(true), { timeout: 10000 });
      expect(await readFile(seeded.target, 'utf8')).toContain('灵感');
      if (action === 'workspace') store.state.rootEntry = null;
      else { for (const subscription of subscriptions.reverse()) subscription.dispose(); subscriptions = []; }
    } finally { release(); }
    expect(await result).toBeInstanceOf(Error); expect((await result)?.message).toContain('取消');
    await expect(readFile(seeded.target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(seeded.config);
    expect(await readFile(join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json'), 'utf8')).toBe(seeded.binding);
  });
  it('does not create or bind a role excluded by the original project resource manifest', async () => {
    const seeded = await beginTagRoleCreation('json'); quickInput.value!.cancel(); await seeded.pending;
    const config = seeded.config.replace('futureRoot:true', 'futureRoot:true,excludes:["novel-helper/手机*.json5"]');
    await writeFile(join(directory, 'project-config.json5'), config);
    const tags = await openTags(), tag = tags.roots.find(node => node.element.groupKind === 'normal')!.children!.find(node => node.element.tagEntry?.tag === '#阵营/灵感')!.element;
    const pending = commands.executeCommand('andrea.tags.createRoleFromTag', tag);
    const rejected = expect(pending).rejects.toThrow('排除');
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('角色文件选择'));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.detail === 'new'));
    await submit('手机灵感.json5'); await finishTagRoleCreation(); await rejected;
    await expect(readFile(seeded.target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(config);
    expect(await readFile(join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json'), 'utf8')).toBe(seeded.binding);
  });
  it('does not swallow source changes arriving during a derived tag cache write', async () => {
    await writeFile(join(directory, 'chapter.md'), '#旧标签');
    const host = createAnhObsidianIndex(),
      write = Fs.writeText;
    let changed = false;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (entry, name, text) => {
      if (name === 'obsidian-index.json' && !changed) {
        changed = true;
        await writeFile(join(directory, 'chapter.md'), '#新标签');
        window.dispatchEvent(new Event('workspace-files-changed'));
      }
      return write(entry, name, text);
    });
    try {
      expect(await host.index.getTags()).not.toContain('#旧标签');
      expect(changed).toBe(true);
      expect(await host.index.getTags()).toEqual(['#新标签']);
    } finally {
      host.dispose();
    }
  });
  it('invalidates the original Obsidian index on external disk writes without coarse editor events', async () => {
    await writeFile(join(directory, 'chapter.md'), '#旧标签');
    const host = createAnhObsidianIndex();
    try {
      expect(await host.index.getTags()).toEqual(['#旧标签']);
      await writeFile(join(directory, 'chapter.md'), '#外部新增标签');
      await vi.waitFor(async () => expect(await host.index.getTags()).toEqual(['#外部新增标签']), { timeout: 3000 });
      await rm(join(directory, 'chapter.md'));
      await vi.waitFor(async () => expect(await host.index.getTags()).toEqual([]), { timeout: 3000 });
    } finally { host.dispose(); }
  });
  it.each(['json', 'sqlite'] as const)(
    'uses the original tag index and UUID bindings with %s role references without changing the tracking database',
    async (format) => {
      const seeded = await seedReferenceWorkspace(format),
        before = await readFile(seeded.database);
      await writeFile(join(directory, 'Chapters/a.md'), '安娜 #阵营/安娜 #abc');
      await writeFile(join(directory, 'Chapters/b.md'), '小安\r\n安娜 #阵营/安娜');
      await writeFile(join(directory, 'Chapters/untracked.md'), '#自由灵感');
      await writeFile(join(directory, '.git/secret.md'), '#不应出现');
      await writeFile(join(directory, '.gitignore'), 'Chapters/git.md\n');
      await writeFile(join(directory, '.wcignore'), '"Chapters/wc.md" # 忽略\n');
      await writeFile(join(directory, 'Chapters/git.md'), '#Git忽略');
      await writeFile(join(directory, 'Chapters/wc.md'), '#字数忽略');
      const bindingPath = join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json');
      await writeFile(
        bindingPath,
        JSON.stringify({
          version: 1,
          futureRoot: { keep: true },
          bindings: {
            '阵营/安娜': {
              tag: '#阵营/安娜',
              roleUuid: 'hero-1',
              roleNameSnapshot: '旧名字',
              createdAt: 1,
              updatedAt: 2,
              futureBinding: { keep: true },
            },
          },
        }),
      );
      window.dispatchEvent(new Event('workspace-files-changed'));
      const view = await openTags();
      const group = view.roots.find((node) => node.element.groupKind === 'normal')!;
      expect(group.children!.map((node) => node.item.label).sort()).toEqual([
        '#自由灵感',
        '#阵营/安娜',
      ]);
      const tag = group.children!.find((node) => node.element.tagEntry?.tag === '#阵营/安娜')!;
      expect(tag.item.description).toBe('2 个文件 · 角色: 安娜');
      await view.toggle(tag, true);
      const files = tag.children!.filter((node) => node.element.fileHit);
      expect(files.map((node) => node.item.label)).toEqual(['Chapters/a.md', 'Chapters/b.md']);
      expect(tag.children!.find((node) => node.element.kind === 'role')?.item.label).toBe(
        '角色: 安娜',
      );
      const reveal = vi.fn();
      vi.spyOn(codeWindow, 'showTextDocument').mockResolvedValue({
        revealRange: reveal,
      } as unknown as vscode.TextEditor);
      await commands.executeCommand('andrea.tags.openFile', files[1]!.element);
      expect(reveal).toHaveBeenCalledWith(new Range(1, 3, 1, 3), 2);
      const execute = commands.executeCommand.bind(commands),
        display = vi.fn();
      vi.spyOn(commands, 'executeCommand').mockImplementation(((id: string, ...args: unknown[]) =>
        id === 'editor.action.showReferences'
          ? Promise.resolve(display(...args))
          : execute(id, ...args)) as typeof commands.executeCommand);
      await commands.executeCommand('andrea.tags.showReferences', tag.element);
      const locations = display.mock.calls[0]![2] as vscode.Location[];
      expect(
        locations.some(
          (location) =>
            location.uri.fsPath.endsWith('b.md') &&
            location.range.start.line === 1 &&
            location.range.start.character === 3,
        ),
      ).toBe(true);
      expect(
        locations.some((location) => location.uri.fsPath.endsWith('character-gallery.json5')),
      ).toBe(true);
      const binding = commands.executeCommand('andrea.tags.bindRole', tag.element);
      await vi.waitFor(() => expect(quickInput.value?.title).toContain('绑定到现有角色'));
      quickInput.value!.choose(0);
      await binding;
      const saved = JSON.parse(await readFile(bindingPath, 'utf8'));
      expect(saved.futureRoot).toEqual({ keep: true });
      expect(saved.bindings['阵营/安娜']).toMatchObject({
        roleUuid: 'hero-1',
        roleNameSnapshot: '安娜',
        createdAt: 1,
        futureBinding: { keep: true },
      });
      expect(invalidateRoleHighlights).toHaveBeenCalled();
      expect(
        (await loadRoleLibrarySnapshot(store.state.rootEntry!)).roles.find(
          (role) => role.uuid === 'hero-1',
        )?.lookupKeys_boundTags,
      ).toEqual(['#阵营/安娜']);
      await commands.executeCommand('andrea.tags.unbindRole', tag.element);
      expect(JSON.parse(await readFile(bindingPath, 'utf8')).bindings).toEqual({});
      expect(
        (await loadRoleLibrarySnapshot(store.state.rootEntry!)).roles.find(
          (role) => role.uuid === 'hero-1',
        )?.lookupKeys_boundTags,
      ).toBeUndefined();
      expect(await readFile(seeded.database)).toEqual(before);
      expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(
        seeded.library,
      );
      const index = JSON.parse(
        await withWorkspaceMutation(() => readFile(join(directory, 'novel-helper/.anh-fsdb/obsidian-index.json'), 'utf8')),
      );
      expect(index.version).toBe(1);
      expect(index.files['Chapters/b.md'].tags[0].tag).toBe('#阵营/安娜');
    },
  );
  it.each(['workspace', 'unload'] as const)(
    'rejects concurrent and dirty tag binding changes and cancels a pending binding on %s',
    async (action) => {
      await seedReferenceWorkspace('json');
      await writeFile(join(directory, 'Chapters/untracked.md'), '#新灵感');
      window.dispatchEvent(new Event('workspace-files-changed'));
      const view = await openTags(),
        tag = view.roots
          .find((node) => node.element.groupKind === 'normal')!
          .children!.find((node) => node.element.tagEntry?.tag === '#新灵感')!.element;
      const binding = commands.executeCommand('andrea.tags.bindRole', tag);
      await vi.waitFor(() => expect(quickInput.value?.title).toContain('绑定到现有角色'));
      const path = join(directory, 'novel-helper/.anh-fsdb/tag-role-bindings.json');
      const external = '{"version":1,"future":true,"bindings":{}}';
      await writeFile(path, external);
      const rejected = expect(binding).rejects.toThrow('已被修改');
      quickInput.value!.choose(0);
      await rejected;
      expect(await readFile(path, 'utf8')).toBe(external);
      const bindingDocument = await workspaceApi.openTextDocument(
        uri('novel-helper/.anh-fsdb/tag-role-bindings.json'),
      );
      const bindingFile = store.state.openFiles.find(
        (file) => file.path === bindingDocument.fileName,
      )!;
      const bindingModel = getMonacoDocument(bindingFile, bindingDocument.languageId);
      bindingModel.setValue(external + '\n');
      const dirty = commands.executeCommand('andrea.tags.bindRole', tag);
      await vi.waitFor(() => expect(quickInput.value?.title).toContain('绑定到现有角色'));
      const dirtyRejected = expect(dirty).rejects.toThrow('未保存');
      quickInput.value!.choose(0);
      await dirtyRejected;
      expect(await readFile(path, 'utf8')).toBe(external);
      bindingModel.setValue(external);
      const pending = commands.executeCommand('andrea.tags.bindRole', tag);
      await vi.waitFor(() => expect(quickInput.value?.title).toContain('绑定到现有角色'));
      if (action === 'workspace') store.state.rootEntry = null;
      else {
        for (const subscription of subscriptions.reverse()) subscription.dispose();
        subscriptions = [];
      }
      await pending;
      expect(quickInput.value).toBeNull();
      expect(await readFile(path, 'utf8')).toBe(external);
    },
  );
  it.each(['json', 'sqlite'] as const)(
    'runs the original role tracking tree against %s references, opens exact lines and preserves original tracking metadata through edits',
    async (format) => {
      await seedReferenceWorkspace(format);
      const path = join(directory, 'novel-helper/.anh-fsdb/role-tracking.json');
      await writeFile(
        path,
        JSON.stringify({
          version: 1,
          futureRoot: { keep: true },
          groups: [
            { id: 'default', name: '默认追踪', order: 0, roleUuids: [] },
            {
              id: 'team',
              name: '主线',
              order: 100,
              roleUuids: ['hero-1', 'missing-uuid'],
              futureGroup: { keep: true },
            },
          ],
        }),
      );
      window.dispatchEvent(new Event('workspace-files-changed'));
      const view = trackingView();
      await view.refresh();
      await vi.waitFor(() => expect(view.loading).toBe(false));
      expect(view.error).toBe('');
      const team = view.roots.find((node) => node.element.group?.id === 'team')!;
      const hero = team.children!.find((node) => node.element.roleUuid === 'hero-1')!;
      const missing = team.children!.find((node) => node.element.kind === 'missing')!;
      expect(hero.item.label).toBe('安娜');
      expect(hero.item.description).toContain('处');
      expect(missing.item.description).toBe('missing-uuid');
      await view.toggle(hero, true);
      const chapter = hero.children!.find((node) =>
        node.element.fileBucket?.uri.fsPath.replace(/\\/g, '/').endsWith('/Chapters/b.md'),
      )!;
      expect(chapter.item.description).toBe('2 处');
      await view.toggle(chapter, true);
      expect(chapter.children!.map((node) => node.item.label)).toEqual([
        '第 1 行，第 1 列',
        '第 2 行，第 1 列',
      ]);
      const reveal = vi.fn(),
        showDocument = vi.mocked(codeWindow.showTextDocument);
      const editor = { revealRange: reveal } as unknown as vscode.TextEditor;
      showDocument.mockResolvedValue(editor);
      await commands.executeCommand(
        'andrea.roleTracking.openReference',
        chapter.children![1]!.element,
      );
      expect(showDocument).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: expect.stringContaining('b.md') }),
        expect.objectContaining({ selection: new Range(1, 0, 1, 2) }),
      );
      expect(reveal).toHaveBeenCalledWith(new Range(1, 0, 1, 2), 2);
      const move = commands.executeCommand('andrea.roleTracking.moveRole', hero.element);
      await vi.waitFor(() => expect(quickInput.value?.title).toBe('移动追踪角色到分组'));
      quickInput.value!.choose(0);
      await move;
      const rename = commands.executeCommand('andrea.roleTracking.renameGroup', team.element);
      await submit('副线');
      await rename;
      await commands.executeCommand('andrea.roleTracking.removeRole', missing.element);
      const saved = JSON.parse(await readFile(path, 'utf8'));
      expect(saved.futureRoot).toEqual({ keep: true });
      expect(saved.groups.find((group: { id: string }) => group.id === 'team')).toMatchObject({
        name: '副线',
        roleUuids: [],
        futureGroup: { keep: true },
      });
      expect(
        saved.groups.find((group: { id: string }) => group.id === 'default').roleUuids,
      ).toEqual(['hero-1']);
    },
  );
  it.each([
    ['json5', '// 保留注释\n{roles:[{name:"安娜",future:{keep:true}}],futureRoot:true}'],
    ['ojson5', '// 保留注释 📝\r\n{安娜:\'无关"文字\',旁注:"安娜",futureRoot:{raw:"\\v",number:0x0F}}\r\n'],
    ['ojson5', '// 保留注释 📝\r\n{父:{children:{安娜:{na\\u006de:"",futureRoot:{raw:"\\v",number:0x0F}}}}}\r\n'],
    ['ojson5', '// 保留注释 📝\r\n{安娜:[1,{keep:0x0F}],futureRoot:true}\r\n'],
    ['md', '# 安娜\r\n\r\n## 描述\r\n\r\n<!-- 保留 -->\r\n人物的描述\r\n'],
    [
      'toml',
      '# 保留注释\r\n[metadata]\r\nfuture = true\r\n[[roles]]\r\nname="安娜"\r\nfuture="保持"\r\n',
    ],
    ['csv', 'name,type,future\r\n安娜,主角,"一,二"\r\n'],
  ])(
    'persists a missing UUID into the original %s role library before tracking it and reloads the same identity',
    async (extension, original) => {
      await mkdir(join(directory, 'novel-helper'));
      const resource = join(directory, `novel-helper/character-gallery.${extension}`);
      await writeFile(resource, original);
      window.dispatchEvent(new Event('workspace-files-changed'));
      const adding = commands.executeCommand('andrea.roleTracking.addRole');
      await vi.waitFor(() => expect(quickInput.value?.title).toContain('添加角色到'));
      const index = quickInput.value!.items.findIndex((item) => item.label === '安娜');
      expect(index).toBeGreaterThanOrEqual(0);
      quickInput.value!.choose(index);
      await adding;
      const tracking = JSON.parse(
        await readFile(join(directory, 'novel-helper/.anh-fsdb/role-tracking.json'), 'utf8'),
      );
      const uuid = tracking.groups[0].roleUuids[0] as string;
      expect(uuid).toMatch(/^[0-9a-f-]{36}$/);
      const written = await readFile(resource, 'utf8');
      expect(written).toContain(uuid);
      if (extension === 'json5' || extension === 'ojson5') {
        expect(written).toContain('// 保留注释');
        expect(written).toContain('futureRoot');
      }
      if (original.includes('旁注:')) expect(written).toContain('旁注:"安娜"');
      if (original.includes('na\\u006de:')) expect(written).toContain('na\\u006de:""');
      if (original.includes('raw:')) expect(written).toContain('raw:"\\v",number:0x0F');
      if (extension === 'toml') {
        expect(written).toContain('[metadata]\r\nfuture = true');
        expect(written).toContain('future="保持"');
      }
      if (extension === 'csv') expect(written).toContain('安娜,主角,"一,二"');
      if (extension === 'md') expect(written).toContain('<!-- 保留 -->\r\n人物的描述');
      window.dispatchEvent(new Event('workspace-files-changed'));
      const view = trackingView();
      await view.refresh();
      await vi.waitFor(() => expect(view.loading).toBe(false));
      expect(view.error).toBe('');
      expect(
        view.roots[0]?.children?.find((node) => node.element.role?.name === '安娜')?.element
          .roleUuid,
      ).toBe(uuid);
    },
  );
  it('refuses concurrent tracking edits and dirty tracking buffers without replacing the original file', async () => {
    await commands.executeCommand('andrea.roleTracking.refresh');
    const creating = commands.executeCommand('andrea.roleTracking.addGroup');
    await submit('灵感');
    await creating;
    const view = trackingView();
    await view.refresh();
    const group = view.roots.find((node) => node.element.group?.name === '灵感')!.element;
    const path = join(directory, 'novel-helper/.anh-fsdb/role-tracking.json');
    const renaming = commands.executeCommand('andrea.roleTracking.renameGroup', group);
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    const external = (await readFile(path, 'utf8')).replace('灵感', '外部变更');
    await writeFile(path, external);
    const rejected = expect(renaming).rejects.toThrow('已被修改');
    await submit('覆盖');
    await rejected;
    expect(await readFile(path, 'utf8')).toBe(external);
    const document = await workspaceApi.openTextDocument(
      uri('novel-helper/.anh-fsdb/role-tracking.json'),
    );
    const file = store.state.openFiles.find((file) => file.path === document.fileName)!;
    getMonacoDocument(file, document.languageId).setValue(external + '\n');
    const dirty = commands.executeCommand('andrea.roleTracking.renameGroup', group),
      dirtyRejected = expect(dirty).rejects.toThrow('未保存');
    await submit('另一个名称');
    await dirtyRejected;
    expect(await readFile(path, 'utf8')).toBe(external);
  });
  it.each(['workspace', 'unload'] as const)(
    'cancels a role tracking prompt on %s without creating its file',
    async (action) => {
      const creating = commands.executeCommand('andrea.roleTracking.addGroup');
      await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
      if (action === 'workspace') store.state.rootEntry = null;
      else {
        for (const subscription of subscriptions.reverse()) subscription.dispose();
        subscriptions = [];
      }
      await creating;
      expect(quickInput.value).toBeNull();
      await expect(
        readFile(join(directory, 'novel-helper/.anh-fsdb/role-tracking.json')),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    },
  );
  it.each(['json', 'sqlite'] as const)(
    'indexes original tracked files from %s without opening background models or changing the database, then finds cross-file references',
    async (format) => {
      const { document, library, database } = await seedReferenceWorkspace(format),
        before = await readFile(database);
      await commands.executeCommand('AndreaNovelHelper.roleUsage.rebuildIndex');
      expect(store.state.openFiles).toHaveLength(1);
      const payload = workspaceValues['roleUsage.index.v2'] as {
        version: number;
        docs: { fsPath: string; roles: { key: string; ranges: number[][] }[] }[];
      };
      expect(payload.version).toBe(1);
      expect(payload.docs.some((doc) => doc.fsPath.endsWith('untracked.md'))).toBe(false);
      expect(payload.docs.some((doc) => doc.fsPath.includes('.git'))).toBe(false);
      expect(payload.docs.find((doc) => doc.fsPath.endsWith('b.md'))?.roles[0]).toMatchObject({
        key: 'uuid:hero-1',
        ranges: [
          [0, 0, 0, 2],
          [1, 0, 1, 2],
        ],
      });
      const results = (await invokeRoleReferences(document).pending) as Monaco.languages.Location[];
      const b = await workspaceApi.openTextDocument(uri('Chapters/b.md'));
      const bFile = store.state.openFiles.find((file) => file.path === b.fileName)!;
      const bModel = getMonacoDocument(bFile, b.languageId);
      expect(
        results.filter((result) => result.uri.toString() === bModel.uri.toString()),
      ).toHaveLength(2);
      expect(results.some((result) => result.range.startLineNumber === 2)).toBe(true);
      const withDeclaration = (await invokeRoleReferences(document, true)
        .pending) as Monaco.languages.Location[];
      const withoutDeclaration = (await invokeRoleReferences(document, false)
        .pending) as Monaco.languages.Location[];
      expect(withDeclaration.length).toBe(withoutDeclaration.length + 1);
      bModel.setValue('删去人物名');
      const edited = (await invokeRoleReferences(document).pending) as Monaco.languages.Location[];
      expect(edited.some((result) => result.uri.toString() === bModel.uri.toString())).toBe(false);
      expect(await readFile(database)).toEqual(before);
      expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(
        library,
      );
      await commands.executeCommand('AndreaNovelHelper.roleUsage.clearIndex');
      expect((workspaceValues['roleUsage.index.v2'] as { docs: unknown[] }).docs).toEqual([]);
    },
  );
  it.each(['json', 'sqlite'] as const)('builds the original Circle Packing dataset from %s references and ordered chapters without changing source formats', async format => {
    const seeded = await seedReferenceWorkspace(format), before = await readFile(seeded.database);
    const { registerAnhCirclePacking } = await import('../src/anh/circlePacking');
    const { WordCountItem } = await import('@anh/compat-core/word-count-tree');
    const stats = { total: 12, cjkChars: 12, words: 0, asciiChars: 0, nonWSChars: 12, nonWSNoPunct: 12 };
    const tree = { ensureComputed: async () => {}, getChildren: async () => [
      new WordCountItem(uri('Chapters/b.md'), '显示名不参与统计', stats, 0),
      new WordCountItem(uri('Chapters/a.md'), 'a', { ...stats, total: 8 }, 0),
    ] };
    const context = { subscriptions, extensionUri: Uri.parse('anh-extension://circle-packing/') } as vscode.ExtensionContext;
    const { registerAnhPreview } = await import('../src/anh/preview');
    registerAnhPreview(context, { emit: () => Promise.resolve(undefined), renderPlainTextWithProcessor: (_doc: vscode.TextDocument, text: string) => Promise.resolve(text) } as unknown as AnhScriptController);
    const adapter = registerAnhCirclePacking(context, tree as unknown as PortableWordCountProvider);
    const data = await commands.executeCommand<CirclePackingDataset>('AndreaNovelHelper.circlePacking.getCompleteDataset');
    expect(data.fileTimeline).toEqual({ files: [
      { fsPath: uri('Chapters/b.md').fsPath, label: 'Chapters/b.md', order: 0, wordCount: 12 },
      { fsPath: uri('Chapters/a.md').fsPath, label: 'Chapters/a.md', order: 1, wordCount: 8 },
    ], totalFiles: 2 });
    expect(data.roleReferences.items.find(item => item.id === 'uuid:hero-1')).toMatchObject({ label: '安娜', count: 3, timeSeriesData: [{ timestamp: 0, value: 2 }, { timestamp: 1, value: 1 }] });
    await commands.executeCommand('AndreaNovelHelper.openRoleHeatmap');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const tab = store.state.openFiles.find(file => file.webviewType === 'roleHeatmap')!, panel = codeWebviewPanel(tab.webviewId!)!;
    const sent: { command: string; requestId?: number; data?: CirclePackingDataset }[] = [];
    panel.attach(value => sent.push(value as typeof sent[number])); panel.receive({ kind: 'ready' });
    panel.receive({ kind: 'message', value: { command: 'executeCommand', args: ['AndreaNovelHelper.circlePacking.getCompleteDataset'], requestId: 42 } });
    await vi.waitFor(() => expect(sent[0]).toMatchObject({ command: 'circlePackingData', requestId: 42, data }));
    const js = /<script src="([^"]+)"/.exec(panel.webview.html)![1]!;
    expect(new TextDecoder().decode((await panel.readResource(js)).bytes)).toBe(await readFile(resolve('../andrea-novel-helper/src/compat-core/dist/circle-packing/circle-packing.js'), 'utf8'));
    const css = /<link rel="stylesheet" href="([^"]+)"/.exec(panel.webview.html)![1]!;
    expect(new TextDecoder().decode((await panel.readResource(css)).bytes)).toContain('.cp-wrapper');
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    const column = panel.viewColumn; await commands.executeCommand('AndreaNovelHelper.openRoleHeatmap'); expect(panel.viewColumn).toBe(column);
    expect(store.state.openFiles.filter(file => !file.webviewType)).toHaveLength(1);
    const chapter = store.state.openFiles.find(file => file.path === seeded.document.fileName)!;
    getMonacoDocument(chapter, seeded.document.languageId).setValue('安娜，安娜。');
    expect((await adapter.provider.getRoleReferenceDataset()).items.find(item => item.id === 'uuid:hero-1')?.count).toBe(4);
    panel.receive({ kind: 'message', value: { command: 'executeCommand', args: ['AndreaNovelHelper.circlePacking.exportToJson'], requestId: 43 } });
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    await submit('heatmap-export.json');
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ command: 'circlePackingExported', requestId: 43, saved: true }));
    const exported = JSON.parse(await readFile(join(directory, 'heatmap-export.json'), 'utf8')) as CirclePackingDataset;
    expect(exported.roleReferences.items.find(item => item.id === 'uuid:hero-1')?.count).toBe(4);
    expect(await readFile(seeded.database)).toEqual(before);
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(seeded.library);
    const root = store.state.rootEntry; store.state.rootEntry = null; store.state.rootEntry = root;
    await expect(adapter.provider.getCompleteDataset()).rejects.toThrow('工作区已切换');
  });
  it.each(['cancel', 'edit', 'root', 'unload', 'resources'] as const)(
    'keeps the original reference index when a pending background read meets %s',
    async (action) => {
      const { document } = await seedReferenceWorkspace('json');
      await commands.executeCommand('AndreaNovelHelper.roleUsage.rebuildIndex');
      window.dispatchEvent(new Event('workspace-files-changed'));
      await invokeRoleNavigation(document, 'hover').pending;
      const previous = JSON.parse(JSON.stringify(workspaceValues['roleUsage.index.v2']));
      let release!: () => void,
        reading = false;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      control.beforeRead = (entry) => {
        if (entry.name !== 'b.md') return Promise.resolve();
        reading = true;
        return gate;
      };
      const invocation = invokeRoleReferences(document);
      await vi.waitFor(() => expect(reading).toBe(true));
      if (action === 'cancel') invocation.token.cancel();
      else if (action === 'edit') invocation.model.setValue('改成别的内容');
      else if (action === 'root') store.state.rootEntry = null;
      else if (action === 'unload') await deactivateAnh();
      else window.dispatchEvent(new Event('workspace-files-changed'));
      release();
      expect(await invocation.pending).toBeUndefined();
      expect(workspaceValues['roleUsage.index.v2']).toEqual(previous);
    },
  );
  it('preserves the original reference index when a folded Code path matches multiple filesystem names', async () => {
    await seedReferenceWorkspace('json');
    await commands.executeCommand('AndreaNovelHelper.roleUsage.rebuildIndex');
    const previous = JSON.parse(JSON.stringify(workspaceValues['roleUsage.index.v2']));
    const list = Fs.list;
    vi.spyOn(Fs, 'list').mockImplementation(async (entry) => {
      const children = await list(entry);
      if (entry.path !== directory) return children;
      const chapter = children.find((child) => child.name === 'Chapters')!;
      return [...children, { ...chapter, name: 'CHAPTERS' }];
    });
    await expect(
      commands.executeCommand('AndreaNovelHelper.roleUsage.rebuildIndex'),
    ).rejects.toThrow('大小写有歧义');
    expect(workspaceValues['roleUsage.index.v2']).toEqual(previous);
  });
  it('runs original hover and F12 through a real workspace, preserves source files and follows unsaved definition edits', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const original =
      '// 原注释\n[{"name":"安娜",type:"主角",aliases:["小安"],description:"一、冷静\\n二、勇敢",custom:"保留字段",future:{x:1}}]';
    const path = join(directory, 'novel-helper/character-gallery.json5');
    await writeFile(path, original);
    await writeFile(join(directory, 'chapter.md'), '小安，来了');
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    const hover = (await invokeRoleNavigation(document, 'hover').pending) as Monaco.languages.Hover;
    expect(hover.contents[0]?.value).toContain('**custom**: 保留字段');
    expect(hover.contents[0]?.value).toContain('- 冷静\n- 勇敢');
    expect(hover.range).toMatchObject({ startColumn: 1, endColumn: 3 });
    expect(await invokeRoleNavigation(document, 'hover', 3).pending).toBeUndefined();
    const definition = (await invokeRoleNavigation(document, 'definition')
      .pending) as Monaco.languages.LocationLink[];
    const source = await workspaceApi.openTextDocument(uri('novel-helper/character-gallery.json5'));
    const sourceFile = store.state.openFiles.find((file) => file.path === source.fileName)!;
    const model = getMonacoDocument(sourceFile, source.languageId);
    expect(definition[0]?.uri.toString()).toBe(model.uri.toString());
    expect(definition[0]?.range).toMatchObject({ startLineNumber: 2, startColumn: 11 });
    model.setValue('\n\n' + original);
    const changed = (await invokeRoleNavigation(document, 'definition')
      .pending) as Monaco.languages.LocationLink[];
    expect(changed[0]?.range).toMatchObject({ startLineNumber: 4, startColumn: 11 });
    expect(source.isDirty).toBe(true);
    expect(await readFile(path, 'utf8')).toBe(original);
  });
  it('rebuilds hover content after original role resources change and handles background regex roles', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const path = join(directory, 'novel-helper/character-gallery.json5');
    await writeFile(
      path,
      '[{name:"正文",type:"正则表达式",regex:"正文",description:"旧",style:{backgroundColor:"#123456"},wordSegmentFilter:false}]',
    );
    await writeFile(join(directory, 'chapter.md'), '正文');
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    const initial = (await invokeRoleNavigation(document, 'hover')
      .pending) as Monaco.languages.Hover;
    expect(initial.contents[0]?.value).toContain('背景色: `#123456`');
    await writeFile(
      path,
      '[{name:"正文",type:"正则表达式",regex:"正文",description:"新",wordSegmentFilter:false}]',
    );
    window.dispatchEvent(new Event('workspace-files-changed'));
    const updated = (await invokeRoleNavigation(document, 'hover')
      .pending) as Monaco.languages.Hover;
    expect(updated.contents[0]?.value).toContain('**描述**: 新');
  });
  it.each(['cancel', 'edit', 'root', 'unload'] as const)(
    'rejects a role hover awaiting workspace libraries after %s',
    async (action) => {
      await mkdir(join(directory, 'novel-helper'));
      await writeFile(
        join(directory, 'novel-helper/character-gallery.json5'),
        '[{name:"安娜",type:"主角"}]',
      );
      await writeFile(join(directory, 'chapter.md'), '安娜');
      const document = await workspaceApi.openTextDocument(uri('chapter.md'));
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let reading = false;
      control.beforeRead = () => {
        reading = true;
        return gate;
      };
      const invocation = invokeRoleNavigation(document, 'hover');
      await vi.waitFor(() => expect(reading).toBe(true));
      if (action === 'cancel') invocation.token.cancel();
      else if (action === 'edit') invocation.model.setValue('别的正文');
      else if (action === 'root') store.state.rootEntry = null;
      else for (const subscription of subscriptions) subscription.dispose();
      release();
      expect(await invocation.pending).toBeUndefined();
    },
  );
  it('runs Code role completion through original workspace libraries, accepts one replace operation and refreshes invalidated sources', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const original =
      '[{name:"安娜",type:"主角",aliases:["小安"],description:"旧",future:{x:1}},{name:"坏词",type:"敏感词",fixs:["安宁"]}]';
    const path = join(directory, 'novel-helper/character-gallery.json5');
    await writeFile(path, original);
    await writeFile(join(directory, 'chapter.md'), '前文 @@安');
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('completion.triggerMode', 'symbolStartsWith', 2);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('completion.symbolPrefixes', ['@', '@@'], 2);
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    let reads = 0;
    control.beforeRead = async () => {
      reads++;
    };
    const invocation = invokeRoleCompletion(document),
      list = (await invocation.pending) as Monaco.languages.CompletionList;
    const item = list.suggestions.find((item) => item.label === '安娜')!;
    expect(item).toMatchObject({
      insertText: '安娜',
      range: { startColumn: 4, endColumn: 7 },
      kind: 18,
    });
    expect(item.documentation).toMatchObject({ value: expect.stringContaining('**描述**: 旧') });
    expect(list.suggestions.map((item) => item.label)).toContain('安宁');
    expect(list.suggestions.map((item) => item.label)).not.toContain('坏词');
    const loadedReads = reads;
    await invokeRoleCompletion(document).pending;
    expect(reads).toBe(loadedReads);
    invocation.model.pushEditOperations(
      [],
      [{ range: item.range as Monaco.Range, text: item.insertText }],
      () => [],
    );
    expect(document.getText()).toBe('前文 安娜');
    await invocation.model.undo();
    expect(document.getText()).toBe('前文 @@安');
    const changed = original.replace('description:"旧"', 'description:"新"');
    await writeFile(path, changed);
    window.dispatchEvent(new CustomEvent('role-highlights-changed'));
    const refreshed = (await invokeRoleCompletion(document)
      .pending) as Monaco.languages.CompletionList;
    expect(
      refreshed.suggestions.find((item) => item.label === '安娜')?.documentation,
    ).toMatchObject({ value: expect.stringContaining('**描述**: 新') });
    expect(reads).toBeGreaterThan(loadedReads);
    expect(await readFile(path, 'utf8')).toBe(changed);
    const untitled = await workspaceApi.openTextDocument({ language: 'markdown', content: '@安' });
    expect(
      (
        (await invokeRoleCompletion(untitled).pending) as Monaco.languages.CompletionList
      ).suggestions.map((item) => item.label),
    ).toContain('安娜');
  });
  it.each(['cancel', 'edit', 'workspace', 'unload'] as const)(
    'cannot publish role completion after a pending library load crosses %s',
    async (reason) => {
      await mkdir(join(directory, 'novel-helper'));
      await writeFile(
        join(directory, 'novel-helper/character-gallery.json5'),
        '[{name:"安娜",type:"主角"}]',
      );
      await writeFile(join(directory, 'chapter.md'), '安');
      const document = await workspaceApi.openTextDocument(uri('chapter.md'));
      let resume!: () => void,
        reading = false;
      const gate = new Promise<void>((done) => {
        resume = done;
      });
      control.beforeRead = () => {
        reading = true;
        return gate;
      };
      const invocation = invokeRoleCompletion(document);
      await vi.waitFor(() => expect(reading).toBe(true));
      if (reason === 'cancel') invocation.token.cancel();
      if (reason === 'edit') invocation.model.setValue('另一段');
      if (reason === 'workspace') {
        store.setRootEntry({ kind: 'directory', name: 'Other', path: join(directory, 'other') });
        await nextTick();
      }
      if (reason === 'unload') {
        for (const item of subscriptions.reverse()) item.dispose();
        subscriptions = [];
      }
      control.beforeRead = undefined;
      resume();
      expect(await invocation.pending).toBeUndefined();
    },
  );
  it('retries a failed completion load on the same host and disposes that host on unload', async () => {
    await writeFile(join(directory, 'chapter.md'), '安');
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    const changes = new EventEmitter<void>();
    const host: LiteRoleCompletionHost = {
      getRoles: () => [{ name: '安娜', type: '主角' }],
      refresh: vi
        .fn()
        .mockRejectedValueOnce(new Error('temporary read failure'))
        .mockResolvedValue([]),
      onDidChangeSources: changes.event,
      dispose: vi.fn(() => changes.dispose()),
      segmentText: (text) => segmentCompletionText(text),
      containsPrefix: (target, prefix, type) =>
        containsCompletionPrefix(target, prefix, type, segmentCompletionText),
      roleMarkdown: buildAnhRoleMarkdown,
    };
    let factories = 0;
    const execute = commands.executeCommand;
    vi.spyOn(commands, 'executeCommand').mockImplementation((async (
      id: string,
      ...args: unknown[]
    ) => {
      if (id === '_anh.host.roleCompletion') {
        factories++;
        return host;
      }
      return execute(id, ...args);
    }) as typeof commands.executeCommand);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await invokeRoleCompletion(document).pending).toBeUndefined();
    expect(
      (
        (await invokeRoleCompletion(document).pending) as Monaco.languages.CompletionList
      ).suggestions.map((item) => item.label),
    ).toContain('安娜');
    expect(factories).toBe(1);
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    expect(host.dispose).toHaveBeenCalledOnce();
  });
  const chooseRoleSetting = async (placeholder: string, text: string) => {
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toContain(placeholder));
    const request = quickInput.value!,
      index = request.items.findIndex((item) => item.label.includes(text));
    expect(index).toBeGreaterThanOrEqual(0);
    request.choose(index);
  };
  it('uses the original role settings workflow and edits independent groups without touching document rules', async () => {
    await mkdir(join(directory, '.vscode'));
    const documentGroups = [
      { name: '文章分组', matchType: 'type', patterns: ['主角'], future: { keep: true } },
    ];
    await writeFile(
      join(directory, '.vscode/settings.json'),
      '// 保留注释\n' +
        JSON.stringify({
          'AndreaNovelHelper.allRoles.syncWithDocRoles': false,
          'AndreaNovelHelper.docRoles.customGroups': documentGroups,
          'AndreaNovelHelper.allRoles.customGroups': [
            {
              name: '全库分组',
              matchType: 'affiliation',
              patterns: ['河边'],
              future: { keep: 'original' },
            },
          ],
        }),
    );
    await codeConfiguration.load(store.state.rootEntry, true);
    const result = commands.executeCommand('andrea.configureAllRoles');
    await chooseRoleSetting('配置全部角色', '管理自定义分组规则');
    await chooseRoleSetting('管理自定义分组规则', '全库分组');
    await chooseRoleSetting('编辑分组', '修改名称');
    await submit('新全库分组');
    await chooseRoleSetting('编辑分组: 新全库分组', '返回');
    await chooseRoleSetting('管理自定义分组规则', '返回角色配置');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toContain('配置全部角色'));
    quickInput.value!.cancel();
    await result;
    const config = codeConfiguration.getConfiguration('AndreaNovelHelper');
    expect(config.get('docRoles.customGroups')).toEqual(documentGroups);
    expect(config.get('allRoles.customGroups')).toEqual([
      {
        name: '新全库分组',
        matchType: 'affiliation',
        patterns: ['河边'],
        future: { keep: 'original' },
      },
    ]);
    expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toContain(
      '// 保留注释',
    );
  });
  it('rejects concurrent custom group changes and cancels nested role settings on unload', async () => {
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update(
        'docRoles.customGroups',
        [{ name: '原分组', matchType: 'type', patterns: ['主角'] }],
        2,
      );
    const result = commands.executeCommand('andrea.configureDocRoles');
    await chooseRoleSetting('配置当前文章角色', '管理自定义分组规则');
    await chooseRoleSetting('管理自定义分组规则', '原分组');
    await chooseRoleSetting('编辑分组', '修改名称');
    const external = [{ name: '其他窗口修改', matchType: 'type', patterns: ['配角'], extra: true }];
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('docRoles.customGroups', external, 2);
    await submit('不应覆盖');
    await vi.waitFor(() =>
      expect(codeWindow.showErrorMessage).toHaveBeenCalledWith(
        expect.stringContaining('已被其他操作修改'),
      ),
    );
    expect(
      codeConfiguration.getConfiguration('AndreaNovelHelper').get('docRoles.customGroups'),
    ).toEqual(external);
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    await result;
    expect(quickInput.value).toBeNull();
    expect(codeTreeViews.value).toHaveLength(0);
  });
  it('cancels role setting input on a workspace switch without creating settings in the new root', async () => {
    const result = commands.executeCommand('andrea.configureDocRoles');
    await chooseRoleSetting('配置当前文章角色', '详情折行列数');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    store.setRootEntry({ kind: 'directory', name: 'Other', path: join(directory, 'other') });
    await nextTick();
    await result;
    expect(quickInput.value).toBeNull();
    await expect(readFile(join(directory, '.vscode/settings.json'))).rejects.toThrow();
  });
  it.each([
    ['json5', '// 原注释\r\n[{name:"安娜", type:"角色", future:{keep:42}}]\r\n'],
    ['ojson5', '{ 安娜: {type:"角色", future:{keep:42}} }\r\n'],
    ['md', '# 安娜\r\n\r\n## 类型\r\n角色\r\n\r\n## 未知字段\r\n保留\r\n'],
    ['txt', '其他\r\n安娜\r\n'],
    ['csv', '名称,类型,未知字段\r\n其他,角色,保留\r\n安娜,角色,保留\r\n'],
    ['tsv', '简介\t词条\t未知字段\r\n其他\t安娜\t保留\r\n'],
    ['toml', '# 原注释\r\n[[roles]]\r\nname = "安娜"\r\ntype = "角色"\r\nfuture = 42\r\n'],
  ])('uses the original openFileAt command and real %s role parser without changing project bytes', async (extension, source) => {
    await mkdir(join(directory, 'novel-helper'));
    const relative = `novel-helper/角色%2F.${extension}`;
    const config = JSON5.stringify({ resourceDiscovery: 'explicit', rolesFile: relative, includes: [{ path: relative, kind: 'role' }], future: 7 });
    await writeFile(join(directory, 'project-config.json5'), config);
    await writeFile(join(directory, relative), source);
    await writeFile(join(directory, 'chapter.md'), '遇见安娜。');
    window.dispatchEvent(new Event('workspace-files-changed'));
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    const active = { document, options: { insertSpaces: true, tabSize: 4 }, selection: { active: new Position(0, 3) } } as vscode.TextEditor;
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue(active);
    const shown = { revealRange: vi.fn() } as unknown as vscode.TextEditor;
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue(shown);
    await commands.executeCommand('andrea.openFileAt');
    expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
    expect(codeWindow.showTextDocument).toHaveBeenCalledOnce();
    const target = vi.mocked(codeWindow.showTextDocument).mock.calls[0]![0] as vscode.TextDocument;
    expect(target.uri.path).toBe(uri(relative).path);
    expect(shown.selection.active).toEqual(target.positionAt(source.indexOf('安娜')));
    expect(shown.revealRange).toHaveBeenCalledWith(new Range(shown.selection.active, shown.selection.active), 2);
    expect(await readFile(join(directory, relative), 'utf8')).toBe(source);
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(config);
  });
  it('locates a role in its dirty source buffer and accepts legacy link and positional arguments', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const relative = 'novel-helper/character-gallery.json5', source = '[{name:"安娜",type:"角色",future:7}]';
    await writeFile(join(directory, relative), source);
    await writeFile(join(directory, 'chapter.md'), '遇见安娜。');
    const target = await workspaceApi.openTextDocument(uri(relative));
    const file = store.state.openFiles.find(file => file.path === target.fileName)!;
    getMonacoDocument(file, target.languageId).setValue('// 手机未保存的设定\n' + source);
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue({ document, options: { insertSpaces: true, tabSize: 4 }, selection: { active: new Position(0, 3) } } as vscode.TextEditor);
    const shown = { revealRange: vi.fn() } as unknown as vscode.TextEditor;
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue(shown);
    await commands.executeCommand('andrea.openFileAt');
    expect(shown.selection.active.line).toBe(1);
    for (const args of [[target.fileName, 1, 2], [[target.fileName, 1, 2]], [JSON.stringify({ fsPath: target.fileName, line: 1, character: 2 })]]) {
      await commands.executeCommand('andrea.openFileAt', ...args);
      expect(shown.selection.active).toEqual(new Position(1, 2));
    }
    expect(target.isDirty).toBe(true);
    expect(target.getText()).toBe('// 手机未保存的设定\n' + source);
    expect(await readFile(join(directory, relative), 'utf8')).toBe(source);
  });
  it.each([
    ['ojson5', '{父:{name:"其他",metadata:{name:"安娜"},children:{"§安娜":{future:{keep:42}}}}}'],
    ['json5', '{roles:[{name:"父",metadata:{name:"安娜"},子角色:[{na\\u006de:"§安娜",future:{keep:.5}}]}]}'],
    ['csv', 'description,name,unknown\r\n安娜,其他,保留\r\n"跨\r\n行", "  §安娜  ",保留\r\n'],
    ['tsv', '简介\t词条\t未知字段\r\n安娜\t其他\t保留\r\n其他\t§安娜\t保留\r\n'],
  ])('shares complex %s declarations across real navigation and source commands using dirty text', async (extension, marked) => {
    await mkdir(join(directory, 'novel-helper'));
    const relative = `novel-helper/复杂角色%2F.${extension}`, source = marked.replace('§', '');
    const config = JSON5.stringify({ resourceDiscovery: 'explicit', rolesFile: relative, includes: [{ path: relative, kind: 'role' }], future: 7 });
    await writeFile(join(directory, 'project-config.json5'), config);
    await writeFile(join(directory, relative), source);
    await writeFile(join(directory, 'chapter.md'), '遇见安娜。');
    window.dispatchEvent(new Event('workspace-files-changed'));
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    const target = await workspaceApi.openTextDocument(uri(relative));
    const file = store.state.openFiles.find(file => file.path === target.fileName)!;
    const prefix = extension.endsWith('json5') ? '// 手机未保存的设定 📝\r\n' : '\r\n';
    getMonacoDocument(file, target.languageId).setValue(prefix + source);
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue({ document, options: { insertSpaces: true, tabSize: 4 }, selection: { active: new Position(0, 3) } } as vscode.TextEditor);
    const shown = { revealRange: vi.fn() } as unknown as vscode.TextEditor;
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue(shown);
    await codeConfiguration.getConfiguration('andrea').update('roleJson5.openWithRoleManager', false, 2);
    const expected = target.positionAt(prefix.length + marked.indexOf('§'));
    await commands.executeCommand('andrea.openFileAt');
    expect(shown.selection.active).toEqual(expected);
    await commands.executeCommand('andrea.openRoleSource', '安娜', target.fileName);
    expect(shown.selection.active).toEqual(expected);
    await commands.executeCommand('AndreaNovelHelper.openRoleSource', { name: '安娜', sourcePath: target.fileName });
    expect(shown.selection.active).toEqual(expected);
    expect(codeWindow.showErrorMessage).not.toHaveBeenCalled();
    expect(codeWindow.showTextDocument).toHaveBeenCalledTimes(3);
    expect(target.isDirty).toBe(true);
    expect(target.getText()).toBe(prefix + source);
    expect(await readFile(join(directory, relative), 'utf8')).toBe(source);
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(config);
  });
  it('loads complex role libraries into the original Code provider and opens their original definition file', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const source =
      '[{name:"阿宁", type:"主角", affiliation:"河边", future:{ nested:[{idea:"未损失"}] }}, {name:"灵力",type:"词汇"}]';
    await writeFile(join(directory, 'novel-helper/character-gallery.json5'), source);
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    const view = codeTreeViews.value.find(
      (view) => view.id === 'roleHierarchyView',
    ) as unknown as CodeTreeView<AnyNode>;
    await vi.waitFor(() => expect(view.roots.length).toBeGreaterThan(0));
    const group = view.roots.find((node) => node.element.kind === 'affiliation')!;
    await view.toggle(group, true);
    const type = group.children![0]!;
    await view.toggle(type, true);
    const role = type.children![0]!;
    expect(role.element.kind).toBe('role');
    expect(role.item.label).toBe('阿宁');
    await view.toggle(role, true);
    const future = role.children!.find((node) => node.element.key === 'future')!;
    await view.toggle(future, true);
    expect(future.children![0]!.element.key).toBe('nested');
    expect(view.roots.some((node) => node.element.kind === 'specialRoot')).toBe(true);
    await codeConfiguration.getConfiguration('andrea').update('roleJson5.openWithRoleManager', false, 2);
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue({ revealRange: vi.fn() } as never);
    await commands.executeCommand(role.item.command!.command, ...role.item.command!.arguments!);
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({
        fileName: join(directory, 'novel-helper/character-gallery.json5'),
      }),
      { preview: true },
    );
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(
      source,
    );
  });
  it('forces fresh role data on the original refresh command despite a warm shared cache', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const target = join(directory, 'novel-helper/character-gallery.json5');
    await writeFile(target, '[{name:"旧灵感",type:"角色"}]');
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    const { readAnhRoleLibrary } = await import('../src/anh/roleLibrary');
    const before = await readAnhRoleLibrary(store.state.rootEntry);
    expect(before.roles.map(role => role.name)).toContain('旧灵感');
    await writeFile(target, '[{name:"新灵感",type:"角色"}]');
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    const after = await readAnhRoleLibrary(store.state.rootEntry);
    expect(after).not.toBe(before);
    expect(after.roles.map(role => role.name)).toContain('新灵感');
    expect(after.roles.map(role => role.name)).not.toContain('旧灵感');
  });
  it('retires pending role reads immediately when switching workspaces', async () => {
    await mkdir(join(directory, 'novel-helper'));
    await writeFile(
      join(directory, 'novel-helper/character-gallery.json5'),
      '[{name:"旧工程角色",type:"角色"}]',
    );
    let resume!: () => void,
      reading = false;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    control.beforeRead = () => {
      reading = true;
      return gate;
    };
    const pending = commands.executeCommand('AndreaNovelHelper.refreshRoles');
    await vi.waitFor(() => expect(reading).toBe(true));
    const view = codeTreeViews.value.find((view) => view.id === 'roleHierarchyView')!;
    store.setRootEntry({ kind: 'directory', name: 'Other', path: join(directory, 'other') });
    await nextTick();
    control.beforeRead = undefined;
    resume();
    await pending;
    await vi.waitFor(() => expect(view.loading).toBe(false));
    expect(view.roots).toEqual([]);
    expect(view.message).toBe('');
    expect(view.error).toBe('');
  });

  const documentRoleFixture = async (source: string, text: string) => {
    await mkdir(join(directory, 'novel-helper'));
    await writeFile(join(directory, 'novel-helper/character-gallery.json5'), source);
    await writeFile(join(directory, 'chapter.md'), text);
    let current: vscode.TextEditor | undefined;
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockImplementation(() => current);
    const select = (document?: vscode.TextDocument) => {
      current = document
        ? ({ document, options: { insertSpaces: true, tabSize: 4 } } as vscode.TextEditor)
        : undefined;
      activateCodeEditor();
    };
    const document = await workspaceApi.openTextDocument(uri('chapter.md'));
    select(document);
    const view = codeTreeViews.value.find(
      (view) => view.id === 'docRolesView',
    ) as unknown as CodeTreeView<DocumentRoleNode>;
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('docRoles.groupBy', 'none', 2);
    await commands.executeCommand('AndreaNovelHelper.refreshRoles');
    await view.refresh();
    return { document, view, select };
  };
  const documentRoleNames = (view: CodeTreeView<DocumentRoleNode>) =>
    view.roots
      .flatMap((group) => group.children ?? [])
      .filter((node) => node.element.kind === 'role')
      .map((node) => node.item.label);
  it('runs both original document role views with independent state and the same nested source data', async () => {
    const source = '[{name:"阿宁",type:"主角",future:{nested:[{idea:"保留原格式"}]}}]';
    const { document, view } = await documentRoleFixture(source, '阿宁');
    const explorer = codeTreeViews.value.find(candidate => candidate.id === 'docRolesExplorerView') as unknown as CodeTreeView<DocumentRoleNode>;
    expect(explorer).toBeDefined();
    explorer.setVisible(true);
    await vi.waitFor(() => expect(explorer.message).toBe(''));
    await explorer.refresh(); await view.refresh();
    expect(view.roots[0]!.item.id).toContain('|docAff:');
    expect(explorer.roots[0]!.item.id).toContain('|explDocAff:');
    await explorer.toggle(explorer.roots[0]!, true);
    expect(view.roots[0]!.expanded).toBe(false);
    expect(workspaceValues['docRolesExplorerView.expandedByDoc']).toEqual({ [document.uri.toString()]: ['explDocAff:全部角色'] });
    expect(workspaceValues['docRolesView.expandedByDoc']).toBeUndefined();
    const role = explorer.roots[0]!.children![0]!;
    await explorer.toggle(role, true);
    const future = role.children!.find(node => node.element.key === 'future')!;
    await explorer.toggle(future, true);
    const nested = future.children![0]!; await explorer.toggle(nested, true);
    const first = nested.children![0]!; await explorer.toggle(first, true);
    const idea = first.children![0]!; await explorer.toggle(idea, true);
    expect(idea.children![0]!.item.label).toBe('保留原格式');
    expect(role.item.command?.command).toBe('AndreaNovelHelper.openDocRoleDefinition');
    getMonacoDocument(store.state.openFiles.find(file => file.path === document.fileName)!, 'markdown').setValue('没有角色');
    await vi.waitFor(() => expect(explorer.roots).toEqual([]));
    await vi.waitFor(() => expect(view.roots).toEqual([]));
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toBe(source);
  });
  it('keeps current-document roles and counts on a custom view source, including independent splits and a focused comment source', async () => {
    const { document, view, select } = await documentRoleFixture('[{name:"阿甲"},{name:"阿乙"}]', '阿甲阿甲');
    const explorer = codeTreeViews.value.find(candidate => candidate.id === 'docRolesExplorerView') as unknown as CodeTreeView<DocumentRoleNode>;
    view.setVisible(true);
    await vi.waitFor(() => expect(view.message).toBe(''));
    await view.toggle(view.roots[0]!, true);
    await writeFile(join(directory, 'other.md'), '阿乙阿乙阿乙');
    const second = await workspaceApi.openTextDocument(uri('other.md'));
    const firstGroup = store.state.editorGroups.activeGroupId;
    store.openFileInGroup(store.state.openFiles.find(file => file.path === document.fileName)!.uid, firstGroup);
    const otherGroup = store.splitEditorGroup(firstGroup, 'right')!;
    store.openFileInGroup(store.state.openFiles.find(file => file.path === second.fileName)!.uid, otherGroup);
    store.getGroupFiles(otherGroup).find(file => file.path === second.fileName)!.editorMode = 'milkdown';
    await nextTick();
    await vi.waitFor(() => expect(getEffectiveSourceDocument()).toBe(second));
    const item = statusBarItems.value.find(item => item.id === 'andrea.timeStats')!;
    await vi.waitFor(() => expect(item.text).toContain('总计 6字'));
    await vi.waitFor(async () => { await view.refresh(); expect(documentRoleNames(view)).toEqual(['阿乙']); });
    await explorer.refresh(); await explorer.toggle(explorer.roots[0]!, true);
    expect(documentRoleNames(explorer)).toEqual(['阿乙']);
    // The stale Monaco editor is still document A; the custom view must win.
    expect(codeWindow.activeTextEditor?.document).toBe(document);
    const firstComment = commentDocumentRedirect.bind(document.uri.toString());
    const newerComment = commentDocumentRedirect.bind(second.uri.toString()); firstComment.dispose();
    expect(getEffectiveSourceDocument()).toBe(second); newerComment.dispose();
    const comment = commentDocumentRedirect.bind(document.uri.toString());
    await vi.waitFor(() => expect(item.text).toContain('总计 4字'));
    await vi.waitFor(async () => { await view.refresh(); expect(documentRoleNames(view)).toEqual(['阿甲']); });
    await vi.waitFor(async () => { await explorer.refresh(); expect(documentRoleNames(explorer)).toEqual(['阿甲']); });
    comment.dispose();
    await vi.waitFor(() => expect(item.text).toContain('总计 6字'));
    store.focusEditorGroup(firstGroup); select(document); await nextTick();
    await vi.waitFor(() => expect(getEffectiveSourceDocument()).toBe(document));
    expect(previewDocumentRedirect.isActive).toBe(false);
    await vi.waitFor(() => expect(item.text).toContain('总计 4字'));
  });
  it('cannot publish a delayed custom-view source after changing tabs or retiring the workspace', async () => {
    const { document } = await documentRoleFixture('[]', '一二');
    await writeFile(join(directory, 'slow.md'), '迟到正文');
    const group = store.state.editorGroups.activeGroupId;
    const pendingFile = { uid: 949494, path: join(directory, 'slow.md'), name: 'slow.md', content: '', savedContent: '', workspaceRoot: store.state.rootEntry! };
    store.state.openFiles.push(pendingFile); store.openFileInGroup(pendingFile.uid, group);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    control.beforeRead = entry => entry.name === 'slow.md' ? gate : Promise.resolve();
    store.getGroupFiles(group).find(file => file.uid === pendingFile.uid)!.editorMode = 'milkdown'; await nextTick();
    store.openFileInGroup(store.state.openFiles.find(file => file.path === document.fileName)!.uid, group); await nextTick();
    control.beforeRead = undefined; release();
    await vi.waitFor(() => expect(previewDocumentRedirect.isActive).toBe(false));
    expect(getEffectiveSourceDocument()).toBe(document);
    const owner = commentDocumentRedirect.bind(document.uri.toString());
    store.setRootEntry({ kind: 'directory', name: 'Other', path: join(directory, 'other') }); await nextTick();
    expect(commentDocumentRedirect.isActive).toBe(false); expect(previewDocumentRedirect.isActive).toBe(false); owner.dispose();
  });
  it('shares rich view edits with an unmounted Code document before save, roles, counts and undo', async () => {
    const { document, view } = await documentRoleFixture('[{name:"安娜"},{name:"贝拉"}]', '安娜');
    view.setVisible(true); await vi.waitFor(() => expect(view.message).toBe('')); await view.toggle(view.roots[0]!, true);
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    store.openFileInGroup(file.uid);
    store.getGroupFiles(store.state.editorGroups.activeGroupId)[0]!.editorMode = 'milkdown'; await nextTick();
    const before = document.version;
    store.updateFileContent(file.uid, '贝拉写下新灵感。');
    expect(document.getText()).toBe('贝拉写下新灵感。'); expect(document.version).toBeGreaterThan(before); expect(document.isDirty).toBe(true);
    const item = statusBarItems.value.find(item => item.id === 'andrea.timeStats')!;
    await vi.waitFor(() => expect(item.text).toContain('总计 7字'));
    await vi.waitFor(() => expect(documentRoleNames(view)).toEqual(['贝拉']));
    expect(await document.save()).toBe(true); expect(await readFile(join(directory, 'chapter.md'), 'utf8')).toBe('贝拉写下新灵感。');
    const model = getMonacoDocument(file, document.languageId); await model.undo();
    expect(document.getText()).toBe('安娜'); expect(file.content).toBe('安娜'); expect(document.isDirty).toBe(true);
  });
  it('runs shared milestone settings through nested prompts and preserves JSONC while refusing concurrent edits', async () => {
    await mkdir(join(directory, '.vscode'));
    await writeFile(join(directory, '.vscode/settings.json'), '{ // Code 设置\n "future": true }');
    await codeConfiguration.load(store.state.rootEntry, true);
    const action = async (text: string) => {
      await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('配置字数里程碑提醒功能'));
      quickInput.value!.choose(
        quickInput.value!.items.findIndex((item) => item.label.includes(text)),
      );
    };
    const editing = commands.executeCommand('andrea.configureMilestones');
    await action('编辑里程碑目标');
    await submit('5000，1000,1000');
    await action('配置提醒类型');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toContain('选择里程碑提醒'));
    quickInput.value!.choose(1);
    await action('启用字数里程碑');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('配置字数里程碑提醒功能'));
    quickInput.value!.cancel();
    await editing;
    const cfg = codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats');
    expect(cfg.get('milestone.targets')).toEqual([1000, 5000]);
    expect(cfg.get('milestone.notificationType')).toBe('modal');
    expect(cfg.get('milestone.enabled')).toBe(false);
    expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toContain(
      '// Code 设置',
    );
    const stale = commands.executeCommand('andrea.configureMilestones');
    await action('编辑里程碑目标');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    await cfg.update('milestone.targets', [7], 2);
    await submit('9');
    await stale;
    expect(
      codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats').get('milestone.targets'),
    ).toEqual([7]);
    expect(codeWindow.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining('其他操作修改'),
    );
    const canceled = commands.executeCommand('andrea.configureMilestones');
    await action('编辑里程碑目标');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    await canceled;
    expect(quickInput.value).toBeNull();
  });
  it('updates live Code counts and retries failed achievements without notifying twice after deletion and retyping', async () => {
    const achieved = new Set<number>();
    const record = vi.fn(
      async (
        _document: vscode.TextDocument,
        before: number,
        after: number,
        targets: number[],
        valid: () => boolean,
      ) => (valid() ? collectNewMilestones(before, after, targets, achieved) : []),
    );
    record.mockRejectedValueOnce(new Error('暂时写入失败'));
    const original = commands.executeCommand.bind(commands);
    const source = {
      readStats: async () => ({
        totalMillis: 60000,
        charsAdded: 40,
        lastSeen: Date.now(),
        buckets: [],
        sessions: [],
      }),
      recordMilestones: record,
      dispose: vi.fn(),
    };
    vi.spyOn(commands, 'executeCommand').mockImplementation((async (
      id: string,
      ...args: unknown[]
    ) =>
      id === '_anh.host.writingStats'
        ? source
        : original(id, ...args)) as typeof commands.executeCommand);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.timeStats')
      .update('milestone.targets', [3, 5], 2);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.timeStats')
      .update('imeDebounceMs', 1, 2);
    const { document } = await documentRoleFixture('[]', '一二');
    const item = statusBarItems.value.find((item) => item.id === 'andrea.timeStats')!;
    expect(item.visible).toBe(true);
    await commands.executeCommand('AndreaNovelHelper.openTimeStats');
    expect(window.dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'open-dashboard', detail: { section: 'tracking' } }),
    );
    expect(item.text).toContain('总计 2字');
    expect(codeWindow.showInformationMessage).not.toHaveBeenCalledWith(
      expect.stringContaining('🎉'),
      expect.anything(),
      expect.anything(),
    );
    const model = getMonacoDocument(
      store.state.openFiles.find((file) => file.path === document.fileName)!,
      'markdown',
    );
    const documentChange = vi.fn();
    const observed = workspaceDocumentContentChanging.event(documentChange);
    model.setValue('一二三');
    observed.dispose();
    expect(documentChange).toHaveBeenLastCalledWith(expect.objectContaining({
      file: expect.objectContaining({ uid: expect.any(Number), path: document.fileName }),
      before: '一二', after: '一二三', at: expect.any(Number), root: store.state.rootEntry,
      changes: [expect.objectContaining({ text: '一二三', rangeLength: 2 })],
    }));
    await vi.waitFor(() =>
      expect(codeWindow.showWarningMessage).toHaveBeenCalledWith(
        expect.stringContaining('下次编辑或保存时重试'),
      ),
    );
    model.setValue('一二三四');
    await vi.waitFor(() => expect(achieved.has(3)).toBe(true));
    await vi.waitFor(() => expect(item.text).toContain('总计 4字'));
    model.setValue('一二三四五');
    await vi.waitFor(() => expect(achieved.has(5)).toBe(true));
    const notifications = () =>
      vi
        .mocked(codeWindow.showInformationMessage)
        .mock.calls.filter((call) => call[0].includes('🎉'));
    await vi.waitFor(() => expect(notifications()).toHaveLength(2));
    model.setValue('一');
    await vi.waitFor(() => expect(item.text).toContain('总计 1字'));
    model.setValue('一二三四五');
    await vi.waitFor(() => expect(item.text).toContain('总计 5字'));
    expect(notifications()).toHaveLength(2);
    store.closeFile(document.fileName);
    await vi.waitFor(() => expect(item.visible).toBe(false));
  });
  it('reloads pending writing statistics when ignore settings change instead of publishing the stale result', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const empty = { totalMillis: 0, charsAdded: 0, lastSeen: 0, buckets: [], sessions: [] };
    const read = vi.fn(async () => {
      const ignored = codeConfiguration
        .getConfiguration('AndreaNovelHelper.timeStats')
        .get('respectWcignore');
      await gate;
      return { ...empty, ignored };
    });
    const original = commands.executeCommand.bind(commands);
    vi.spyOn(commands, 'executeCommand').mockImplementation((async (
      id: string,
      ...args: unknown[]
    ) =>
      id === '_anh.host.writingStats'
        ? { readStats: read, recordMilestones: async () => [], dispose: vi.fn() }
        : original(id, ...args)) as typeof commands.executeCommand);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.timeStats')
      .update('respectWcignore', true, 2);
    await documentRoleFixture('[]', '一二');
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.timeStats')
      .update('respectWcignore', false, 2);
    const pendingReads = read.mock.calls.length;
    release();
    await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(pendingReads));
    const item = statusBarItems.value.find((item) => item.id === 'andrea.timeStats')!;
    await vi.waitFor(() => expect(item.visible).toBe(true));
    expect(item.text).toContain('总计 2字');
  });
  it('ends idle and blur sessions, restarts on input, refreshes only committed history and finalizes a closed tab', async () => {
    const changes = new EventEmitter<void>();
    const sessions: WritingSessionInterval[] = [];
    let millis = 60000;
    const source = {
      onDidChangeStats: changes.event,
      setActivityContext: vi.fn(),
      readStats: vi.fn(async () => ({
        totalMillis: millis,
        charsAdded: 40,
        lastSeen: Date.now(),
        buckets: [],
        sessions: [...sessions],
      })),
      flushActivity: vi.fn(async (_doc: vscode.TextDocument, session?: WritingSessionInterval) => {
        if (session) {
          sessions.push(session);
          millis += session.end - session.start;
        }
        changes.fire();
      }),
      recordMilestones: async () => [],
      dispose: vi.fn(),
    };
    const original = commands.executeCommand.bind(commands);
    vi.spyOn(commands, 'executeCommand').mockImplementation((async (
      id: string,
      ...args: unknown[]
    ) =>
      id === '_anh.host.writingStats'
        ? source
        : original(id, ...args)) as typeof commands.executeCommand);
    const { document } = await documentRoleFixture('[]', '一二');
    await vi.waitFor(() => expect(source.readStats).toHaveBeenCalled());
    const item = statusBarItems.value.find((item) => item.id === 'andrea.timeStats')!;
    const model = getMonacoDocument(
      store.state.openFiles.find((file) => file.path === document.fileName)!,
      'markdown',
    );
    vi.useFakeTimers();
    try {
      updateCodeWindowState(false);
      await vi.advanceTimersByTimeAsync(0);
      sessions.length = 0;
      millis = 60000;
      updateCodeWindowState(true);
      expect(item.text).toContain('💤'); // default exitIdleOn requires actual input
      const start = Date.now();
      model.setValue('一二三');
      expect(item.text).toContain('🖋️');
      await vi.advanceTimersByTimeAsync(2000);
      // The controller was activated before fake timers; request its normal
      // post-commit refresh rather than pretending its real ticker was replaced.
      changes.fire();
      await vi.advanceTimersByTimeAsync(0);
      expect((item.tooltip as vscode.MarkdownString).value).toContain('已持续 2 秒');
      const idle = codeConfiguration
        .getConfiguration('AndreaNovelHelper.timeStats')
        .get<number>('idleThresholdMs')!;
      await vi.advanceTimersByTimeAsync(idle - 2000);
      expect(sessions).toEqual([{ start, end: start + idle }]);
      expect(item.text).toContain('💤');
      expect((item.tooltip as vscode.MarkdownString).value).toContain('**会话数**：1');
      model.setValue('一二三四');
      await vi.advanceTimersByTimeAsync(1000);
      updateCodeWindowState(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(sessions[1]).toEqual({ start: start + idle, end: start + idle + 1000 });
      model.setValue('后台变化');
      await vi.advanceTimersByTimeAsync(5000);
      expect(sessions).toHaveLength(2);
      await codeConfiguration
        .getConfiguration('AndreaNovelHelper.timeStats')
        .update('exitIdleOn', 'window-focus', 2);
      updateCodeWindowState(true);
      expect(item.text).toContain('🖋️');
      model.setValue('后台变化五');
      await vi.advanceTimersByTimeAsync(1000);
      store.closeFile(document.fileName);
      await nextTick();
      await vi.advanceTimersByTimeAsync(0);
      expect(sessions).toHaveLength(3);
      expect(sessions[2]!.end - sessions[2]!.start).toBe(1000);
      expect(item.visible).toBe(false);
    } finally {
      vi.useRealTimers();
      changes.dispose();
    }
  });
  it('awaits the captured final session before disposing the writing host on extension deactivation', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let block = false;
    const source = {
      setActivityContext: vi.fn(),
      readStats: async () => ({
        totalMillis: 0,
        charsAdded: 1,
        lastSeen: 0,
        buckets: [],
        sessions: [],
      }),
      flushActivity: vi.fn(async (_doc: vscode.TextDocument, session?: WritingSessionInterval) => {
        if (block && session) await gate;
      }),
      recordMilestones: async () => [],
      dispose: vi.fn(),
    };
    const original = commands.executeCommand.bind(commands);
    vi.spyOn(commands, 'executeCommand').mockImplementation((async (
      id: string,
      ...args: unknown[]
    ) =>
      id === '_anh.host.writingStats'
        ? source
        : original(id, ...args)) as typeof commands.executeCommand);
    const { document } = await documentRoleFixture('[]', '一二');
    vi.useFakeTimers();
    try {
      updateCodeWindowState(false);
      await vi.advanceTimersByTimeAsync(0);
      updateCodeWindowState(true);
      const start = Date.now();
      getMonacoDocument(
        store.state.openFiles.find((file) => file.path === document.fileName)!,
        'markdown',
      ).setValue('一二三');
      await vi.advanceTimersByTimeAsync(1000);
      block = true;
      let finished = false;
      const stopping = deactivateAnh().then(() => {
        finished = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(source.flushActivity).toHaveBeenCalledWith(document, { start, end: start + 1000 });
      expect(source.dispose).not.toHaveBeenCalled();
      expect(finished).toBe(false);
      release();
      await stopping;
      expect(source.dispose).toHaveBeenCalledOnce();
      expect(finished).toBe(true);
      expect(statusBarItems.value.some((item) => item.id === 'andrea.timeStats')).toBe(false);
    } finally {
      release();
      vi.useRealTimers();
    }
  });
  it('skips background document changes and cannot publish pending milestone results after extension unload', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const record = vi.fn(
      async (
        _document: vscode.TextDocument,
        _before: number,
        _after: number,
        _targets: number[],
        valid: () => boolean,
      ) => {
        await gate;
        return valid() ? [3] : [];
      },
    );
    const source = {
      flushActivity: vi.fn(async (_document: vscode.TextDocument) => { void _document; }),
      readStats: async () => ({
        totalMillis: 0,
        charsAdded: 0,
        lastSeen: 0,
        buckets: [],
        sessions: [],
      }),
      recordMilestones: record,
      dispose: vi.fn(),
    };
    const original = commands.executeCommand.bind(commands);
    vi.spyOn(commands, 'executeCommand').mockImplementation((async (
      id: string,
      ...args: unknown[]
    ) =>
      id === '_anh.host.writingStats'
        ? source
        : original(id, ...args)) as typeof commands.executeCommand);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.timeStats')
      .update('milestone.targets', [3], 2);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper.timeStats')
      .update('imeDebounceMs', 1, 2);
    const { document, select } = await documentRoleFixture('[]', '一二');
    await writeFile(join(directory, 'background.md'), '一');
    const background = await workspaceApi.openTextDocument(uri('background.md'));
    getMonacoDocument(
      store.state.openFiles.find((file) => file.name === 'background.md')!,
      'markdown',
    ).setValue('一二三');
    expect(record).not.toHaveBeenCalled();
    const model = getMonacoDocument(
      store.state.openFiles.find((file) => file.path === document.fileName)!,
      'markdown',
    );
    model.setValue('一二三');
    await vi.waitFor(() => expect(record).toHaveBeenCalledOnce());
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    release();
    await gate;
    select();
    await nextTick();
    expect(codeWindow.showInformationMessage).not.toHaveBeenCalledWith(
      expect.stringContaining('🎉'),
      expect.anything(),
      expect.anything(),
    );
    expect(statusBarItems.value.some((item) => item.id === 'andrea.timeStats')).toBe(false);
    await vi.waitFor(() => expect(source.dispose).toHaveBeenCalled());
    expect(source.flushActivity.mock.calls.some(([document]) => document === background)).toBe(
      false,
    );
  });
  it('runs the original current-document model for aliases, fixes, lookup keys and regex and reacts to typing and settings', async () => {
    const { document, view } = await documentRoleFixture(
      '[{name:"阿宁",type:"主角",aliases:["小宁"],fixes:["阿甯"],future:{nested:[{idea:"保留"}]}},{name:"灵力",type:"词汇",lookupKeys:["法力"]},{name:"灯火",type:"角色",mykeys:["烛光"]},{name:"数字",type:"正则表达式",regex:"[0-9]+"},{name:"未出场",type:"角色"}]',
      '小宁 阿甯 法力 烛光 123',
    );
    view.setVisible(true);
    await vi.waitFor(() => expect(view.message).toBe(''));
    await view.toggle(view.roots[0]!, true);
    expect(documentRoleNames(view)).toEqual(['阿宁', '灵力', '数字']);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('extendedLookupKeyPrefixes', ['mykeys'], 2);
    await vi.waitFor(() => expect(documentRoleNames(view)).toContain('灯火'));
    getMonacoDocument(
      store.state.openFiles.find((file) => file.path.endsWith('chapter.md'))!,
      'markdown',
    ).setValue('未出场');
    await vi.waitFor(() => expect(documentRoleNames(view)).toEqual(['未出场']));
    expect(view.description).toBe('chapter.md');
    expect(document.getText()).toBe('未出场');
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('workspaceDisabled', true, 2);
    await vi.waitFor(() => expect(view.roots).toEqual([]));
  });
  it('keeps per-document expansion independent, inherits only as configured and clears closed documents', async () => {
    const { document, view, select } = await documentRoleFixture(
      '[{name:"阿宁",type:"主角"}]',
      '阿宁',
    );
    view.setVisible(true);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('docRoles.inheritExpandedFromPrevious', false, 2);
    await vi.waitFor(() => expect(view.roots[0]).toBeDefined());
    await view.toggle(view.roots[0]!, true);
    const firstKey = view.roots[0]!.key;
    expect(view.roots[0]!.expanded).toBe(true);
    await writeFile(join(directory, 'second.md'), '阿宁');
    const second = await workspaceApi.openTextDocument(uri('second.md'));
    select(second);
    await vi.waitFor(() => expect(view.description).toBe('second.md'));
    await vi.waitFor(() => { expect(view.roots[0]).toBeDefined(); expect(view.roots[0]?.key).not.toBe(firstKey); });
    expect(view.roots[0]!.expanded).toBe(false);
    expect(Object.keys(workspaceValues['docRolesView.expandedByDoc'] as object)).toContain(
      document.uri.toString(),
    );
    select(document);
    await vi.waitFor(() => expect(view.roots[0]?.key).toBe(firstKey));
    expect(view.roots[0]!.expanded).toBe(true);
    await codeConfiguration
      .getConfiguration('AndreaNovelHelper')
      .update('docRoles.inheritExpandedFromPrevious', true, 2);
    await writeFile(join(directory, 'third.md'), '阿宁');
    select(await workspaceApi.openTextDocument(uri('third.md')));
    await vi.waitFor(() => expect(view.description).toBe('third.md'));
    await vi.waitFor(() => {
      expect(view.roots[0]?.expanded).toBe(true);
      expect(view.roots[0]!.key).not.toBe(firstKey);
    });
    store.closeFile(join(directory, 'third.md'));
    await vi.waitFor(() => expect(view.roots).toEqual([]));
    select();
    expect(view.description).toBe('');
  });
  it('reloads invalidated role sources after hidden document switches and opens the original definition', async () => {
    const { view, select } = await documentRoleFixture(
      '[{name:"阿宁",type:"主角",description:"旧"}]',
      '阿宁',
    );
    await view.toggle(view.roots[0]!, true);
    await writeFile(
      join(directory, 'novel-helper/character-gallery.json5'),
      '[{name:"阿宁",type:"主角",description:"新"}]',
    );
    window.dispatchEvent(new CustomEvent('role-highlights-changed'));
    await vi.waitFor(() => expect(view.roots).toEqual([]));
    await writeFile(join(directory, 'second.md'), '阿宁');
    select(await workspaceApi.openTextDocument(uri('second.md')));
    view.setVisible(true);
    await vi.waitFor(() => expect(view.message).toBe(''));
    await vi.waitFor(() => expect(view.roots.length).toBe(1));
    await view.toggle(view.roots[0]!, true);
    const role = view.roots[0]!.children![0]!;
    expect(role.item.tooltip).toMatchObject({ value: expect.stringContaining('**描述**: 新') });
    await codeConfiguration.getConfiguration('andrea').update('roleJson5.openWithRoleManager', false, 2);
    vi.mocked(codeWindow.showTextDocument).mockResolvedValue({ revealRange: vi.fn() } as never);
    await commands.executeCommand(role.item.command!.command, ...role.item.command!.arguments!);
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({
        fileName: join(directory, 'novel-helper/character-gallery.json5'),
      }),
      { preview: true },
    );
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    expect(view.disposed).toBe(true);
    expect(view.roots).toEqual([]);
  });
  it('cannot revive document roles after a pending reload crosses a workspace switch', async () => {
    const { view } = await documentRoleFixture('[{name:"阿宁",type:"主角"}]', '阿宁');
    const explorer = codeTreeViews.value.find(candidate => candidate.id === 'docRolesExplorerView') as unknown as CodeTreeView<DocumentRoleNode>;
    explorer.setVisible(true);
    view.setVisible(true);
    await vi.waitFor(() => expect(view.message).toBe(''));
    let release!: () => void,
      reading = false;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    control.beforeRead = () => {
      reading = true;
      return gate;
    };
    window.dispatchEvent(new CustomEvent('role-highlights-changed'));
    await vi.waitFor(() => expect(reading).toBe(true));
    store.setRootEntry(null);
    await nextTick();
    control.beforeRead = undefined;
    release();
    await vi.waitFor(() => expect(view.loading).toBe(false));
    expect(view.roots).toEqual([]);
    expect(view.message).toBe('');
    expect(view.description).toBe('');
    expect(view.error).toBe('');
    await vi.waitFor(() => expect(explorer.loading).toBe(false));
    expect(explorer.roots).toEqual([]);
    expect(explorer.message).toBe('');
    expect(explorer.description).toBe('');
  });

  const manageIgnore = async () => {
    const result = commands.executeCommand('andrea.manageWcignore');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
    return { result, request: quickInput.value! };
  };
  const fontAction = async (text: string) => {
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toContain('管理：编辑器字体'));
    const request = quickInput.value!,
      index = request.items.findIndex((item) => item.label.includes(text));
    expect(index).toBeGreaterThanOrEqual(0);
    request.choose(index);
  };
  it('runs the shared font workflow and saves a Code setting without disturbing JSONC', async () => {
    await mkdir(join(directory, '.vscode'));
    await writeFile(
      join(directory, '.vscode/settings.json'),
      '// Code setting\n{ "editor.fontFamily": "monospace", "future": {"keep": true} }',
    );
    await codeConfiguration.load(store.state.rootEntry, true);
    const result = commands.executeCommand('andrea.manageEditorFontFamily');
    await fontAction('添加：手动输入');
    await submit("'中文 字体', Font\\'s, monospace");
    await fontAction('保存更改');
    await fontAction('关闭');
    await result;
    const content = await readFile(join(directory, '.vscode/settings.json'), 'utf8');
    expect(content).toContain('// Code setting');
    expect(content).toContain('"future": {"keep": true}');
    expect(codeConfiguration.getConfiguration('editor').get('fontFamily')).toBe(
      "monospace, '中文 字体', 'Font\\'s'",
    );
  });
  it('reorders and removes fonts through the original settings command', async () => {
    await codeConfiguration
      .getConfiguration('editor')
      .update('fontFamily', 'First, Second, monospace', 2);
    const result = commands.executeCommand('andrea.manageEditorFontFamily');
    await fontAction('调整顺序');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('选择要移动的项'));
    quickInput.value!.choose(1);
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toContain('移动：'));
    quickInput.value!.choose(2);
    await fontAction('删除');
    await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('选择要移除的项'));
    quickInput.value!.choose(1);
    await quickInput.value!.accept();
    await fontAction('保存更改');
    await fontAction('关闭');
    await result;
    expect(codeConfiguration.getConfiguration('editor').get('fontFamily')).toBe(
      'Second, monospace',
    );
  });
  it('rejects stale font settings and cancels font inputs on unload', async () => {
    await codeConfiguration.getConfiguration('editor').update('fontFamily', 'Original', 2);
    const result = commands.executeCommand('andrea.manageEditorFontFamily');
    await fontAction('添加：手动输入');
    await submit('Draft');
    await codeConfiguration.getConfiguration('editor').update('fontFamily', 'Changed elsewhere', 2);
    await fontAction('保存更改');
    await result;
    expect(codeConfiguration.getConfiguration('editor').get('fontFamily')).toBe(
      'Changed elsewhere',
    );
    expect(codeWindow.showErrorMessage).toHaveBeenLastCalledWith(
      expect.stringContaining('其他操作修改'),
    );
    const second = commands.executeCommand('andrea.manageEditorFontFamily');
    await fontAction('添加：手动输入');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    await second;
    expect(quickInput.value).toBeNull();
  });
  it('resets only the workspace font override and leaves canceled drafts unsaved', async () => {
    await codeConfiguration.getConfiguration('editor').update('fontFamily', 'Workspace Font', 2);
    vi.mocked(codeWindow.showWarningMessage).mockResolvedValue('确定');
    const result = commands.executeCommand('andrea.manageEditorFontFamily');
    await fontAction('还原默认');
    await fontAction('添加：手动输入');
    await submit('Unsaved draft');
    await fontAction('关闭');
    await result;
    expect(
      codeConfiguration.getConfiguration('editor').inspect('fontFamily')?.workspaceValue,
    ).toBeUndefined();
    expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).not.toContain(
      'Unsaved draft',
    );
  });
  it('shares wcignore page navigation and preserves Code comments and unknown paths on save', async () => {
    const before = '# Code 注释\r\n"资料 # 一/" # 原始路径\r\n./.vscode/ # 配置\r\n';
    await writeFile(join(directory, '.wcignore'), before);
    const { result, request } = await manageIgnore();
    request.triggerButton(request.buttons.find((button) => button.tooltip?.includes('展开更多'))!);
    const logs = request.items.findIndex((item) => item.label === '*.log');
    expect(logs).toBeGreaterThanOrEqual(0);
    request.choose(logs);
    request.triggerButton(request.buttons.find((button) => button.tooltip === '返回')!);
    expect(request.items.some((item) => item.label === '资料 # 一/')).toBe(true);
    await request.accept();
    await result;
    const content = await readFile(join(directory, '.wcignore'), 'utf8');
    expect(content).toBe(before + '*.log  # 日志文件\r\n');
  });
  it('resumes the parent wcignore picker after adding and canceling nested inputs', async () => {
    const { result, request } = await manageIgnore();
    request.triggerButton(request.buttons.find((button) => button.tooltip === '添加自定义规则')!);
    await submit('资料 # 一/');
    await vi.waitFor(() => expect(quickInput.value).toBe(request));
    expect(request.items.some((item) => item.label === '资料 # 一/')).toBe(true);
    request.triggerButton(request.buttons.find((button) => button.tooltip === '添加自定义规则')!);
    quickInput.value!.cancel();
    await vi.waitFor(() => expect(quickInput.value).toBe(request));
    await request.accept();
    await result;
    const content = await readFile(join(directory, '.wcignore'), 'utf8');
    expect(content).toContain('资料 \\# 一/');
  });
  it('rejects a concurrent wcignore disk edit and a dirty editor buffer', async () => {
    await writeFile(join(directory, '.wcignore'), '# old\n');
    const first = await manageIgnore();
    first.request.choose(0);
    await writeFile(join(directory, '.wcignore'), '# Code changed\n');
    await first.request.accept();
    await first.result;
    expect(await readFile(join(directory, '.wcignore'), 'utf8')).toBe('# Code changed\n');
    expect(codeWindow.showErrorMessage).toHaveBeenLastCalledWith(
      expect.stringContaining('其他程序修改'),
    );
    await workspaceApi.openTextDocument(uri('.wcignore'));
    const file = store.state.openFiles.find((file) => file.name === '.wcignore')!;
    file.content = '# Unsaved editor\n';
    const second = await manageIgnore();
    second.request.choose(0);
    await second.request.accept();
    await second.result;
    expect(codeWindow.showErrorMessage).toHaveBeenLastCalledWith(expect.stringContaining('未保存'));
    expect(file.content).toBe('# Unsaved editor\n');
    expect(await readFile(join(directory, '.wcignore'), 'utf8')).toBe('# Code changed\n');
    file.content = file.savedContent!;
    getMonacoDocument(file, 'plaintext').setValue('# Model-only unsaved edit');
    const host = createWcignoreSettingsHost()!;
    await expect(host.write('*.log\n', '# Code changed\n')).rejects.toThrow('未保存');
  });
  it('updates a clean open wcignore document along with disk and creates shared defaults when opened', async () => {
    await commands.executeCommand('andrea.openWcignore');
    const content = await readFile(join(directory, '.wcignore'), 'utf8');
    expect(content).toContain('novel-helper/');
    await workspaceApi.openTextDocument(uri('.wcignore'));
    const file = store.state.openFiles.find((file) => file.name === '.wcignore')!;
    const { result, request } = await manageIgnore();
    request.choose(request.items.findIndex((item) => item.label === '.vscode/'));
    await request.accept();
    await result;
    expect(file.content).toBe(await readFile(join(directory, '.wcignore'), 'utf8'));
    expect(file.savedContent).toBe(file.content);
  });
  it('cancels wcignore and nested input on extension unload without writing or reviving UI', async () => {
    const { result, request } = await manageIgnore();
    request.triggerButton(request.buttons.find((button) => button.tooltip === '添加自定义规则')!);
    expect(quickInput.value!.kind).toBe('input');
    for (const subscription of subscriptions.reverse()) subscription.dispose();
    subscriptions = [];
    await result;
    expect(quickInput.value).toBeNull();
    await expect(readFile(join(directory, '.wcignore'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('refuses a wcignore write queued for a workspace that has switched', async () => {
    const host = createWcignoreSettingsHost()!;
    let release!: () => void;
    const locked = withWorkspaceMutation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await vi.waitFor(() => expect(release).toBeDefined());
    const write = host.write('*.log\n', null);
    store.state.workspaceId = 'another-workspace';
    release();
    await locked;
    await expect(write).rejects.toThrow('工作区已切换');
    await expect(readFile(join(directory, '.wcignore'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('creates notes, free outlines and nested folders with shared Code templates and opens documents', async () => {
    const note = commands.executeCommand<vscode.Uri>('andrea.notes.createCustomNote');
    await submit('雨夜灵感');
    const noteUri = await note;
    expect(await readFile(join(directory, 'novel-helper/notes/雨夜灵感.md'), 'utf8')).toBe(
      '# 雨夜灵感\n\n',
    );
    expect(codeWindow.showTextDocument).toHaveBeenCalled();
    const folder = commands.executeCommand<vscode.Uri>('andrea.notes.createOutlineFolder');
    await submit('第一卷');
    const folderUri = await folder;
    const outline = commands.executeCommand<vscode.Uri>('andrea.notes.createOutlineNote', {
      fullPath: folderUri.fsPath,
    });
    await submit('开场');
    await outline;
    expect(
      await readFile(join(directory, 'novel-helper/free-outline/第一卷/开场.md'), 'utf8'),
    ).toBe('# 开场\n\n');
    await commands.executeCommand('andrea.notes.open', { fullPath: noteUri.fsPath });
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: Uri.file(noteUri.fsPath).path }),
    );
  });

  it('never overwrites an existing note and rejects parents outside the Code notes root', async () => {
    await mkdir(join(directory, 'novel-helper/notes'), { recursive: true });
    await writeFile(join(directory, 'novel-helper/notes/灵感.md'), '已在 Code 编辑');
    const duplicate = commands.executeCommand('andrea.notes.createCustomNote');
    await submit('灵感');
    expect(await duplicate).toBeUndefined();
    expect(codeWindow.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('已存在'));
    expect(await readFile(join(directory, 'novel-helper/notes/灵感.md'), 'utf8')).toBe(
      '已在 Code 编辑',
    );
    await expect(
      commands.executeCommand('_anh.host.createNote', 'notes', '越界', uri('')),
    ).rejects.toThrow('目录内');
  });

  it('creates tracked outlines from Code tree items and preserves their edited content', async () => {
    await codeConfiguration.getConfiguration('AndreaNovelHelper').update('outlinePath', 'novel-helper/outline/', 2);
    await writeFile(join(directory, 'chapter.md'), '# 源文');
    const target = { fullPath: join(directory, 'chapter.md'), nodeKind: 'trackedOutlineFile' };
    await commands.executeCommand('andrea.notes.openTrackedChapterOutline', target);
    const path = join(directory, 'novel-helper/outline/chapter_outline.md');
    expect(await readFile(path, 'utf8')).toBe('# 📄文件大纲\n> 文件：chapter.md\n');
    await writeFile(path, '# Code 补充的大纲');
    await commands.executeCommand('andrea.notes.open', target);
    expect(await readFile(path, 'utf8')).toBe('# Code 补充的大纲');
    expect(codeWindow.showTextDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({ scheme: 'andrea-outline', path: '/direct/chapter_outline.md' }), { preview: false },
    );
  });

  it('asks before resource-menu outline creation and opens the original directory virtual address', async () => {
    await mkdir(join(directory, '第一卷'));
    const target = { entry: { path: join(directory, '第一卷') } };
    expect(await commands.executeCommand('andrea.notes.openTrackedOutlineForResource', target)).toBeUndefined();
    await expect(readFile(join(directory, 'novel-helper/outline/第一卷/第一卷_dir_outline.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    vi.mocked(codeWindow.showWarningMessage).mockImplementation(() => Promise.resolve('创建并打开') as never);
    const result = await commands.executeCommand<vscode.Uri>('andrea.notes.openTrackedOutlineForResource', target);
    expect(result.scheme).toBe('andrea-outline');
    expect(result.path).toBe('/direct/第一卷/第一卷_dir_outline.md');
    expect(await readFile(join(directory, 'novel-helper/outline/第一卷/第一卷_dir_outline.md'), 'utf8')).toBe('# 📁目录大纲\n> 目录：第一卷\n');
    await expect(commands.executeCommand('andrea.notes.openTrackedChapterOutline', Uri.parse('andrea-outline://outline/direct/foreign.md'))).rejects.toThrow('实际');
  });
  it('does not create orphan outlines if a resource disappears during its confirmation', async () => {
    await writeFile(join(directory, 'source.md'), 'Code 原文');
    let release!: (value: string) => void;
    vi.mocked(codeWindow.showWarningMessage).mockImplementation(() => new Promise(resolve => { release = resolve as never; }));
    const pending = expect(commands.executeCommand('andrea.notes.openTrackedOutlineForResource', uri('source.md'))).rejects.toThrow();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await rm(join(directory, 'source.md')); release('创建并打开'); await pending;
    await expect(readFile(join(directory, 'novel-helper/outline/source_outline.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('retires resource confirmations after leaving and returning to the same workspace', async () => {
    await writeFile(join(directory, 'source.md'), 'Code 原文');
    let release!: (value: string) => void;
    vi.mocked(codeWindow.showWarningMessage).mockImplementation(() => new Promise(resolve => { release = resolve as never; }));
    const pending = expect(commands.executeCommand('andrea.notes.openTrackedOutlineForResource', uri('source.md'))).rejects.toThrow('切换');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
    release('创建并打开'); await pending;
    await expect(readFile(join(directory, 'novel-helper/outline/source_outline.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('cancels a note prompt on a workspace switch or extension unload', async () => {
    const pending = commands.executeCommand('andrea.notes.createCustomNote');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    store.setRootEntry(null);
    await nextTick();
    expect(await pending).toBeUndefined();
    expect(quickInput.value).toBeNull();
    store.setRootEntry({ kind: 'directory', name: 'Book', path: directory });
    await nextTick();
    const another = commands.executeCommand('andrea.notes.createCustomNote');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    for (const subscription of subscriptions.splice(0).reverse()) subscription.dispose();
    expect(await another).toBeUndefined();
    expect(quickInput.value).toBeNull();
    await expect(readFile(join(directory, 'novel-helper/notes/笔记.md'))).rejects.toThrow();
  });

  it('rejects a queued mutation after the workspace changes', async () => {
    let release!: () => void;
    const blocker = withWorkspaceMutation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const pending = commands.executeCommand('_anh.host.createNote', 'notes', '不能误写');
    const rejected = expect(pending).rejects.toThrow('工作区已切换');
    store.setRootEntry(null);
    release();
    await blocker;
    await rejected;
    await expect(readFile(join(directory, 'novel-helper/notes/不能误写.md'))).rejects.toThrow();
  });

  it('runs Code quick settings and saves workspace and language overrides to the original JSONC file', async () => {
    await mkdir(join(directory, '.vscode'));
    await writeFile(
      join(directory, '.vscode/settings.json'),
      '{ // 保留注释\n "future": { "x": 1 },\n}',
    );
    await codeConfiguration.load(store.state.rootEntry, true);
    const menu = commands.executeCommand('andrea.quickSettings');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
    expect(
      quickInput.value!.items.find((item) => item.label.includes('切换：自动换行'))?.label,
    ).toContain('当前 on');
    expect(quickInput.value!.items.some((item) => item.label.includes('注入'))).toBe(false);
    const index = quickInput.value!.items.findIndex((item) => item.label.includes('智慧切段'));
    expect(index).toBeGreaterThanOrEqual(0);
    quickInput.value!.choose(index);
    await menu;
    expect(codeConfiguration.getConfiguration('andrea.typeset').get('enableSmartEnter')).toBe(
      false,
    );
    const indent = commands.executeCommand('andrea.changeIndentSize');
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
    quickInput.value!.choose(0);
    await indent;
    const source = await readFile(join(directory, '.vscode/settings.json'), 'utf8');
    expect(source).toContain('// 保留注释');
    expect(source).toContain('"future"');
    expect(
      codeConfiguration.getConfiguration('editor', { languageId: 'markdown' }).get('tabSize'),
    ).toBe(2);
    expect(
      codeConfiguration.getConfiguration('editor', { languageId: 'plaintext' }).get('insertSpaces'),
    ).toBe(true);
    expect(codeConfiguration.getConfiguration('editor').get('detectIndentation')).toBe(false);
    expect(codeConfiguration.getConfiguration('editor').get('mouseWheelZoom')).toBe(false);
    await commands.executeCommand('andrea.toggleMouseWheelZoom');
    expect(codeConfiguration.getConfiguration('editor').get('mouseWheelZoom')).toBe(true);
  });

  it('applies Code editor settings to Monaco, retains device defaults and releases listeners on disposal', async () => {
    await mkdir(join(directory, '.vscode'));
    await writeFile(
      join(directory, '.vscode/settings.json'),
      JSON.stringify({
        'editor.wordWrap': 'bounded',
        'editor.fontSize': 20,
        'editor.minimap.enabled': false,
        '[markdown]': { 'editor.tabSize': 3, 'editor.insertSpaces': false },
      }),
    );
    await codeConfiguration.load(store.state.rootEntry, true);
    const model = { isDisposed: () => false, updateOptions: vi.fn() };
    const editor = {
      getModel: () => model,
      updateOptions: vi.fn(),
      onDidChangeModelLanguage: () => ({ dispose: vi.fn() }),
    };
    const fallback = useSettingsStore().editor;
    fallback.fontFamily = 'DeviceFont';
    const binding = bindCodeEditorSettings(
      editor as unknown as Monaco.editor.IStandaloneCodeEditor,
      () => ({ root: store.state.rootEntry, languageId: 'markdown' }),
      () => fallback,
      () => false,
    );
    try {
      await vi.waitFor(() =>
        expect(editor.updateOptions).toHaveBeenLastCalledWith(
          expect.objectContaining({
            fontSize: 20,
            fontFamily: 'DeviceFont',
            wordWrap: 'bounded',
            minimap: { enabled: false },
          }),
        ),
      );
      expect(model.updateOptions).toHaveBeenLastCalledWith({ tabSize: 3, insertSpaces: false });
      await commands.executeCommand('andrea.toggleWordWrap');
      await vi.waitFor(() =>
        expect(editor.updateOptions).toHaveBeenLastCalledWith(
          expect.objectContaining({ wordWrap: 'off' }),
        ),
      );
      fallback.fontFamily = 'NewDeviceFont';
      fallback.fontSize = 12;
      await vi.waitFor(() =>
        expect(editor.updateOptions).toHaveBeenLastCalledWith(
          expect.objectContaining({ fontFamily: 'NewDeviceFont', fontSize: 20 }),
        ),
      );
      binding.dispose();
      editor.updateOptions.mockClear();
      await commands.executeCommand('andrea.toggleWordWrap');
      await nextTick();
      expect(editor.updateOptions).not.toHaveBeenCalled();
    } finally {
      binding.dispose();
    }
  });
});
afterEach(async () => {
  control.beforeRead = undefined;
  control.beforeBlob = undefined;
  store.state.openFiles = [];
  store.setRootEntry(null);
  await nextTick();
  await rm(directory, { recursive: true, force: true });
});
describe('extension file system documents in the editor workbench', () => {
  let memory: TypstMemoryProvider, registration: vscode.Disposable;
  beforeEach(() => { memory = new TypstMemoryProvider(); registration = workspaceApi.registerFileSystemProvider('andrea-typst', memory, { isCaseSensitive: true }); });
  afterEach(() => { registration.dispose(); memory.dispose(); });
  const source = () => memory.mapDocumentToMemory(uri('chapters/正文.md'), '= 原内容');
  it('opens one canonical document concurrently without focusing, saves and undoes through the original provider', async () => {
    const resource = source(), watch = vi.spyOn(memory, 'watch');
    const [a, b] = await Promise.all([workspaceApi.openTextDocument(resource), workspaceApi.openTextDocument(resource)]);
    expect(a).toBe(b); expect(a.uri.toString()).toBe(resource.toString()); expect(a.languageId).toBe('typst');
    expect(a.isUntitled).toBe(false); expect(a.isDirty).toBe(false); expect(store.state.currentFile).toBeNull(); expect(watch).toHaveBeenCalledOnce();
    const file = store.state.openFiles[0]!, model = getMonacoDocument(file, 'typst');
    expect(file.workspaceRoot).toBeUndefined(); expect(file.resourceUri).toBe(resource.toString());
    const edit = new WorkspaceEdit(); edit.replace(resource, new Range(0, 2, 0, 5) as vscode.Range, '手机修改');
    expect(await workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit)).toBe(true);
    expect(a.getText()).toBe('= 手机修改'); expect(a.isDirty).toBe(true); expect(await a.save()).toBe(true); expect(a.isDirty).toBe(false);
    expect(new TextDecoder().decode(await codeFilesystem.readFile(resource))).toBe('= 手机修改');
    await model.undo(); expect(a.getText()).toBe('= 原内容'); expect(a.isDirty).toBe(true);
    expect(store.serializeEditorGroups().groups.every(group => group.tabs.length === 0 && group.activePath === null)).toBe(true);
  });
  it('refreshes a clean buffer before reopening and protects a dirty buffer from external changes', async () => {
    const resource = source(), document = await workspaceApi.openTextDocument(resource), file = store.state.openFiles[0]!;
    memory.updateMemoryContent(resource.path, '= 外部变更');
    expect(await workspaceApi.openTextDocument(resource)).toBe(document); expect(document.getText()).toBe('= 外部变更'); expect(document.isDirty).toBe(false);
    getMonacoDocument(file, 'typst').setValue('= 本地未保存'); memory.updateMemoryContent(resource.path, '= 新外部变更');
    await workspaceApi.openTextDocument(resource);
    expect(document.getText()).toBe('= 本地未保存'); expect(await document.save()).toBe(false);
    expect(new TextDecoder().decode(memory.readFile(resource))).toBe('= 新外部变更');
  });
  it('disposes file watches on close, retains retired buffers read-only and rejects edits after re-registration', async () => {
    const release = vi.fn(); vi.spyOn(memory, 'watch').mockReturnValue({ dispose: release });
    const resource = source(), document = await workspaceApi.openTextDocument(resource), file = store.state.openFiles[0]!;
    registration.dispose(); expect(file.isReadonly).toBe(true); expect(release).toHaveBeenCalledOnce();
    const replacement = new TypstMemoryProvider(); replacement.mapDocumentToMemory(uri('chapters/正文.md'), '= 替代提供器');
    registration = workspaceApi.registerFileSystemProvider('andrea-typst', replacement);
    try {
      const edit = new WorkspaceEdit(); edit.insert(document.uri, new (await import('@anh/compat-core')).Position(0, 0), 'bad');
      expect(await workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit)).toBe(false); expect(await document.save()).toBe(false);
      store.closeFile(file.path); await nextTick(); expect(document.isClosed).toBe(true); expect(release).toHaveBeenCalledOnce();
      const fresh = await workspaceApi.openTextDocument(resource); expect(fresh).not.toBe(document); expect(fresh.getText()).toBe('= 替代提供器');
    } finally { registration.dispose(); replacement.dispose(); }
  });
  it('filters standard watcher events by base authority, glob and ignore flags', async () => {
    const events = new EventEmitter<vscode.FileChangeEvent[]>(), dispose = vi.fn(), provider = { ...memory, onDidChangeFile: events.event, watch: vi.fn(() => ({ dispose })) };
    const custom = workspaceApi.registerFileSystemProvider('test-events', provider as unknown as vscode.FileSystemProvider, { isCaseSensitive: true });
    const base = Uri.parse('test-events://book/notes') as vscode.Uri;
    const watcher = workspaceApi.createFileSystemWatcher(new RelativePattern(base, '**/*.typ'), true, false, false), changed = vi.fn(), created = vi.fn(), deleted = vi.fn();
    watcher.onDidChange(changed); watcher.onDidCreate(created); watcher.onDidDelete(deleted);
    const event = (path: string, type: vscode.FileChangeType = FileChangeType.Changed) => ({ uri: Uri.parse(path) as vscode.Uri, type });
    events.fire([event('test-events://book/notes/a.typ'), event('test-events://other/notes/a.typ'), event('test-events://book/notes/a.md'), event('test-events://book/notes/a.typ', FileChangeType.Created), event('test-events://book/notes/sub/b.typ', FileChangeType.Deleted)]);
    expect(changed).toHaveBeenCalledOnce(); expect(created).not.toHaveBeenCalled(); expect(deleted).toHaveBeenCalledOnce();
    custom.dispose(); expect(dispose).toHaveBeenCalledOnce(); watcher.dispose(); events.dispose(); expect(dispose).toHaveBeenCalledOnce();
  });
  it('isolates concurrent opens across workspace switches and discards stale provider reads', async () => {
    const resource = source(), originalRead = memory.readFile.bind(memory); let finish!: (bytes: Uint8Array) => void;
    vi.spyOn(memory, 'readFile').mockImplementationOnce(() => new Promise<Uint8Array>(resolve => { finish = resolve; }) as unknown as Uint8Array);
    const opening = workspaceApi.openTextDocument(resource), failure = expect(opening).rejects.toMatchObject({ code: 'Unavailable' });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    store.state.workspaceId = 'replacement';
    const fresh = await workspaceApi.openTextDocument(resource); expect(fresh.getText()).toBe('= 原内容');
    finish(originalRead(resource)); await failure; expect(store.state.openFiles).toHaveLength(1);
  });
  it('preserves UTF-8 BOM and URI authority/query identity and updates per-file readonly while dirty', async () => {
    const events = new EventEmitter<vscode.FileChangeEvent[]>(); let bytes = new Uint8Array([239, 187, 191, 65]), readonly = false;
    const provider: vscode.FileSystemProvider = {
      onDidChangeFile: events.event, watch: () => ({ dispose() {} }), stat: () => ({ type: 1, ctime: 0, mtime: 0, size: bytes.length, ...(readonly ? { permissions: FilePermission.Readonly } : {}) }),
      readFile: () => bytes, writeFile: (_uri, next) => { bytes = new Uint8Array(next); }, readDirectory: () => [], createDirectory() {}, delete() {}, rename() {},
    };
    const custom = workspaceApi.registerFileSystemProvider('test-encoding', provider), resource = Uri.parse('test-encoding://book/正文.md?revision=1') as vscode.Uri;
    try {
      const document = await workspaceApi.openTextDocument(resource), file = store.state.openFiles[0]!;
      expect(document.uri.toString()).toBe(resource.toString()); expect(document.getText()).toBe('A');
      getMonacoDocument(file, 'markdown').setValue('中文'); expect(await document.save()).toBe(true);
      expect([...bytes.slice(0, 3)]).toEqual([239, 187, 191]); expect(new TextDecoder().decode(bytes)).toBe('中文');
      getMonacoDocument(file, 'markdown').setValue('dirty'); readonly = true; events.fire([{ type: 1, uri: resource }]);
      await vi.waitFor(() => expect(file.isReadonly).toBe(true)); expect(document.getText()).toBe('dirty'); expect(await document.save()).toBe(false);
    } finally { custom.dispose(); events.dispose(); }
  });
});

describe('workspace API through the native filesystem adapter', () => {
  it('renames a dirty split document without losing its model, tabs, undo or the ability to save', async () => {
    await mkdir(join(directory, 'chapter'));
    await writeFile(join(directory, 'chapter/draft.md'), '原文');
    const document = await workspaceApi.openTextDocument(uri('chapter/draft.md')), file = store.state.openFiles[0]!;
    store.openFileInGroup(file.uid);
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    const model = getMonacoDocument(file, 'markdown'), identity = file.uid, tabs = store.serializeEditorGroups().groups.map(group => group.tabs.length);
    const edit = new WorkspaceEdit(); edit.insert(document.uri, new (await import('@anh/compat-core')).Position(0, 2), '手机灵感');
    expect(await workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit)).toBe(true);
    await codeFilesystem.rename(uri('chapter'), uri('volume'));
    expect(document.uri.toString()).toBe(uri('volume/draft.md').toString());
    expect(file.uid).toBe(identity); expect(getMonacoDocument(file, 'markdown')).toBe(model);
    expect(store.serializeEditorGroups().groups.map(group => group.tabs.length)).toEqual(tabs);
    expect(document.getText()).toBe('原文手机灵感'); expect(document.isDirty).toBe(true);
    expect(await document.save()).toBe(true);
    expect(await readFile(join(directory, 'volume/draft.md'), 'utf8')).toBe('原文手机灵感');
    await model.undo(); expect(document.getText()).toBe('原文');
  });
  it('protects dirty and readonly destination documents, then closes replaced tabs after success', async () => {
    await writeFile(join(directory, 'source.txt'), 'source'); await writeFile(join(directory, 'target.txt'), 'target');
    await workspaceApi.openTextDocument(uri('target.txt'));
    const file = store.state.openFiles[0]!, model = getMonacoDocument(file, 'plaintext');
    model.setValue('unsaved');
    await expect(codeFilesystem.copy(uri('source.txt'), uri('target.txt'), { overwrite: true })).rejects.toMatchObject({ code: 'NoPermissions' });
    await expect(codeFilesystem.delete(uri('target.txt'))).rejects.toMatchObject({ code: 'NoPermissions' });
    expect(await readFile(join(directory, 'target.txt'), 'utf8')).toBe('target'); expect(model.getValue()).toBe('unsaved');
    model.setValue('target'); file.isReadonly = true;
    await expect(codeFilesystem.rename(uri('source.txt'), uri('target.txt'), { overwrite: true })).rejects.toMatchObject({ code: 'NoPermissions' });
    file.isReadonly = false;
    await codeFilesystem.copy(uri('source.txt'), uri('target.txt'), { overwrite: true });
    expect(store.state.openFiles).toHaveLength(0); expect(await readFile(join(directory, 'target.txt'), 'utf8')).toBe('source');
  });
  it('retires queued file operations even after returning to the exact same root and workspace ID', async () => {
    await writeFile(join(directory, 'source.txt'), 'source');
    let release!: () => void;
    const blocker = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const operation = codeFilesystem.rename(uri('source.txt'), uri('moved.txt'));
    const rejected = expect(operation).rejects.toMatchObject({ code: 'Unavailable' }), root = store.state.rootEntry;
    store.setRootEntry(null); store.setRootEntry(root);
    release(); await blocker; await rejected;
    expect(await readFile(join(directory, 'source.txt'), 'utf8')).toBe('source');
    await expect(readFile(join(directory, 'moved.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('restores disk changes when a workspace switch happens during native rename', async () => {
    await writeFile(join(directory, 'source.txt'), 'source');
    const move = Fs.move.bind(Fs), spy = vi.spyOn(Fs, 'move').mockImplementationOnce(async (...args) => {
      const result = await move(...args); store.state.workspaceId = 'changed-during-rename'; return result;
    });
    try { await expect(codeFilesystem.rename(uri('source.txt'), uri('moved.txt'))).rejects.toMatchObject({ code: 'Unavailable' }); }
    finally { spy.mockRestore(); }
    expect(await readFile(join(directory, 'source.txt'), 'utf8')).toBe('source');
    await expect(readFile(join(directory, 'moved.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('reads original project images through hover and lazy completion without binary text models', async () => {
    await mkdir(join(directory, '角色'), { recursive: true });
    await mkdir(join(directory, '图片'), { recursive: true });
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255]);
    await writeFile(join(directory, '图片', '头像 一.png'), bytes);
    await writeFile(join(directory, '角色', '人物.md'), '安娜');
    const description = buildAnhRoleMarkdown({ name: '安娜', type: '角色', sourcePath: join(directory, '角色', '人物.md'), description: '![头像](../图片/头像%20一.png)' });
    const document = await workspaceApi.openTextDocument(uri('角色/人物.md'));
    const model = getMonacoDocument(store.state.openFiles.find((file) => file.path === document.fileName)!, 'markdown');
    const at = { lineNumber: 1, column: 1 } as Monaco.Position, token = new CancellationTokenSource();
    const open = store.state.openFiles.length;
    const hoverRegistration = languages.registerHoverProvider('markdown', { provideHover: () => new Hover(description, new Range(0, 0, 0, 2)) });
    const completionRegistration = languages.registerCompletionItemProvider('markdown', { provideCompletionItems: () => [{ label: '安娜', documentation: description }] });
    try {
      const hover = await control.hovers.at(-1)!.provider.provideHover(model, at, token.token);
      expect(markdownImageResource('../图片/头像%20一.png', hover!.contents[0]! as vscode.MarkdownString)).toBe('data:image/png;base64,iVBORwD/');
      const provider = control.completions.at(-1)!.provider;
      const list = await provider.provideCompletionItems(model, at, { triggerKind: 0 }, token.token);
      const item = list!.suggestions[0]!;
      const resolved = await provider.resolveCompletionItem!(item, token.token);
      expect(markdownImageResource('../图片/头像%20一.png', resolved!.documentation as vscode.MarkdownString)).toBe('data:image/png;base64,iVBORwD/');
      expect(store.state.openFiles).toHaveLength(open);
      expect(new Uint8Array(await readFile(join(directory, '图片', '头像 一.png')))).toEqual(bytes);
      const outside = buildAnhRoleMarkdown({ name: '外部', type: '角色', sourcePath: join(directory, '角色', '人物.md'), description: '![禁止](../../outside.png)' });
      expect(markdownImageResource('../../outside.png', await prepareCodeMarkdownImages(outside))).toMatch(/^data:image\/gif/);
    } finally { hoverRegistration.dispose(); completionRegistration.dispose(); }
  });
  it.each(['root', 'identity'] as const)('rejects binary reads after workspace %s switches during getBlob', async (kind) => {
    await writeFile(join(directory, 'pic.png'), new Uint8Array([1, 2, 3]));
    control.beforeBlob = () => {
      if (kind === 'root') store.state.rootEntry = null;
      else store.state.workspaceId += '-reopened';
    };
    await expect(codeFilesystem.readFile(uri('pic.png'))).rejects.toThrow('工作区已切换');
  });
  it('saves through the existing file transaction and emits save only for document saves', async () => {
    await writeFile(join(directory, 'draft.md'), 'original');
    const document = await workspaceApi.openTextDocument(uri('draft.md'));
    const saved = vi.fn(),
      listener = workspaceApi.onDidSaveTextDocument(saved);
    try {
      await codeFilesystem.writeFile(uri('draft.md'), new TextEncoder().encode('external'));
      await nextTick();
      expect(saved).not.toHaveBeenCalled();
      getMonacoDocument(store.state.openFiles[0]!, 'markdown').setValue('saved draft');
      expect(await document.save()).toBe(true);
      expect(await readFile(join(directory, 'draft.md'), 'utf8')).toBe('saved draft');
      expect(saved).toHaveBeenCalledExactlyOnceWith(document);
      expect(document.isDirty).toBe(false);
      const untitled = await workspaceApi.openTextDocument({ content: 'idea' });
      expect(untitled.isUntitled).toBe(true);
      expect(await workspaceApi.openTextDocument(untitled.uri)).toBe(untitled);
      expect(await untitled.save()).toBe(false);
    } finally {
      listener.dispose();
    }
  });
  it('rejects the prepared edit when typing occurs while another document loads', async () => {
    await writeFile(join(directory, 'a.md'), 'first');
    await writeFile(join(directory, 'b.md'), 'second');
    const a = await workspaceApi.openTextDocument(uri('a.md')),
      model = getMonacoDocument(store.state.openFiles[0]!, 'markdown');
    control.beforeRead = async () => {
      model.setValue('typed meanwhile');
    };
    const edit = new WorkspaceEdit();
    edit.replace(a.uri, new Range(0, 0, 0, 5) as vscode.Range, 'overwrite');
    edit.replace(uri('b.md'), new Range(0, 0, 0, 6) as vscode.Range, 'overwrite');
    expect(await workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit)).toBe(false);
    expect(a.getText()).toBe('typed meanwhile');
    expect((await workspaceApi.openTextDocument(uri('b.md'))).getText()).toBe('second');
  });
  it('roundtrips exact binary bytes, creates directories and enforces root boundaries', async () => {
    await codeFilesystem.createDirectory(uri('nested/deep'));
    const bytes = new Uint8Array([0, 255, 128, 13, 10]);
    await codeFilesystem.writeFile(uri('nested/deep/raw.bin'), bytes);
    expect(await codeFilesystem.readFile(uri('nested/deep/raw.bin'))).toEqual(bytes);
    expect(await codeFilesystem.readDirectory(uri('nested/deep'))).toEqual([['raw.bin', 1]]);
    await expect(
      codeFilesystem.readFile(Uri.file(join(directory, '../outside.txt')) as unknown as vscode.Uri),
    ).rejects.toMatchObject({ code: 'NoPermissions' });
    await expect(codeFilesystem.writeFile(uri('missing/file.txt'), bytes)).rejects.toMatchObject({
      code: 'FileNotFound',
    });
    await codeFilesystem.delete(uri('nested/deep/raw.bin'));
    await expect(codeFilesystem.stat(uri('nested/deep/raw.bin'))).rejects.toMatchObject({ code: 'FileNotFound' });
  });
  it('opens a stable document without creating or focusing a tab and shares it across splits', async () => {
    await writeFile(join(directory, 'chapter.md'), '原稿');
    const opened = vi.fn(),
      closed = vi.fn(),
      selections = vi.fn();
    const listeners = [
      workspaceApi.onDidOpenTextDocument(opened),
      workspaceApi.onDidCloseTextDocument(closed),
    ];
    const stop = watch(() => store.state.currentFile, selections, { flush: 'sync' });
    try {
      const document = await workspaceApi.openTextDocument(uri('chapter.md'));
      expect(document.uri.toString()).toBe(uri('chapter.md').toString());
      expect(document.getText()).toBe('原稿');
      expect(document.isDirty).toBe(false);
      expect(store.state.currentFile).toBeNull();
      expect(store.getGroupFiles(store.state.editorGroups.activeGroupId)).toHaveLength(0);
      expect(selections).not.toHaveBeenCalled();
      expect(await workspaceApi.openTextDocument(uri('chapter.md'))).toBe(document);
      expect(opened).toHaveBeenCalledOnce();
      const file = store.state.openFiles[0]!;
      store.openFileInGroup(file.uid);
      store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
      expect(await workspaceApi.openTextDocument(document.uri)).toBe(document);
      store.closeFile(file.path);
      await nextTick();
      expect(document.isClosed).toBe(true);
      expect(closed).toHaveBeenCalledWith(document);
    } finally {
      stop();
      listeners.forEach((item) => item.dispose());
    }
  });
  it('refreshes clean buffers after fs writes and preserves dirty buffers with a conflict baseline', async () => {
    await writeFile(join(directory, 'draft.md'), 'original');
    const document = await workspaceApi.openTextDocument(uri('draft.md'));
    await codeFilesystem.writeFile(uri('draft.md'), new TextEncoder().encode('external'));
    expect(document.getText()).toBe('external');
    expect(document.isDirty).toBe(false);
    const file = store.state.openFiles[0]!,
      model = getMonacoDocument(file, 'markdown');
    model.setValue('my edits');
    await codeFilesystem.writeFile(uri('draft.md'), new TextEncoder().encode('new disk'));
    expect(document.getText()).toBe('my edits');
    expect(document.isDirty).toBe(true);
    expect(file.savedContent).toBe('external');
    expect(await readFile(join(directory, 'draft.md'), 'utf8')).toBe('new disk');
  });
  it('rejects pending mutations and document loads after switching workspaces', async () => {
    await writeFile(join(directory, 'draft.md'), 'original');
    let release!: () => void;
    const gate = withWorkspaceMutation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const write = codeFilesystem.writeFile(
      uri('draft.md'),
      new TextEncoder().encode('wrong project'),
    );
    const rejected = expect(write).rejects.toMatchObject({ code: 'Unavailable' });
    store.setRootEntry({ kind: 'directory', path: directory, name: 'Replacement' });
    release();
    await gate;
    await rejected;
    expect(await readFile(join(directory, 'draft.md'), 'utf8')).toBe('original');
    control.beforeRead = async () => {
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
    };
    await expect(workspaceApi.openTextDocument(uri('draft.md'))).rejects.toMatchObject({
      code: 'Unavailable',
    });
    expect(store.state.openFiles).toHaveLength(0);
  });
  it('honors RelativePattern include/exclude bases, result limits and cancellation', async () => {
    await mkdir(join(directory, 'notes'));
    await mkdir(join(directory, 'other'));
    for (const path of ['notes/a.md', 'notes/skip.md', 'other/skip.md', 'root.txt'])
      await writeFile(join(directory, path), path);
    const found = await workspaceApi.findFiles(
      '**/*.md',
      new RelativePattern(uri('notes'), 'skip.md'),
    );
    expect(
      found.map((item) => item.fsPath.replace(/\\/g, '/').split('/').slice(-2).join('/')).sort(),
    ).toEqual(['notes/a.md', 'other/skip.md']);
    expect(
      await workspaceApi.findFiles(new RelativePattern(uri('notes'), '*.md'), null, 1),
    ).toHaveLength(1);
    expect(
      await workspaceApi.findFiles('**/*', null, 99, {
        isCancellationRequested: true,
      } as vscode.CancellationToken),
    ).toEqual([]);
  });
  it('prevalidates overlapping edits, emits document changes and keeps successful changes undoable', async () => {
    await writeFile(join(directory, 'draft.md'), 'abcd');
    const document = await workspaceApi.openTextDocument(uri('draft.md'));
    const changes = vi.fn(),
      listener = workspaceApi.onDidChangeTextDocument(changes);
    try {
      const invalid = new WorkspaceEdit();
      invalid.replace(uri('draft.md'), new Range(0, 0, 0, 3) as vscode.Range, 'x');
      invalid.replace(uri('draft.md'), new Range(0, 1, 0, 2) as vscode.Range, 'y');
      expect(await workspaceApi.applyEdit(invalid as unknown as vscode.WorkspaceEdit)).toBe(false);
      expect(document.getText()).toBe('abcd');
      const valid = new WorkspaceEdit();
      valid.replace(document.uri, new Range(0, 1, 0, 3) as vscode.Range, 'XY');
      expect(await workspaceApi.applyEdit(valid as unknown as vscode.WorkspaceEdit)).toBe(true);
      expect(document.getText()).toBe('aXYd');
      expect(document.isDirty).toBe(true);
      expect(changes).toHaveBeenCalledOnce();
      await getMonacoDocument(store.state.openFiles[0]!, 'markdown').undo();
      expect(document.getText()).toBe('abcd');
      expect(document.isDirty).toBe(false);
    } finally {
      listener.dispose();
    }
  });
  it('rolls back earlier models if a later model rejects a multi-document edit', async () => {
    await writeFile(join(directory, 'a.md'), 'first');
    await writeFile(join(directory, 'b.md'), 'second');
    const a = await workspaceApi.openTextDocument(uri('a.md')),
      b = await workspaceApi.openTextDocument(uri('b.md'));
    const edit = new WorkspaceEdit();
    edit.replace(a.uri, new Range(0, 0, 0, 5) as vscode.Range, 'changed');
    edit.replace(b.uri, new Range(0, 0, 0, 6) as vscode.Range, 'changed');
    control.failOn = 'second';
    expect(await workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit)).toBe(false);
    expect(a.getText()).toBe('first');
    expect(b.getText()).toBe('second');
    expect(a.isDirty).toBe(false);
  });
});


describe('ordered WorkspaceEdit resource integration', () => {
  const apply = (edit: WorkspaceEdit) => workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit);
  it('creates, edits, renames and continues editing the very same split model before a durable save', async () => {
    const first = new WorkspaceEdit(); first.createFile(uri('draft.md')); first.insert(uri('draft.md'), new Position(0, 0), '手机');
    expect(await apply(first)).toBe(true);
    const document = await workspaceApi.openTextDocument(uri('draft.md')), file = store.state.openFiles[0]!, model = getMonacoDocument(file, 'markdown');
    store.openFileInGroup(file.uid); store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    const tabs = store.serializeEditorGroups().groups.map(group => group.tabs.length), uid = file.uid;
    const edit = new WorkspaceEdit(); edit.renameFile(uri('draft.md'), uri('novel.md')); edit.insert(uri('novel.md'), new Position(0, 2), '灵感');
    expect(await apply(edit)).toBe(true); expect(document.uri.toString()).toBe(uri('novel.md').toString());
    expect(file.uid).toBe(uid); expect(getMonacoDocument(file, 'markdown')).toBe(model); expect(document.getText()).toBe('手机灵感');
    expect(store.serializeEditorGroups().groups.map(group => group.tabs.length)).toEqual(tabs);
    expect(await document.save()).toBe(true); expect(await readFile(join(directory, 'novel.md'), 'utf8')).toBe('手机灵感');
    await expect(readFile(join(directory, 'draft.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('keeps earlier resources on failure and stops a delete-then-insert batch before later creations', async () => {
    const edit = new WorkspaceEdit(); edit.createFile(uri('a.md'), { contents: new TextEncoder().encode('created') }); edit.deleteFile(uri('a.md'));
    edit.insert(uri('a.md'), new Position(0, 0), 'invalid'); edit.createFile(uri('never.md'));
    expect(await apply(edit)).toBe(false);
    await expect(readFile(join(directory, 'a.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(directory, 'never.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    const second = new WorkspaceEdit(); second.createFile(uri('retained.md')); second.renameFile(uri('missing'), uri('bad'));
    expect(await apply(second)).toBe(false); expect(await readFile(join(directory, 'retained.md'), 'utf8')).toBe('');
  });
  it('honors ignore flags, overwrite precedence, binary contents and recursive deletion', async () => {
    await writeFile(join(directory, 'a.bin'), new Uint8Array([0, 1, 255]));
    const ignored = new WorkspaceEdit(); ignored.createFile(uri('a.bin'), { ignoreIfExists: true }); ignored.deleteFile(uri('absent'), { ignoreIfNotExists: true });
    expect(await apply(ignored)).toBe(true); expect([...await readFile(join(directory, 'a.bin'))]).toEqual([0, 1, 255]);
    const overwrite = new WorkspaceEdit(); overwrite.createFile(uri('a.bin'), { ignoreIfExists: true, overwrite: true, contents: new Uint8Array([255, 0]) });
    expect(await apply(overwrite)).toBe(true); expect([...await readFile(join(directory, 'a.bin'))]).toEqual([255, 0]);
    await mkdir(join(directory, 'dir')); await writeFile(join(directory, 'dir/a.txt'), 'x');
    const deletion = new WorkspaceEdit(); deletion.deleteFile(uri('dir'));
    expect(await apply(deletion)).toBe(false); deletion.deleteFile(uri('dir'), { recursive: true });
    const recursive = new WorkspaceEdit(); recursive.deleteFile(uri('dir'), { recursive: true }); expect(await apply(recursive)).toBe(true);
  });
  it('protects dirty create-overwrites and retains an open source when replacing an open destination', async () => {
    await writeFile(join(directory, 'source.md'), 'source'); await writeFile(join(directory, 'target.md'), 'target');
    const source = await workspaceApi.openTextDocument(uri('source.md')), file = store.state.openFiles[0]!, model = getMonacoDocument(file, 'markdown');
    await workspaceApi.openTextDocument(uri('target.md')); store.openFileInGroup(file.uid); model.setValue('dirty source');
    const replace = new WorkspaceEdit(); replace.createFile(source.uri, { overwrite: true }); expect(await apply(replace)).toBe(false);
    const rename = new WorkspaceEdit(); rename.renameFile(source.uri, uri('target.md'), { overwrite: true }); expect(await apply(rename)).toBe(true);
    expect(store.state.openFiles).toHaveLength(1); expect(store.state.openFiles[0]!.uid).toBe(file.uid);
    expect(source.getText()).toBe('dirty source'); expect(await source.save()).toBe(true);
    expect(await readFile(join(directory, 'target.md'), 'utf8')).toBe('dirty source');
  });
  it('snapshots queued edits and retires leave-return sessions', async () => {
    let release!: () => void; const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const bytes = new Uint8Array([1, 2]), edit = new WorkspaceEdit(); edit.createFile(uri('snapshot.bin'), { contents: bytes });
    const applying = apply(edit); bytes[0] = 9; edit.deleteFile(uri('snapshot.bin')); release(); await gate;
    expect(await applying).toBe(true); expect([...await readFile(join(directory, 'snapshot.bin'))]).toEqual([1, 2]);
    let release2!: () => void;
    const gate2 = withWorkspaceMutation(() => new Promise<void>(resolve => { release2 = resolve; }));
    await vi.waitFor(() => expect(release2).toBeTypeOf('function'));
    const retired = new WorkspaceEdit(); retired.createFile(uri('retired.md')); const pending = apply(retired), root = store.state.rootEntry;
    store.setRootEntry(null); store.setRootEntry(root); release2(); await gate2; expect(await pending).toBe(false);
    await expect(readFile(join(directory, 'retired.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('preserves same-position insert order and supports the standard EOL edit', async () => {
    await writeFile(join(directory, 'a.md'), 'x\ny');
    const document = await workspaceApi.openTextDocument(uri('a.md')), edit = new WorkspaceEdit();
    edit.insert(document.uri, new Position(0, 0), 'A'); edit.insert(document.uri, new Position(0, 0), 'B');
    expect(await apply(edit)).toBe(true); expect(document.getText()).toBe('ABx\ny');
    const eol = new WorkspaceEdit(); eol.set(document.uri, [TextEdit.setEndOfLine(2)]);
    expect(await apply(eol)).toBe(true); expect(document.getText()).toBe('ABx\r\ny'); expect(document.eol).toBe(2);
  });
  it('rolls back earlier models when a synchronous document listener invalidates the session', async () => {
    await writeFile(join(directory, 'a.md'), 'a'); await writeFile(join(directory, 'b.md'), 'b');
    const a = await workspaceApi.openTextDocument(uri('a.md')), b = await workspaceApi.openTextDocument(uri('b.md'));
    const listener = workspaceApi.onDidChangeTextDocument(event => { if (event.document === a) store.state.workspaceId = 'other'; });
    try {
      const edit = new WorkspaceEdit(); edit.insert(a.uri, new Position(0, 0), 'x'); edit.insert(b.uri, new Position(0, 0), 'y');
      expect(await apply(edit)).toBe(false); expect(a.getText()).toBe('a'); expect(b.getText()).toBe('b');
    } finally { listener.dispose(); }
  });
  it('applies waitUntil edits before renaming and emits did only on success, without raw fs events', async () => {
    await writeFile(join(directory, 'a.md'), 'a'); await writeFile(join(directory, 'ref.md'), 'a.md');
    const ref = await workspaceApi.openTextDocument(uri('ref.md')), log: string[] = [];
    const will = workspaceApi.onWillRenameFiles(event => {
      log.push('will'); expect(event.files[0]!.oldUri.toString()).toBe(uri('a.md').toString());
      event.waitUntil(Promise.resolve().then(() => { const edit = new WorkspaceEdit(); edit.replace(ref.uri, new Range(0, 0, 0, 4), 'b.md'); return edit as unknown as vscode.WorkspaceEdit; }));
    });
    const did = workspaceApi.onDidRenameFiles(() => { log.push('did'); expect(ref.getText()).toBe('b.md'); });
    try {
      const edit = new WorkspaceEdit(); edit.renameFile(uri('a.md'), uri('b.md')); expect(await apply(edit)).toBe(true); expect(log).toEqual(['will', 'did']);
      await codeFilesystem.rename(uri('b.md'), uri('c.md')); expect(log).toEqual(['will', 'did']);
      const fail = new WorkspaceEdit(); fail.renameFile(uri('missing'), uri('bad')); expect(await apply(fail)).toBe(false); expect(log).toEqual(['will', 'did']);
    } finally { will.dispose(); did.dispose(); }
  });
  it('rejects an onWillCreate attempt to edit the file being created', async () => {
    const listener = workspaceApi.onWillCreateFiles(event => { const edit = new WorkspaceEdit(); edit.insert(event.files[0]!, new Position(0, 0), 'bad'); event.waitUntil(Promise.resolve(edit as unknown as vscode.WorkspaceEdit)); });
    try { const edit = new WorkspaceEdit(); edit.createFile(uri('a.md')); expect(await apply(edit)).toBe(false); await expect(readFile(join(directory, 'a.md'))).rejects.toMatchObject({ code: 'ENOENT' }); }
    finally { listener.dispose(); }
  });
  it('runs the actual shared Code relationship save workflow for new and existing project files', async () => {
    const host = { workspace: workspaceApi, WorkspaceEdit, Range, Position } as unknown as Parameters<typeof saveWorkspaceFile>[0];
    await saveWorkspaceFile(host, uri('角色.ojson5'), '{name:"安娜",future:NaN}');
    expect(await readFile(join(directory, '角色.ojson5'), 'utf8')).toBe('{name:"安娜",future:NaN}');
    await saveWorkspaceFile(host, uri('角色.ojson5'), '{name:"安娜",future:Infinity}');
    expect(await readFile(join(directory, '角色.ojson5'), 'utf8')).toBe('{name:"安娜",future:Infinity}');
  });
});


describe('WorkspaceEdit extension filesystem resource lifecycle', () => {
  let registration: vscode.Disposable, files: Map<string, Uint8Array>, events: EventEmitter<vscode.FileChangeEvent[]>, readonly: boolean;
  const resource = (name: string) => Uri.parse('test-edit://book/' + name) as vscode.Uri;
  const apply = (edit: WorkspaceEdit) => workspaceApi.applyEdit(edit as unknown as vscode.WorkspaceEdit);
  beforeEach(() => {
    files = new Map(); events = new EventEmitter(); readonly = false;
    const missing = () => { throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); };
    registration = workspaceApi.registerFileSystemProvider('test-edit', {
      onDidChangeFile: events.event, watch: () => ({ dispose() {} }), readDirectory: () => [], createDirectory() {},
      stat: uri => files.has(uri.path) ? { type: 1, ctime: 0, mtime: 1, size: files.get(uri.path)!.length, ...(readonly ? { permissions: FilePermission.Readonly } : {}) } : missing(),
      readFile: uri => files.get(uri.path)?.slice() ?? missing(),
      writeFile(uri, contents, options) {
        const exists = files.has(uri.path);
        if (!exists && !options.create) missing();
        if (exists && !options.overwrite) throw Object.assign(new Error('exists'), { code: 'FileExists' });
        files.set(uri.path, contents.slice()); events.fire([{ type: exists ? 1 : 2, uri }]);
      },
      rename(from, to, options) {
        const bytes = files.get(from.path) ?? missing();
        if (files.has(to.path) && !options.overwrite) throw Object.assign(new Error('exists'), { code: 'FileExists' });
        files.set(to.path, bytes); files.delete(from.path); events.fire([{ type: 3, uri: from }, { type: 2, uri: to }]);
      },
      delete(uri) { if (!files.delete(uri.path)) missing(); events.fire([{ type: 3, uri }]); },
    }, { isCaseSensitive: true });
  });
  afterEach(() => { registration.dispose(); events.dispose(); });
  it('creates and renames a dirty model across split tabs, then saves through the relocated provider binding', async () => {
    const creation = new WorkspaceEdit(); creation.createFile(resource('a.md')); creation.insert(resource('a.md'), new Position(0, 0), '手机');
    expect(await apply(creation)).toBe(true);
    const document = await workspaceApi.openTextDocument(resource('a.md')), file = store.state.openFiles[0]!, model = getMonacoDocument(file, 'markdown');
    store.openFileInGroup(file.uid); store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    const rename = new WorkspaceEdit(); rename.renameFile(resource('a.md'), resource('b.md')); rename.insert(resource('b.md'), new Position(0, 2), '灵感');
    expect(await apply(rename)).toBe(true); expect(document.uri.toString()).toBe(resource('b.md').toString()); expect(getMonacoDocument(file, 'markdown')).toBe(model);
    expect(await document.save()).toBe(true); expect(new TextDecoder().decode(files.get('/b.md'))).toBe('手机灵感'); expect(files.has('/a.md')).toBe(false);
    const deletion = new WorkspaceEdit(); deletion.deleteFile(resource('b.md')); expect(await apply(deletion)).toBe(true); expect(store.state.openFiles).toHaveLength(0);
  });
  it('protects per-file readonly and dirty overwrites, while ignored creates emit no events', async () => {
    files.set('/a.md', new TextEncoder().encode('a')); const document = await workspaceApi.openTextDocument(resource('a.md'));
    const did = vi.fn(), listener = workspaceApi.onDidCreateFiles(did);
    try {
      const ignored = new WorkspaceEdit(); ignored.createFile(resource('a.md'), { ignoreIfExists: true }); expect(await apply(ignored)).toBe(true); expect(did).not.toHaveBeenCalled();
      const overwrite = new WorkspaceEdit(); overwrite.createFile(resource('a.md'), { overwrite: true }); readonly = true; expect(await apply(overwrite)).toBe(false);
      readonly = false; getMonacoDocument(store.state.openFiles[0]!, 'markdown').setValue('dirty'); expect(await apply(overwrite)).toBe(false);
      expect(document.getText()).toBe('dirty'); expect(new TextDecoder().decode(files.get('/a.md'))).toBe('a'); expect(did).not.toHaveBeenCalled();
    } finally { listener.dispose(); }
  });
  it('keeps the open source when overwriting another open provider document', async () => {
    files.set('/a.md', new TextEncoder().encode('a')); files.set('/b.md', new TextEncoder().encode('b'));
    const a = await workspaceApi.openTextDocument(resource('a.md')), file = store.state.openFiles[0]!; await workspaceApi.openTextDocument(resource('b.md'));
    const edit = new WorkspaceEdit(); edit.renameFile(resource('a.md'), resource('b.md'), { overwrite: true });
    expect(await apply(edit)).toBe(true); expect(store.state.openFiles.map(value => value.uid)).toEqual([file.uid]); expect(a.uri.toString()).toBe(resource('b.md').toString());
    getMonacoDocument(file, 'markdown').setValue('new'); expect(await a.save()).toBe(true); expect(new TextDecoder().decode(files.get('/b.md'))).toBe('new');
  });
  it('rejects queued edits after their provider registration is retired', async () => {
    let release!: () => void; const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const edit = new WorkspaceEdit(); edit.createFile(resource('a.md')); const pending = apply(edit);
    registration.dispose(); release(); await gate; expect(await pending).toBe(false); expect(files.size).toBe(0);
  });
});


describe('Explorer standard file gestures', () => {
  it('creates an actual directory with one standard event, applies references first and leaves raw mkdir event-free', async () => {
    await writeFile(join(directory, 'refs.md'), 'old');
    const document = await workspaceApi.openTextDocument(uri('refs.md')), log: string[] = [];
    const subscriptions = [
      workspaceApi.onWillCreateFiles(event => {
        log.push('will'); expect(event.files.map(file => file.toString())).toEqual([uri('灵感').toString()]);
        event.waitUntil(Promise.resolve().then(async () => {
          await expect(codeFilesystem.stat(event.files[0]!)).rejects.toMatchObject({ code: 'FileNotFound' });
          const edit = new WorkspaceEdit(); edit.replace(document.uri, new Range(0, 0, 0, 3), '灵感'); return edit;
        }));
      }),
      workspaceApi.onDidCreateFiles(event => { log.push('did'); expect(document.getText()).toBe('灵感'); expect(event.files[0]!.toString()).toBe(uri('灵感').toString()); }),
    ];
    try {
      const created = await performCodeWorkspaceFileGesture({ kind: 'create', root: store.state.rootEntry!, source: '灵感', directory: true });
      expect(created?.kind).toBe('directory'); expect((await codeFilesystem.stat(uri('灵感'))).type).toBe(2);
      expect(log).toEqual(['will', 'did']); expect(document.isDirty).toBe(true);
      await codeFilesystem.createDirectory(uri('原始目录')); expect(log).toEqual(['will', 'did']);
    } finally { subscriptions.forEach(value => value.dispose()); }
  });
  it('does not create the directory or send did when a will hook edits the new subtree', async () => {
    const did = vi.fn(), listener = workspaceApi.onWillCreateFiles(event => {
      const edit = new WorkspaceEdit(); edit.createFile(Uri.joinPath(event.files[0]!, 'child.md')); event.waitUntil(Promise.resolve(edit));
    }), after = workspaceApi.onDidCreateFiles(did);
    try {
      await expect(performCodeWorkspaceFileGesture({ kind: 'create', root: store.state.rootEntry!, source: '拒绝目录', directory: true })).rejects.toThrow('正在创建');
      await expect(codeFilesystem.stat(uri('拒绝目录'))).rejects.toMatchObject({ code: 'FileNotFound' }); expect(did).not.toHaveBeenCalled();
    } finally { listener.dispose(); after.dispose(); }
  });
  it('retires a directory gesture while awaiting will edits even if the same workspace returns', async () => {
    let finish!: (edit: vscode.WorkspaceEdit) => void;
    const did = vi.fn(), listener = workspaceApi.onWillCreateFiles(event => event.waitUntil(new Promise(resolve => { finish = resolve; }))), after = workspaceApi.onDidCreateFiles(did);
    try {
      const root = store.state.rootEntry!, task = performCodeWorkspaceFileGesture({ kind: 'create', root, source: '过期目录', directory: true });
      const rejected = expect(task).rejects.toMatchObject({ code: 'Unavailable' }); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      store.setRootEntry(null); store.setRootEntry(root); finish(new WorkspaceEdit()); await rejected;
      await expect(codeFilesystem.stat(uri('过期目录'))).rejects.toMatchObject({ code: 'FileNotFound' }); expect(did).not.toHaveBeenCalled();
    } finally { listener.dispose(); after.dispose(); }
  });
  it('uses one folder event for copy/rename/delete, applies reference edits and leaves raw fs event-free', async () => {
    await mkdir(join(directory, 'folder')); await writeFile(join(directory, 'folder/a.md'), 'a'); await writeFile(join(directory, 'refs.md'), 'old');
    const document = await workspaceApi.openTextDocument(uri('refs.md')), log: string[] = [];
    const subscriptions = [
      workspaceApi.onWillCreateFiles(event => { log.push('will-create:' + event.files.length); const edit = new WorkspaceEdit(); edit.replace(document.uri, new Range(0, 0, 0, 3), 'new'); event.waitUntil(Promise.resolve(edit as unknown as vscode.WorkspaceEdit)); }),
      workspaceApi.onDidCreateFiles(event => log.push('did-create:' + event.files.length)),
      workspaceApi.onDidRenameFiles(event => log.push('did-rename:' + event.files.length)),
      workspaceApi.onDidDeleteFiles(event => log.push('did-delete:' + event.files.length)),
    ];
    try {
      const root = store.state.rootEntry!;
      await performCodeWorkspaceFileGesture({ kind: 'copy', root, source: 'folder', target: 'copy' }); expect(document.getText()).toBe('new');
      await performCodeWorkspaceFileGesture({ kind: 'rename', root, source: 'copy', target: 'moved' });
      await performCodeWorkspaceFileGesture({ kind: 'delete', root, source: 'moved', recursive: true });
      expect(log).toEqual(['will-create:1', 'did-create:1', 'did-rename:1', 'did-delete:1']);
      await codeFilesystem.copy(uri('folder'), uri('raw')); expect(log).toHaveLength(4);
    } finally { subscriptions.forEach(value => value.dispose()); }
  });
});


describe('WorkspaceEdit asynchronous contents and retired gestures', () => {
  it('awaits DataTransferFile contents and refuses a delayed file creation in a retired session', async () => {
    const bytes = new Uint8Array([0, 255, 7]);
    const edit = new WorkspaceEdit(); edit.createFile(uri('transfer.bin'), { contents: { name: 'transfer.bin', data: () => Promise.resolve(bytes) } });
    expect(await workspaceApi.applyEdit(edit)).toBe(true); expect([...await readFile(join(directory, 'transfer.bin'))]).toEqual([...bytes]);
    let finish!: (bytes: Uint8Array) => void;
    const delayed = new WorkspaceEdit(); delayed.createFile(uri('late.bin'), { contents: { name: 'late.bin', data: () => new Promise(resolve => { finish = resolve; }) } });
    const pending = workspaceApi.applyEdit(delayed); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); finish(bytes);
    expect(await pending).toBe(false); await expect(readFile(join(directory, 'late.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rejects a queued Explorer gesture after leaving and returning to the same workspace', async () => {
    await writeFile(join(directory, 'source.md'), 'source'); let release!: () => void;
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const root = store.state.rootEntry!, pending = performCodeWorkspaceFileGesture({ kind: 'rename', root, source: 'source.md', target: 'target.md' });
    const failure = expect(pending).rejects.toMatchObject({ code: 'Unavailable' });
    store.setRootEntry(null); store.setRootEntry(root); release(); await gate; await failure;
    expect(await readFile(join(directory, 'source.md'), 'utf8')).toBe('source');
  });
});

describe('CodeAction ordered workbench edits', () => {
  let subscriptions: vscode.Disposable[];
  beforeEach(() => { subscriptions = []; });
  afterEach(() => { for (const item of subscriptions.reverse()) item.dispose(); vi.restoreAllMocks(); });
  async function menu(edit: WorkspaceEdit, dirty?: string) {
    if (!store.state.openFiles.some(file => file.path.replace(/\\/g, '/').endsWith('/source.md'))) await writeFile(join(directory, 'source.md'), '手机原稿\n');
    const document = await workspaceApi.openTextDocument(uri('source.md'));
    const file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, 'markdown');
    if (dirty !== undefined) model.setValue(dirty);
    const command = 'test.afterWorkspaceCodeAction', executed = vi.fn(() => true);
    subscriptions.push(commands.registerCommand(command, executed));
    subscriptions.push(languages.registerCodeActionsProvider({ scheme: 'file' }, { provideCodeActions: () => [{ title: '原标准资源修复', edit, command: { title: '完成', command } }] }));
    const provider = control.actions.at(-1)!.provider;
    const list = (await provider.provideCodeActions(model, new MonacoRange(1, 1, 1, 3), { markers: [], trigger: 1 }, new CancellationTokenSource().token))!;
    const item = (await provider.resolveCodeAction!(list.actions[0]!, new CancellationTokenSource().token))!;
    const run = () => control.actionCommands.get(item.command!.id)!(undefined, ...(item.command!.arguments ?? []));
    return { document, file, model, list, item, run, executed };
  }
  it.each([['json', false], ['sqlite', false], ['json', true], ['sqlite', true]] as const)('runs ordered resources/EOL through real %s transactions (foreign root %s) and Code reopens the same identity', async (format, foreign) => {
    await mkdir(join(directory, '.vscode')); await writeFile(join(directory, '.vscode/settings.json'), `{ // Code settings\n "AndreaNovelHelper.database.backend":"${format}", }`);
    await writeFile(join(directory, 'old.bin'), new Uint8Array([0, 255]));
    const uuid = 'ab123456-0000-4000-8000-123456789012', config = { backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } };
    let backend: IDatabaseBackend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)(config); await backend.initialize();
    const stats = { totalMillis: 1000, charsAdded: 30, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 1800, achievedMilestones: [20] };
    const storedSource = foreign ? 'C:/OldDesktop/CodeBook/source.md' : join(directory, 'source.md');
    try {
      await backend.saveFileMetadata(uuid, { ...createTrackedMetadata({ uuid, filePath: storedSource, size: 13, mtime: 1000, hash: 'original' }), writingStats: stats, futureField: { retained: true } });
      await backend.savePathMapping(storedSource, uuid); await backend.saveIndex({ futureIndex: true });
    } finally { await backend.close(); }
    subscriptions.push(registerAnhFileOperations());
    const log: string[] = [];
    subscriptions.push(workspaceApi.onDidCreateFiles(() => { log.push('created'); }), workspaceApi.onDidRenameFiles(() => { log.push('renamed'); }), workspaceApi.onDidDeleteFiles(() => { log.push('deleted'); }));
    const edit = new WorkspaceEdit(); edit.createFile(uri('asset.bin'), { contents: new Uint8Array([0, 255, 128]) }); edit.renameFile(uri('source.md'), uri('novel.md'));
    edit.set(uri('novel.md'), [TextEdit.insert(new Position(0, 0), '# 手机\n'), TextEdit.setEndOfLine(2)]); edit.deleteFile(uri('old.bin'));
    const f = await menu(edit, '手机原稿\n未保存😀');
    expect(f.item.edit?.edits).toEqual([]); expect(log).toEqual([]);
    store.openFileInGroup(f.file.uid); store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    await f.run();
    expect(log).toEqual(['created', 'renamed', 'deleted']); expect(f.executed).toHaveBeenCalledOnce();
    expect(f.document.getText()).toBe('# 手机\r\n手机原稿\r\n未保存😀'); expect(Number(f.document.eol)).toBe(2);
    expect(f.file.path.replace(/\\/g, '/')).toContain('novel.md'); expect(getMonacoDocument(f.file, 'markdown')).toBe(f.model);
    expect(Object.values(store.state.editorGroups.groups).every(group => group.tabs.some(tab => tab.fileUid === f.file.uid))).toBe(true);
    expect(await f.document.save()).toBe(true); expect(await readFile(join(directory, 'novel.md'), 'utf8')).toBe(f.document.getText());
    expect([...await readFile(join(directory, 'asset.bin'))]).toEqual([0, 255, 128]); await expect(readFile(join(directory, 'old.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
    backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)(config); await backend.initialize();
    try { expect(await backend.getUuidByPath(join(directory, 'novel.md'))).toBe(uuid); expect(await backend.loadFileMetadata(uuid)).toMatchObject({ writingStats: stats, futureField: { retained: true } }); }
    finally { await backend.close(); }
    expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toContain('// Code settings'); f.list.dispose();
  });
  it('applies an EOL-only action and stops after a failed resource without running its command', async () => {
    const edit = new WorkspaceEdit(); edit.set(uri('source.md'), [TextEdit.setEndOfLine(2)]);
    const f = await menu(edit); await f.run(); expect(f.document.getText()).toBe('手机原稿\r\n'); expect(f.executed).toHaveBeenCalledOnce();
    f.list.dispose(); subscriptions.splice(0).forEach(item => item.dispose());
    const failure = new WorkspaceEdit(); failure.createFile(uri('retained.bin')); failure.deleteFile(uri('missing.bin')); failure.createFile(uri('never.bin'));
    const failed = await menu(failure); await expect(failed.run()).rejects.toThrow('失败'); expect(failed.executed).not.toHaveBeenCalled();
    expect(await readFile(join(directory, 'retained.bin'))).toEqual(Buffer.alloc(0)); await expect(readFile(join(directory, 'never.bin'))).rejects.toMatchObject({ code: 'ENOENT' }); failed.list.dispose();
  });
  it.each(['source', 'leave-return', 'close-popup'] as const)('revalidates a queued selection after %s', async reason => {
    const edit = new WorkspaceEdit(); edit.createFile(uri('selected.bin'));
    const f = await menu(edit); let release!: () => void;
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const task = f.run(), result = reason === 'close-popup' ? undefined : expect(task).rejects.toThrow('失败');
    if (reason === 'source') f.model.setValue('new user text');
    if (reason === 'leave-return') { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); }
    if (reason === 'close-popup') f.list.dispose();
    release(); await gate;
    if (reason === 'close-popup') { await task; expect(f.executed).toHaveBeenCalledOnce(); expect(await readFile(join(directory, 'selected.bin'))).toEqual(Buffer.alloc(0)); }
    else { await result; expect(f.executed).not.toHaveBeenCalled(); await expect(readFile(join(directory, 'selected.bin'))).rejects.toMatchObject({ code: 'ENOENT' }); }
    f.list.dispose();
  });
  it('retires resolved actions after a workspace round trip and an in-flight action after provider disposal', async () => {
    let finish!: (bytes: Uint8Array) => void;
    const edit = new WorkspaceEdit(); edit.createFile(uri('pending.bin'), { contents: { name: 'pending', data: () => new Promise(resolve => { finish = resolve; }) } });
    const f = await menu(edit), root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
    await f.run(); expect(f.executed).not.toHaveBeenCalled(); expect(finish).toBeUndefined(); f.list.dispose(); subscriptions.splice(0).forEach(item => item.dispose());
    const fresh = await menu(edit), pending = fresh.run(), failure = expect(pending).rejects.toThrow('失败');
    await vi.waitFor(() => expect(finish).toBeTypeOf('function')); subscriptions.splice(0).forEach(item => item.dispose()); finish(new Uint8Array([1]));
    await failure; expect(fresh.executed).not.toHaveBeenCalled(); await expect(readFile(join(directory, 'pending.bin'))).rejects.toMatchObject({ code: 'ENOENT' }); fresh.list.dispose();
  });
  it.each(['应用', undefined])('uses standard confirmation for annotated text actions: %s', async answer => {
    const prompt = vi.spyOn(messageApi, 'showWarningMessage').mockResolvedValue(answer);
    const edit = new WorkspaceEdit(); edit.insert(uri('source.md'), new Position(0, 0), '批注', { label: '修复正文', needsConfirmation: true, description: '原扩展的编辑说明' });
    const f = await menu(edit); expect(prompt).not.toHaveBeenCalled();
    if (answer) { await f.run(); expect(f.document.getText()).toBe('批注手机原稿\n'); expect(f.executed).toHaveBeenCalledOnce(); }
    else { await expect(f.run()).rejects.toThrow('失败'); expect(f.document.getText()).toBe('手机原稿\n'); expect(f.executed).not.toHaveBeenCalled(); }
    expect(prompt).toHaveBeenCalledWith('应用扩展请求的文件编辑', expect.objectContaining({ detail: '修复正文\n原扩展的编辑说明' }), '应用'); f.list.dispose();
  });
});


describe('ANH export text publication lifecycle', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function enhancedSettingsFixture() {
    const { registerAnhEditorSettings } = await import('../src/anh/editorSettings');
    const { registerAnhPreview } = await import('../src/anh/preview');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const context = { extensionUri: Uri.parse('anh-extension://editor-settings/'), subscriptions: [] as vscode.Disposable[], extension: { packageJSON: { contributes: CODE_CONFIGURATION_CONTRIBUTIONS } } } as unknown as vscode.ExtensionContext;
    context.subscriptions.push(codeConfigurationRegistry.registerManifest('enhanced-settings-test', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
    await codeConfiguration.setRoot(store.state.rootEntry);
    registerAnhPreview(context, { emit: () => Promise.resolve(undefined), renderPlainTextWithProcessor: (_document: vscode.TextDocument, text: string) => Promise.resolve(text) } as unknown as AnhScriptController);
    registerAnhEditorSettings(context);
    await commands.executeCommand('andrea.openEditorSettingsEnhanced');
    const file = store.state.openFiles.find(file => file.webviewType === 'editorSettingsEnhanced')!, panel = codeWebviewPanel(file.webviewId!)!;
    const sent: { command: string; requestId?: number; message?: string; data?: { configItems: { id: string; value: unknown }[] } }[] = [];
    panel.attach(message => sent.push(message as typeof sent[number])); panel.receive({ kind: 'ready' });
    const send = (value: unknown) => panel.receive({ kind: 'message', value });
    return { context, panel, sent, send, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  it('opens the original enhanced editor settings page and preserves actual Code JSONC settings and clean buffers', async () => {
    await mkdir(join(directory, '.vscode'));
    const before = '{ // Code 注释\r\n "future": {"unknown":0},\r\n "[markdown]":{"editor.tabSize":3},\r\n}\r\n';
    await writeFile(join(directory, '.vscode/settings.json'), before);
    const f = await enhancedSettingsFixture();
    const previousGlobal = codeConfiguration.getConfiguration('editor').inspect('fontSize')?.globalValue;
    try {
      const js = /<script src="([^"]+)"/.exec(f.panel.webview.html)![1]!, css = /<link rel="stylesheet" href="([^"]+)"/.exec(f.panel.webview.html)![1]!;
      expect((await f.panel.readResource(js)).bytes.length).toBeGreaterThan(1000);
      expect(new TextDecoder().decode((await f.panel.readResource(css)).bytes)).toContain('.editor-settings-enhanced-page');
      const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
      f.send({ command: 'getSettings' });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsData')).toBe(true));
      expect(f.sent.find(message => message.command === 'settingsData')!.data!.configItems.some(item => item.id === 'andrea.typeset.enableSmartEnter')).toBe(true);
      f.send({ command: 'saveSettings', requestId: 1, scope: 'workspace', settings: { 'editor.fontSize': 23, 'andrea.typeset.enableSmartEnter': false } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 1)).toBe(true));
      const text = await readFile(join(directory, '.vscode/settings.json'), 'utf8');
      expect(text).toContain('// Code 注释\r\n'); expect(text).toContain('"unknown":0'); expect(JSON5.parse(text)['[markdown]']).toEqual({ 'editor.tabSize': 3 });
      expect(document.getText()).toBe(text); expect(document.isDirty).toBe(false);
      expect(codeConfiguration.getConfiguration('editor').get('fontSize')).toBe(23);
      f.send({ command: 'saveSettings', requestId: 2, scope: 'global', settings: { 'editor.fontSize': 27 } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 2)).toBe(true));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(text);
      expect(codeConfiguration.getConfiguration('editor').inspect('fontSize')!.globalValue).toBe(27);
    } finally {
      await codeConfiguration.getConfiguration('editor').update('fontSize', previousGlobal, 1);
      f.dispose();
    }
  });
  it('protects dirty enhanced editor settings files and retires an actual queued Lite settings write on a workspace roundtrip', async () => {
    await mkdir(join(directory, '.vscode')); const before = '{"editor.fontSize":18}';
    await writeFile(join(directory, '.vscode/settings.json'), before);
    const f = await enhancedSettingsFixture();
    try {
      const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
      const file = store.state.openFiles.find(file => file.path === document.fileName)!;
      const model = getMonacoDocument(file, document.languageId); model.setValue('{"editor.fontSize":30}');
      f.send({ command: 'saveSettings', requestId: 3, settings: { 'editor.fontSize': 20 } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'error' && message.message?.includes('未保存'))).toBe(true));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(before);
      expect(model.getValue()).toBe('{"editor.fontSize":30}'); model.setValue(before);
      let release!: () => void;
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const get = vi.spyOn(codeConfiguration, 'getConfiguration');
      f.send({ command: 'saveSettings', requestId: 4, settings: { 'editor.fontSize': 24 } });
      await vi.waitFor(() => expect(get).toHaveBeenCalled());
      const root = store.state.rootEntry, id = store.state.workspaceId; store.setRootEntry(null); store.setRootEntry(root); store.state.workspaceId = id;
      release(); await gate; await new Promise<void>(resolve => setImmediate(resolve));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(before);
      expect(store.state.openFiles.some(file => file.webviewType === 'editorSettingsEnhanced')).toBe(false);
    } finally { f.dispose(); }
  });
  async function quickSettingsFixture() {
    const { registerAnhSettingsPages } = await import('../src/anh/settingsPages');
    const { registerAnhEditorSettings } = await import('../src/anh/editorSettings');
    const { registerAnhPreview } = await import('../src/anh/preview');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const state = new Map<string, unknown>([['andrea.quickSettings.settingsWizardHandled.v2.test', true]]);
    const context = { extensionUri: Uri.parse('anh-extension://quick-settings/'), subscriptions: [] as vscode.Disposable[],
      extension: { packageJSON: { version: 'test', contributes: CODE_CONFIGURATION_CONTRIBUTIONS } },
      globalState: { get: (key: string) => state.get(key), update: async (key: string, value: unknown) => { state.set(key, value); } },
    } as unknown as vscode.ExtensionContext;
    context.subscriptions.push(codeConfigurationRegistry.registerManifest('quick-settings-test', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
    await codeConfiguration.setRoot(store.state.rootEntry);
    registerAnhPreview(context, { emit: () => Promise.resolve(undefined), renderPlainTextWithProcessor: (_document: vscode.TextDocument, text: string) => Promise.resolve(text) } as unknown as AnhScriptController);
    const controller = registerAnhSettingsPages(context);
    registerAnhEditorSettings(context);
    await commands.executeCommand('andrea.openGraphicalQuickSettings');
    const file = store.state.openFiles.find(file => file.webviewType === 'quickSettings')!, panel = codeWebviewPanel(file.webviewId!)!;
    const sent: { command: string; requestId?: number; scope?: string; message?: string }[] = [];
    panel.attach(message => sent.push(message as typeof sent[number])); panel.receive({ kind: 'ready' });
    const send = (value: unknown) => panel.receive({ kind: 'message', value });
    return { controller, panel, sent, send, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  async function settingsSidebarFixture() {
    const pages = await quickSettingsFixture();
    try {
      await commands.executeCommand('andrea.settingsView.focus');
      const { codeWebviewViews } = await import('../src/services/codeWebviewViews');
      const entry = codeWebviewViews.value.find(item => item.id === 'andrea.settingsView')!;
      entry.setVisible(true); await entry.resolve();
      const view = entry.view!;
      const sent: { command: string; requestId?: number; message?: string; data?: { configItems: { id: string; value: unknown }[] } }[] = [];
      view.attach(message => sent.push(message as typeof sent[number])); view.receive({ kind: 'ready' });
      let disposed = false;
      return { pages, entry, view, sent, send: (value: unknown) => view.receive({ kind: 'message', value }), dispose() { if (!disposed) { disposed = true; pages.dispose(); } } };
    } catch (error) { pages.dispose(); throw error; }
  }
  it('runs the original settings sidebar in the real Lite host and preserves Code JSONC and nested settings', async () => {
    await mkdir(join(directory, '.vscode'));
    const before = '{ // 原Code设置\r\n "editor.fontSize":18, "unknown":{"future":0}, "[markdown]":{"editor.tabSize":3},\r\n}\r\n';
    await writeFile(join(directory, '.vscode/settings.json'), before);
    const f = await settingsSidebarFixture();
    const previousGlobal = codeConfiguration.getConfiguration('editor').inspect('fontSize')?.globalValue;
    try {
      expect(f.view.webview.html).toContain('data-page="settings"'); expect(f.view.retainContextWhenHidden).toBe(true);
      expect(store.state.openFiles.some(file => file.webviewType === 'andrea.fullSettings')).toBe(false);
      const script = /<script src="([^"]+)"/.exec(f.view.webview.html)![1]!;
      expect((await f.view.readResource(script)).bytes.length).toBeGreaterThan(1000);
      const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
      f.send({ command: 'getSettings', requestId: 201 });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsData' && message.requestId === 201)).toBe(true));
      expect(f.sent.find(message => message.requestId === 201)!.data!.configItems.find(item => item.id === 'editor.fontSize')?.value).toBe(18);
      f.send({ command: 'saveSettings', requestId: 202, scope: 'workspace', settings: { 'editor.fontSize': 24, 'andrea.typeset.pairs': [['「', '」']] } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 202)).toBe(true));
      const saved = await readFile(join(directory, '.vscode/settings.json'), 'utf8');
      expect(saved).toContain('// 原Code设置\r\n');
      expect(JSON5.parse(saved)).toMatchObject({ unknown: { future: 0 }, '[markdown]': { 'editor.tabSize': 3 }, 'editor.fontSize': 24, 'andrea.typeset.pairs': [['「', '」']] });
      expect(document.getText()).toBe(saved); expect(document.isDirty).toBe(false);
      f.send({ command: 'saveSettings', requestId: 203, scope: 'global', settings: { 'editor.fontSize': 28 } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 203)).toBe(true));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(saved);
      expect(codeConfiguration.getConfiguration('editor').inspect('fontSize')?.globalValue).toBe(28);
      f.entry.setVisible(false); expect(f.entry.view).toBe(f.view); f.entry.setVisible(true); expect(f.entry.view).toBe(f.view);
      f.send({ command: 'openEditorSettings' });
      await vi.waitFor(() => expect(store.state.openFiles.some(file => file.webviewType === 'editorSettingsEnhanced')).toBe(true));
      f.dispose(); await expect(commands.executeCommand('andrea.settingsView.focus')).rejects.toThrow('尚未实现');
    } finally { await codeConfiguration.getConfiguration('editor').update('fontSize', previousGlobal, 1); f.dispose(); }
  });
  it('protects dirty settings sidebar files and cancels a queued global write on a real workspace roundtrip', async () => {
    await mkdir(join(directory, '.vscode')); const before = '{"editor.fontSize":18}';
    await writeFile(join(directory, '.vscode/settings.json'), before);
    const f = await settingsSidebarFixture(); let release: (() => void) | undefined;
    const previousGlobal = codeConfiguration.getConfiguration('editor').inspect('fontSize')?.globalValue;
    try {
      const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
      const file = store.state.openFiles.find(item => item.path === document.fileName)!;
      const model = getMonacoDocument(file, 'jsonc'); model.setValue('{"手机草稿":true}');
      f.send({ command: 'saveSettings', requestId: 204, settings: { 'editor.fontSize': 26 } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'error' && message.requestId === 204 && message.message?.includes('未保存'))).toBe(true));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(before); expect(model.getValue()).toBe('{"手机草稿":true}'); model.setValue(before);
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const get = vi.spyOn(codeConfiguration, 'getConfiguration');
      get.mockClear();
      f.send({ command: 'saveSettings', requestId: 205, scope: 'global', settings: { 'editor.fontSize': 31 } });
      await vi.waitFor(() => expect(get).toHaveBeenCalled());
      get.mockRestore();
      const root = store.state.rootEntry, id = store.state.workspaceId;
      store.setRootEntry(null); store.setRootEntry(root); store.state.workspaceId = id;
      release!(); release = undefined; await gate; await new Promise<void>(resolve => setImmediate(resolve));
      expect(codeConfiguration.getConfiguration('editor').inspect('fontSize')?.globalValue).toEqual(previousGlobal);
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(before);
      expect(f.view.current()).toBe(false); expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 205)).toBe(false);
    } finally { release?.(); f.dispose(); }
  });
  it('runs original quick/full settings in real Lite panels and retains Code nested settings and JSONC metadata', async () => {
    await mkdir(join(directory, '.vscode'));
    const before = '{ // original Code settings\r\n "unknown": {"future":true},\r\n "[markdown]":{"editor.tabSize":3},\r\n}\r\n';
    await writeFile(join(directory, '.vscode/settings.json'), before);
    const f = await quickSettingsFixture();
    const previousGlobal = codeConfiguration.getConfiguration('andrea.typeset').inspect('pairs')?.globalValue;
    try {
      const js = /<script src="([^"]+)"/.exec(f.panel.webview.html)![1]!, css = /<link rel="stylesheet" href="([^"]+)"/.exec(f.panel.webview.html)![1]!;
      expect(f.panel.webview.html).toContain('data-page="quick-settings"');
      expect(f.panel.webview.html).not.toContain('unsafe-eval');
      expect((await f.panel.readResource(js)).bytes.length).toBeGreaterThan(1000);
      expect(new TextDecoder().decode((await f.panel.readResource(css)).bytes)).toContain('.wizard-panel');
      const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
      f.send({ command: 'saveSettings', requestId: 11, scope: 'workspace', settings: {
        'andrea.typeset.pairs': [['「', '」'], ['《', '》']], 'AndreaNovelHelper.docRoles.typeOrder': ['主角', '配角'],
        'andrea.typeset.enableSmartEnter': false,
      } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 11)).toBe(true));
      const text = await readFile(join(directory, '.vscode/settings.json'), 'utf8');
      expect(text).toContain('// original Code settings\r\n'); expect(text).toContain('"future":true');
      expect(JSON5.parse(text)).toMatchObject({ '[markdown]': { 'editor.tabSize': 3 }, 'andrea.typeset.pairs': [['「', '」'], ['《', '》']], 'andrea.typeset.enableSmartEnter': false });
      expect(document.getText()).toBe(text); expect(document.isDirty).toBe(false);
      f.send({ command: 'saveSettings', requestId: 12, scope: 'global', settings: { 'andrea.typeset.pairs': [['(', ')']] } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 12)).toBe(true));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(text);
      expect(codeConfiguration.getConfiguration('andrea.typeset').inspect('pairs')?.globalValue).toEqual([['(', ')']]);
      await commands.executeCommand('andrea.settingsView.focus');
      const { codeWebviewViews, requestedWebviewView } = await import('../src/services/codeWebviewViews');
      expect(codeWebviewViews.value.find(entry => entry.id === 'andrea.settingsView')?.view?.webview.html).toContain('data-page="settings"');
      expect(requestedWebviewView.value?.id).toBe('andrea.settingsView');
      expect(store.state.openFiles.filter(file => file.webviewType === 'andrea.fullSettings')).toHaveLength(0);
      await commands.executeCommand('andrea.openFullSettings');
      expect(store.state.openFiles.filter(file => file.webviewType === 'andrea.fullSettings')).toHaveLength(1);
      f.send({ command: 'openEditorSettings' });
      await vi.waitFor(() => expect(store.state.openFiles.some(file => file.webviewType === 'editorSettingsEnhanced')).toBe(true));
    } finally { await codeConfiguration.getConfiguration('andrea.typeset').update('pairs', previousGlobal, 1); f.dispose(); }
  });
  it('rejects dirty quick settings files and cancels queued wizard settings after actual workspace retirement', async () => {
    await mkdir(join(directory, '.vscode')); const before = '{"andrea.typeset.pairs":[["(",")"]]}';
    await writeFile(join(directory, '.vscode/settings.json'), before);
    const f = await quickSettingsFixture();
    try {
      const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
      const file = store.state.openFiles.find(file => file.path === document.fileName)!;
      const model = getMonacoDocument(file, document.languageId); model.setValue('{"draft":true}');
      f.send({ command: 'saveSettings', requestId: 13, settings: { 'andrea.typeset.pairs': [['「', '」']] } });
      await vi.waitFor(() => expect(f.sent.some(message => message.command === 'error' && message.requestId === 13 && message.message?.includes('未保存'))).toBe(true));
      expect(model.getValue()).toBe('{"draft":true}'); expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(before); model.setValue(before);
      let release!: () => void;
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const get = vi.spyOn(codeConfiguration, 'getConfiguration');
      f.send({ command: 'saveSettings', requestId: 14, settings: { 'andrea.typeset.pairs': [['「', '」']] } });
      await vi.waitFor(() => expect(get).toHaveBeenCalled());
      const root = store.state.rootEntry, id = store.state.workspaceId; store.setRootEntry(null); store.setRootEntry(root); store.state.workspaceId = id;
      release(); await gate; await new Promise<void>(resolve => setImmediate(resolve));
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe(before);
      expect(store.state.openFiles.some(file => file.webviewType === 'quickSettings')).toBe(false);
      expect(f.sent.some(message => message.command === 'settingsSaved' && message.requestId === 14)).toBe(false);
    } finally { f.dispose(); }
  });
  it('supports the standard Lite theme command and cancels an active appearance picker on disposal', async () => {
    const { registerCodeAppearanceCommands } = await import('../src/services/codeAppearanceCommands');
    const registration = registerCodeAppearanceCommands();
    const settings = useSettingsStore(), setTheme = vi.spyOn(settings, 'setThemeMode').mockImplementation(() => {});
    try {
      const first = commands.executeCommand('workbench.action.selectTheme');
      await vi.waitFor(() => expect(quickInput.value?.title).toBe('选择颜色主题'));
      quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '深色')); await first;
      expect(setTheme).toHaveBeenCalledExactlyOnceWith('dark');
      const second = commands.executeCommand('workbench.action.selectTheme');
      await vi.waitFor(() => expect(quickInput.value?.title).toBe('选择颜色主题'));
      registration.dispose(); await second;
      expect(quickInput.value).toBeNull(); expect(setTheme).toHaveBeenCalledTimes(1);
    } finally { registration.dispose(); }
  });
  it('opens the Code global role panel with real Lite role files and embedded local pictures, then saves the original raw source', async () => {
    const { registerAnhGlobalRolePanel } = await import('../src/anh/globalRolePanel');
    const { registerAnhPreview } = await import('../src/anh/preview');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const { invalidateAnhRoleLibrary } = await import('../src/anh/roleLibrary');
    await mkdir(join(directory, 'novel-helper'));
    const original = '\uFEFF// 手机与 Code 共用\r\n{Anna:{name:"安娜",type:"主角",avatar:"anna.svg",future:{value:0xF}}}\r\n';
    await writeFile(join(directory, 'novel-helper/character-gallery.ojson5'), original);
    await writeFile(join(directory, 'novel-helper/anna.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><text>安娜</text></svg>');
    await writeFile(join(directory, 'project-config.json5'), '{rolesFile:"novel-helper/character-gallery.ojson5"}');
    await codeConfiguration.setRoot(store.state.rootEntry); invalidateAnhRoleLibrary();
    const context = { extensionUri: Uri.parse('anh-extension://global-roles/'), subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhPreview(context, {
      emit: () => Promise.resolve(undefined),
      renderPlainTextWithProcessor: (_document: vscode.TextDocument, text: string) => Promise.resolve(text),
    } as unknown as AnhScriptController);
    registerAnhGlobalRolePanel(context);
    try {
      await commands.executeCommand('andrea.openGlobalRolePanel');
      const file = store.state.openFiles.find(file => file.webviewType === 'andrea.globalRolePanel')!;
      const panel = codeWebviewPanel(file.webviewId!)!;
      const scriptUri = /<script src="([^"]+)"/.exec(panel.webview.html)![1]!;
      const styleUri = /<link rel="stylesheet" href="([^"]+)"/.exec(panel.webview.html)![1]!;
      const scriptAsset = await panel.readResource(scriptUri), styleAsset = await panel.readResource(styleUri);
      expect(scriptAsset.mime).toBe('text/javascript'); expect(styleAsset.mime).toBe('text/css');
      expect(new TextDecoder().decode(scriptAsset.bytes).includes('globalRolePanel.ready')).toBe(true);
      expect(new TextDecoder().decode(styleAsset.bytes).includes('.global-role-panel')).toBe(true);
      const sent: { command: string; allRoles?: Role[]; sourcePath?: string; content?: string; error?: string }[] = [];
      panel.attach(message => sent.push(message as typeof sent[number])); panel.receive({ kind: 'ready' });
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.ready' } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'globalRolePanel.data')).toBe(true));
      const role = sent.find(message => message.command === 'globalRolePanel.data')!.allRoles!.find(role => role.name === '安娜')!;
      expect(role).toMatchObject({ name: '安娜', future: { value: 15 }, sourcePath: uri('novel-helper/character-gallery.ojson5').fsPath });
      expect(role.avatar).toMatch(/^data:image\/svg\+xml;base64,/);
      expect(Buffer.from((role.avatar as string).split(',')[1]!, 'base64').toString()).toContain('安娜');
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.requestRaw', sourcePath: role.sourcePath, requestId: 1 } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'globalRolePanel.rawData')).toBe(true));
      expect(sent.find(message => message.command === 'globalRolePanel.rawData')!.content).toBe(original);
      const modified = original.replace('value:0xF', 'value:0x10');
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.saveRaw', sourcePath: role.sourcePath, requestId: 1, content: modified, baseContent: original } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'globalRolePanel.rawSaved')).toBe(true));
      expect(sent.filter(message => message.command.endsWith('Error'))).toEqual([]);
      expect(await readFile(join(directory, 'novel-helper/character-gallery.ojson5'), 'utf8')).toBe(modified);
      expect(parseJsonRoleData(JSON5.parse(modified), '角色').find(role => role.name === '安娜')).toMatchObject({ future: { value: 16 } });
      await commands.executeCommand('andrea.openGlobalRolePanel');
      expect(store.state.openFiles.filter(file => file.webviewType === 'andrea.globalRolePanel')).toHaveLength(1);
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); }
  });
  it('protects dirty Lite role buffers and queued global role writes after a workspace roundtrip', async () => {
    const { registerAnhGlobalRolePanel } = await import('../src/anh/globalRolePanel');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const { invalidateAnhRoleLibrary } = await import('../src/anh/roleLibrary');
    await mkdir(join(directory, 'novel-helper'));
    const original = '{Anna:{name:"安娜"}}', path = 'novel-helper/character-gallery.json5';
    await writeFile(join(directory, path), original);
    await codeConfiguration.setRoot(store.state.rootEntry); invalidateAnhRoleLibrary();
    const context = { extensionUri: Uri.parse('anh-extension://global-roles-dirty/'), subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhGlobalRolePanel(context);
    try {
      await commands.executeCommand('andrea.openGlobalRolePanel');
      const file = store.state.openFiles.find(file => file.webviewType === 'andrea.globalRolePanel')!;
      const panel = codeWebviewPanel(file.webviewId!)!, sent: { command: string; error?: string }[] = [];
      panel.attach(message => sent.push(message as typeof sent[number])); panel.receive({ kind: 'ready' });
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.ready' } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'globalRolePanel.data')).toBe(true));
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.requestRaw', sourcePath: uri(path).fsPath } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'globalRolePanel.rawData')).toBe(true));
      const document = await workspaceApi.openTextDocument(uri(path)), target = store.state.openFiles.find(file => file.path === document.fileName)!;
      getMonacoDocument(target, document.languageId).setValue('unsaved inspiration');
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.saveRaw', sourcePath: uri(path).fsPath, content: 'should not overwrite', baseContent: original } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'globalRolePanel.rawError' && message.error?.includes('未保存'))).toBe(true));
      expect(document.getText()).toBe('unsaved inspiration'); expect(await readFile(join(directory, path), 'utf8')).toBe(original);
      getMonacoDocument(target, document.languageId).setValue(original);
      let release!: () => void;
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      panel.receive({ kind: 'message', value: { command: 'globalRolePanel.saveRaw', sourcePath: uri(path).fsPath, content: 'retired write', baseContent: original } });
      const root = store.state.rootEntry, id = store.state.workspaceId;
      store.setRootEntry(null); store.setRootEntry(root); store.state.workspaceId = id;
      release(); await gate; await new Promise<void>(resolve => setImmediate(resolve));
      expect(await readFile(join(directory, path), 'utf8')).toBe(original);
      expect(store.state.openFiles.some(file => file.webviewType === 'andrea.globalRolePanel')).toBe(false);
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); }
  });
  it('continues from the original Hello create action through a fresh Lite context into the original initialization wizard', async () => {
    const { registerAnhHelloPage } = await import('../src/anh/helloPage');
    const { registerAnhProjectInitWizard } = await import('../src/anh/projectInitWizard');
    const { CodeMemento } = await import('../src/services/codeExtensionContext');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const { registerCodeWorkspaceLocation, registerCodeWorkspaceOpener } = await import('../src/services/codeWorkspaceFolders');
    const target = join(directory, '手机新小说'); await mkdir(target);
    const entry = { kind: 'directory' as const, name: '手机新小说', path: target };
    const picked = await registerCodeWorkspaceLocation(entry);
    vi.spyOn(codeWindow, 'showOpenDialog').mockResolvedValue([picked]);
    const persisted = new Map<string, unknown>();
    const makeContext = async () => ({ extensionPath: resolve('../andrea-novel-helper'), extensionUri: Uri.parse('anh-extension://hello-test/'),
      globalState: await new CodeMemento('hello-test', {
        get: <T,>(key: string) => Promise.resolve(persisted.get(key) as T),
        set: (key: string, value: unknown) => { persisted.set(key, JSON.parse(JSON.stringify(value))); return Promise.resolve(); },
      }).load(), subscriptions: [] as vscode.Disposable[],
    } as unknown as vscode.ExtensionContext);
    const contexts: vscode.ExtensionContext[] = [];
    let opened = false;
    const opener = registerCodeWorkspaceOpener(async (root, assert) => {
      assert(); store.setRootEntry(root); await store.switchWorkspace('hello-created-workspace', root.path); opened = true;
    });
    try {
      const first = await makeContext(); contexts.push(first);
      registerAnhHelloPage(first);
      await commands.executeCommand('AndreaNovelHelper.openHello');
      const hello = store.state.openFiles.find(file => file.webviewType === 'andrea.hello')!;
      const panel = codeWebviewPanel(hello.webviewId!)!;
      expect(panel.webview.html).toContain('firstSetupModal');
      const helloMessages: { command: string; message?: string }[] = [];
      panel.attach(value => helloMessages.push(value as { command: string; message?: string }));
      panel.receive({ kind: 'ready' });
      panel.receive({ kind: 'message', value: { command: 'createWorkspace' } });
      await vi.waitFor(() => { expect(helloMessages.filter(value => value.command === 'error')).toEqual([]); expect(opened).toBe(true); }, { timeout: 10000 });
      expect(store.state.rootEntry?.path).toBe(target);
      for (const item of first.subscriptions.splice(0).reverse()) item.dispose();
      const second = await makeContext(); contexts.push(second);
      registerAnhProjectInitWizard(second);
      await registerAnhHelloPage(second).startup();
      expect(second.globalState.get('andrea.projectInit.autoOpenAfterCreate')).toBeUndefined();
      const wizardFile = store.state.openFiles.find(file => file.webviewType === 'andrea.projectInitWizard')!;
      const wizard = codeWebviewPanel(wizardFile.webviewId!)!, sent: { command: string; message?: string }[] = [];
      wizard.attach(value => sent.push(value as { command: string }));
      wizard.receive({ kind: 'ready' });
      wizard.receive({ kind: 'message', value: { command: 'run', data: { projectName: '手机创建，Code续写', createStructure: true, initGitRepo: false, initialCommit: false, configureGitUser: false } } });
      await vi.waitFor(() => { expect(sent.filter(value => value.command === 'error')).toEqual([]); expect(sent.some(value => value.command === 'done')).toBe(true); }, { timeout: 10000 });
      await vi.waitFor(() => expect(sent.at(-1)?.command).toBe('state'), { timeout: 10000 });
      expect(await readFile(join(target, 'anhproject.md'), 'utf8')).toContain('手机创建，Code续写');
      await expect(readFile(join(directory, 'anhproject.md'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      opener.dispose();
      for (const context of contexts.reverse()) for (const item of context.subscriptions.splice(0).reverse()) item.dispose();
    }
  }, 20000);
  it('runs the original graphical wizard in the actual Lite Webview host and creates a native Git commit', async () => {
    const { registerAnhProjectInitWizard } = await import('../src/anh/projectInitWizard');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const { runNativeProjectGit } = await import('../../andrea-novel-helper/src/wizard/nativeProjectGit');
    await mkdir(join(directory, '.vscode'));
    await writeFile(join(directory, '.vscode/settings.json'), '{\n // retain comment\n "future.setting": 42\n}\n');
    const context = { extensionUri: Uri.parse('anh-extension://wizard-test/'), subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhProjectInitWizard(context);
    try {
      await commands.executeCommand('AndreaNovelHelper.projectInitWizard.graphical');
      const file = store.state.openFiles.find(file => file.webviewType === 'andrea.projectInitWizard')!;
      const panel = codeWebviewPanel(file.webviewId!)!;
      expect(panel.webview.html).toContain('wizard-step');
      expect(panel.webview.html).not.toContain('__SCRIPT_URI__');
      const sent: { command: string; message?: string }[] = [];
      panel.attach(value => sent.push(value as { command: string; message?: string })); panel.receive({ kind: 'ready' });
      panel.receive({ kind: 'message', value: { command: 'run', data: {
        projectName: '原版向导工程', createStructure: true, initGitRepo: true,
        configureGitUser: true, gitUserScope: 'local', gitUserName: '手机作者', gitUserEmail: 'phone@example.com',
        initialCommit: true, openWithRoleManager: false,
      } } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'done')).toBe(true), { timeout: 10000 });
      await vi.waitFor(() => expect(sent.at(-1)?.command).toBe('state'), { timeout: 10000 });
      expect(sent.filter(message => message.command === 'error')).toEqual([]);
      const settings = await readFile(join(directory, '.vscode/settings.json'), 'utf8');
      expect(settings).toContain('// retain comment');
      expect(JSON.parse(settings.replace('// retain comment', ''))).toMatchObject({ 'future.setting': 42, 'AndreaNovelHelper.workspaceDisabled': false, 'andrea.roleJson5.openWithRoleManager': false });
      expect(await readFile(join(directory, 'anhproject.md'), 'utf8')).toContain('原版向导工程');
      const author = await runNativeProjectGit(['log', '-1', '--format=%an|%ae'], directory);
      expect(author.stdout).toBe('手机作者|phone@example.com');
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); }
  });
  it('rejects dirty Lite workspace settings before the graphical wizard initializes Git', async () => {
    const { registerAnhProjectInitWizard } = await import('../src/anh/projectInitWizard');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    await mkdir(join(directory, '.vscode'));
    await writeFile(join(directory, '.vscode/settings.json'), '{}');
    const document = await workspaceApi.openTextDocument(uri('.vscode/settings.json'));
    getMonacoDocument(store.state.openFiles.find(file => file.path === document.fileName)!, document.languageId).setValue('{"unsaved":true}');
    const context = { extensionUri: Uri.parse('anh-extension://wizard-test/'), subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhProjectInitWizard(context);
    try {
      await commands.executeCommand('AndreaNovelHelper.projectInitWizard.graphical');
      const file = store.state.openFiles.find(file => file.webviewType === 'andrea.projectInitWizard')!;
      const panel = codeWebviewPanel(file.webviewId!)!;
      const sent: { command: string; message?: string }[] = [];
      panel.attach(value => sent.push(value as { command: string; message?: string })); panel.receive({ kind: 'ready' });
      panel.receive({ kind: 'message', value: { command: 'run', data: { projectName: '拒绝覆盖', initGitRepo: true } } });
      await vi.waitFor(() => expect(sent.some(message => message.command === 'error' && message.message?.includes('未保存'))).toBe(true));
      await expect(readFile(join(directory, '.git/HEAD'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readFile(join(directory, '.vscode/settings.json'), 'utf8')).toBe('{}');
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); }
  });
  it('runs original project settings in actual Lite tabs and preserves Code workspace files', async () => {
    const { registerAnhProjectSettings } = await import('../src/anh/projectSettings');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const { JSDOM } = await import('jsdom');
    const { ProjectConfigManager } = await import('../../andrea-novel-helper/src/projectConfig/projectConfigManager');
    const metadata = '# Code小说\n## 项目名称\n原小说\n## uuid\nstable-id\n## 自定义章节\n保留手写内容\n';
    const json5 = "{ // keep original\n rolesFile:'设定/原角色.json5',future:{value:0xFF},resourceDiscovery:'explicit',includes:['设定/*.json5'],}\n";
    await writeFile(join(directory, 'anhproject.md'), metadata); await writeFile(join(directory, 'project-config.json5'), json5);
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhProjectSettings(context);
    let frame: InstanceType<typeof JSDOM> | undefined;
    try {
      await commands.executeCommand('andrea.openProjectSettings');
      const file = store.state.openFiles.find(file => file.webviewType === 'andrea.projectSettings')!;
      const panel = codeWebviewPanel(file.webviewId!)!;
      const sent: { command: string; data?: unknown; message?: string }[] = [];
      panel.attach(value => { sent.push(value as { command: string }); frame?.window.dispatchEvent(new frame.window.MessageEvent('message', { data: value })); });
      panel.receive({ kind: 'ready' });
      frame = new JSDOM(panel.webview.html, { runScripts: 'outside-only' });
      const view = frame.window;
      Object.assign(view, { acquireVsCodeApi: () => ({ postMessage: (value: unknown) => panel.receive({ kind: 'message', value }) }) });
      for (const script of view.document.querySelectorAll('script')) view.eval(script.textContent ?? '');
      await vi.waitFor(() => expect(sent.filter(value => value.command === 'data')).toHaveLength(1));
      (view.document.getElementById('name') as HTMLInputElement).value = '手机编辑，Code接续';
      (view.document.getElementById('rolesFile') as HTMLInputElement).value = '设定/共用角色.ojson5';
      view.document.getElementById('save')!.click();
      await vi.waitFor(() => expect(sent.filter(value => value.command === 'data')).toHaveLength(2));
      expect(sent.filter(value => value.command === 'error')).toEqual([]);
      expect(await new ProjectConfigManager(directory).readConfig()).toMatchObject({ name: '手机编辑，Code接续', uuid: 'stable-id' });
      expect(await readFile(join(directory, 'anhproject.md'), 'utf8')).toContain('## 自定义章节\n保留手写内容\n');
      const saved = await readFile(join(directory, 'project-config.json5'), 'utf8');
      expect(saved).toContain('// keep original'); expect(saved).toContain('value:0xFF');
      expect(JSON5.parse(saved)).toMatchObject({ rolesFile: '设定/共用角色.ojson5', future: {value:255}, includes: ['设定/*.json5'] });
      expect(store.state.openFiles.filter(file => file.webviewType === 'andrea.projectSettings')).toHaveLength(1);
    } finally { frame?.window.close(); for (const item of context.subscriptions.reverse()) item.dispose(); }
  });
  it('blocks original project settings from overwriting a dirty real Lite configuration buffer', async () => {
    const { registerAnhProjectSettings } = await import('../src/anh/projectSettings');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    await writeFile(join(directory, 'anhproject.md'), '# 工程\n## uuid\nfixed-id\n');
    await writeFile(join(directory, 'project-config.json5'), '{}');
    const document = await workspaceApi.openTextDocument(uri('project-config.json5'));
    const target = store.state.openFiles.find(file => file.path === document.fileName)!;
    getMonacoDocument(target, document.languageId).setValue('{unsaved:true}');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhProjectSettings(context);
    try {
      await commands.executeCommand('andrea.openProjectSettings');
      const file = store.state.openFiles.find(file => file.webviewType === 'andrea.projectSettings')!;
      const panel = codeWebviewPanel(file.webviewId!)!;
      const sent: {command:string;data?:unknown;message?:string}[] = [];
      panel.attach(value => sent.push(value as {command:string})); panel.receive({kind:'ready'});
      panel.receive({kind:'message',value:{command:'ready'}});
      await vi.waitFor(() => expect(sent.some(value => value.command === 'data')).toBe(true));
      panel.receive({kind:'message',value:{command:'save',data:sent.find(value => value.command === 'data')!.data}});
      await vi.waitFor(() => expect(sent.some(value => value.command === 'error' && value.message?.includes('未保存'))).toBe(true));
      expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe('{}'); expect(document.getText()).toBe('{unsaved:true}');
      expect(await readFile(join(directory, 'anhproject.md'), 'utf8')).toBe('# 工程\n## uuid\nfixed-id\n');
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); }
  });
  it('initializes through the real Lite project store and its captured editor batch', async () => {
    const { useProjectStore } = await import('../src/stores/project');
    const project = useProjectStore();
    await project.setRoot(store.state.rootEntry);
    const status = await project.initialize({ projectName: '移动端写作项目', createStructure: true });
    expect(status.initialized).toBe(true);
    expect(project.state.status?.project?.name).toBe('移动端写作项目');
    expect(await readFile(join(directory, 'novel-helper/character-gallery.json5'), 'utf8')).toContain('name');
    expect(project.state.loading).toBe(false);
    await project.setRoot(null);
  });
  it('retires a queued Lite project initialization without publishing into another workspace', async () => {
    const { useProjectStore } = await import('../src/stores/project');
    const project = useProjectStore();
    await project.setRoot(store.state.rootEntry);
    let release!: () => void;
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const pending = project.initialize({ projectName: '旧项目', createStructure: false });
    const failure = expect(pending).rejects.toThrow(/工作区已切换/);
    store.setRootEntry(null);
    await project.setRoot(null);
    release(); await gate; await failure;
    await expect(readFile(join(directory, 'anhproject.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(project.state.root).toBeNull();
    expect(project.state.status?.hasWorkspace).toBe(false);
  });
  it('validates preserved initialization inputs before publishing derived files', async () => {
    const { createAnhProjectTextBatch } = await import('../src/anh/projectTextFile');
    await writeFile(join(directory, 'project-config.json5'), '{ rolesFile: "旧/角色.json5" }');
    const batch = createAnhProjectTextBatch();
    const before = await batch.read(['project-config.json5', 'derived.md']);
    await writeFile(join(directory, 'project-config.json5'), '{ rolesFile: "新/角色.json5" }');
    const token = new CancellationTokenSource();
    await expect(batch.write(new Map([['derived.md', '不可使用过期路径']]), before, token.token)).rejects.toThrow('project-config.json5 已被修改');
    await expect(readFile(join(directory, 'derived.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    token.dispose();
  });
  it('blocks a derived initialization write when a preserved input has dirty edits', async () => {
    const { createAnhProjectTextBatch } = await import('../src/anh/projectTextFile');
    await writeFile(join(directory, 'project-config.json5'), '{}');
    const batch = createAnhProjectTextBatch();
    const before = await batch.read(['project-config.json5', 'derived.md']);
    const document = await workspaceApi.openTextDocument(uri('project-config.json5'));
    const file = store.state.openFiles.find(file => file.path === document.fileName)!;
    getMonacoDocument(file, document.languageId).setValue('未保存的配置');
    const token = new CancellationTokenSource();
    await expect(batch.write(new Map([['derived.md', '不能写']]), before, token.token)).rejects.toThrow('未保存');
    await expect(readFile(join(directory, 'derived.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    token.dispose();
  });
  it('cancels a queued host write when its contribution retires', async () => {
    const { createAnhProjectTextFile } = await import('../src/anh/projectTextFile');
    let live = true, release!: () => void;
    const target = createAnhProjectTextFile('exported.txt', { isCurrent: () => live });
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const pending = target.write('不要发布', null), failure = expect(pending).rejects.toThrow('工作区已切换');
    live = false; release(); await gate; await failure;
    await expect(readFile(join(directory, 'exported.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rechecks cancellation inside the transaction after optimistic reads', async () => {
    const { createAnhProjectTextFile } = await import('../src/anh/projectTextFile');
    await writeFile(join(directory, 'exported.txt'), 'baseline');
    let live = true;
    const target = createAnhProjectTextFile('exported.txt', { isCurrent: () => live });
    control.beforeRead = entry => { if (entry.name === 'exported.txt') live = false; return Promise.resolve(); };
    await expect(target.write('不要发布', 'baseline')).rejects.toThrow('工作区已切换');
    expect(await readFile(join(directory, 'exported.txt'), 'utf8')).toBe('baseline');
  });
});


describe('original Code time-stats page in a real Lite workspace', () => {
  beforeEach(() => { vi.stubGlobal('window', browserEventTarget()); updateCodeWindowState(true); vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  async function timeStatsFixture(runtime: { filePath?: string; sessionStart: number; isIdle: boolean }) {
    const { registerAnhTimeStats } = await import('../src/anh/timeStats');
    const { registerAnhPreview } = await import('../src/anh/preview');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const context = { extensionUri: Uri.parse('anh-extension://time-stats/'), subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    context.subscriptions.push(commands.registerCommand('_anh.core.timeStatsRuntime', () => runtime));
    await codeConfiguration.setRoot(store.state.rootEntry);
    registerAnhPreview(context, { emit: () => Promise.resolve(undefined), renderPlainTextWithProcessor: (_doc: vscode.TextDocument, text: string) => Promise.resolve(text) } as unknown as AnhScriptController);
    registerAnhTimeStats(context); await commands.executeCommand('AndreaNovelHelper.openTimeStats');
    const file = store.state.openFiles.find(file => file.webviewType === 'timeStatsDashboard')!, panel = codeWebviewPanel(file.webviewId!)!;
    const sent: { type: string; requestId?: number; totalMillisAll?: number; today?: { chars: number; millis: number; avgCPM: number }; perFileLine?: unknown[] }[] = [];
    panel.attach(value => sent.push(value as typeof sent[number])); panel.receive({ kind: 'ready' });
    const send = (requestId: number) => panel.receive({ kind: 'message', value: { type: 'get-stats-data', requestId } });
    return { panel, sent, send, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  it.each(['json', 'sqlite'] as const)('renders and exports real Code %s data with original scripts and no database changes', async format => {
    await mkdir(join(directory, '.vscode')); await writeFile(join(directory, '.vscode/settings.json'), JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await writeFile(join(directory, '章节.md'), '# 原稿');
    const now = Date.now(), uuid = 'ab123456-0000-4000-8000-123456789012';
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    const metadata: TrackedFile = { ...createTrackedMetadata({ uuid, filePath: 'C:/desktop/旧工程/章节.md', size: 8, mtime: now, hash: 'original' }),
      writingStats: { totalMillis: 60000, charsAdded: 180, charsDeleted: 0, lastActiveTime: now, sessionsCount: 1, averageCPM: 180,
        sessions: [{ start: now - 60000, end: now }], buckets: [{ start: now - 30000, end: now + 30000, charsAdded: 180 }] }, futureField: { retained: true } };
    await backend.initialize();
    try {
      await backend.saveFileMetadata(uuid, metadata); await backend.savePathMapping('章节.md', uuid); await backend.saveIndex({ futureIndex: true });
      const { buildEmptyWritingProjectSummary, writingDayKey } = await import('@anh/compat-core');
      await backend.saveWritingProjectSummary(buildEmptyWritingProjectSummary(60000, writingDayKey(now - 86400000)));
    } finally { await backend.close(); }
    const databaseBytes = async () => {
      const result: Record<string, string> = {};
      const visit = async (base: string): Promise<void> => { for (const item of await readdir(join(directory, base), { withFileTypes: true })) {
        const path = `${base}/${item.name}`; if (item.isDirectory()) await visit(path); else result[path] = (await readFile(join(directory, path))).toString('base64');
      } };
      await visit('novel-helper/.anh-fsdb'); return result;
    };
    const before = await databaseBytes();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const source = await workspaceApi.openTextDocument(uri('章节.md'));
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue({ document: source } as vscode.TextEditor);
    const f = await timeStatsFixture({ filePath: uri('章节.md').fsPath, sessionStart: now - 30000, isIdle: false });
    try {
      f.send(1); await vi.waitFor(() => expect(f.sent.some(value => value.type === 'time-stats-data' && value.requestId === 1)).toBe(true));
      const data = f.sent.find(value => value.requestId === 1)!;
      expect(data).toMatchObject({ totalMillisAll: 90000, today: { chars: 180, millis: 90000, avgCPM: 120 }, perFileLine: [{ t: now - 30000, cpm: 180 }] });
      expect(await databaseBytes()).toEqual(before);
      const resources = [...f.panel.webview.html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]!);
      expect(resources).toHaveLength(3);
      const originals = ['node_modules/chart.js/dist/chart.umd.js', 'node_modules/chartjs-adapter-date-fns/dist/chartjs-adapter-date-fns.bundle.js', 'media/time-stats.js'];
      for (let index = 0; index < resources.length; index++) {
        const asset = await f.panel.readResource(resources[index]!); expect(asset.mime).toBe('text/javascript');
        expect(new TextDecoder().decode(asset.bytes)).toBe(await readFile(resolve('../andrea-novel-helper', originals[index]!), 'utf8'));
      }
      // Exercise the real Lite quick-pick and original public export command.
      await mkdir(join(directory, `novel-helper/time-stats-${now}.csv`));
      await writeFile(join(directory, `novel-helper/time-stats-${now}-2.csv`), 'keep this');
      const pending = commands.executeCommand<vscode.Uri>('AndreaNovelHelper.exportTimeStatsCSV');
      await vi.waitFor(() => expect(quickInput.value?.items[0]?.label).toBe('当前文件'));
      const picker = quickInput.value!; picker.choose(0); await picker.accept();
      const exported = await pending;
      expect(exported.fsPath).toBe(uri(`novel-helper/time-stats-${now}-3.csv`).fsPath);
      expect(await readFile(exported.fsPath, 'utf8')).toBe('filepath,totalMillis,charsAdded,charsDeleted,lastActiveTime,sessionsCount,averageCPM\n"' + source.fileName.replace(/"/g, '""') + `",60000,180,0,${now},1,180`);
      expect(await readFile(join(directory, `novel-helper/time-stats-${now}-2.csv`), 'utf8')).toBe('keep this');
      const dirtyPath = `novel-helper/time-stats-${now}-4.csv`;
      await writeFile(join(directory, dirtyPath), 'saved');
      const dirtyDocument = await workspaceApi.openTextDocument(uri(dirtyPath));
      const dirtyFile = store.state.openFiles.find(file => file.path === dirtyDocument.fileName)!;
      getMonacoDocument(dirtyFile, 'plaintext').setValue('unsaved idea');
      await rm(join(directory, dirtyPath));
      const next = commands.executeCommand<vscode.Uri>('AndreaNovelHelper.exportTimeStatsCSV');
      await vi.waitFor(() => expect(quickInput.value?.items[0]?.label).toBe('当前文件'));
      const nextPicker = quickInput.value!; nextPicker.choose(0); await nextPicker.accept();
      expect((await next).fsPath).toBe(uri(`novel-helper/time-stats-${now}-5.csv`).fsPath);
      expect(dirtyDocument.getText()).toBe('unsaved idea');
      await expect(readFile(join(directory, dirtyPath))).rejects.toMatchObject({ code: 'ENOENT' });
      const names = await readdir(join(directory, 'novel-helper'));
      const cancelled = commands.executeCommand('AndreaNovelHelper.exportTimeStatsCSV');
      await vi.waitFor(() => expect(quickInput.value?.items[0]?.label).toBe('当前文件'));
      quickInput.value!.cancel(); await cancelled;
      expect(await readdir(join(directory, 'novel-helper'))).toEqual(names);
      expect(await databaseBytes()).toEqual(before);
    } finally { f.dispose(); }
  });
  it('retires a real queued CSV export on a workspace roundtrip without writing', async () => {
    await writeFile(join(directory, '章节.md'), '# 原稿');
    const source = await workspaceApi.openTextDocument(uri('章节.md'));
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue({ document: source } as vscode.TextEditor);
    const f = await timeStatsFixture({ sessionStart: 0, isIdle: true }); let release: (() => void) | undefined;
    try {
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const pending = commands.executeCommand('AndreaNovelHelper.exportTimeStatsCSV');
      const rejected = expect(pending).rejects.toThrow('切换');
      await vi.waitFor(() => expect(quickInput.value?.items[0]?.label).toBe('当前文件'));
      const picker = quickInput.value!; picker.choose(0); await picker.accept();
      store.setRootEntry(null);
      release!(); await gate; release = undefined;
      await rejected;
      await expect(readdir(join(directory, 'novel-helper'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { release?.(); quickInput.value?.cancel(); f.dispose(); }
  });
  it('retires an actual queued database request after leaving and returning to the same workspace', async () => {
    const f = await timeStatsFixture({ sessionStart: 0, isIdle: true }); let release: (() => void) | undefined;
    try {
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      f.send(1); const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
      release!(); await gate; release = undefined; await new Promise<void>(resolve => setImmediate(resolve));
      expect(f.sent).toEqual([]);
    } finally { release?.(); f.dispose(); }
  });
});

describe('standard workspace file open dialog', () => {
  afterEach(() => { quickInput.value?.cancel(); vi.restoreAllMocks(); });
  it('navigates real directories and filters extensions without opening or changing source files', async () => {
    await mkdir(join(directory, '资料 %'));
    await writeFile(join(directory, '资料 %/关系 #.JSON'), '{"原格式":true}'); await writeFile(join(directory, '资料 %/hidden.md'), '正文');
    const pending = codeWindow.showOpenDialog({ canSelectFiles: true, filters: { JSON: ['json'] } });
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('打开文件'));
    expect(quickInput.value!.items.some(item => item.label === '$(arrow-up) ..')).toBe(false);
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(folder) 资料 %/'));
    await vi.waitFor(() => expect(quickInput.value?.items.some(item => item.label === '$(file) 关系 #.JSON')).toBe(true));
    expect(quickInput.value!.items.some(item => item.label.includes('hidden.md'))).toBe(false);
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(file) 关系 #.JSON'));
    expect((await pending)?.map(value => value.toString())).toEqual([uri('资料 %/关系 #.JSON').toString()]);
    expect(store.state.openFiles).toEqual([]); expect(await readFile(join(directory, '资料 %/hidden.md'), 'utf8')).toBe('正文');
  });
  it('honors a default file directory and supports selecting multiple actual files', async () => {
    await mkdir(join(directory, 'nested')); await writeFile(join(directory, 'nested/a.json'), '{}'); await writeFile(join(directory, 'nested/b.json'), '[]');
    const pending = codeWindow.showOpenDialog({ canSelectFiles: true, canSelectMany: true, defaultUri: uri('nested/a.json'), filters: { JSON: ['json'] } });
    await vi.waitFor(() => expect(quickInput.value?.items.some(item => item.label === '$(file) a.json')).toBe(true));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(file) a.json'));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(file) b.json')); await quickInput.value!.accept();
    expect((await pending)?.map(value => value.toString())).toEqual([uri('nested/a.json').toString(), uri('nested/b.json').toString()]);
  });
  it.each(['cancel', 'workspace'] as const)('returns no stale file after %s', async reason => {
    await writeFile(join(directory, 'data.json'), '{}');
    const pending = codeWindow.showOpenDialog({ canSelectFiles: true });
    const outcome = reason === 'workspace' ? expect(pending).rejects.toThrow('工作区已切换') : expect(pending).resolves.toBeUndefined();
    await vi.waitFor(() => expect(quickInput.value?.title).toBe('打开文件'));
    if (reason === 'workspace') { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(file) data.json')); }
    else quickInput.value!.cancel();
    await outcome; expect(store.state.openFiles).toEqual([]);
  });
  it('supports selecting either a subdirectory or a file when canSelectFiles and canSelectFolders are both true', async () => {
    await mkdir(join(directory, '外部资料'));
    await writeFile(join(directory, '外部资料/角色.ojson5'), '[]');
    const pending = codeWindow.showOpenDialog({ canSelectFiles: true, canSelectFolders: true, canSelectMany: false });
    await vi.waitFor(() => expect(quickInput.value?.items.some(item => item.label === '$(folder) 外部资料/')).toBe(true));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(folder) 外部资料/'));
    await vi.waitFor(() => expect(quickInput.value?.items.some(item => item.label.includes('选择当前目录：外部资料'))).toBe(true));
    quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label.includes('选择当前目录：外部资料')));
    expect((await pending)?.map(value => value.toString())).toEqual([uri('外部资料').toString()]);
  });
});

describe('original Code role graph tab in a real Lite workspace', () => {
  beforeEach(() => { vi.stubGlobal('window', browserEventTarget()); updateCodeWindowState(true); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  async function graphFixture() {
    const { registerAnhRelationshipGraph } = await import('../src/anh/relationshipGraph');
    const { registerAnhPreview } = await import('../src/anh/preview');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const context = { extensionUri: Uri.parse('anh-extension://role-graph/'), subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    await codeConfiguration.setRoot(store.state.rootEntry);
    registerAnhPreview(context, { emit: () => Promise.resolve(undefined), renderPlainTextWithProcessor: (_doc: vscode.TextDocument, text: string) => Promise.resolve(text) } as unknown as AnhScriptController);
    registerAnhRelationshipGraph(context); await commands.executeCommand('andrea.openRoleRelationshipGraph');
    const file = store.state.openFiles.find(file => file.webviewType === 'andrea.roleRelationshipGraph')!, panel = codeWebviewPanel(file.webviewId!)!;
    const sent: { command: string; requestId?: number; data?: { nodes: { name: string; sourcePath: string }[]; stats: { roleCount: number; relationshipEdgeCount: number } }; message?: string }[] = [];
    panel.attach(value => sent.push(value as typeof sent[number])); panel.receive({ kind: 'ready' });
    const send = (value: unknown) => panel.receive({ kind: 'message', value });
    return { panel, sent, send, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  it.each(['json', 'sqlite'] as const)('runs all original relationship commands and real file dialogs with a %s database and the same graph table', async format => {
    await mkdir(join(directory, 'novel-helper'));
    const roles = '[{name:"安娜",uuid:"anna"},{name:"贝拉",uuid:"bella"}]';
    const relations = '// original\n[{from:"anna",to:"bella",type:"朋友",strength:0,isDirectional:false}]';
    await writeFile(join(directory, 'novel-helper/roles.ojson5'), roles); await writeFile(join(directory, 'novel-helper/links.rjson5'), relations);
    await writeFile(join(directory, 'scratch.rjson5'), '[]');
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    await backend.initialize(); await backend.saveIndex({ version: '1.0.0+idx1', futureIndex: true }); await backend.close();
    const databaseFiles = async (base: string): Promise<[string, Buffer][]> => {
      const entries = await readdir(base, { withFileTypes: true });
      const result: [string, Buffer][] = [];
      for (const entry of entries) if (entry.isDirectory()) result.push(...await databaseFiles(join(base, entry.name))); else result.push([join(base, entry.name), await readFile(join(base, entry.name))]);
      return result;
    };
    const database = await databaseFiles(join(directory, 'novel-helper/.anh-fsdb'));
    const f = await graphFixture();
    const errors = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showWarningMessage').mockImplementation(() => Promise.resolve('确定') as never);
    const shown: string[] = [];
    vi.spyOn(codeWindow, 'showTextDocument').mockImplementation(async doc => { if (typeof doc === 'string' || !('getText' in doc)) throw new Error('expected a document'); shown.push(doc.getText()); return { document: doc } as vscode.TextEditor; });
    const refresh = async (count: number) => {
      const start = f.sent.length; f.send({ command: 'roleRelationshipGraph.refresh' });
      await vi.waitFor(() => expect(f.sent.slice(start).find(value => value.command === 'roleRelationshipGraph.data')?.data?.stats.relationshipEdgeCount).toBe(count));
    };
    const source = await workspaceApi.openTextDocument(uri('scratch.rjson5'));
    const file = store.state.openFiles.find(file => file.path === source.fileName)!;
    getMonacoDocument(file, source.languageId).setValue('[{from:"anna",to:"bella",type:"同行",metadata:{future:[null,false]}}]');
    vi.spyOn(codeWindow, 'activeTextEditor', 'get').mockReturnValue({ document: source } as vscode.TextEditor);
    try {
      await refresh(1); await commands.executeCommand('andrea.parseCurrentFileRelationships'); await refresh(2);
      await commands.executeCommand('andrea.showRelationshipTable'); expect(shown.at(-1)).toContain('总关系数：2');
      const query = commands.executeCommand('andrea.queryRelationshipsByRole');
      await vi.waitFor(() => expect(quickInput.value?.placeholder).toBe('角色名称')); quickInput.value!.change('安娜'); await quickInput.value!.accept(); await query;
      expect(shown.at(-1)).toContain('找到 2 个相关关系');
      const exporting = commands.executeCommand('andrea.exportRelationships');
      await vi.waitFor(() => expect(quickInput.value?.title).toBe('保存文件')); quickInput.value!.change('relationships.json'); await quickInput.value!.accept(); await exporting;
      const exported = JSON.parse(await readFile(join(directory, 'relationships.json'), 'utf8'));
      expect(exported.relationships).toHaveLength(2); expect(exported.relationships[1][1].metadata.future).toEqual([null, false]);
      await commands.executeCommand('andrea.clearRelationshipTable'); await refresh(0);
      const importing = commands.executeCommand('andrea.importRelationships');
      await vi.waitFor(() => expect(quickInput.value?.title).toBe('打开文件'));
      expect(quickInput.value!.items.some(item => item.label.includes('scratch.rjson5'))).toBe(false);
      quickInput.value!.choose(quickInput.value!.items.findIndex(item => item.label === '$(file) relationships.json')); await importing; await refresh(2);
      expect(errors).not.toHaveBeenCalled();
      expect(await readFile(join(directory, 'scratch.rjson5'), 'utf8')).toBe('[]'); expect(source.isDirty).toBe(true);
      expect(await readFile(join(directory, 'novel-helper/roles.ojson5'), 'utf8')).toBe(roles);
      expect(await readFile(join(directory, 'novel-helper/links.rjson5'), 'utf8')).toBe(relations);
      expect(await databaseFiles(join(directory, 'novel-helper/.anh-fsdb'))).toEqual(database);
    } finally { quickInput.value?.cancel(); f.dispose(); }
  });
  it.each(['cancel', 'workspace', 'library', 'unload'] as const)('keeps original relationship files and graph state when a clear prompt encounters %s', async reason => {
    await mkdir(join(directory, 'novel-helper'));
    await writeFile(join(directory, 'novel-helper/roles.ojson5'), '[{name:"安娜",uuid:"anna"},{name:"贝拉",uuid:"bella"}]');
    const source = '[{from:"安娜",to:"贝拉",type:"朋友"}]'; await writeFile(join(directory, 'novel-helper/links.rjson5'), source);
    const f = await graphFixture(); let release!: (value: string | undefined) => void;
    const prompt = vi.spyOn(codeWindow, 'showWarningMessage').mockImplementation(() => new Promise(resolve => { release = resolve; }) as never);
    vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    try {
      const pending = commands.executeCommand('andrea.clearRelationshipTable'); await vi.waitFor(() => expect(prompt).toHaveBeenCalled());
      if (reason === 'workspace') { const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); }
      if (reason === 'library') window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      if (reason === 'unload') f.dispose();
      release(reason === 'cancel' ? undefined : '确定'); await pending;
      expect(await readFile(join(directory, 'novel-helper/links.rjson5'), 'utf8')).toBe(source);
      if (reason === 'cancel' || reason === 'library') {
        f.send({ command: 'roleRelationshipGraph.refresh' }); await vi.waitFor(() => expect(f.sent.at(-1)?.data?.stats.relationshipEdgeCount).toBe(1));
      }
    } finally { f.dispose(); }
  });
  it.each(['dirty', 'failure', 'workspace'] as const)('protects an original relationship export target after %s interruption', async reason => {
    await mkdir(join(directory, 'novel-helper')); await writeFile(join(directory, 'novel-helper/links.rjson5'), '[{from:"安娜",to:"贝拉",type:"朋友"}]');
    const original = '// existing user file\r\n{"future":true}'; await writeFile(join(directory, 'export.json'), original);
    const f = await graphFixture();
    const errors = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showSaveDialog').mockResolvedValue(uri('export.json'));
    if (reason === 'dirty') {
      const doc = await workspaceApi.openTextDocument(uri('export.json')), file = store.state.openFiles.find(file => file.path === doc.fileName)!;
      getMonacoDocument(file, doc.languageId).setValue('未保存的手机灵感');
    } else {
      const write = Fs.writeText; let first = true;
      vi.spyOn(Fs, 'writeText').mockImplementation(async (...args) => {
        const result = await write(...args);
        if (args[1] === 'export.json' && first) {
          first = false;
          if (reason === 'failure') throw new Error('injected I/O failure');
          const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root);
        }
        return result;
      });
    }
    try {
      await commands.executeCommand('andrea.exportRelationships');
      expect(await readFile(join(directory, 'export.json'), 'utf8')).toBe(original);
      if (reason !== 'workspace') expect(errors).toHaveBeenCalled();
      if (reason === 'dirty') expect(store.state.openFiles.find(file => file.name === 'export.json')?.content).toBe('未保存的手机灵感');
    } finally { f.dispose(); }
  });
  it('shares one relationship table when graph readiness overlaps command hydration', async () => {
    await mkdir(join(directory, 'novel-helper'));
    await writeFile(join(directory, 'novel-helper/roles.ojson5'), '[{name:"安娜",uuid:"anna"},{name:"贝拉",uuid:"bella"}]');
    await writeFile(join(directory, 'novel-helper/links.rjson5'), '[{from:"anna",to:"bella",type:"朋友"}]');
    const f = await graphFixture(); let release: (() => void) | undefined;
    const errors = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    vi.spyOn(codeWindow, 'showTextDocument').mockImplementation(async doc => ({ document: doc }) as vscode.TextEditor);
    vi.spyOn(codeWindow, 'showWarningMessage').mockImplementation(() => Promise.resolve('确定') as never);
    control.beforeRead = entry => entry.name === 'roles.ojson5' ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve();
    try {
      const table = commands.executeCommand('andrea.showRelationshipTable'); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      f.send({ command: 'roleRelationshipGraph.ready' }); control.beforeRead = undefined; release!(); await table;
      await vi.waitFor(() => expect(f.sent.at(-1)?.data?.stats.relationshipEdgeCount).toBe(1));
      await commands.executeCommand('andrea.clearRelationshipTable'); f.send({ command: 'roleRelationshipGraph.refresh' });
      await vi.waitFor(() => expect(f.sent.at(-1)?.data?.stats.relationshipEdgeCount).toBe(0)); expect(errors).not.toHaveBeenCalled();
    } finally { control.beforeRead = undefined; release?.(); f.dispose(); }
  });
  it('reads original role/canvas files into the shared graph, serves original assets and opens a listed source', async () => {
    await mkdir(join(directory, 'novel-helper'));
    const roles = '// 原角色库\r\n{roles:[{name:"安娜",uuid:"anna",type:"主角"},{name:"贝拉",uuid:"bella",type:"配角"}],future:7}';
    const relations = '// 原画布\n{nodes:[{id:"a",text:"安娜",data:{roleUuid:"anna"}},{id:"b",text:"贝拉",data:{roleUuid:"bella"}}],lines:[{id:"link",from:"a",to:"b",text:"相识",data:{type:"朋友",strength:0,isDirectional:false}}],future:true}';
    await writeFile(join(directory, 'novel-helper/roles.ojson5'), roles); await writeFile(join(directory, 'novel-helper/links.rjson5'), relations);
    const f = await graphFixture();
    try {
      f.send({ command: 'roleRelationshipGraph.ready', requestId: 1 });
      await vi.waitFor(() => expect(f.sent.some(value => value.command === 'roleRelationshipGraph.data')).toBe(true));
      expect(f.sent[0]).toMatchObject({ requestId: 1, data: { stats: { roleCount: 2, relationshipEdgeCount: 1 } } });
      expect(f.sent[0]!.data!.nodes.map(node => node.name)).toEqual(['安娜', '贝拉']);
      const js = /<script src="([^"]+)"/.exec(f.panel.webview.html)![1]!, css = /<link rel="stylesheet" href="([^"]+)"/.exec(f.panel.webview.html)![1]!;
      expect(new TextDecoder().decode((await f.panel.readResource(js)).bytes)).toBe(await readFile(resolve('../andrea-novel-helper/src/compat-core/dist/role-relationship-graph/role-relationship-graph.js'), 'utf8'));
      expect(new TextDecoder().decode((await f.panel.readResource(css)).bytes)).toContain('.role-graph-page');
      const oldGroup = store.state.editorGroups.activeGroupId, graphFile = store.state.openFiles.find(file => file.webviewType === 'andrea.roleRelationshipGraph')!;
      const split = store.splitEditorGroup(oldGroup, 'right')!;
      expect(store.getGroupFiles(split).some(file => file.uid === graphFile.uid)).toBe(true);
      const column = f.panel.viewColumn; await commands.executeCommand('andrea.openRoleRelationshipGraph');
      expect(f.panel.viewColumn).toBe(column);
      await vi.waitFor(() => expect(f.sent.length).toBeGreaterThan(1));
      const show = vi.spyOn(codeWindow, 'showTextDocument').mockImplementation(async document => ({ document }) as vscode.TextEditor);
      f.send({ command: 'roleRelationshipGraph.openSource', sourcePath: join(directory, 'private.md') }); expect(show).not.toHaveBeenCalled();
      f.send({ command: 'roleRelationshipGraph.openSource', sourcePath: f.sent[0]!.data!.nodes[0]!.sourcePath });
      await vi.waitFor(() => expect(show).toHaveBeenCalledOnce());
      expect(await readFile(join(directory, 'novel-helper/roles.ojson5'), 'utf8')).toBe(roles); expect(await readFile(join(directory, 'novel-helper/links.rjson5'), 'utf8')).toBe(relations);
      await commands.executeCommand('andrea.openRoleRelationshipGraph'); expect(store.state.openFiles.filter(file => file.webviewType === 'andrea.roleRelationshipGraph')).toHaveLength(1);
    } finally { f.dispose(); }
  });
  it('rejects a real source open that was resolving during a workspace roundtrip', async () => {
    await mkdir(join(directory, 'novel-helper'));
    await writeFile(join(directory, 'novel-helper/roles.ojson5'), '[{name:"安娜",uuid:"anna",type:"主角"}]');
    const f = await graphFixture(); let release: (() => void) | undefined;
    try {
      f.send({ command: 'roleRelationshipGraph.ready' }); await vi.waitFor(() => expect(f.sent[0]?.data?.stats.roleCount).toBe(1));
      const show = vi.spyOn(codeWindow, 'showTextDocument');
      control.beforeRead = entry => entry.name === 'roles.ojson5' ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve();
      f.send({ command: 'roleRelationshipGraph.openSource', sourcePath: f.sent[0]!.data!.nodes[0]!.sourcePath });
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release!(); release = undefined;
      await new Promise<void>(resolve => setImmediate(resolve)); expect(show).not.toHaveBeenCalled(); expect(f.sent).toHaveLength(1);
    } finally { control.beforeRead = undefined; release?.(); f.dispose(); }
  });
});

describe('original Code writing dashboard in a real Lite workspace', () => {
  beforeEach(() => { vi.stubGlobal('window', browserEventTarget()); updateCodeWindowState(true); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('rechecks the Lite transaction guard after creating a dashboard directory and before writing its file', async () => {
    const { ProjectTextTransaction } = await import('../src/services/projectFileTransaction');
    let retired = false; const original = Fs.mkdir;
    vi.spyOn(Fs, 'mkdir').mockImplementation(async (...args) => { const directory = await original(...args); retired = true; return directory; });
    const transaction = new ProjectTextTransaction(store.state.rootEntry!, () => { if (retired) throw new Error('retired'); });
    await expect(transaction.commit(new Map([['novel-helper/dashboard/plan/late.md', 'must not write']]))).rejects.toThrow('retired');
    await expect(readFile(join(directory, 'novel-helper/dashboard/plan/late.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  type Reply = { command: string; requestId?: number; message?: string; data?: Record<string, unknown> };
  async function dashboardFixture() {
    const { registerAnhWritingDashboard } = await import('../src/anh/writingDashboard');
    const { registerAnhPreview } = await import('../src/anh/preview');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const context = { extensionUri: Uri.parse('anh-extension://writing-dashboard/'), subscriptions: [] as vscode.Disposable[], extension: { packageJSON: { version: '0.5.10' } } } as unknown as vscode.ExtensionContext;
    await codeConfiguration.setRoot(store.state.rootEntry);
    registerAnhPreview(context, { emit: () => Promise.resolve(undefined), renderPlainTextWithProcessor: (_doc: vscode.TextDocument, text: string) => Promise.resolve(text) } as unknown as AnhScriptController);
    registerAnhWritingDashboard(context);
    await commands.executeCommand('andrea.openWritingDashboard');
    const file = store.state.openFiles.find(file => file.webviewType === 'andrea.writingDashboard')!, panel = codeWebviewPanel(file.webviewId!)!, sent: Reply[] = [];
    panel.attach(message => sent.push(message as Reply)); panel.receive({ kind: 'ready' });
    const send = (value: unknown) => panel.receive({ kind: 'message', value });
    let sequence = 0;
    const ready = async () => {
      const requestId = ++sequence; send({ command: 'dashboard.ready', requestId });
      await vi.waitFor(() => expect(sent.some(message => message.requestId === requestId)).toBe(true));
      const reply = sent.find(message => message.requestId === requestId)!; expect(reply.command, reply.message).toBe('dashboard.data'); return reply.data!;
    };
    return { context, panel, sent, send, ready, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  it.each(['json', 'sqlite'] as const)('projects real Code %s tracking metadata through the original dashboard and leaves database bytes intact', async format => {
    await mkdir(join(directory, '.vscode')); await writeFile(join(directory, '.vscode/settings.json'), JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await writeFile(join(directory, '章节.md'), '# 原稿');
    const { rebuildTrackingWritingSummaries } = await import('@anh/compat-core');
    const uuid = 'ab123456-0000-4000-8000-123456789012', now = Date.now(), backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    const metadata: TrackedFile = { ...createTrackedMetadata({ uuid, filePath: join(directory, '章节.md'), size: 8, mtime: now, hash: 'original' }),
      wordCountStats: { cjkChars: 1200, asciiChars: 0, words: 0, nonWSChars: 1200, nonWSNoPunct: 1200, total: 1200 },
      writingStats: { totalMillis: 60000, charsAdded: 180, charsDeleted: 0, lastActiveTime: now, sessionsCount: 1, averageCPM: 180, achievedMilestones: [], sessions: [{ start: now - 60000, end: now }], buckets: [{ start: now - 30000, end: now + 30000, charsAdded: 180 }] }, futureField: { retained: true } };
    await backend.initialize();
    try {
      await backend.saveFileMetadata(uuid, metadata); await backend.savePathMapping(metadata.filePath, uuid); await backend.saveIndex({ futureIndex: true });
      const summary = rebuildTrackingWritingSummaries([[uuid, metadata]]); await backend.saveWritingProjectSummary(summary.project); await backend.saveWritingFileSummaryBatch([...summary.files.values()]);
    } finally { await backend.close(); }
    const databaseBytes = async () => {
      const result: Record<string, string> = {};
      const visit = async (base: string): Promise<void> => {
        for (const entry of await readdir(join(directory, base), { withFileTypes: true })) {
          const path = `${base}/${entry.name}`;
          if (entry.isDirectory()) await visit(path);
          else result[path] = (await readFile(join(directory, path))).toString('base64');
        }
      };
      await visit('novel-helper/.anh-fsdb'); return result;
    };
    const before = await databaseBytes();
    const f = await dashboardFixture();
    try {
      const state = await f.ready(); expect(state.profile).toMatchObject({ wordCount: 1200, noteCount: 1 }); expect(state.logs).toMatchObject([{ title: '章节.md', tag: '写作' }]);
      expect(state.writingStats).toMatchObject({ ready: true, overview: { totalMillisAll: 60000, filesWithWritingStats: 1 } }); expect(state.heatmapData).toHaveLength(1);
      expect(await databaseBytes()).toEqual(before);
      const js = /<script src="([^"]+)"/.exec(f.panel.webview.html)![1]!, css = /<link rel="stylesheet" href="([^"]+)"/.exec(f.panel.webview.html)![1]!;
      expect((await f.panel.readResource(js)).bytes.length).toBeGreaterThan(1000); expect(new TextDecoder().decode((await f.panel.readResource(css)).bytes)).toContain('.dashboard-window');
      await commands.executeCommand('andrea.openWritingDashboardWidget', 'quadrant'); expect(store.state.openFiles.some(file => file.webviewType === 'andrea.writingDashboard.quadrant')).toBe(true);
    } finally { f.dispose(); }
  });
  it('saves the shared JSON5 source and refreshes clean editor buffers without losing comments or layout fields', async () => {
    await mkdir(join(directory, 'novel-helper/dashboard/plan'), { recursive: true });
    const original = '\uFEFF// 共用任务\r\n[{id:"a",title:"电脑任务",future:0xF}]\r\n';
    await writeFile(join(directory, 'novel-helper/dashboard/tasks.json5'), original); await writeFile(join(directory, 'novel-helper/dashboard/layout.json'), '{"future":{"keep":true}}');
    const f = await dashboardFixture();
    try {
      const state = await f.ready(), document = await workspaceApi.openTextDocument(uri('novel-helper/dashboard/tasks.json5'));
      f.send({ command: 'dashboard.save', requestId: 100, data: { ...state, tasks: [{ ...(state.tasks as Record<string, unknown>[])[0], title: '手机灵感' }] }, changedKeys: ['tasks'] });
      await vi.waitFor(() => expect(f.sent.some(item => item.command === 'dashboard.data' && item.requestId === 100)).toBe(true));
      const after = await readFile(join(directory, 'novel-helper/dashboard/tasks.json5'), 'utf8'); expect(after).toContain('// 共用任务'); expect(after).toContain('0xF'); expect(document.getText()).toBe(after); expect(document.isDirty).toBe(false);
      expect(await readFile(join(directory, 'novel-helper/dashboard/layout.json'), 'utf8')).toBe('{"future":{"keep":true}}');
    } finally { f.dispose(); }
  });
  it('protects dirty tasks and refuses an actual queued save after a workspace roundtrip', async () => {
    await mkdir(join(directory, 'novel-helper/dashboard'), { recursive: true }); const path = 'novel-helper/dashboard/tasks.json5'; await writeFile(join(directory, path), '[]');
    const f = await dashboardFixture(); let release: (() => void) | undefined;
    try {
      const state = await f.ready(), document = await workspaceApi.openTextDocument(uri(path)), file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, 'jsonc'); model.setValue('// 尚未保存\n[]');
      f.send({ command: 'dashboard.save', requestId: 100, data: { ...state, tasks: [{ id: 'late', title: '覆盖' }] }, changedKeys: ['tasks'] });
      await vi.waitFor(() => expect(f.sent.some(item => item.command === 'dashboard.error' && item.requestId === 100)).toBe(true)); expect(await readFile(join(directory, path), 'utf8')).toBe('[]'); expect(document.getText()).toBe('// 尚未保存\n[]');
      model.setValue('[]');
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      f.send({ command: 'dashboard.save', requestId: 101, data: { ...state, tasks: [{ id: 'late', title: '迟到' }] }, changedKeys: ['tasks'] });
      await Promise.resolve(); const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release!(); await gate; release = undefined;
      await new Promise<void>(resolve => setImmediate(resolve)); expect(await readFile(join(directory, path), 'utf8')).toBe('[]'); expect(f.sent.some(item => item.requestId === 101 && item.command === 'dashboard.data')).toBe(false);
    } finally { release?.(); f.dispose(); }
  });
});

describe('original package resource creation in the real Lite workspace', () => {
  beforeEach(() => { vi.stubGlobal('window', browserEventTarget()); updateCodeWindowState(true); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('supports the standard asRelativePath workspace-name argument without altering URI filename bytes', () => {
    const resource = uri('章节/Idea%#.md');
    expect(workspaceApi.asRelativePath(resource)).toBe('章节/Idea%#.md');
    expect(workspaceApi.asRelativePath(resource, false)).toBe('章节/Idea%#.md');
    expect(workspaceApi.asRelativePath(resource, true)).toBe('Book/章节/Idea%#.md');
    const outside = Uri.file(join(directory, '..', 'Other.md'));
    expect(workspaceApi.asRelativePath(outside, true)).toBe(outside.fsPath);
  });
  async function setupResources(format: 'json' | 'sqlite') {
    await mkdir(join(directory, '.vscode')); await writeFile(join(directory, '.vscode/settings.json'), JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await mkdir(join(directory, 'novel-helper'));
    await writeFile(join(directory, '正文.md'), '手机记录，回家接续');
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    await backend.initialize();
    const metadata = { ...createTrackedMetadata({ uuid: 'original-doc', filePath: '正文.md', size: 20, mtime: 1, hash: 'original' }), future: { keep: true }, writingStats: { totalMillis: 60000, charsAdded: 90, charsDeleted: 3, lastActiveTime: 1, sessionsCount: 1, averageCPM: 90 } };
    try { await backend.saveFileMetadata('original-doc', metadata); await backend.savePathMapping('正文.md', 'original-doc'); await backend.saveIndex({ futureIndex: true }); } finally { await backend.close(); }
    await codeConfiguration.setRoot(store.state.rootEntry);
    const { registerAnhResourceCreation } = await import('../src/anh/resourceCreation');
    const { registerAnhFileOperations } = await import('../src/anh/fileOperations');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    context.subscriptions.push(registerAnhFileOperations()); registerAnhResourceCreation(context);
    vi.spyOn(codeWindow, 'showTextDocument').mockResolvedValue({} as vscode.TextEditor);
    vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    const error = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    return { context, error, metadata, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  it.each(['json', 'sqlite'] as const)('creates Code-readable libraries, structured resources and regex settings with the original %s database', async format => {
    const f = await setupResources(format);
    const input = vi.spyOn(codeWindow, 'showInputBox'), pick = vi.spyOn(codeWindow, 'showQuickPick');
    const { parseRoleResource } = await import('../src/services/roleCompatibility');
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    try {
      for (const extension of ['json5', 'txt', 'md', 'csv', 'toml']) {
        for (const [command, keyword] of [['createCharacterGallery', 'role'], ['createSensitiveWords', 'sensitive'], ['createVocabulary', 'vocab']]) {
          input.mockResolvedValueOnce(`手机-${extension}`); pick.mockResolvedValueOnce(extension as never);
          const result = await commands.executeCommand<vscode.Uri>(`AndreaNovelHelper.${command}`);
          expect(result, f.error.mock.calls.map(call => call[0]).join('\n')).toBeDefined();
          const filename = `手机-${extension}_${keyword}.${extension}`;
          const text = await readFile(join(directory, 'novel-helper', filename), 'utf8');
          const parsed = parseRoleResource(text, filename);
          expect(parsed.kind).toBe('role'); if (extension !== 'txt') expect(parsed.roles.length).toBeGreaterThan(0);
        }
      }
      for (const [command, extension, expectedKind] of [['createRoleFile', 'ojson5', 'role'], ['createRelationshipFile', 'rjson5', 'relationship'], ['createTimelineFile', 'tjson5', 'timeline']] as const) {
        const name = extension === 'ojson5' ? '结构化%2F #' : '结构化';
        input.mockResolvedValueOnce(name);
        const result = await commands.executeCommand<vscode.Uri>(`AndreaNovelHelper.${command}`);
        expect(result, f.error.mock.calls.map(call => call[0]).join('\n')).toBeDefined();
        const filename = `${name}.${extension}`, text = await readFile(join(directory, 'novel-helper', filename), 'utf8');
        const parsed = parseRoleResource(text, filename); expect(parsed.kind).toBe(expectedKind);
        if (extension === 'ojson5') expect(parsed.roles[0]!.uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-7/);
      }
      input.mockResolvedValueOnce('对话'); pick.mockResolvedValueOnce('json5' as never);
      const regex = await commands.executeCommand<vscode.Uri>('AndreaNovelHelper.createRegexPatterns'); expect(regex).toBeDefined();
      const library = await loadRoleLibrarySnapshot(store.state.rootEntry!); expect(library.issues).toEqual([]); expect(library.roles.some(role => role.name === '示例角色')).toBe(true);
      expect(f.error).not.toHaveBeenCalled();
      const { snapshot } = await readTrackingDatabase(store.state.rootEntry!); expect(snapshot.files['original-doc']).toEqual(f.metadata); expect(snapshot.index.futureIndex).toBe(true);
      expect(await readFile(join(directory, '正文.md'), 'utf8')).toBe('手机记录，回家接续');
    } finally { f.dispose(); }
  });
  it.each(['json', 'sqlite'] as const)('runs the original package tree, resource menu target and navigation with the original %s database', async format => {
    const f = await setupResources(format);
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    const state = new Map<string, unknown>(); Object.assign(f.context, { workspaceState: { get: (key: string, fallback: unknown) => state.get(key) ?? fallback, update: async (key: string, value: unknown) => { state.set(key, value); } } });
    const { registerAnhPackageTree } = await import('../src/anh/packageTree');
    const { invalidateAnhRoleLibrary } = await import('../src/anh/roleLibrary');
    const original = '// 来自 Code\r\n{roles:[{name:"手机角色",uuid:"same-role",future:{nested:["保留"]}}],futureSchema:true}\r\n';
    await writeFile(join(directory, 'novel-helper/角色%2F #.ojson5'), original);
    await mkdir(join(directory, '外部库')); await writeFile(join(directory, '外部库/资料.ojson5'), '[{name:"外部人物",uuid:"external-role"}]');
    await writeFile(join(directory, 'project-config.json5'), '{includes:[{path:"外部库",recursive:true}],futureProject:{keep:true}}');
    await mkdir(join(directory, 'novel-helper/comments')); await writeFile(join(directory, 'novel-helper/comments/hidden.md'), '批注');
    const snapshotFiles = async () => {
      const result: Record<string, string> = {};
      const walk = async (base: string) => { for (const entry of await readdir(join(directory, base), { withFileTypes: true })) { const path = `${base}/${entry.name}`; if (entry.isDirectory()) await walk(path); else result[path] = (await readFile(join(directory, path))).toString('base64'); } };
      await walk('novel-helper/.anh-fsdb'); return result;
    };
    invalidateAnhRoleLibrary(); const originalDatabase = await snapshotFiles(), beforeTrees = codeTreeViews.value.length;
    const tree = registerAnhPackageTree(f.context)!;
    try {
      const actual = codeTreeViews.value.find(view => view.id === 'packageManagerView')!; await actual.refresh();
      expect(actual.error).toBe(''); expect(actual.roots.map(node => node.item.contextValue)).toEqual(['commonFeaturesRoot', 'projectSettingsFilesRoot', 'externalRoleFolder', 'package']);
      const book = actual.roots.find(node => node.item.contextValue === 'package')!; await actual.toggle(book, true);
      expect(book.error).toBe(''); expect(book.children!.map(node => node.item.label)).not.toContain('comments'); expect(book.children!.map(node => node.item.label)).not.toContain('.anh-fsdb');
      const resource = book.children!.find(node => node.item.label === '角色%2F #.ojson5')!; expect(resource.item.description).toBe('1 个角色');
      await actual.toggle(resource, true); expect(resource.children![0]!.item).toMatchObject({ contextValue: 'roleNode', command: { command: 'AndreaNovelHelper.openRoleSource' } });
      expect(tree.provider.getParent(resource.children![0]!.element as never)).toBe(resource.element);
      const configs = actual.roots.find(node => node.item.contextValue === 'projectSettingsFilesRoot')!; await actual.toggle(configs, true);
      expect(configs.children!.map(node => node.item.contextValue)).toEqual(['missingProjectConfigFile', 'projectConfigFile']);
      state.set('andrea.roleJson5.perFileOpen', { [uri('novel-helper/角色%2F #.ojson5').fsPath]: false });
      await commands.executeCommand('AndreaNovelHelper.openFile', resource.element); expect(codeWindow.showTextDocument).toHaveBeenCalled();
      expect(await snapshotFiles()).toEqual(originalDatabase); expect(await readFile(join(directory, 'novel-helper/角色%2F #.ojson5'), 'utf8')).toBe(original);
      const input = vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('手机新角色');
      const created = await commands.executeCommand<vscode.Uri>('AndreaNovelHelper.createRoleFile', resource.element);
      expect(created.path).toBe(uri('novel-helper/手机新角色.ojson5').path); expect(input).toHaveBeenCalledOnce();
      await actual.refresh(); const refreshedBook = actual.roots.find(node => node.item.contextValue === 'package')!; await actual.toggle(refreshedBook, true);
      const added = refreshedBook.children!.find(node => node.item.label === '手机新角色.ojson5')!; expect(added.item.description).toBe('1 个角色');
      expect(await commands.executeCommand('AndreaNovelHelper.package.revealPath', created, { silent: true })).toBe(true);
      const { snapshot } = await readTrackingDatabase(store.state.rootEntry!); expect(snapshot.files['original-doc']).toEqual(f.metadata); expect(snapshot.index.futureIndex).toBe(true);
      expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe('{includes:[{path:"外部库",recursive:true}],futureProject:{keep:true}}');
      expect(f.error).not.toHaveBeenCalled();
    } finally { f.dispose(); expect(codeTreeViews.value.length).toBe(beforeTrees); }
  });
  async function setupClipboard(format: 'json' | 'sqlite') {
    const f = await setupResources(format);
    Object.assign(f.context, { workspaceState: { get: (_key: string, fallback: unknown) => fallback, update: async () => {} } });
    const { registerAnhPackageTree } = await import('../src/anh/packageTree');
    const { invalidateAnhRoleLibrary } = await import('../src/anh/roleLibrary');
    invalidateAnhRoleLibrary(); return { ...f, tree: registerAnhPackageTree(f.context)! };
  }
  it.each(['json', 'sqlite'] as const)('runs original package management with nested UUIDs, history, order, comments and dirty protection in %s', async format => {
    const f = await setupClipboard(format), root = store.state.rootEntry!;
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    const { createOrderModel, readOrderDocument, WORD_COUNT_ORDER_PATH } = await import('../src/anh/wordCountOrderDocument');
    const source = '// 原 Code\r\n[{name:"角色",uuid:"same-role",future:{retain:true}}]\r\n';
    await mkdir(join(directory, 'novel-helper/资料')); await writeFile(join(directory, 'novel-helper/资料/原角色.ojson5'), source);
    const metadata = { ...f.metadata, uuid: 'nested-role', filePath: 'novel-helper/资料/原角色.ojson5' };
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } }); await backend.initialize();
    try {
      await backend.saveFileMetadata('nested-role', metadata); await backend.savePathMapping('novel-helper/资料/原角色.ojson5', 'nested-role');
      await backend.saveFileMetadata('nested-dir', createTrackedMetadata({ uuid: 'nested-dir', filePath: 'novel-helper/资料', size: 0, mtime: 1, hash: '', isDirectory: true })); await backend.savePathMapping('novel-helper/资料', 'nested-dir');
      await backend.saveIndex((await backend.loadIndex()) ?? {});
    } finally { await backend.close(); }
    const initial = (await readTrackingDatabase(root)).snapshot, order = createOrderModel(root, null, initial).model;
    order.toggleManual(uri('novel-helper/资料').fsPath); order.setIndex(uri('novel-helper/资料').fsPath, 20); order.setIndex(uri('novel-helper/资料/原角色.ojson5').fsPath, 30);
    const directoryId = Object.values(order.snapshot().dirUuidMap)[0]!; await writeFile(join(directory, WORD_COUNT_ORDER_PATH), JSON.stringify(order.snapshot()));
    await mkdir(join(directory, 'novel-helper/comments')); const comments = '{"docUuid":"nested-role","threadIds":["thread"],"future":true}\r\n'; await writeFile(join(directory, 'novel-helper/comments/nested-role.json'), comments);
    const input = vi.spyOn(codeWindow, 'showInputBox'), warning = vi.spyOn(codeWindow, 'showWarningMessage').mockResolvedValue('Yes' as never), events: string[] = [];
    const subscriptions = [workspaceApi.onDidCreateFiles(() => { events.push('create'); }), workspaceApi.onDidRenameFiles(() => { events.push('rename'); }), workspaceApi.onDidDeleteFiles(() => { events.push('delete'); })];
    try {
      const view = codeTreeViews.value.find(view => view.id === 'packageManagerView')!; await view.refresh(); const book = view.roots.find(node => node.item.contextValue === 'package')!;
      input.mockResolvedValueOnce('手机子包'); await commands.executeCommand('AndreaNovelHelper.createSubPackage', book.element); expect((await readdir(join(directory, 'novel-helper')))).toContain('手机子包');
      const document = await workspaceApi.openTextDocument(uri('novel-helper/资料/原角色.ojson5')), file = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(file, 'plaintext'); model.setValue('未保存的手机角色灵感');
      input.mockResolvedValueOnce('改名%2F #'); await commands.executeCommand('AndreaNovelHelper.renamePackage', uri('novel-helper/资料/原角色.ojson5'));
      input.mockResolvedValueOnce('人物库'); await commands.executeCommand('AndreaNovelHelper.renamePackage', uri('novel-helper/资料'));
      const moved = (await readTrackingDatabase(root)).snapshot;
      expect(moved.pathMappings['novel-helper/人物库/改名%2F #.ojson5']).toBe('nested-role'); expect(moved.pathMappings['novel-helper/人物库']).toBe('nested-dir');
      expect(moved.files['nested-role']).toMatchObject({ writingStats: metadata.writingStats, future: metadata.future }); expect(moved.index.futureIndex).toBe(true);
      const movedOrder = (await readOrderDocument(root, moved)).model; expect(movedOrder.isManual(uri('novel-helper/人物库').fsPath)).toBe(true); expect(movedOrder.getIndex(uri('novel-helper/人物库/改名%2F #.ojson5').fsPath)).toBe(30);
      expect(file.path.replace(/\\/g, '/').toLowerCase()).toBe(uri('novel-helper/人物库/改名%2F #.ojson5').fsPath.replace(/\\/g, '/').toLowerCase()); expect(document.getText()).toBe('未保存的手机角色灵感');
      await commands.executeCommand('AndreaNovelHelper.deleteNode', uri('novel-helper/人物库')); expect(f.error.mock.calls.at(-1)?.[0]).toContain('请先保存'); expect(await readFile(join(directory, 'novel-helper/人物库/改名%2F #.ojson5'), 'utf8')).toBe(source);
      model.setValue(source); f.error.mockClear(); await commands.executeCommand('AndreaNovelHelper.deleteNode', uri('novel-helper/人物库'));
      expect(warning).toHaveBeenCalled(); expect(await readdir(join(directory, 'novel-helper'))).not.toContain('人物库'); expect(store.state.openFiles.some(open => open === file)).toBe(false);
      const deleted = (await readTrackingDatabase(root)).snapshot; expect(deleted.pathMappings['novel-helper/人物库/改名%2F #.ojson5']).toBeUndefined(); expect(deleted.pathMappings['novel-helper/人物库']).toBeUndefined(); expect(deleted.files['original-doc']).toEqual(f.metadata);
      const deletedOrder = (await readOrderDocument(root, deleted)).model.snapshot(); expect(deletedOrder.indexes['f:nested-role']).toBeUndefined(); expect(deletedOrder.indexes['d:' + directoryId]).toBeUndefined();
      expect(await readFile(join(directory, 'novel-helper/comments/nested-role.json'), 'utf8')).toBe(comments); expect(events).toEqual(['create', 'rename', 'rename', 'delete']); expect(f.error).not.toHaveBeenCalled();
    } finally { subscriptions.forEach(item => item.dispose()); f.dispose(); }
  });
  it.each(['json', 'sqlite'] as const)('uses original project/settings keyword naming and rolls back a refused package rename in %s', async format => {
    const f = await setupClipboard(format), root = store.state.rootEntry!;
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase'), { registerWorkspaceFileParticipant } = await import('../src/services/workspaceFileOperations');
    const before = (await readTrackingDatabase(root)).snapshot, text = '// Code\r\n[{name:"未知字段",future:true}]\r\n';
    await writeFile(join(directory, 'project-config.json5'), '{characterFileKeywords:["专有角色"]}'); await writeFile(join(directory, 'novel-helper/主要_专有角色.JSON5'), text);
    const input = vi.spyOn(codeWindow, 'showInputBox'), pick = vi.spyOn(codeWindow, 'showQuickPick').mockResolvedValue('角色' as never);
    let fail = true; const failure = registerWorkspaceFileParticipant(async (_operation, perform) => { await perform(); if (fail) throw new Error('rename commit refused'); });
    try {
      input.mockResolvedValueOnce('回家续写'); await commands.executeCommand('AndreaNovelHelper.renamePackage', uri('novel-helper/主要_专有角色.JSON5'));
      expect(input.mock.calls[0]![0]).toMatchObject({ value: '主要' }); expect(f.error.mock.calls.at(-1)?.[0]).toContain('rename commit refused');
      expect(await readFile(join(directory, 'novel-helper/主要_专有角色.JSON5'), 'utf8')).toBe(text); expect(await readFile(join(directory, 'novel-helper/回家续写_专有角色.json5')).catch(() => null)).toBeNull(); expect((await readTrackingDatabase(root)).snapshot).toEqual(before);
      fail = false; f.error.mockClear(); input.mockResolvedValueOnce('回家续写'); await commands.executeCommand('AndreaNovelHelper.renamePackage', uri('novel-helper/主要_专有角色.JSON5'));
      expect(pick).toHaveBeenCalledTimes(2); expect(await readFile(join(directory, 'novel-helper/回家续写_专有角色.json5'), 'utf8')).toBe(text); expect(f.error).not.toHaveBeenCalled();
    } finally { failure.dispose(); f.dispose(); }
  });
  it('retires an accepted subpackage creation in the actual editor mutation queue on a workspace roundtrip', async () => {
    const f = await setupClipboard('sqlite'), root = store.state.rootEntry!, operations = await import('../src/services/codeWorkspaceEdits'), publish = operations.performCodeWorkspaceFileGesture;
    let queued = false, release!: () => void; vi.spyOn(operations, 'performCodeWorkspaceFileGesture').mockImplementation((...args) => { queued = true; return publish(...args); });
    vi.spyOn(codeWindow, 'showInputBox').mockResolvedValue('迟到子包');
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const pending = commands.executeCommand('AndreaNovelHelper.createSubPackage', uri('novel-helper'));
    try { await vi.waitFor(() => expect(queued).toBe(true)); store.setRootEntry(null); store.setRootEntry(root); }
    finally { release(); await gate; await pending; f.dispose(); }
    expect(await readdir(join(directory, 'novel-helper'))).not.toContain('迟到子包'); expect(f.error).not.toHaveBeenCalled();
  });
  it.each(['json', 'sqlite'] as const)('preserves original identities, history, comments, order and dirty tabs through package copy/cut in %s', async format => {
    const f = await setupClipboard(format), root = store.state.rootEntry!;
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    const { createOrderModel, readOrderDocument, WORD_COUNT_ORDER_PATH } = await import('../src/anh/wordCountOrderDocument');
    const original = (await readTrackingDatabase(root)).snapshot, order = createOrderModel(root, null, original).model;
    order.toggleManual(uri('').fsPath); order.setIndex(uri('正文.md').fsPath, 70);
    await writeFile(join(directory, WORD_COUNT_ORDER_PATH), JSON.stringify(order.snapshot()));
    await mkdir(join(directory, 'novel-helper/comments')); const comments = '{"docUuid":"original-doc","future":true,"threadIds":["same-thread"]}\r\n';
    await writeFile(join(directory, 'novel-helper/comments/original-doc.json'), comments);
    const events: string[] = [], subscriptions = [workspaceApi.onWillCreateFiles(() => { events.push('willCreate'); }), workspaceApi.onDidCreateFiles(() => { events.push('didCreate'); }),
      workspaceApi.onWillRenameFiles(() => { events.push('willRename'); }), workspaceApi.onDidRenameFiles(() => { events.push('didRename'); })];
    try {
      const document = await workspaceApi.openTextDocument(uri('正文.md')), file = store.state.openFiles.find(file => file.path === document.fileName)!;
      getMonacoDocument(file, 'markdown').setValue('尚未保存的灵感');
      await commands.executeCommand('AndreaNovelHelper.package.copy', uri('正文.md')); await commands.executeCommand('AndreaNovelHelper.package.paste'); await commands.executeCommand('AndreaNovelHelper.package.paste');
      expect(await readFile(join(directory, 'novel-helper/正文.md'), 'utf8')).toBe('手机记录，回家接续');
      expect(await readFile(join(directory, 'novel-helper/正文 (1).md'), 'utf8')).toBe('手机记录，回家接续');
      const copied = (await readTrackingDatabase(root)).snapshot, copyUuid = copied.pathMappings['novel-helper/正文.md']!;
      expect(copyUuid).toBeDefined(); expect(copyUuid).not.toBe('original-doc'); expect(copied.files[copyUuid]!.writingStats).toBeUndefined();
      expect(copied.files['original-doc']).toEqual(f.metadata); expect(copied.index.futureIndex).toBe(true);
      expect((await readOrderDocument(root, copied)).model.getIndex(uri('novel-helper/正文.md').fsPath)).toBeUndefined();
      await commands.executeCommand('AndreaNovelHelper.package.cut', uri('正文.md')); await commands.executeCommand('AndreaNovelHelper.package.paste'); await commands.executeCommand('AndreaNovelHelper.package.paste');
      const moved = (await readTrackingDatabase(root)).snapshot;
      expect(moved.pathMappings['正文.md']).toBeUndefined(); expect(moved.pathMappings['novel-helper/正文 (2).md']).toBe('original-doc');
      expect(moved.files['original-doc']).toMatchObject({ writingStats: f.metadata.writingStats, future: f.metadata.future });
      expect((await readOrderDocument(root, moved)).model.getIndex(uri('novel-helper/正文 (2).md').fsPath)).toBe(70);
      expect(file.path.replace(/\\/g, '/').toLowerCase()).toBe(uri('novel-helper/正文 (2).md').fsPath.replace(/\\/g, '/').toLowerCase()); expect(document.getText()).toBe('尚未保存的灵感');
      expect(await readFile(join(directory, 'novel-helper/正文 (2).md'), 'utf8')).toBe('手机记录，回家接续'); expect(await readFile(join(directory, '正文.md')).catch(() => null)).toBeNull();
      expect(await readFile(join(directory, 'novel-helper/comments/original-doc.json'), 'utf8')).toBe(comments);
      expect(events).toEqual(['willCreate', 'didCreate', 'willCreate', 'didCreate', 'willRename', 'didRename']); expect(f.error).not.toHaveBeenCalled();
    } finally { subscriptions.forEach(item => item.dispose()); f.dispose(); }
  });
  it.each(['json', 'sqlite'] as const)('rolls back a failed package move and retries the retained cut with literal nested resources in %s', async format => {
    const f = await setupClipboard(format), root = store.state.rootEntry!;
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    const { registerWorkspaceFileParticipant } = await import('../src/services/workspaceFileOperations');
    const before = (await readTrackingDatabase(root)).snapshot, source = '// Code\r\n[{name:"角色",future:{unknown:true}}]\r\n';
    await mkdir(join(directory, 'novel-helper/资料.v1')); await writeFile(join(directory, 'novel-helper/资料.v1/角色%2F #.ojson5'), source);
    let fail = true; const failure = registerWorkspaceFileParticipant(async (_operation, perform) => { await perform(); if (fail) throw new Error('publication refused'); });
    try {
      await commands.executeCommand('AndreaNovelHelper.package.cut', uri('正文.md')); await commands.executeCommand('AndreaNovelHelper.package.paste');
      expect(f.error.mock.calls.at(-1)?.[0]).toContain('publication refused'); expect(await readFile(join(directory, '正文.md'), 'utf8')).toBe('手机记录，回家接续');
      expect(await readFile(join(directory, 'novel-helper/正文.md')).catch(() => null)).toBeNull(); expect((await readTrackingDatabase(root)).snapshot).toEqual(before);
      fail = false; f.error.mockClear(); await commands.executeCommand('AndreaNovelHelper.package.paste');
      expect((await readTrackingDatabase(root)).snapshot.pathMappings['novel-helper/正文.md']).toBe('original-doc');
      await commands.executeCommand('AndreaNovelHelper.package.copy', uri('novel-helper/资料.v1')); await commands.executeCommand('AndreaNovelHelper.package.paste');
      expect(await readFile(join(directory, 'novel-helper/资料 (1).v1/角色%2F #.ojson5'), 'utf8')).toBe(source);
      expect(f.error).not.toHaveBeenCalled();
    } finally { failure.dispose(); f.dispose(); }
  });
  it('retires a package paste waiting in the actual editor mutation queue after a workspace roundtrip', async () => {
    const f = await setupClipboard('sqlite'), root = store.state.rootEntry!;
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase'), before = (await readTrackingDatabase(root)).snapshot;
    const operations = await import('../src/services/codeWorkspaceEdits'), publish = operations.performCodeWorkspaceFileGesture;
    let queued = false, release!: () => void;
    vi.spyOn(operations, 'performCodeWorkspaceFileGesture').mockImplementation((...args) => { queued = true; return publish(...args); });
    await commands.executeCommand('AndreaNovelHelper.package.copy', uri('正文.md'));
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const pending = commands.executeCommand('AndreaNovelHelper.package.paste');
    try { await vi.waitFor(() => expect(queued).toBe(true)); store.setRootEntry(null); store.setRootEntry(root); }
    finally { release(); await gate; await pending; f.dispose(); }
    expect(await readFile(join(directory, 'novel-helper/正文.md')).catch(() => null)).toBeNull(); expect((await readTrackingDatabase(root)).snapshot).toEqual(before); expect(f.error).not.toHaveBeenCalled();
  });
  it('completes a real package TreeView drop through its standard drag adapter and refresh listeners', async () => {
    const f = await setupClipboard('json'), root = store.state.rootEntry!;
    const { DataTransfer, DataTransferItem } = await import('@anh/compat-core'), { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    const view = codeTreeViews.value.find(view => view.id === 'packageManagerView')!;
    try {
      await view.refresh(); const book = view.roots.find(node => node.item.contextValue === 'package')!;
      const transfer = new DataTransfer(); transfer.set('text/uri-list', new DataTransferItem(uri('正文.md').toString()));
      await view.drop(book, transfer);
      expect(await readFile(join(directory, 'novel-helper/正文.md'), 'utf8')).toBe('手机记录，回家接续');
      expect(await readFile(join(directory, '正文.md')).catch(() => null)).toBeNull();
      expect((await readTrackingDatabase(root)).snapshot.pathMappings['novel-helper/正文.md']).toBe('original-doc'); expect(f.error).not.toHaveBeenCalled();
      await commands.executeCommand('AndreaNovelHelper.package.paste'); expect(await readFile(join(directory, 'novel-helper/正文 (1).md')).catch(() => null)).toBeNull();
    } finally { f.dispose(); }
  });
  it('retires a real package resource read across a workspace roundtrip and cleans its view/commands', async () => {
    const f = await setupResources('json'); Object.assign(f.context, { workspaceState: { get: (_key: string, fallback: unknown) => fallback, update: async () => {} } });
    await writeFile(join(directory, 'novel-helper/role.ojson5'), '[{name:"迟到角色"}]');
    const { registerAnhPackageTree } = await import('../src/anh/packageTree'), { invalidateAnhRoleLibrary } = await import('../src/anh/roleLibrary');
    invalidateAnhRoleLibrary(); let release!: () => void, entered = false;
    const gate = new Promise<void>(resolve => { release = resolve; });
    control.beforeRead = async entry => { if (entry.name === 'role.ojson5') { entered = true; await gate; } };
    const baseline = codeTreeViews.value.map(tree => tree.id), tree = registerAnhPackageTree(f.context)!;
    try {
      const pending = tree.provider.getChildren(); await vi.waitFor(() => expect(entered).toBe(true));
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release(); expect(await pending).toEqual([]);
      expect(await tree.provider.getChildren()).toEqual([]); expect(await commands.executeCommand('AndreaNovelHelper.openFile', uri('novel-helper/role.ojson5'))).toBeUndefined();
      expect(codeWindow.showTextDocument).not.toHaveBeenCalled();
    } finally { release(); control.beforeRead = undefined; f.dispose(); expect(codeTreeViews.value.map(tree => tree.id)).toEqual(baseline); }
  });
  it('refuses an existing structured resource and cancels a queued create across a workspace roundtrip', async () => {
    const f = await setupResources('json'); let release: (() => void) | undefined, gate: Promise<void> | undefined;
    const input = vi.spyOn(codeWindow, 'showInputBox');
    try {
      await writeFile(join(directory, 'novel-helper/原角色.ojson5'), '[{name:"原角色",future:true}]');
      input.mockResolvedValueOnce('原角色'); await commands.executeCommand('AndreaNovelHelper.createRoleFile');
      expect(f.error.mock.calls.at(-1)?.[0]).toContain('已存在'); expect(await readFile(join(directory, 'novel-helper/原角色.ojson5'), 'utf8')).toBe('[{name:"原角色",future:true}]'); f.error.mockClear();
      const operations = await import('../src/services/codeWorkspaceEdits'), publish = operations.performCodeWorkspaceFileGesture; let queued = false;
      vi.spyOn(operations, 'performCodeWorkspaceFileGesture').mockImplementation((...args) => { queued = true; return publish(...args); });
      input.mockImplementationOnce(async () => {
        gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function')); return '迟到';
      });
      const pending = commands.executeCommand('AndreaNovelHelper.createRoleFile'); await vi.waitFor(() => expect(queued).toBe(true));
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release!(); await gate; release = undefined; await pending;
      expect(await readFile(join(directory, 'novel-helper/迟到.ojson5')).catch(() => null)).toBeNull(); expect(f.error).not.toHaveBeenCalled();
    } finally { release?.(); await gate; f.dispose(); }
  });
  it.each(['json', 'sqlite'] as const)('runs real external resource scan report, lossless includes add/list/remove, dirty protection and reference maintenance in %s', async format => {
    const f = await setupClipboard(format), root = store.state.rootEntry!;
    const { readTrackingDatabase } = await import('../src/services/trackingDatabase');
    const dbBefore = (await readTrackingDatabase(root)).snapshot;
    await mkdir(join(directory, '外部资料'));
    await writeFile(join(directory, '外部资料/人物.ojson5'), '[{name:"林晚",uuid:"role-linwan",type:"角色"}]');
    await writeFile(join(directory, 'novel-helper/关系.rjson5'), '{"relationships":[{"sourceRoleUuid":"role-linwan","targetRoleUuid":"role-linwan","literalValue":"自省","type":"心理"}]}');
    const configSource = '\uFEFF{\r\n  // 原工程注释\r\n  resourceDiscovery: "marker",\r\n  futureProject: { keep: true, hex: 0x20 },\r\n  includes: [],\r\n}\r\n';
    await writeFile(join(directory, 'project-config.json5'), configSource);
    const openDoc = vi.spyOn(workspaceApi, 'openTextDocument');
    const showDoc = vi.spyOn(codeWindow, 'showTextDocument').mockResolvedValue({} as never);
    const pick = vi.spyOn(codeWindow, 'showQuickPick');
    const info = vi.spyOn(codeWindow, 'showInformationMessage');
    vi.spyOn(codeWindow, 'withProgress').mockImplementation(async (_options, task) => {
      const cancellation = new CancellationTokenSource();
      try { return await task({ report() {} }, cancellation.token); }
      finally { cancellation.dispose(); }
    });
    const cleanCmd = commands.registerCommand('AndreaNovelHelper.fileTracking.cleanAbsolutePaths', () => 'cleaned');
    const rebuildCmd = commands.registerCommand('AndreaNovelHelper.roleUsage.rebuildIndex', () => 'rebuilt');
    const heatmapCmd = commands.registerCommand('AndreaNovelHelper.openRoleHeatmap', () => 'opened');
    const refDataCmd = commands.registerCommand('AndreaNovelHelper.circlePacking.getRoleReferenceData', () => ({ items: [{ count: 5 }] }));
    try {
      const view = codeTreeViews.value.find(v => v.id === 'packageManagerView')!;
      await view.refresh();
      const commonRoot = view.roots.find(node => node.item.contextValue === 'commonFeaturesRoot')!;
      const features = await f.tree.provider.getChildren(commonRoot.element as Parameters<typeof f.tree.provider.getChildren>[0]);
      const featureCommands = features.map(node => f.tree.provider.getTreeItem(node).command?.command);
      expect(featureCommands).toContain('AndreaNovelHelper.showReferenceMaintenance');
      expect(featureCommands).toContain('AndreaNovelHelper.showExternalResourceManage');

      const configDoc = await workspaceApi.openTextDocument(uri('project-config.json5'));
      const configFile = store.state.openFiles.find(file => file.path === configDoc.fileName)!;
      pick
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[1] as never)
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[0] as never);
      const addFlow = commands.executeCommand('AndreaNovelHelper.showExternalResourceManage');
      await vi.waitFor(() => expect(quickInput.value?.items.some(i => i.label === '$(folder) 外部资料/')).toBe(true));
      quickInput.value!.choose(quickInput.value!.items.findIndex(i => i.label === '$(folder) 外部资料/'));
      await vi.waitFor(() => expect(quickInput.value?.items.some(i => i.label.includes('选择当前目录：外部资料'))).toBe(true));
      quickInput.value!.choose(quickInput.value!.items.findIndex(i => i.label.includes('选择当前目录：外部资料')));
      await addFlow;
      const afterAdd = await readFile(join(directory, 'project-config.json5'), 'utf8');
      expect(afterAdd.startsWith('\uFEFF')).toBe(true);
      expect(afterAdd).toContain('// 原工程注释');
      expect(afterAdd).toContain('\r\n');
      expect(afterAdd).toContain('0x20');
      expect(afterAdd).toContain('外部资料');
      expect(configFile.content).toBe(afterAdd);

      await commands.executeCommand('AndreaNovelHelper.package.showExternalScanReport');
      const reportCall = openDoc.mock.calls.find(call => typeof call[0] === 'object' && call[0] && 'content' in call[0]);
      const reportContent = (reportCall?.[0] as { content: string }).content;
      expect(reportContent).toContain(format === 'json' ? '- 数据库类型: `JSON 文件`' : '- 数据库类型: `sqlite`');
      expect(reportContent).toContain('- 已加载角色数: 1');
      expect(reportContent).toContain('- 已加载关系数: 1');
      expect(reportContent).toContain('  - 心理: 1');
      expect(reportContent).toContain('- 外部资源目录数: 1');
      expect(reportContent).toContain('外部资料');
      expect(showDoc).toHaveBeenCalled();

      const configModel = getMonacoDocument(configFile, 'plaintext');
      configModel.setValue('// 未保存编辑');
      pick
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[2] as never)
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[0] as never)
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[]).find(i => i.label.includes('移除')) as never);
      await commands.executeCommand('AndreaNovelHelper.showExternalResourceManage');
      expect(f.error.mock.calls.at(-1)?.[0]).toContain('未保存');
      expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(afterAdd);

      configModel.setValue(afterAdd);
      store.markFileSaved(configFile, afterAdd);
      f.error.mockClear();
      pick
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[2] as never)
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[0] as never)
        .mockImplementationOnce(async items => (items as vscode.QuickPickItem[]).find(i => i.label.includes('移除')) as never);
      await commands.executeCommand('AndreaNovelHelper.showExternalResourceManage');
      const afterRemove = await readFile(join(directory, 'project-config.json5'), 'utf8');
      expect(afterRemove).toContain('// 原工程注释');
      expect(afterRemove).toContain('0x20');
      expect(afterRemove).not.toContain('外部资料');

      let referencePlaceholder: string | undefined;
      pick.mockImplementationOnce(async (items, options) => {
        referencePlaceholder = options?.placeHolder;
        return (items as vscode.QuickPickItem[])[0] as never;
      });
      await commands.executeCommand('AndreaNovelHelper.showReferenceMaintenance');
      expect(referencePlaceholder).toBe('当前统计：1 个角色，5 个引用');
      expect(info).toHaveBeenLastCalledWith('引用维护操作完成: $(database) 清理数据库中的绝对路径');

      expect((await readTrackingDatabase(root)).snapshot).toEqual(dbBefore);
      expect(f.error).not.toHaveBeenCalled();
    } finally {
      quickInput.value?.cancel();
      cleanCmd.dispose(); rebuildCmd.dispose(); heatmapCmd.dispose(); refDataCmd.dispose();
      f.dispose();
    }
  });
  it('retires a queued external-resource include write on workspace roundtrip without mutating project-config.json5', async () => {
    const f = await setupClipboard('sqlite'), root = store.state.rootEntry!;
    await mkdir(join(directory, '迟到目录'));
    const original = '{ includes: [], future: true }\n';
    await writeFile(join(directory, 'project-config.json5'), original);
    let release!: () => void;
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    vi.spyOn(codeWindow, 'showOpenDialog').mockResolvedValueOnce([uri('迟到目录')]);
    vi.spyOn(codeWindow, 'showQuickPick')
      .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[1] as never)
      .mockImplementationOnce(async items => (items as vscode.QuickPickItem[])[0] as never);
    const pending = commands.executeCommand('AndreaNovelHelper.showExternalResourceManage');
    try {
      await vi.waitFor(() => expect(codeWindow.showOpenDialog).toHaveBeenCalledOnce());
      await new Promise(resolve => setTimeout(resolve, 20));
      store.setRootEntry(null);
      store.setRootEntry(root);
    } finally {
      release();
      await gate;
      await pending;
      f.dispose();
    }
    expect(await readFile(join(directory, 'project-config.json5'), 'utf8')).toBe(original);
    expect(f.error).not.toHaveBeenCalled();
  });
});

describe('original Code comments overview in the real Lite workspace', () => {
  beforeEach(() => { vi.stubGlobal('window', browserEventTarget()); updateCodeWindowState(true); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  async function commentsFixture(format: 'json' | 'sqlite') {
    const { registerAnhCommentsManager } = await import('../src/anh/commentsManager');
    const { codeWebviewPanel } = await import('../src/services/codeWebviews');
    const { PortableMdCommentStorage } = await import('@anh/compat-core');
    await mkdir(join(directory, '.vscode')); await writeFile(join(directory, '.vscode/settings.json'), JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await mkdir(join(directory, '章节')); await writeFile(join(directory, '章节/Idea%#.md'), '原文\n手机灵感\n结尾');
    const uuid = 'comment-doc', id = 'comment-thread';
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    await backend.initialize();
    try { await backend.saveFileMetadata(uuid, createTrackedMetadata({ uuid, filePath: 'C:/desktop/旧工程/章节/Idea%#.md', size: 20, mtime: 1000, hash: 'original' })); await backend.savePathMapping('c:/desktop/旧工程/章节/idea%#.md', uuid); await backend.saveIndex({ futureIndex: true }); } finally { await backend.close(); }
    const base = 'novel-helper/comments'; await mkdir(join(directory, base, 'data'), { recursive: true }); await mkdir(join(directory, base, 'content'));
    const metaPath = `${base}/data/${id}.json`, mdPath = `${base}/content/${uuid}.md`;
    const original = { id, docUuid: uuid, status: 'open', tags: ['伏笔'], version: '2.0', createdAt: 1, updatedAt: 2, contentFile: `content/${id}.md`, anchor: { ranges: [{ start: { line: 1, ch: 0 }, end: { line: 1, ch: 4 } }] }, messages: [{ id: 'message', author: '作者', body: '旧快照', createdAt: 1, futureMessage: 7 }], future: { keep: true } };
    await writeFile(join(directory, metaPath), JSON.stringify(original)); await writeFile(join(directory, base, `${uuid}.json`), JSON.stringify({ version: '2.0', docUuid: uuid, threadIds: [id], futureIndex: 7 }));
    await writeFile(join(directory, mdPath), PortableMdCommentStorage.generateMdContent('# 原批注', [{ threadId: id, messages: [{ id: 'message', author: '作者', content: '手机上的灵感', createdAt: 1 }] }]) + '\n## 自定义说明\n\n原始 **排版**\r\n');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    await codeConfiguration.setRoot(store.state.rootEntry); registerAnhCommentsManager(context); await commands.executeCommand('AndreaNovelHelper.openCommentsManager');
    const file = store.state.openFiles.find(file => file.webviewType === 'andrea.commentsManager')!, panel = codeWebviewPanel(file.webviewId!)!;
    const sent: { command: string; comments?: FlatCommentThread[]; message?: string }[] = [];
    panel.attach(value => sent.push(value as typeof sent[number])); panel.receive({ kind: 'ready' });
    const send = (value: unknown) => panel.receive({ kind: 'message', value });
    return { panel, send, sent, id, uuid, metaPath, mdPath, original, dispose() { for (const item of context.subscriptions.reverse()) item.dispose(); } };
  }
  it.each(['json', 'sqlite'] as const)('uses the original comments tree commands to search, navigate, change status and transfer a real %s workspace', async format => {
    const f = await commentsFixture(format);
    const { registerAnhCommentsTree } = await import('../src/anh/commentsTree');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    const info = vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    const error = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    await writeFile(join(directory, '续写.md'), '回家继续写作');
    const targetUuid = 'target-doc';
    const backend = new (format === 'json' ? JSONShardedBackend : SQLiteBackend)({ backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } });
    await backend.initialize();
    try { await backend.saveFileMetadata(targetUuid, createTrackedMetadata({ uuid: targetUuid, filePath: '续写.md', size: 20, mtime: 1000, hash: 'target' })); await backend.savePathMapping('续写.md', targetUuid); await backend.saveIndex({}); } finally { await backend.close(); }
    const database = format === 'sqlite' ? 'novel-helper/.anh-fsdb/tracking.db' : 'novel-helper/.anh-fsdb/index.json';
    const databaseBefore = await readFile(join(directory, database)), markdownBefore = await readFile(join(directory, f.mdPath), 'utf8');
    const tree = registerAnhCommentsTree(context);
    const view = codeTreeViews.value.find(view => view.id === 'andrea.commentsExplorer')!;
    const fileNode = async () => { await view.refresh(); expect(view.error).toBe(''); return view.roots.find(node => node.item.contextValue === 'commentFile')!; };
    try {
      const document = await workspaceApi.openTextDocument(uri(f.mdPath));
      vi.spyOn(codeWindow, 'showInputBox').mockResolvedValueOnce('手机上的灵感');
      await commands.executeCommand('andrea.commentsExplorer.search');
      let file = await fileNode(); expect(file.item.label).toContain('Idea%#.md');
      await view.toggle(file, true); const thread = file.children![0]!;
      await view.toggle(thread, true); expect(thread.children![0]!.item.label).toContain('手机上的灵感');
      const targetDocument = await workspaceApi.openTextDocument(uri('章节/Idea%#.md'));
      const editor = { document: targetDocument, revealRange: vi.fn(), selection: undefined } as unknown as vscode.TextEditor;
      const show = vi.spyOn(codeWindow, 'showTextDocument').mockResolvedValue(editor);
      await commands.executeCommand('andrea.commentsExplorer.openComment', thread.children![0]!.element);
      expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ fileName: expect.any(String) });
      expect((show.mock.calls.at(-1)![0] as vscode.TextDocument).fileName.toLowerCase()).toBe(uri('章节/Idea%#.md').fsPath.toLowerCase());
      expect(editor.selection.start.line).toBe(1);
      await commands.executeCommand('andrea.commentsExplorer.toggleStatus', thread.element);
      const changed = JSON.parse(await readFile(join(directory, f.metaPath), 'utf8')) as typeof f.original;
      expect(changed).toEqual({ ...f.original, status: 'resolved', updatedAt: expect.any(Number) });
      expect(await readFile(join(directory, f.mdPath), 'utf8')).toBe(markdownBefore);
      expect(await readFile(join(directory, database))).toEqual(databaseBefore);
      file = await fileNode();
      vi.spyOn(codeWindow, 'showOpenDialog').mockResolvedValueOnce([uri('续写.md')]);
      await commands.executeCommand('andrea.commentsExplorer.rebindFileToDocument', file.element);
      expect(error).not.toHaveBeenCalled();
      expect(info.mock.calls.at(-1)?.[0]).toContain('1 条批注');
      expect(JSON.parse(await readFile(join(directory, f.metaPath), 'utf8'))).toEqual({ ...changed, docUuid: targetUuid, updatedAt: expect.any(Number) });
      expect(JSON.parse(await readFile(join(directory, `novel-helper/comments/${f.uuid}.json`), 'utf8'))).toMatchObject({ threadIds: [], futureIndex: 7 });
      expect(await readFile(join(directory, `novel-helper/comments/content/${targetUuid}.md`), 'utf8')).toContain('手机上的灵感');
      const sourceAfter = await readFile(join(directory, f.mdPath), 'utf8');
      expect(sourceAfter).toBe('# 原批注\n\n## 自定义说明\n\n原始 **排版**\r\n');
      expect(document.getText()).toBe(sourceAfter); expect(document.isDirty).toBe(false);
      expect(await readFile(join(directory, database))).toEqual(databaseBefore);
      expect((await fileNode()).item.label).toContain('续写.md');
    } finally { tree.dispose(); for (const item of context.subscriptions.reverse()) item.dispose(); f.dispose(); }
    expect(codeTreeViews.value.some(view => view.id === 'andrea.commentsExplorer')).toBe(false);
  });

  it('protects dirty comment buffers and retires the original tree migration picker on a workspace roundtrip', async () => {
    const f = await commentsFixture('json');
    const { registerAnhCommentsTree } = await import('../src/anh/commentsTree');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    const tree = registerAnhCommentsTree(context), view = codeTreeViews.value.find(view => view.id === 'andrea.commentsExplorer')!;
    const info = vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    const error = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    const picker = vi.spyOn(codeWindow, 'showOpenDialog').mockResolvedValue([uri('章节/Idea%#.md')]);
    const before = await readFile(join(directory, f.metaPath), 'utf8');
    try {
      await view.refresh(); const file = view.roots.find(node => node.item.contextValue === 'commentFile')!;
      const document = await workspaceApi.openTextDocument(uri(f.mdPath));
      const openFile = store.state.openFiles.find(file => file.path === document.fileName)!, model = getMonacoDocument(openFile, 'markdown');
      const clean = document.getText(); model.setValue(clean + '\n未保存的批注');
      await commands.executeCommand('andrea.commentsExplorer.rebindFileToDocument', file.element);
      expect(error.mock.calls.at(-1)?.[0]).toContain('未保存'); expect(document.getText()).toContain('未保存的批注');
      model.setValue(clean); error.mockClear(); info.mockClear();
      await view.refresh(); const currentFile = view.roots.find(node => node.item.contextValue === 'commentFile')!;
      let release!: (value: vscode.Uri[]) => void;
      picker.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
      const pending = commands.executeCommand('andrea.commentsExplorer.rebindFileToDocument', currentFile.element);
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release([uri('章节/Idea%#.md')]); await pending;
      expect(await readFile(join(directory, f.metaPath), 'utf8')).toBe(before); expect(info).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled();
    } finally { tree.dispose(); for (const item of context.subscriptions.reverse()) item.dispose(); f.dispose(); }
  });

  it('retires an actual queued tree transfer after leaving and returning to the same workspace', async () => {
    const f = await commentsFixture('sqlite');
    const { registerAnhCommentsTree } = await import('../src/anh/commentsTree');
    const comments = await import('../src/services/commentsCompatibility');
    const transfer = comments.transferWorkspaceComments;
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    const tree = registerAnhCommentsTree(context), view = codeTreeViews.value.find(view => view.id === 'andrea.commentsExplorer')!;
    const info = vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    const error = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    let release: (() => void) | undefined, gate: Promise<void> | undefined, queued = false;
    const before = await readFile(join(directory, f.metaPath));
    vi.spyOn(comments, 'transferWorkspaceComments').mockImplementation((...args) => { queued = true; return transfer(...args); });
    vi.spyOn(codeWindow, 'showOpenDialog').mockImplementationOnce(async () => {
      gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      return [uri('章节/Idea%#.md')];
    });
    try {
      await view.refresh(); const file = view.roots.find(node => node.item.contextValue === 'commentFile')!;
      const pending = commands.executeCommand('andrea.commentsExplorer.rebindFileToDocument', file.element);
      await vi.waitFor(() => expect(queued).toBe(true));
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release!(); await gate; release = undefined; await pending;
      expect(await readFile(join(directory, f.metaPath))).toEqual(before); expect(info).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled();
    } finally { release?.(); await gate; tree.dispose(); for (const item of context.subscriptions.reverse()) item.dispose(); f.dispose(); }
  });

  it.each(['json', 'sqlite'] as const)('exports original %s comments with all three Code report formats and preserves source bytes', async format => {
    const f = await commentsFixture(format);
    const { registerAnhCommentsExport } = await import('../src/anh/commentsExport');
    const { serializeCommentsExport } = await import('@anh/compat-core/comments-export');
    const { loadWorkspaceCommentExportRows } = await import('../src/services/commentsCompatibility');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    const source = { ...f.original, status: 'resolved', anchor: { ...f.original.anchor, ranges: [...f.original.anchor.ranges, { start: { line: 2, ch: 1 }, end: { line: 2, ch: 3 } }] } };
    await writeFile(join(directory, f.metaPath), JSON.stringify(source));
    const databasePath = format === 'sqlite' ? 'novel-helper/.anh-fsdb/tracking.db' : 'novel-helper/.anh-fsdb/index.json';
    const files = [f.metaPath, f.mdPath, databasePath, `novel-helper/comments/${f.uuid}.json`], before = await Promise.all(files.map(path => readFile(join(directory, path))));
    registerAnhCommentsExport(context);
    const info = vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    const save = vi.spyOn(codeWindow, 'showSaveDialog');
    vi.spyOn(codeWindow, 'showQuickPick').mockResolvedValue({ label: '纯文本', value: 'txt' } as never);
    try {
      for (const [command, report, extension] of [['exportToMarkdown', 'markdown', 'md'], ['exportToJson', 'json', 'json'], ['exportComments', 'txt', 'txt']] as const) {
        save.mockResolvedValueOnce(uri(`批注-${format}.${extension}`));
        const result = await commands.executeCommand<vscode.Uri>(`andrea.commentsExplorer.${command}`);
        expect(result?.toString()).toBe(uri(`批注-${format}.${extension}`).toString());
        const text = await readFile(join(directory, `批注-${format}.${extension}`), 'utf8');
        expect(text).toContain('手机上的灵感'); expect(text).not.toContain('旧快照');
        if (report === 'json') {
          const data = JSON.parse(text);
          expect(data.comments[0]).toMatchObject({ file: { docUuid: f.uuid, relativePath: '章节/Idea%#.md' }, thread: {
            id: f.id, status: 'resolved', isResolved: true, anchor: source.anchor, range: source.anchor.ranges[0], future: { keep: true }, messages: [{ body: '手机上的灵感', futureMessage: 7 }],
          } });
          const rows = await loadWorkspaceCommentExportRows(store.state.rootEntry!, () => {});
          expect(JSON.parse(serializeCommentsExport(rows, 'json')).comments).toEqual(data.comments);
        } else { expect(text).toContain('已解决'); expect(text).toContain('第 2 行'); }
      }
      expect(info).toHaveBeenCalledTimes(3);
      for (const [index, path] of files.entries()) expect(await readFile(join(directory, path))).toEqual(before[index]);
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); f.dispose(); }
  });

  it('protects dirty report targets and original sources when running the real Code comments export commands', async () => {
    const f = await commentsFixture('json');
    const { registerAnhCommentsExport } = await import('../src/anh/commentsExport');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    registerAnhCommentsExport(context);
    const save = vi.spyOn(codeWindow, 'showSaveDialog'), error = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    const info = vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined);
    try {
      await writeFile(join(directory, 'report.json'), '原报告');
      const doc = await workspaceApi.openTextDocument(uri('report.json'));
      const file = store.state.openFiles.find(file => file.path === doc.fileName)!, model = getMonacoDocument(file, 'json'); model.setValue('未保存草稿');
      save.mockResolvedValueOnce(uri('REPORT.json')); await commands.executeCommand('andrea.commentsExplorer.exportToJson');
      expect(error.mock.calls.at(-1)?.[0]).toContain('未保存'); expect(await readFile(join(directory, 'report.json'), 'utf8')).toBe('原报告'); expect(doc.getText()).toBe('未保存草稿'); model.setValue('原报告');
      const story = await readFile(join(directory, '章节/Idea%#.md'));
      save.mockResolvedValueOnce(uri('章节/Idea%#.md')); await commands.executeCommand('andrea.commentsExplorer.exportToJson');
      expect(error.mock.calls.at(-1)?.[0]).toContain('源文件'); expect(await readFile(join(directory, '章节/Idea%#.md'))).toEqual(story);
      const metadata = await workspaceApi.openTextDocument(uri(f.metaPath)), metaFile = store.state.openFiles.find(file => file.path === metadata.fileName)!, metaModel = getMonacoDocument(metaFile, 'json');
      metaModel.setValue('// 未保存\n' + metadata.getText()); save.mockClear(); await commands.executeCommand('andrea.commentsExplorer.exportToJson');
      expect(error.mock.calls.at(-1)?.[0]).toContain('批注源文件有未保存'); expect(save).not.toHaveBeenCalled(); expect(info).not.toHaveBeenCalled();
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); f.dispose(); }
  });

  it('retires a queued real comments export on a workspace roundtrip and leaves the target untouched', async () => {
    const f = await commentsFixture('sqlite'); let release: (() => void) | undefined, gate: Promise<void> | undefined;
    const { registerAnhCommentsExport } = await import('../src/anh/commentsExport');
    const { createAnhProjectTextFile } = await import('../src/anh/projectTextFile');
    const textFile = await import('../src/anh/projectTextFile');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext; registerAnhCommentsExport(context);
    const info = vi.spyOn(codeWindow, 'showInformationMessage').mockResolvedValue(undefined), error = vi.spyOn(codeWindow, 'showErrorMessage').mockResolvedValue(undefined);
    let queued = false;
    vi.spyOn(textFile, 'createAnhProjectTextFile').mockImplementation((path, options) => {
      const file = createAnhProjectTextFile(path, options);
      return { ...file, write(...args) { queued = true; return file.write(...args); } };
    });
    vi.spyOn(codeWindow, 'showSaveDialog').mockImplementationOnce(async () => {
      gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      return uri('report.json');
    });
    try {
      await writeFile(join(directory, 'report.json'), '原报告');
      const pending = commands.executeCommand('andrea.commentsExplorer.exportToJson');
      await vi.waitFor(() => expect(queued).toBe(true));
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release!(); await gate; release = undefined; await pending;
      expect(await readFile(join(directory, 'report.json'), 'utf8')).toBe('原报告'); expect(info).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled();
    } finally { release?.(); await gate; for (const item of context.subscriptions.reverse()) item.dispose(); f.dispose(); }
  });

  it.each(['json', 'sqlite'] as const)('loads original %s document comments through a Web-style root without a native path', async format => {
    const f = await commentsFixture(format);
    try {
      const { createAnhCommentsHost } = await import('../src/anh/comments');
      const list = Fs.list;
      vi.spyOn(Fs, 'list').mockImplementation(entry => list(entry.path ? entry : { ...entry, path: directory }));
      store.setRootEntry({ kind: 'directory', name: 'Book' });
      const host = createAnhCommentsHost();
      const { loadWorkspaceCommentExportRows } = await import('../src/services/commentsCompatibility');
      expect(await loadWorkspaceCommentExportRows(store.state.rootEntry!, () => {})).toMatchObject([{ fileInfo: { docUuid: f.uuid }, filePath: '章节/Idea%#.md', absolutePath: '', thread: { id: f.id, messages: [{ body: '手机上的灵感' }] } }]);
      const document = { uri: Uri.file('Book/章节/Idea%#.md'), fileName: 'Book/章节/Idea%#.md' } as unknown as vscode.TextDocument;
      expect(await host.load(document)).toMatchObject([{ id: f.id, docUuid: f.uuid, messages: [{ body: '手机上的灵感' }] }]);
      await expect(host.load({ ...document, uri: Uri.file('Other/章节/Idea%#.md') })).rejects.toThrow('不属于当前工作区');
      store.setRootEntry(null);
      await expect(host.load(document)).rejects.toThrow('工作区已切换');
    } finally { f.dispose(); }
  });

  it.each(['json', 'sqlite'] as const)('uses the shared original sidebar provider through the standard API with a %s workspace', async format => {
    const f = await commentsFixture(format);
    const { codeWebviewViews } = await import('../src/services/codeWebviewViews');
    const entry = codeWebviewViews.value.find(view => view.id === 'andrea.commentsManagerView')!;
    const before = store.state.openFiles.length, databasePath = format === 'sqlite' ? 'novel-helper/.anh-fsdb/tracking.db' : 'novel-helper/.anh-fsdb/index.json';
    const database = await readFile(join(directory, databasePath));
    try {
      expect(entry.view).toBeUndefined(); entry.setVisible(true); await entry.resolve();
      const view = entry.view!; expect(view.webview.html).toContain('搜索批注、文件或标签'); expect(store.state.openFiles).toHaveLength(before);
      const sent: { command: string; comments?: FlatCommentThread[] }[] = [];
      view.attach(value => sent.push(value as typeof sent[number])); view.receive({ kind: 'ready' }); view.receive({ kind: 'message', value: { command: 'commentsManager.ready' } });
      await vi.waitFor(() => expect(sent.at(-1)?.comments?.[0]).toMatchObject({ id: f.id, filePath: '章节/Idea%#.md' }));
      view.receive({ kind: 'message', value: { command: 'commentsManager.updateStatus', threadId: f.id, status: 'resolved' } });
      await vi.waitFor(() => expect(sent.at(-1)?.comments?.[0]?.status).toBe('resolved'));
      await vi.waitFor(() => expect(f.sent.at(-1)?.comments?.[0]?.status).toBe('resolved'));
      expect(await readFile(join(directory, databasePath))).toEqual(database);
      entry.setVisible(false); expect(view.visible).toBe(false); entry.setVisible(true); await entry.resolve(); expect(entry.view).toBe(view);
      f.dispose(); expect(await view.webview.postMessage('late')).toBe(false); expect(codeWebviewViews.value.some(view => view.id === entry.id)).toBe(false);
      expect(await commands.getCommands()).not.toContain('andrea.commentsManagerView.focus');
    } finally { f.dispose(); }
  });
  it('releases the sidebar provider and its focus command if the panel command collides', async () => {
    const { registerAnhCommentsManager } = await import('../src/anh/commentsManager');
    const { codeWebviewViews } = await import('../src/services/codeWebviewViews');
    const external = commands.registerCommand('AndreaNovelHelper.openCommentsManager', () => 'external');
    const context = { subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    try {
      expect(() => registerAnhCommentsManager(context)).toThrow('already registered');
      expect(codeWebviewViews.value.some(view => view.id === 'andrea.commentsManagerView')).toBe(false);
      expect(await commands.getCommands()).not.toContain('andrea.commentsManagerView.focus'); expect(await commands.executeCommand('AndreaNovelHelper.openCommentsManager')).toBe('external');
    } finally { for (const item of context.subscriptions.reverse()) item.dispose(); external.dispose(); }
  });
  it.each(['json', 'sqlite'] as const)('uses real Code %s tracking paths, original page, metadata writes and source navigation', async format => {
    const f = await commentsFixture(format);
    try {
      expect(f.panel.webview.html).toContain('搜索批注、文件或标签'); f.send({ command: 'commentsManager.ready' });
      await vi.waitFor(() => expect(f.sent.at(-1)?.comments).toHaveLength(1));
      expect(f.sent.at(-1)?.comments?.[0]).toMatchObject({ filePath: '章节/Idea%#.md', line: 1, messages: [{ body: '手机上的灵感' }] });
      const markdown = await readFile(join(directory, f.mdPath), 'utf8');
      const document = await workspaceApi.openTextDocument(uri(f.metaPath));
      f.send({ command: 'commentsManager.updateTags', threadId: f.id, tags: ['灵感', ' 待写 ', '灵感'] });
      await vi.waitFor(() => expect(f.sent.at(-1)?.comments?.[0]?.tags).toEqual(['灵感', '待写']));
      expect(JSON.parse(await readFile(join(directory, f.metaPath), 'utf8'))).toMatchObject({ ...f.original, tags: ['灵感', '待写'], updatedAt: expect.any(Number) });
      await vi.waitFor(() => expect(document.getText()).toContain('待写')); expect(document.isDirty).toBe(false);
      f.send({ command: 'commentsManager.updateStatus', threadId: f.id, status: 'resolved' }); await vi.waitFor(() => expect(f.sent.at(-1)?.comments?.[0]?.status).toBe('resolved'));
      f.send({ command: 'commentsManager.updateStatus', threadId: f.id, status: 'open' }); await vi.waitFor(() => expect(f.sent.at(-1)?.comments?.[0]?.status).toBe('open'));
      expect(await readFile(join(directory, f.mdPath), 'utf8')).toBe(markdown);
      const target = await workspaceApi.openTextDocument(uri('章节/Idea%#.md'));
      const editor = { document: target, revealRange: vi.fn(), selection: undefined } as unknown as vscode.TextEditor;
      vi.spyOn(codeWindow, 'showTextDocument').mockResolvedValue(editor);
      f.send({ command: 'commentsManager.jumpToComment', threadId: f.id, docUuid: 'evil', line: 999 });
      await vi.waitFor(() => expect(editor.selection?.start.line).toBe(1)); expect(editor.document.uri.toString()).toBe(uri('章节/Idea%#.md').toString());
    } finally { f.dispose(); }
  });
  it('protects dirty metadata and prevents a queued edit from surviving a workspace roundtrip', async () => {
    const f = await commentsFixture('json'); let release: (() => void) | undefined;
    try {
      f.send({ command: 'commentsManager.ready' }); await vi.waitFor(() => expect(f.sent.at(-1)?.comments).toHaveLength(1));
      const original = await readFile(join(directory, f.metaPath), 'utf8'), doc = await workspaceApi.openTextDocument(uri(f.metaPath));
      const file = store.state.openFiles.find(file => file.path === doc.fileName)!, model = getMonacoDocument(file, 'json'); model.setValue('// 尚未保存\n' + original);
      f.send({ command: 'commentsManager.updateStatus', threadId: f.id, status: 'resolved' }); await vi.waitFor(() => expect(f.sent.at(-1)?.message).toContain('未保存'));
      expect(await readFile(join(directory, f.metaPath), 'utf8')).toBe(original); expect(doc.getText()).toContain('尚未保存'); model.setValue(original);
      f.send({ command: 'commentsManager.refresh' }); await vi.waitFor(() => expect(f.sent.at(-1)?.command).toBe('commentsManager.data'));
      const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      f.send({ command: 'commentsManager.updateTags', threadId: f.id, tags: ['迟到'] }); await Promise.resolve();
      const root = store.state.rootEntry; store.setRootEntry(null); store.setRootEntry(root); release!(); await gate; release = undefined;
      await new Promise<void>(resolve => setImmediate(resolve)); expect(await readFile(join(directory, f.metaPath), 'utf8')).toBe(original); expect(store.state.openFiles.some(file => file.webviewType === 'andrea.commentsManager')).toBe(false);
    } finally { release?.(); f.dispose(); }
  });
});
