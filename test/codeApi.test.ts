import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { bindCodeViewContainerCommands, requestedCodeViewContainer } from '../src/services/codeViewContainers';
import { Notify } from 'quasar';
import type * as QuasarModule from 'quasar';
import { useWorkspaceStore } from '../src/stores/workspace';
import { useSettingsStore } from '../src/stores/settings';
import { showCodeCommandPalette } from '../src/services/codeCommandPalette';
import { quickInput } from '../src/services/codeQuickInput';
import { statusBarItems } from '../src/services/codeStatusBar';
import { registerCodeGroupCommands } from '../src/services/codeGroupCommands';
import { registerSmartEnter } from '../../andrea-novel-helper/src/typeset/smartEnter';
vi.mock('quasar', async (importOriginal) => ({
  ...(await importOriginal<typeof QuasarModule>()),
  Notify: { create: vi.fn(() => vi.fn()) },
}));
vi.mock('monaco-editor', () => {
  class Range {
    constructor(
      readonly startLineNumber: number,
      readonly startColumn: number,
      readonly endLineNumber: number,
      readonly endColumn: number,
    ) {}
  }
  class Selection extends Range {
    readonly selectionStartLineNumber: number;
    readonly selectionStartColumn: number;
    readonly positionLineNumber: number;
    readonly positionColumn: number;
    constructor(a: number, b: number, c: number, d: number) {
      super(a, b, c, d);
      this.selectionStartLineNumber = a;
      this.selectionStartColumn = b;
      this.positionLineNumber = c;
      this.positionColumn = d;
    }
  }
  return {
    Range,
    Selection,
    Uri: {
      parse: (value: string) => ({ toString: () => value }),
      file: (value: string) => ({ scheme: 'file', authority: '', path: value.startsWith('/') ? value : '/' + value, fsPath: value, toString: () => `file:///${value}` }),
    },
    editor: { EditorOption: { readOnly: 1 } },
    languages: {
      setLanguageConfiguration: () => ({ dispose() {} }),
      registerLinkProvider: () => ({ dispose() {} }),
      registerCompletionItemProvider: () => ({ dispose() {} }),
      registerHoverProvider: () => ({ dispose() {} }),
      registerDefinitionProvider: () => ({ dispose() {} }),
      registerReferenceProvider: () => ({ dispose() {} }),
      registerCodeActionProvider: () => ({ dispose() {} }),
    },
  };
});
import {
  attachCodeEditor,
  commands,
  executeCodeCommand,
  executeCodeCommandGuarded,
  getCodeEditor,
  Position,
  Range,
  Selection,
  ThemeColor,
  DecorationRangeBehavior,
  TextEditorRevealType,
  MarkdownString,
  Uri,
  setCodeEditorVisible,
  window,
} from '../src/services/codeApi';
import {
  CodeEditorDecorations,
  createTextEditorDecorationType,
  decorationCSS,
} from '../src/services/codeDecorations';
import {
  registerFormat,
  registerFormatWithBlanks,
} from '../../andrea-novel-helper/src/typeset/format';
import type { OpenFile } from '../src/stores/workspace';
import { codeConfiguration } from '../src/services/codeConfiguration';
import {
  CODE_EDITOR_CONTRIBUTIONS,
  CODE_CONFIGURATION_CONTRIBUTIONS,
  evaluateContextExpression,
} from '@anh/compat-core';
import {
  executeEditorTitleAction,
  registerEditorContributions,
  resolveEditorTitle,
  resolveCodeViewMenu,
  commandPaletteItems,
} from '../src/services/codeMenus';
import { codeContextKeys } from '../src/services/codeContext';
import {
  setCodeMarkdownResourceHost,
  markdownImageResource,
} from '../src/services/codeMarkdownResources';
import { activate as activateAnh } from '../../andrea-novel-helper/src/lite/extension';
import {
  registerPortableExtension,
  extensions,
  deactivatePortableExtension,
} from '../src/services/codeExtensions';
const disposables: { dispose(): unknown }[] = [];
describe('guarded keyboard command dispatch', () => {
  it.each(['contribution', 'workspace', 'editor'] as const)('retires queued shortcuts when their %s changes', async kind => {
    const f = fixture('原正文', 991), file = { uid: 991, path: 'book.txt', name: 'book.txt', content: '原正文' } as OpenFile;
    const attached = attachCodeEditor(f.editor, () => file); let retired = false; disposables.push({ dispose: () => { if (!retired) attached.dispose(); } });
    const store = useWorkspaceStore(); store.state.workspaceId = 'keyboard-original';
    let release!: () => void, entered!: () => void;
    const began = new Promise<void>(resolve => { entered = resolve; }), pending = new Promise<void>(resolve => { release = resolve; });
    const run = vi.fn(); let current = true;
    disposables.push(commands.registerCommand('keyboard.block', () => { entered(); return pending; }), commands.registerCommand('keyboard.run', run));
    const blocking = executeCodeCommand(991, 'keyboard.block'); await began;
    const execution = executeCodeCommandGuarded(991, 'keyboard.run', ['old args'], () => current);
    if (kind === 'contribution') current = false;
    else if (kind === 'workspace') { store.state.workspaceId = 'keyboard-other'; store.state.workspaceId = 'keyboard-original'; }
    else { attached.dispose(); retired = true; disposables.push(attachCodeEditor(fixture('新正文', 991).editor, () => file)); }
    release(); await blocking; expect(await execution).toBeUndefined(); expect(run).not.toHaveBeenCalled();
  });
  it('rechecks eligibility after the actual configuration load awaits', async () => {
    const f = fixture('原正文', 992), file = { uid: 992, path: 'book.txt', name: 'book.txt' } as OpenFile;
    disposables.push(attachCodeEditor(f.editor, () => file));
    let release!: () => void, entered!: () => void, current = true;
    const began = new Promise<void>(resolve => { entered = resolve; }), pending = new Promise<void>(resolve => { release = resolve; });
    const load = vi.spyOn(codeConfiguration, 'load').mockImplementationOnce(() => { entered(); return pending; });
    const run = vi.fn(); disposables.push(commands.registerCommand('keyboard.afterLoad', run));
    try {
      const execution = executeCodeCommandGuarded(992, 'keyboard.afterLoad', [], () => current); await began; current = false; release(); await execution;
      expect(run).not.toHaveBeenCalled();
    } finally { release(); load.mockRestore(); }
  });
});

describe('declarative Code context expressions', () => {
  const context: Record<string, unknown> = {
    editorLangId: 'markdown',
    resourceScheme: 'file',
    filename: 'book.MD',
    enabled: true,
    count: 3,
    selected: 'chapter',
    allowed: ['chapter'],
    table: { chapter: false },
  };
  it.each([
    ['(editorLangId == markdown || editorLangId == plaintext) && resourceScheme == file', true],
    ['!missing && enabled && count >= 2 && count < 4', true],
    ['filename =~ /\\.(md|txt)$/i', true],
    ['selected in allowed && selected in table', true],
    ['selected not in missing', true],
    ["editorLangId == 'markdown' && enabled === true", true],
    ['enabled || missing && unknown', true],
    ['enabled && !enabled || missing', false],
    ['(enabled', false],
    ['enabled &&', false],
    ['enabled ==', false],
    ['filename =~ /[/', false],
    ['filename =~ /md/g', false],
    ['enabled || eval("evil")', false],
  ])('evaluates %s without executing source', (expression, expected) => {
    expect(evaluateContextExpression(expression, (key) => context[key])).toBe(expected);
  });
});
beforeEach(() => {
  setActivePinia(createPinia());
  vi.stubGlobal('localStorage', { getItem: () => null });
});
afterEach(() => {
  for (const item of disposables.splice(0)) item.dispose();
  vi.unstubAllGlobals();
  codeContextKeys.value = {};
});
function fixture(initial: string, uid = 1) {
  let text = initial,
    version = 1;
  let selections: {
    selectionStartLineNumber: number;
    selectionStartColumn: number;
    positionLineNumber: number;
    positionColumn: number;
  }[] = [];
  const snapshots: string[] = [];
  const positionAt = (offset: number) => {
    const lines = text.slice(0, offset).split('\n');
    return { lineNumber: lines.length, column: lines.at(-1)!.length + 1 };
  };
  const offsetAt = (position: { lineNumber: number; column: number }) =>
    text
      .split('\n')
      .slice(0, position.lineNumber - 1)
      .reduce((n, s) => n + s.length + 1, 0) +
    position.column -
    1;
  const model = {
    uri: { toString: () => `inmemory://test/${uid}` },
    getVersionId: () => version,
    isDisposed: () => false,
    getValue: () => text,
    getValueInRange: (range: Monaco.Range) =>
      text.slice(
        offsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }),
        offsetAt({ lineNumber: range.endLineNumber, column: range.endColumn }),
      ),
    getLineCount: () => text.split('\n').length,
    getLineContent: (line: number) => text.split('\n')[line - 1],
    getLanguageId: () => 'plaintext',
    getEOL: () => '\n',
    getOptions: () => ({ insertSpaces: true, tabSize: 4 }),
    updateOptions: vi.fn(),
    getPositionAt: positionAt,
    getOffsetAt: offsetAt,
  };
  const collections: { set: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }[] = [];
  let modelListener = () => {};
  let scrollListener = () => {};
  let selectionListener: (event: { source: string }) => void = () => {};
  const raw = {
    focus: vi.fn(),
    getModel: () => model,
    getVisibleRanges: () => [{ startLineNumber: 2, startColumn: 3, endLineNumber: 8, endColumn: 9 }],
    onDidScrollChange: (listener: () => void) => { scrollListener = listener; return { dispose() { scrollListener = () => {}; } }; },
    onDidChangeCursorSelection: (listener: typeof selectionListener) => { selectionListener = listener; return { dispose() { selectionListener = () => {}; } }; },
    getOption: () => false,
    trigger: vi.fn(),
    revealRange: vi.fn(),
    revealRangeInCenter: vi.fn(),
    revealRangeInCenterIfOutsideViewport: vi.fn(),
    revealRangeAtTop: vi.fn(),
    updateOptions: vi.fn(),
    onDidChangeModel: (listener: () => void) => {
      modelListener = listener;
      return { dispose: vi.fn() };
    },
    onDidFocusEditorWidget: () => ({ dispose: vi.fn() }),
    getSelections: () => selections,
    getSelection: () => selections[0],
    setSelections: (value: typeof selections) => {
      selections = value;
    },
    setSelection: (value: (typeof selections)[number]) => {
      selections = [value];
    },
    createDecorationsCollection: () => {
      const collection = { set: vi.fn(), clear: vi.fn() };
      collections.push(collection);
      return collection;
    },
    pushUndoStop: vi.fn(),
    executeEdits: vi.fn(
      (_source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
        snapshots.push(text);
        const offsets = edits.map((edit) => ({
          start: offsetAt({
            lineNumber: edit.range.startLineNumber,
            column: edit.range.startColumn,
          }),
          end: offsetAt({ lineNumber: edit.range.endLineNumber, column: edit.range.endColumn }),
          text: edit.text,
        }));
        for (const edit of offsets.sort((a, b) => b.start - a.start))
          text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
        version++;
        return true;
      },
    ),
  };
  return {
    editor: raw as unknown as Monaco.editor.IStandaloneCodeEditor,
    raw,
    model,
    collections,
    switchModel: () => modelListener(),
    scroll: () => scrollListener(),
    changeSelection: (source: string) => selectionListener({ source }),
    text: () => text,
    undo: () => {
      text = snapshots.pop() ?? text;
    },
  };
}
describe('Code-like editor facade', () => {
  it('publishes viewport and selection changes for the actual visible editor, and detaches them on close', () => {
    const f = fixture('正文', 790), attachment = attachCodeEditor(f.editor, () => ({ uid: 790, path: 'events.txt' }) as OpenFile);
    const ranges = vi.fn(), selections = vi.fn();
    disposables.push(attachment, window.onDidChangeTextEditorVisibleRanges(ranges), window.onDidChangeTextEditorSelection(selections));
    f.scroll(); f.changeSelection('keyboard');
    expect(ranges.mock.calls[0]?.[0]).toEqual({ textEditor: getCodeEditor(790), visibleRanges: [new Range(1, 2, 7, 8)] });
    expect(selections.mock.calls[0]?.[0].textEditor).toBe(getCodeEditor(790));
    expect(selections.mock.calls[0]?.[0].kind).toBe(1);
    setCodeEditorVisible(790, false); f.scroll(); f.changeSelection('mouse');
    expect(ranges).toHaveBeenCalledOnce(); expect(selections).toHaveBeenCalledOnce();
    attachment.dispose(); f.scroll(); f.changeSelection('api'); expect(ranges).toHaveBeenCalledOnce();
  });
  it('dispatches all standard reveal modes with converted ranges', () => {
    const f = fixture('文字', 792);
    disposables.push(
      attachCodeEditor(f.editor, () => ({ uid: 792, path: 'reveal.txt' }) as OpenFile),
    );
    const facade = getCodeEditor(792)!;
    const range = new Range(1, 2, 3, 4);
    const expected = { startLineNumber: 2, startColumn: 3, endLineNumber: 4, endColumn: 5 };
    facade.revealRange(range);
    facade.revealRange(range, TextEditorRevealType.InCenter);
    facade.revealRange(range, TextEditorRevealType.InCenterIfOutsideViewport);
    facade.revealRange(range, TextEditorRevealType.AtTop);
    for (const method of [
      f.raw.revealRange,
      f.raw.revealRangeInCenter,
      f.raw.revealRangeInCenterIfOutsideViewport,
      f.raw.revealRangeAtTop,
    ]) {
      expect(method).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(expected));
    }
  });
  it('resolves standard view menus with view and item contexts and command enablement', () => {
    disposables.push(
      commands.registerCommand('tree.refresh', vi.fn()),
      commands.registerCommand('tree.open', vi.fn()),
      registerEditorContributions({
        commands: [
          { command: 'tree.refresh', title: '刷新' },
          { command: 'tree.open', title: '打开', enablement: 'tree.canOpen' },
          { command: 'tree.missing', title: '未移植' },
        ],
        menus: {
          'view/title': [
            { command: 'tree.refresh', when: 'view == roleTree', group: 'navigation@1' },
          ],
          'view/item/context': [
            { command: 'tree.open', when: 'view == roleTree && viewItem == role' },
            { command: 'tree.missing', when: 'view == roleTree' },
          ],
        },
      }),
    );
    expect(resolveCodeViewMenu('other').primary).toEqual([]);
    expect(resolveCodeViewMenu('roleTree').primary[0]?.command).toBe('tree.refresh');
    expect(resolveCodeViewMenu('roleTree', 'group', {}, 'view/item/context').secondary).toEqual([]);
    expect(
      resolveCodeViewMenu('roleTree', 'role', {}, 'view/item/context').secondary[0]?.enabled,
    ).toBe(false);
    codeContextKeys.value = { 'tree.canOpen': true };
    expect(
      resolveCodeViewMenu('roleTree', 'role', {}, 'view/item/context').secondary[0]?.enabled,
    ).toBe(true);
  });
  it('executes the standard container command in the actual registry and unregisters it with its manifest', async () => {
    const binding = bindCodeViewContainerCommands(commands);
    const contribution = registerEditorContributions({
      viewsContainers: { activitybar: [{ id: 'command.fixture', title: '原容器', icon: '$(folder)' }] },
      views: { 'command.fixture': [{ id: 'command.fixture.tree', name: '原视图' }] },
    });
    disposables.push(binding, contribution, window.registerTreeDataProvider('command.fixture.tree', {
      getChildren: () => [], getTreeItem: () => ({ label: '' }),
    }));
    const id = 'workbench.view.extension.command.fixture';
    expect(await commands.getCommands()).toContain(id);
    await commands.executeCommand(id);
    expect(requestedCodeViewContainer.value?.id).toBe('command.fixture');
    contribution.dispose(); await nextTick();
    expect(await commands.getCommands()).not.toContain(id);
    await expect(commands.executeCommand(id)).rejects.toThrow('尚未实现');
  });
  it('loads original Code writing-tree menus and hides commands that have not been ported', () => {
    disposables.push(
      registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS),
      commands.registerCommand('AndreaNovelHelper.wordCount.createNewFile', () => {}),
      commands.registerCommand('AndreaNovelHelper.wordCount.forceRecountHere', () => {}),
    );
    const actions = (view: string, item: string) => resolveCodeViewMenu(view, item, {}, 'view/item/context').secondary;
    const folder = actions('wordCountExplorer', 'wordCountFolderManual');
    expect(folder.map(action => action.command)).toContain('AndreaNovelHelper.wordCount.createNewFile');
    expect(folder.map(action => action.command)).toContain('AndreaNovelHelper.wordCount.forceRecountHere');
    expect(folder.map(action => action.command)).not.toContain('AndreaNovelHelper.wordCount.delete');
    expect(folder.every(action => action.enabled && !action.title.startsWith('%'))).toBe(true);
    expect(actions('wordCountExplorer', 'wordCountFile').map(action => action.command)).not.toContain('AndreaNovelHelper.wordCount.createNewFile');
    expect(actions('unrelatedTree', 'wordCountFolderManual')).toEqual([]);
    expect(Object.values(CODE_EDITOR_CONTRIBUTIONS.views ?? {}).flat().find(view => view.id === 'wordCountExplorer')?.name).toBe('写作资源管理器（小说助手）');
  });
  it('executes palette commands on the originating tab after the selected tab changes', async () => {
    setActivePinia(createPinia());
    useSettingsStore().tabs.enableGC = false;
    const store = useWorkspaceStore();
    store.state.openFiles = [];
    store.setRootEntry(null);
    store.restoreEditorGroups();
    store.upsertAndFocus({ path: 'origin.md', name: 'origin.md', content: 'origin' });
    const a = store.getGroupFiles(store.state.editorGroups.activeGroupId)[0]!,
      f = fixture('origin', a.uid);
    const run = vi.fn(() => window.activeTextEditor);
    disposables.push(
      attachCodeEditor(f.editor, () => a),
      commands.registerCommand('palette.scope', run),
    );
    const palette = showCodeCommandPalette();
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
    store.upsertAndFocus({ path: 'new.md', name: 'new.md', content: 'new' });
    const b = store
        .getGroupFiles(store.state.editorGroups.activeGroupId)
        .find((file) => file.path === 'new.md')!,
      g = fixture('new', b.uid);
    disposables.push(attachCodeEditor(g.editor, () => b));
    quickInput.value!.choose(
      quickInput.value!.items.findIndex((item) => item.description === 'palette.scope'),
    );
    await palette;
    expect(run).toHaveReturnedWith(getCodeEditor(a.editorInstanceId!));
    expect(window.activeTextEditor).toBe(getCodeEditor(b.editorInstanceId!));
    store.state.openFiles = [];
  });
  it('rejects palette execution after a workspace switch', async () => {
    const store = useWorkspaceStore();
    store.state.openFiles = [];
    store.restoreEditorGroups();
    store.state.workspaceId = 'before';
    const run = vi.fn(),
      notify = vi.spyOn(Notify, 'create').mockReturnValue(vi.fn());
    disposables.push(commands.registerCommand('palette.switch', run));
    try {
      const palette = showCodeCommandPalette();
      await vi.waitFor(() => expect(quickInput.value?.kind).toBe('pick'));
      store.state.workspaceId = 'after';
      quickInput.value!.choose(
        quickInput.value!.items.findIndex((item) => item.description === 'palette.switch'),
      );
      await palette;
      expect(run).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'negative' }));
    } finally {
      notify.mockRestore();
      store.state.workspaceId = '';
    }
  });
  it('uses one command registry and declarative palette visibility and enablement', async () => {
    disposables.push(
      registerEditorContributions({
        commands: [
          {
            command: 'palette.run',
            title: 'Format document',
            category: 'ANH',
            enablement: 'palette.enabled',
          },
          { command: 'palette.hidden', title: 'Hidden' },
          { command: 'palette.unimplemented', title: 'Not yet available' },
        ],
        menus: {
          commandPalette: [
            { command: 'palette.hidden', when: 'false' },
            { command: 'palette.run', when: 'palette.visible' },
          ],
        },
      }),
    );
    for (const id of ['palette.run', 'palette.hidden', '_palette.internal', 'palette.fallback'])
      disposables.push(commands.registerCommand(id, () => {}));
    let items = commandPaletteItems(null, await commands.getCommands());
    expect(items.map((item) => item.id)).toContain('palette.fallback');
    expect(items.map((item) => item.id)).not.toEqual(
      expect.arrayContaining([
        'palette.run',
        'palette.hidden',
        'palette.unimplemented',
        '_palette.internal',
        'setContext',
      ]),
    );
    expect(
      items.some((item) =>
        ['palette.hidden', 'palette.unimplemented', '_palette.internal', 'setContext'].includes(
          item.id,
        ),
      ),
    ).toBe(false);
    await commands.executeCommand('setContext', 'palette.visible', true);
    items = commandPaletteItems(null, await commands.getCommands());
    expect(items.find((item) => item.id === 'palette.run')).toMatchObject({
      label: 'ANH: Format document',
      enabled: false,
    });
    await commands.executeCommand('setContext', 'palette.enabled', true);
    expect(
      commandPaletteItems(null, await commands.getCommands()).find(
        (item) => item.id === 'palette.run',
      )?.enabled,
    ).toBe(true);
  });
  it('activates the Code-owned portable ANH entry before any editor mounts and cleans its commands on reload', async () => {
    const lockHost = commands.registerCommand('_anh.host.smartTabGroupLock', () => ({ acquire: () => undefined }));
    const id = 'test.actual-anh';
    const registration = registerPortableExtension({
      id,
      packageJSON: { contributes: CODE_CONFIGURATION_CONTRIBUTIONS },
      extensionUri: { fsPath: '/anh' } as vscode.Uri,
      createContext: () =>
        Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext),
      load: () => Promise.resolve({ activate: activateAnh }),
      mountContributions: () => registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS),
    });
    try {
      await extensions.getExtension(id)!.activate();
      expect(await commands.getCommands()).toContain('andrea.formatDocument');
      expect(await commands.getCommands()).toContain('andrea.smartEnter');
      expect(await commands.getCommands()).toContain('andrea.notes.createCustomNote');
      expect(await commands.getCommands()).toContain('AndreaNovelHelper.openWith');
      expect(await commands.getCommands()).toContain('andrea.openFileAt');
      expect(await commands.getCommands()).toContain('andrea.openRoleSource');
      expect(
        statusBarItems.value.find((item) => item.id === 'andrea.layoutSettings'),
      ).toMatchObject({ visible: true, command: 'andrea.quickSettings' });
      expect(
        commandPaletteItems(null, await commands.getCommands()).some(
          (item) => item.id === 'andrea.openWritingDashboard',
        ),
      ).toBe(true);
      const f = fixture('甲。\n乙。', 700),
        file = { uid: 700, path: 'book.txt', content: f.text() } as OpenFile;
      disposables.push(attachCodeEditor(f.editor, () => file));
      await executeCodeCommand(700, 'andrea.formatDocument.addBlanks');
      expect(f.text()).toBe('    甲。\n\n    乙。');
      await deactivatePortableExtension(id);
      expect(await commands.getCommands()).not.toContain('andrea.formatDocument');
      expect(await commands.getCommands()).not.toContain('andrea.smartEnter');
      expect(await commands.getCommands()).not.toContain('andrea.notes.createCustomNote');
      expect(await commands.getCommands()).not.toContain('AndreaNovelHelper.openWith');
      expect(await commands.getCommands()).not.toContain('andrea.openFileAt');
      expect(await commands.getCommands()).not.toContain('andrea.openRoleSource');
      expect(
        statusBarItems.value.find((item) => item.id === 'andrea.layoutSettings'),
      ).toBeUndefined();
      expect(codeContextKeys.value['andrea.typeset.smartEnterOn']).toBe(false);
      await extensions.getExtension(id)!.activate();
      expect(
        (await commands.getCommands()).filter((id) => id === 'andrea.formatDocument'),
      ).toHaveLength(1);
    } finally {
      lockHost.dispose();
      await deactivatePortableExtension(id);
      registration.dispose();
    }
  });
  it('runs the original Code smart Enter with one undoable edit through the editor facade', async () => {
    const f = fixture('甲乙', 710),
      file = { uid: 710, path: 'enter.txt', content: f.text() } as OpenFile;
    disposables.push(attachCodeEditor(f.editor, () => file));
    const context = { subscriptions: [] as vscode.Disposable[] };
    registerSmartEnter(context as unknown as vscode.ExtensionContext);
    disposables.push(...context.subscriptions);
    getCodeEditor(710)!.selection = new Selection(0, 2, 0, 2);
    await executeCodeCommand(710, 'andrea.smartEnter');
    expect(f.text()).toBe('甲乙\n\n    ');
    expect(f.raw.executeEdits).toHaveBeenCalledTimes(1);
    expect(getCodeEditor(710)!.selection.active).toEqual(new Position(2, 4));
    f.undo();
    expect(f.text()).toBe('甲乙');
  });
  it('routes native typing to the command tab, respects readonly and applies Code editor options', async () => {
    const f = fixture('甲', 711),
      g = fixture('乙', 712);
    disposables.push(
      attachCodeEditor(f.editor, () => ({ uid: 711, path: 'a.txt', content: '甲' }) as OpenFile),
      attachCodeEditor(g.editor, () => ({ uid: 712, path: 'b.txt', content: '乙' }) as OpenFile),
    );
    await executeCodeCommand(711, 'default:type', { text: '\n' });
    expect(f.raw.trigger).toHaveBeenCalledExactlyOnceWith('code-api', 'type', { text: '\n' });
    expect(g.raw.trigger).not.toHaveBeenCalled();
    vi.spyOn(f.raw, 'getOption').mockReturnValue(true);
    await executeCodeCommand(711, 'default:type', { text: 'blocked' });
    expect(f.raw.trigger).toHaveBeenCalledTimes(1);
    getCodeEditor(711)!.options = {
      tabSize: 8,
      insertSpaces: false,
      lineNumbers: 2,
      cursorStyle: 2,
    };
    expect(f.model.updateOptions).toHaveBeenCalledWith({ tabSize: 8, insertSpaces: false });
    expect(f.raw.updateOptions).toHaveBeenCalledWith({ lineNumbers: 'relative' });
    expect(f.raw.updateOptions).toHaveBeenCalledWith({ cursorStyle: 'block' });
  });
  it('routes the standard insertSnippet command to its originating tab and leaves unknown named snippets unchanged', async () => {
    const f = fixture('甲', 713), g = fixture('乙', 714);
    disposables.push(attachCodeEditor(f.editor, () => ({ uid: 713, path: 'a.txt', content: '甲' }) as OpenFile),
      attachCodeEditor(g.editor, () => ({ uid: 714, path: 'b.txt', content: '乙' }) as OpenFile));
    const first = vi.spyOn(getCodeEditor(713)!, 'insertSnippet').mockResolvedValue(true);
    const other = vi.spyOn(getCodeEditor(714)!, 'insertSnippet').mockResolvedValue(false);
    expect(await executeCodeCommand(713, 'editor.action.insertSnippet', { snippet: '${1:角色}和$1' })).toBe(true);
    expect(first).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ value: '${1:角色}和$1' }));
    expect(other).not.toHaveBeenCalled();
    expect(await executeCodeCommand(713, 'editor.action.insertSnippet', { name: 'unknown' })).toBe(false);
    expect(await commands.getCommands()).toContain('editor.action.insertSnippet');
  });
  it('targets standard lock commands at their originating split and honors explicit group focus', async () => {
    const store = useWorkspaceStore(); store.state.openFiles = []; store.restoreEditorGroups();
    const file = store.upsertAndFocus({ path: 'locked.md', name: 'locked.md', content: '甲' })!;
    const first = store.state.editorGroups.activeGroupId;
    const second = store.splitEditorGroup(first, 'right')!;
    const a = store.getGroupFiles(first)[0]!, b = store.getGroupFiles(second)[0]!;
    disposables.push(attachCodeEditor(fixture('甲').editor, () => a), attachCodeEditor(fixture('甲').editor, () => b), registerCodeGroupCommands());
    await executeCodeCommand(a.editorInstanceId!, 'workbench.action.lockEditorGroup');
    expect(store.state.editorGroups.groups[first]?.locked).toBe(true);
    expect(store.state.editorGroups.groups[second]?.locked).toBeFalsy();
    await executeCodeCommand(a.editorInstanceId!, 'workbench.action.toggleEditorGroupLock');
    expect(store.state.editorGroups.groups[first]?.locked).toBe(false);
    await commands.executeCommand('workbench.action.focusGroup', 1); expect(store.state.editorGroups.activeGroupId).toBe(first);
    await commands.executeCommand('workbench.action.focusGroup', -1); expect(store.state.editorGroups.activeGroupId).toBe(first);
    expect(await commands.getCommands()).toContain('workbench.action.unlockEditorGroup');
    store.closeFile(file.path);
  });
  it('renders the actual Code editor/title contribution on the correct file type and executes on the clicked tab', async () => {
    const f = fixture('共享正文', 90),
      g = fixture('共享正文', 90);
    const a = {
      uid: 90,
      editorInstanceId: 901,
      path: 'a.md',
      name: 'a.md',
      content: '共享正文',
      activeEditorId: 'monaco',
    } as OpenFile;
    const b = { ...a, editorInstanceId: 902 };
    disposables.push(
      attachCodeEditor(f.editor, () => a),
      attachCodeEditor(g.editor, () => b),
    );
    const run = vi.fn(() => window.activeTextEditor);
    disposables.push(
      commands.registerCommand('andrea.comments.open', run),
      registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS),
    );
    const action = resolveEditorTitle(a).primary.find(
      (action) => action.command === 'andrea.comments.open',
    )!;
    expect(action.title).not.toMatch(/^%/);
    expect(action.enabled).toBe(true);
    expect(
      resolveEditorTitle({
        ...a,
        name: 'a.ts',
        path: 'a.ts',
        activeEditorId: 'other',
        editorInstanceId: 999,
      }).primary,
    ).toHaveLength(0);
    expect(await executeEditorTitleAction(a, action.id)).toBe(getCodeEditor(901));
    expect(window.activeTextEditor).toBe(getCodeEditor(902));
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ scheme: 'file' }));
    expect(getCodeEditor(901)!.document.uri.toString()).toBe('file:///a.md');
  });
  it('supports when, enablement, ordering, submenus, alternate commands and reversible declarations', async () => {
    const file = {
      uid: 92,
      path: 'book.md',
      name: 'book.md',
      content: '',
      activeEditorId: 'milkdown',
      onSave: () => {},
    } as OpenFile;
    const regular = vi.fn(),
      alternate = vi.fn();
    disposables.push(
      commands.registerCommand('menu.run', regular),
      commands.registerCommand('menu.alt', alternate),
    );
    const registration = registerEditorContributions({
      commands: [
        { command: 'menu.run', title: 'Run', icon: '$(play)', enablement: 'menu.enabled' },
        { command: 'menu.alt', title: 'Alt', enablement: 'menu.enabled' },
      ],
      submenus: [{ id: 'menu.children', label: 'Children' }],
      menus: {
        'editor/title': [
          {
            command: 'menu.run',
            when: 'menu.visible && resourceExtname == .md',
            group: 'navigation@20',
            alt: 'menu.alt',
          },
          { submenu: 'menu.children', when: 'menu.visible', group: 'navigation@10' },
          { command: 'menu.run', when: 'menu.visible', group: '2_overflow' },
        ],
        'menu.children': [{ command: 'menu.run' }, { submenu: 'menu.children' }],
      },
    });
    disposables.push(registration);
    expect(resolveEditorTitle(file).primary).toEqual([]);
    await commands.executeCommand('setContext', 'menu.visible', true);
    let result = resolveEditorTitle(file);
    expect(result.primary.map((action) => action.title)).toEqual(['Children', 'Run']);
    expect(result.secondary).toHaveLength(1);
    expect(result.primary[1]!.enabled).toBe(false);
    await executeEditorTitleAction(file, result.primary[1]!.id);
    expect(regular).not.toHaveBeenCalled();
    await commands.executeCommand('setContext', 'menu.enabled', true);
    result = resolveEditorTitle(file, { alt: true });
    expect(result.primary[1]!.title).toBe('Alt');
    // Non-Monaco tabs receive an intentional empty TextEditor scope, never another group's editor.
    await executeEditorTitleAction(file, result.primary[1]!.id, true);
    expect(alternate).toHaveBeenCalledOnce();
    registration.dispose();
    expect(resolveEditorTitle(file).primary).toEqual([]);
  });
  it('provides no text editor from another tab when a non-text title command runs', async () => {
    const f = fixture('unrelated', 93);
    disposables.push(
      attachCodeEditor(f.editor, () => ({ uid: 93, path: 'other.txt' }) as OpenFile),
    );
    const file = { uid: 94, name: 'image.png', path: 'image.png', content: '' } as OpenFile;
    disposables.push(
      commands.registerCommand('menu.capture', () => window.activeTextEditor),
      registerEditorContributions({
        commands: [{ command: 'menu.capture', title: 'Capture' }],
        menus: { 'editor/title': [{ command: 'menu.capture', group: 'navigation' }] },
      }),
    );
    const action = resolveEditorTitle(file).primary[0]!;
    expect(await executeEditorTitleAction(file, action.id)).toBeUndefined();
    expect(window.activeTextEditor).toBe(getCodeEditor(93));
  });
  it('routes commands to tab instances sharing a document and retains resource scope after one closes', async () => {
    const f = fixture('共享', 80),
      g = fixture('共享', 80);
    g.raw.getModel = () => f.model;
    const root = { kind: 'directory' as const, name: 'book' };
    const a = { uid: 80, editorInstanceId: 801, path: 'a.md', workspaceRoot: root } as OpenFile;
    const b = { ...a, editorInstanceId: 802 };
    const first = attachCodeEditor(f.editor, () => a),
      second = attachCodeEditor(g.editor, () => b);
    disposables.push(
      first,
      second,
      commands.registerCommand('test.view', () => window.activeTextEditor),
    );
    expect(window.visibleTextEditors).toEqual([getCodeEditor(801), getCodeEditor(802)]);
    const load = vi.spyOn(codeConfiguration, 'load').mockResolvedValue(undefined);
    try {
      expect(await executeCodeCommand(801, 'test.view')).toBe(getCodeEditor(801));
      first.dispose();
      expect(window.visibleTextEditors).toEqual([getCodeEditor(802)]);
      expect(await executeCodeCommand(802, 'test.view')).toBe(getCodeEditor(802));
      expect(load).toHaveBeenLastCalledWith(root);
    } finally {
      load.mockRestore();
    }
  });
  it('runs the actual unchanged Code formatting command on Lite and makes one undoable edit', async () => {
    const fixtureEditor = fixture('甲。\n乙。');
    const file = {
      uid: 1,
      name: 'book.txt',
      path: 'book.txt',
      content: fixtureEditor.text(),
    } as OpenFile;
    disposables.push(attachCodeEditor(fixtureEditor.editor, () => file));
    const context = { subscriptions: disposables } as unknown as vscode.ExtensionContext;
    registerFormat(context);
    registerFormatWithBlanks(context);
    await executeCodeCommand(1, 'andrea.formatDocument.addBlanks');
    expect(fixtureEditor.text()).toBe('    甲。\n\n    乙。');
    expect(fixtureEditor.raw.executeEdits).toHaveBeenCalledTimes(1);
    expect(fixtureEditor.raw.pushUndoStop).toHaveBeenCalledTimes(2);
    fixtureEditor.undo();
    expect(fixtureEditor.text()).toBe('甲。\n乙。');
  });
  it('preserves reverse selections and UTF-16 offsets across the Monaco boundary', () => {
    const f = fixture('甲😀乙');
    disposables.push(
      attachCodeEditor(
        f.editor,
        () => ({ uid: 1, path: 'text.txt', content: f.text() }) as OpenFile,
      ),
    );
    const editor = getCodeEditor(1)!;
    editor.selection = new Selection(0, 4, 0, 1) as vscode.Selection;
    expect(editor.selection.isReversed).toBe(true);
    expect(editor.document.getText(editor.selection)).toBe('😀乙');
    expect(editor.document.offsetAt(new Position(0, 3) as vscode.Position)).toBe(3);
  });
  it('cleans a type from all editors and does not clear another type', () => {
    const f = fixture('甲乙');
    const first = new CodeEditorDecorations(f.editor),
      second = new CodeEditorDecorations(f.editor);
    disposables.push(first, second);
    const type = createTextEditorDecorationType({
      color: '#fff',
      rangeBehavior: DecorationRangeBehavior.ClosedClosed,
    });
    const other = createTextEditorDecorationType({ backgroundColor: '#123456' });
    disposables.push(type, other);
    const range = new Range(0, 0, 0, 1) as vscode.Range;
    first.setDecorations(type, [range]);
    second.setDecorations(type, [range]);
    first.setDecorations(other, [range]);
    expect(f.collections[0]?.set.mock.calls[0]?.[0]?.[0]).toMatchObject({
      range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 },
      options: { stickiness: 1 },
    });
    type.dispose();
    expect(f.collections[0]?.clear).toHaveBeenCalledTimes(1);
    expect(f.collections[1]?.clear).toHaveBeenCalledTimes(1);
    expect(f.collections[2]?.clear).not.toHaveBeenCalled();
    expect(() => first.setDecorations(type, [range])).toThrow('disposed');
    first.clear();
    expect(f.collections[2]?.clear).toHaveBeenCalledTimes(1);
  });
  it('maps theme-specific glyphs and ruler colors and restores its owned glyph margin', () => {
    const f = fixture('甲'), adapter = new CodeEditorDecorations(f.editor);
    disposables.push(adapter);
    let enabled = false;
    vi.spyOn(f.raw,'getOption').mockImplementation(() => enabled);
    f.raw.updateOptions.mockImplementation((options: {glyphMargin?:boolean}) => { if (options.glyphMargin !== undefined) enabled=options.glyphMargin; });
    const type=createTextEditorDecorationType({light:{gutterIconPath:Uri.parse('data:image/svg+xml,light'),overviewRulerColor:'#111'},dark:{gutterIconPath:Uri.parse('data:image/svg+xml,dark'),overviewRulerColor:'#eee'}});
    disposables.push(type);
    adapter.setDecorations(type,[new Range(0,0,0,1)]);
    expect(enabled).toBe(true);
    expect(f.collections[0]?.set.mock.calls[0]?.[0]?.[0].options).toMatchObject({glyphMarginClassName:expect.any(String),overviewRuler:{color:'#111',darkColor:'#eee'}});
    type.dispose();expect(enabled).toBe(false);
  });
  it('maps typography, theme colors, hovers, whole lines and content attachments', () => {
    const f = fixture('甲');
    const adapter = new CodeEditorDecorations(f.editor);
    disposables.push(adapter);
    const type = createTextEditorDecorationType({
      color: new ThemeColor('editor.foreground'),
      isWholeLine: true,
      before: { contentText: '→' },
      after: { contentText: '批注' },
      overviewRulerColor: '#123456',
    });
    disposables.push(type);
    adapter.setDecorations(type, [
      {
        range: new Range(0, 0, 0, 1) as vscode.Range,
        hoverMessage: '说明',
        renderOptions: { after: { contentText: '提示' } },
      },
    ]);
    expect(f.collections[0]?.set.mock.calls[0]?.[0]?.[0].options).toMatchObject({
      isWholeLine: true,
      beforeContentClassName: expect.any(String),
      afterContentClassName: expect.any(String),
      hoverMessage: [{ value: '说明' }],
      overviewRuler: { color: '#123456', position: 7 },
    });
    expect(
      decorationCSS({
        color: new ThemeColor('editor.foreground'),
        fontWeight: 'bold',
        backgroundColor: '#123',
        unknown: 'ignored',
      }),
    ).toEqual({
      color: 'var(--vscode-editor-foreground)',
      'font-weight': 'bold',
      'background-color': '#123',
    });
    f.switchModel();
    expect(f.collections[0]?.clear).toHaveBeenCalledTimes(1);
  });
  it('preserves MarkdownString metadata and multiple hover blocks through the Monaco adapter', () => {
    const f = fixture('甲'),
      adapter = new CodeEditorDecorations(f.editor);
    const type = createTextEditorDecorationType({});
    disposables.push(adapter, type);
    const markdown = new MarkdownString('$(book) **角色**', true);
    markdown.baseUri = Uri.file('/book/roles/人物.md');
    markdown.supportHtml = true;
    markdown.isTrusted = { enabledCommands: ['anh.open'] };
    adapter.setDecorations(type, [
      {
        range: new Range(0, 0, 0, 1) as vscode.Range,
        hoverMessage: [markdown, new MarkdownString('第二段')],
      },
    ]);
    const options = f.collections[0]?.set.mock.calls[0]?.[0]?.[0].options;
    expect(options.hoverMessage).toHaveLength(2);
    expect(options.hoverMessage[0]).toBe(markdown);
    expect(options.hoverMessage[0]).toMatchObject({
      supportHtml: true,
      supportThemeIcons: true,
      baseUri: markdown.baseUri,
      isTrusted: { enabledCommands: ['anh.open'] },
    });
  });
  it.each(['replace', 'clear', 'dispose', 'scope'] as const)(
    'discards decoration image reads after %s',
    async (action) => {
      const f = fixture('甲'),
        adapter = new CodeEditorDecorations(f.editor),
        type = createTextEditorDecorationType({});
      disposables.push(adapter, type);
      let current = true,
        release!: (bytes: Uint8Array) => void;
      const readFile = vi.fn(
        () =>
          new Promise<Uint8Array>((resolve) => {
            release = resolve;
          }),
      );
      const bridge = setCodeMarkdownResourceHost({ readFile, captureScope: () => () => current });
      const markdown = new MarkdownString('![头像](pic.png)');
      markdown.baseUri = { toString: () => 'file:///book/角色.md' } as vscode.Uri;
      try {
        adapter.setDecorations(type, [{ range: new Range(0, 0, 0, 1), hoverMessage: markdown }]);
        await vi.waitFor(() => expect(readFile).toHaveBeenCalledOnce());
        if (action === 'replace')
          adapter.setDecorations(type, [
            { range: new Range(0, 0, 0, 1), hoverMessage: '新的说明' },
          ]);
        else if (action === 'clear') adapter.clear();
        else if (action === 'dispose') type.dispose();
        else current = false;
        release(new Uint8Array([1]));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(f.collections[0]!.set).toHaveBeenCalledTimes(action === 'replace' ? 2 : 1);
        const initial = f.collections[0]!.set.mock.calls[0]![0]![0].options.hoverMessage[0];
        expect(markdownImageResource('pic.png', initial)).toMatch(/^data:image\/gif/);
      } finally {
        bridge.dispose();
      }
    },
  );
  it('reports unsupported commands instead of pretending they succeeded', async () => {
    await expect(commands.executeCommand('not-implemented')).rejects.toThrow('尚未实现');
  });
  it('excludes cached hidden tabs from visible editors and updates the active editor', () => {
    const f = fixture('甲', 10),
      g = fixture('乙', 11);
    disposables.push(
      attachCodeEditor(f.editor, () => ({ uid: 10, path: 'a.txt' }) as OpenFile),
      attachCodeEditor(g.editor, () => ({ uid: 11, path: 'b.txt' }) as OpenFile),
    );
    setCodeEditorVisible(10, false);
    expect(window.visibleTextEditors).toEqual([getCodeEditor(11)]);
    expect(window.activeTextEditor).toBe(getCodeEditor(11));
    setCodeEditorVisible(11, false);
    setCodeEditorVisible(10, true);
    expect(window.activeTextEditor).toBe(getCodeEditor(10));
  });
});
