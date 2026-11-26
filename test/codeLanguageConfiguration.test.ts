import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type * as monaco from 'monaco-editor';
const state = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  root: '/book',
  registrations: [] as {
    language: string;
    configuration: monaco.languages.LanguageConfiguration;
    disposed: boolean;
    priority: number;
  }[],
  configurationListeners: new Set<(event: vscode.ConfigurationChangeEvent) => void>(),
  workspaceListeners: new Set<() => void>(),
  documentListeners: new Set<(event: vscode.TextDocumentChangeEvent) => void>(),
  editor: undefined as vscode.TextEditor | undefined,
}));
vi.mock('monaco-editor', () => ({
  languages: {
    getLanguages: () => ['markdown', 'plaintext', 'custom'].map((id) => ({ id })),
    setLanguageConfiguration(
      language: string,
      configuration: monaco.languages.LanguageConfiguration,
    ) {
      if (!['markdown', 'plaintext', 'custom'].includes(language))
        throw new Error('Unknown language');
      const item = { language, configuration, disposed: false, priority: 100 };
      state.registrations.push(item);
      return {
        dispose() {
          item.disposed = true;
        },
      };
    },
  },
}));
vi.mock('monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js', () => ({
  StandaloneServices: {
    get: () => ({
      register(
        language: string,
        configuration: monaco.languages.LanguageConfiguration,
        priority: number,
      ) {
        const item = { language, configuration, priority, disposed: false };
        state.registrations.push(item);
        return {
          dispose: () => {
            item.disposed = true;
          },
        };
      },
    }),
  },
}));
vi.mock('monaco-editor/esm/vs/editor/common/languages/languageConfigurationRegistry.js', () => ({
  ILanguageConfigurationService: Symbol('language configuration'),
}));
vi.mock('vscode', async () => ({
  Position: (await import('@anh/compat-core')).Position,
  Selection: (await import('@anh/compat-core')).Selection,
  Range: (await import('@anh/compat-core')).Range,
  window: {
    get activeTextEditor() {
      return state.editor;
    },
  },
  languages: {
    setLanguageConfiguration: (await import('../src/services/codeLanguageConfiguration'))
      .setLanguageConfiguration,
  },
  workspace: {
    get workspaceFolders() {
      return [{ uri: { toString: () => state.root } }];
    },
    getConfiguration: () => ({
      get: (key: string, fallback?: unknown) => state.values[key] ?? fallback,
    }),
    onDidChangeConfiguration: (listener: (event: vscode.ConfigurationChangeEvent) => void) => {
      state.configurationListeners.add(listener);
      return { dispose: () => state.configurationListeners.delete(listener) };
    },
    onDidChangeWorkspaceFolders: (listener: () => void) => {
      state.workspaceListeners.add(listener);
      return { dispose: () => state.workspaceListeners.delete(listener) };
    },
    onDidChangeTextDocument: (listener: (event: vscode.TextDocumentChangeEvent) => void) => {
      state.documentListeners.add(listener);
      return { dispose: () => state.documentListeners.delete(listener) };
    },
  },
}));
import {
  setLanguageConfiguration,
  toMonacoLanguageConfiguration,
  SyntaxTokenType,
  IndentAction,
  installCodeLanguageConfigurationHost,
} from '../src/services/codeLanguageConfiguration';
import {
  registerAutoPairConfiguration,
  createAutoPairLanguageConfiguration,
  type AutoPairNativeOptions,
} from '../../andrea-novel-helper/src/typeset/autoPairConfiguration';
import { registerNativeQuoteCompletion } from '../../andrea-novel-helper/src/typeset/nativeQuoteCompletion';
import { Position, Range, Selection } from '@anh/compat-core';
const subscriptions: vscode.Disposable[] = [];
const context = () => ({ subscriptions }) as vscode.ExtensionContext;
const current = (language = 'plaintext') =>
  state.registrations
    .filter((item) => !item.disposed && item.language === language)
    .sort((a, b) => a.priority - b.priority)
    .at(-1)?.configuration;
const change = (key = 'andrea.typeset.pairs') =>
  state.configurationListeners.forEach((listener) =>
    listener({
      affectsConfiguration: (section: string) => key.startsWith(section),
    } as vscode.ConfigurationChangeEvent),
  );
beforeEach(() => {
  state.values = {};
  state.root = '/book';
  state.registrations = [];
  state.editor = undefined;
});
afterEach(() => {
  for (const item of subscriptions.splice(0).reverse()) item.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('standard Code language configuration', () => {
  it('converts token kinds, legacy surrounding tuples, indentation/Enter rules and comments without sharing mutable inputs', () => {
    const brackets: [string, string][] = [['<', '>']];
    const source = {
      comments: { lineComment: '//', blockComment: ['/*', '*/'] as [string, string] },
      brackets,
      wordPattern: /[\p{L}_]+/gu,
      autoClosingPairs: [
        {
          open: '“',
          close: '”',
          notIn: [SyntaxTokenType.Comment, SyntaxTokenType.String, SyntaxTokenType.RegEx],
        },
      ],
      surroundingPairs: [['「', '」'] as [string, string], { open: '《', close: '》' }],
      indentationRules: {
        increaseIndentPattern: /\{$/,
        decreaseIndentPattern: /^\}/,
        indentNextLinePattern: /:$/,
        unIndentedLinePattern: /^#/,
      },
      onEnterRules: [
        {
          beforeText: /^\{$/,
          afterText: /^\}$/,
          previousLineText: /start/,
          action: { indentAction: IndentAction.IndentOutdent, appendText: 'x', removeText: 1 },
        },
      ],
      autoCloseBefore: ' 。',
      colorizedBracketPairs: brackets,
      folding: { offSide: true, markers: { start: /^#region/, end: /^#endregion/ } },
    };
    const result = toMonacoLanguageConfiguration(source);
    expect(result.autoClosingPairs).toEqual([
      { open: '“', close: '”', notIn: ['comment', 'string', 'regex'] },
    ]);
    expect(result.surroundingPairs).toEqual([
      { open: '「', close: '」' },
      { open: '《', close: '》' },
    ]);
    expect(result.onEnterRules?.[0]?.action).toEqual({
      indentAction: 2,
      appendText: 'x',
      removeText: 1,
    });
    expect(result.wordPattern?.flags).toBe('gu');
    expect(result.wordPattern).not.toBe(source.wordPattern);
    source.brackets[0]![0] = 'changed';
    source.autoClosingPairs[0]!.notIn.length = 0;
    source.comments.blockComment[0] = 'changed';
    source.onEnterRules[0]!.action.appendText = 'changed';
    expect(result.brackets).toEqual([['<', '>']]);
    expect(result.comments?.blockComment).toEqual(['/*', '*/']);
    expect(result.autoClosingPairs?.[0]?.notIn).toHaveLength(3);
    expect(result.onEnterRules?.[0]?.action.appendText).toBe('x');
    expect(result.folding?.markers?.end.source).toBe('^#endregion');
  });
  it('retains deprecated Code pair definitions and electric doc comments, with public rules taking precedence', () => {
    const legacy: vscode.LanguageConfiguration = {
      __characterPairSupport: { autoClosingPairs: [{ open: 'a', close: 'b', notIn: ['comment'] }] },
      __electricCharacterSupport: {
        docComment: { scope: '', lineStart: '*', open: '/**', close: '*/' },
      },
    };
    expect(toMonacoLanguageConfiguration(legacy).autoClosingPairs).toEqual([
      { open: 'a', close: 'b', notIn: ['comment'] },
    ]);
    expect(toMonacoLanguageConfiguration(legacy).__electricCharacterSupport).toEqual({
      docComment: { open: '/**', close: '*/' },
    });
    expect(
      toMonacoLanguageConfiguration({ ...legacy, autoClosingPairs: [] }).autoClosingPairs,
    ).toEqual([]);
  });
  it('routes registrations and disposal to the real host stack and reports unknown languages', () => {
    const first = setLanguageConfiguration('custom', { brackets: [['(', ')']] });
    const second = setLanguageConfiguration('custom', { brackets: [['[', ']']] });
    expect(current('custom')?.brackets).toEqual([['[', ']']]);
    second.dispose();
    expect(current('custom')?.brackets).toEqual([['(', ')']]);
    first.dispose();
    expect(current('custom')).toBeUndefined();
    expect(() => setLanguageConfiguration('unknown', {})).toThrow('Unknown language');
  });
  it('replays extension rules above lazily loaded Monaco defaults and restores defaults on disposal', async () => {
    const publicMonaco = await import('monaco-editor');
    const registration = setLanguageConfiguration(
      'markdown',
      createAutoPairLanguageConfiguration([{ open: '【', close: '】' }], false),
    );
    try {
      await import('../src/services/codeMonacoLanguageConfiguration');
      expect(state.registrations.find((item) => item.priority === 100)?.disposed).toBe(true);
      expect(state.registrations.at(-1)?.priority).toBe(200);
      const builtin = publicMonaco.languages.setLanguageConfiguration('markdown', {
        surroundingPairs: [{ open: '(', close: ')' }],
      });
      expect(current('markdown')?.surroundingPairs).toEqual([{ open: '【', close: '】' }]);
      expect(() => setLanguageConfiguration('unknown', {})).toThrow('unknown language');
      registration.dispose();
      expect(current('markdown')?.surroundingPairs).toEqual([{ open: '(', close: ')' }]);
      builtin.dispose();
    } finally {
      registration.dispose();
      installCodeLanguageConfigurationHost((language, configuration) =>
        publicMonaco.languages.setLanguageConfiguration(language, configuration),
      );
    }
  });
  it('retains earlier bindings and backend when replay fails partway through installation', () => {
    const first = setLanguageConfiguration('markdown', { brackets: [['(', ')']] });
    const second = setLanguageConfiguration('plaintext', { brackets: [['[', ']']] });
    const dispose = vi.fn();
    try {
      expect(() =>
        installCodeLanguageConfigurationHost((language) => {
          if (language === 'plaintext') throw new Error('backend unavailable');
          return { dispose };
        }),
      ).toThrow('backend unavailable');
      expect(dispose).toHaveBeenCalledOnce();
      expect(current('markdown')?.brackets).toEqual([['(', ')']]);
      expect(current()?.brackets).toEqual([['[', ']']]);
      const later = setLanguageConfiguration('custom', {});
      expect(current('custom')).toEqual({});
      later.dispose();
    } finally {
      first.dispose();
      second.dispose();
    }
  });
});

function nativeQuoteFixture(initial = '“') {
  let text = initial,
    version = 1,
    valid = true,
    closed = false;
  const document = {
    getText: (range?: vscode.Range) =>
      range ? text.slice(range.start.character, range.end.character) : text,
    languageId: 'plaintext',
    get version() {
      return version;
    },
    get isClosed() {
      return closed;
    },
    positionAt: (offset: number) => new Position(0, offset),
    offsetAt: (position: vscode.Position) => position.character,
  } as vscode.TextDocument;
  const editor = {
    document,
    selection: new Selection(0, 1, 0, 1),
    get selections() {
      return [editor.selection];
    },
    edit: (callback: (builder: vscode.TextEditorEdit) => void) => {
      callback({
        insert: (position: vscode.Position, value: string) => insert(position.character, value),
      } as vscode.TextEditorEdit);
      return Promise.resolve(true);
    },
  };
  const insert = (offset: number, value: string) => {
    text = text.slice(0, offset) + value + text.slice(offset);
    version++;
    editor.selection = new Selection(0, offset + value.length, 0, offset + value.length);
  };
  state.editor = editor as unknown as vscode.TextEditor;
  const keyboard = {
    tapVirtualKey: vi.fn(() => {
      insert(1, '”');
    }),
  };
  const listener = registerNativeQuoteCompletion(
    {
      pairs: [{ open: '“', close: '”' }],
      chineseQuotes: [{ open: '“', close: '”' }],
      delay: 50,
      isCurrent: () => valid,
    },
    keyboard,
  );
  subscriptions.push(listener);
  return {
    editor,
    keyboard,
    listener,
    text: () => text,
    emit() {
      state.documentListeners.forEach((callback) =>
        callback({
          document,
          contentChanges: [
            { text: '“', range: new Range(0, 0, 0, 0), rangeOffset: 0, rangeLength: 0 },
          ],
        } as unknown as vscode.TextDocumentChangeEvent),
      );
    },
    type: () => insert(text.length, '新文字'),
    expire: () => {
      valid = false;
    },
    close: () => {
      closed = true;
    },
  };
}

describe('Code native IME host lifetime', () => {
  it('waits for the committed caret and moves it back only after observing the expected closer', async () => {
    vi.useFakeTimers();
    const fixture = nativeQuoteFixture();
    fixture.emit();
    await vi.advanceTimersByTimeAsync(100);
    expect(fixture.keyboard.tapVirtualKey).toHaveBeenCalledExactlyOnceWith(0xde, true);
    expect(fixture.text()).toBe('“”');
    expect(fixture.editor.selection.active.character).toBe(1);
  });
  it.each(['edit', 'switch', 'close', 'expire', 'dispose'])(
    'does not send a delayed native key after %s',
    async (reason) => {
      vi.useFakeTimers();
      const fixture = nativeQuoteFixture();
      fixture.emit();
      if (reason === 'edit') fixture.type();
      if (reason === 'switch') state.editor = undefined;
      if (reason === 'close') fixture.close();
      if (reason === 'expire') fixture.expire();
      if (reason === 'dispose') fixture.listener.dispose();
      await vi.advanceTimersByTimeAsync(100);
      expect(fixture.keyboard.tapVirtualKey).not.toHaveBeenCalled();
    },
  );
  it('keeps a moved caret after native insertion and avoids adding an already-present closer', async () => {
    vi.useFakeTimers();
    const fixture = nativeQuoteFixture();
    fixture.emit();
    await vi.advanceTimersByTimeAsync(50);
    fixture.editor.selection = new Selection(0, 0, 0, 0);
    await vi.advanceTimersByTimeAsync(50);
    expect(fixture.editor.selection.active.character).toBe(0);
    fixture.listener.dispose();
    const existing = nativeQuoteFixture('“”');
    existing.emit();
    await vi.advanceTimersByTimeAsync(100);
    expect(existing.keyboard.tapVirtualKey).not.toHaveBeenCalled();
    expect(existing.text()).toBe('“”');
  });
  it('falls back to an edit on native failure and cleans pending timers/listeners on disposal', async () => {
    vi.useFakeTimers();
    const fixture = nativeQuoteFixture();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fixture.keyboard.tapVirtualKey.mockImplementation(() => {
      throw new Error('keyboard unavailable');
    });
    fixture.emit();
    await vi.advanceTimersByTimeAsync(100);
    expect(fixture.text()).toBe('“”');
    expect(fixture.editor.selection.active.character).toBe(1);
    fixture.listener.dispose();
    expect(state.documentListeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('Code-owned auto-pair configuration in both hosts', () => {
  it('uses original defaults, legacy pair syntax, selection surroundings, and only the original two languages', async () => {
    state.values['andrea.typeset.pairs'] = '「」《》';
    const registration = registerAutoPairConfiguration(context());
    await registration.refresh();
    expect(current()?.autoClosingPairs).toEqual([
      { open: '「', close: '」' },
      { open: '《', close: '》' },
    ]);
    expect(current()?.surroundingPairs).toEqual([
      { open: '「', close: '」' },
      { open: '《', close: '》' },
    ]);
    expect(
      new Set(state.registrations.filter((item) => !item.disposed).map((item) => item.language)),
    ).toEqual(new Set(['markdown', 'plaintext']));
    state.values['andrea.typeset.pairs'] = ['“”', '“”', '()'];
    change();
    expect(current()?.autoClosingPairs).toEqual([
      { open: '“', close: '”' },
      { open: '(', close: ')' },
    ]);
    state.values['andrea.typeset.enableAutoPairs'] = false;
    change();
    expect(current()).toBeUndefined();
    state.values['andrea.typeset.enableAutoPairs'] = true;
    change();
    expect(current()).toBeDefined();
    state.values['AndreaNovelHelper.workspaceDisabled'] = true;
    change('AndreaNovelHelper.workspaceDisabled');
    expect(current()).toBeUndefined();
  });
  it('keeps Chinese quotes available when no native hook exists or initialization is unavailable', async () => {
    state.values['andrea.typeset.enableChineseIMEFix'] = true;
    const missing = registerAutoPairConfiguration(context());
    await missing.refresh();
    expect(current()?.autoClosingPairs).toContainEqual({ open: '“', close: '”' });
    missing.dispose();
    const failed = registerAutoPairConfiguration(context(), () => Promise.resolve(undefined));
    await failed.refresh();
    expect(current()?.autoClosingPairs).toContainEqual({ open: '“', close: '”' });
  });
  it('excludes only native-handled quotes when ready, bounds delay, and releases the old hook when settings change', async () => {
    state.values = {
      'andrea.typeset.enableChineseIMEFix': true,
      'andrea.typeset.chineseIMEDelay': 9999,
    };
    const hooks: { options: AutoPairNativeOptions; dispose: ReturnType<typeof vi.fn> }[] = [];
    const registration = registerAutoPairConfiguration(context(), (options) => {
      const hook = { options, dispose: vi.fn() };
      hooks.push(hook);
      return Promise.resolve(hook);
    });
    await registration.refresh();
    expect(hooks.at(-1)?.options.delay).toBe(500);
    expect(hooks.at(-1)?.options.isCurrent()).toBe(true);
    expect(current()?.autoClosingPairs).not.toContainEqual({ open: '“', close: '”' });
    expect(current()?.autoClosingPairs).toContainEqual({ open: '「', close: '」' });
    state.values['andrea.typeset.enableChineseIMEFix'] = false;
    change();
    expect(hooks.every((hook) => hook.dispose.mock.calls.length === 1)).toBe(true);
    expect(current()?.autoClosingPairs).toContainEqual({ open: '“', close: '”' });
    expect(hooks.every((hook) => !hook.options.isCurrent())).toBe(true);
  });
  it.each(['settings', 'workspace', 'dispose'])(
    'cannot restore a delayed native contribution after %s changes',
    async (reason) => {
      state.values['andrea.typeset.enableChineseIMEFix'] = true;
      const pending: {
        options: AutoPairNativeOptions;
        dispose: ReturnType<typeof vi.fn>;
        resolve(value: vscode.Disposable): void;
      }[] = [];
      const registration = registerAutoPairConfiguration(
        context(),
        (options) =>
          new Promise((resolve) => {
            pending.push({ options, dispose: vi.fn(), resolve });
          }),
      );
      const work = registration.refresh();
      if (reason === 'settings') {
        state.values['andrea.typeset.enableAutoPairs'] = false;
        change();
      }
      if (reason === 'workspace') {
        state.root = '/other';
        state.workspaceListeners.forEach((listener) => listener());
        state.root = '/book';
        state.values['andrea.typeset.enableAutoPairs'] = false;
        state.workspaceListeners.forEach((listener) => listener());
      }
      if (reason === 'dispose') registration.dispose();
      for (const item of pending) item.resolve(item);
      await work;
      await Promise.resolve();
      expect(
        pending.every((item) => item.dispose.mock.calls.length === 1 && !item.options.isCurrent()),
      ).toBe(true);
      expect(current()).toBeUndefined();
    },
  );
  it('cleans up a partial registration failure and removes its event listeners on disposal', async () => {
    const monaco = await import('monaco-editor'),
      original = monaco.languages.setLanguageConfiguration;
    const registration = registerAutoPairConfiguration(context());
    vi.spyOn(monaco.languages, 'setLanguageConfiguration').mockImplementation(
      (language, config) => {
        if (language === 'plaintext') throw new Error('registration failure');
        return original(language, config);
      },
    );
    await expect(registration.refresh()).rejects.toThrow('registration failure');
    expect(current('markdown')).toBeUndefined();
    registration.dispose();
    expect(state.configurationListeners.size).toBe(0);
    expect(state.workspaceListeners.size).toBe(0);
  });
  it('deduplicates original pairs without mutating the caller', () => {
    const pairs = [
      { open: '“', close: '”' },
      { open: '“', close: '”' },
    ];
    expect(createAutoPairLanguageConfiguration(pairs, false).autoClosingPairs).toHaveLength(1);
    expect(pairs).toHaveLength(2);
  });
});
