import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type * as Monaco from 'monaco-editor';
const state = vi.hoisted(() => ({
  providers: [] as {
    provider: Monaco.languages.CompletionItemProvider;
    dispose: ReturnType<typeof vi.fn>;
  }[],
  documents: new WeakMap<object, vscode.TextDocument>(),
  commands: new Map<string, (...args: unknown[]) => unknown>(),
}));
vi.mock('../src/services/codeTextDocuments', () => ({
  codeDocumentForModel: (model: object) => state.documents.get(model),
  documentEvents: { onDidOpenTextDocument: () => ({ dispose() {} }) },
}));
vi.mock('monaco-editor', () => ({
  Range: class {
    constructor(
      public startLineNumber: number,
      public startColumn: number,
      public endLineNumber: number,
      public endColumn: number,
    ) {}
  },
  languages: {
    CompletionItemKind: { Text: 100, Method: 101, Snippet: 200, Class: 300 },
    CompletionItemInsertTextRule: { InsertAsSnippet: 4, KeepWhitespace: 1 },
    CompletionTriggerKind: { Invoke: 7, TriggerCharacter: 8, TriggerForIncompleteCompletions: 9 },
    registerCompletionItemProvider: (
      _selector: unknown,
      provider: Monaco.languages.CompletionItemProvider,
    ) => {
      const dispose = vi.fn();
      state.providers.push({ provider, dispose });
      return { dispose };
    },
  },
  editor: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      state.commands.set(id, handler);
      return { dispose: () => state.commands.delete(id) };
    },
  },
}));
import { Position, Range } from '@anh/compat-core';
import { createCodeLanguages, matchCodeDocument } from '../src/services/codeLanguages';
import {
  CompletionItem,
  CompletionItemKind,
  CompletionList,
  SnippetString,
  CompletionTriggerKind,
} from '../src/services/codeCompletionPrimitives';
import { CancellationTokenSource, MarkdownString } from '../src/services/codeRuntimePrimitives';
import {
  setCodeMarkdownResourceHost,
  markdownImageResource,
} from '../src/services/codeMarkdownResources';
function fixture() {
  let version = 1,
    closed = false;
  const document = {
    uri: { scheme: 'file', authority: '', fsPath: '/book/chapter.md' },
    languageId: 'markdown',
    get isClosed() {
      return closed;
    },
  } as vscode.TextDocument;
  const model = {
    getVersionId: () => version,
    isDisposed: () => closed,
    getWordUntilPosition: () => ({ word: '安', startColumn: 2, endColumn: 3 }),
  } as unknown as Monaco.editor.ITextModel;
  state.documents.set(model, document);
  const token = new CancellationTokenSource();
  const invoke = () =>
    state.providers
      .at(-1)!
      .provider.provideCompletionItems(
        model,
        { lineNumber: 2, column: 3 } as Monaco.Position,
        { triggerKind: 8 as Monaco.languages.CompletionTriggerKind, triggerCharacter: '@' },
        token.token,
      );
  return {
    document,
    model,
    token,
    invoke,
    edit: () => version++,
    close: () => {
      closed = true;
    },
  };
}
afterEach(() => {
  state.providers.length = 0;
  state.commands.clear();
});

describe('Code language completion API', () => {
  it.each(['edit', 'cancel', 'dispose', 'scope', 'release'] as const)(
    'discards lazy documentation image bytes after %s',
    async (action) => {
      const f = fixture();
      let current = true,
        release!: (value: Uint8Array) => void;
      const readFile = vi.fn(
        () =>
          new Promise<Uint8Array>((resolve) => {
            release = resolve;
          }),
      );
      const bridge = setCodeMarkdownResourceHost({ readFile, captureScope: () => () => current });
      const documentation = new MarkdownString('![头像](pic.png)');
      documentation.baseUri = { toString: () => 'file:///book/人物.md' } as vscode.Uri;
      const registration = createCodeLanguages(
        vi.fn(),
        undefined,
        () => () => current,
      ).registerCompletionItemProvider('markdown', {
        provideCompletionItems: () => [{ label: '角色', documentation }],
      });
      try {
        const list = (await f.invoke()) as Monaco.languages.CompletionList;
        const item = list.suggestions[0]!;
        const pending = state.providers.at(-1)!.provider.resolveCompletionItem!(
          item,
          f.token.token,
        );
        await vi.waitFor(() => expect(readFile).toHaveBeenCalledOnce());
        if (action === 'scope') current = false;
        else if (action === 'cancel') f.token.cancel();
        else if (action === 'dispose') registration.dispose();
        else if (action === 'release') list.dispose!();
        else f.edit();
        release(new Uint8Array([1]));
        await pending;
        expect(
          markdownImageResource('pic.png', item.documentation as vscode.MarkdownString),
        ).toMatch(/^data:image\/gif/);
      } finally {
        registration.dispose();
        bridge.dispose();
      }
    },
  );
  it('matches actual document URIs, language, scheme and relative patterns independently of the model URI', () => {
    const { document } = fixture();
    expect(matchCodeDocument('markdown', document)).toBe(10);
    expect(matchCodeDocument('*', document)).toBe(5);
    expect(
      matchCodeDocument(
        [{ language: 'plaintext' }, { scheme: 'file', pattern: '**/*.md' }],
        document,
      ),
    ).toBe(10);
    expect(matchCodeDocument({ scheme: 'untitled' }, document)).toBe(0);
    expect(
      matchCodeDocument(
        {
          pattern: {
            baseUri: { scheme: 'file', authority: '', fsPath: '/book' },
            pattern: '*.md',
          } as vscode.RelativePattern,
        },
        document,
      ),
    ).toBe(10);
    expect(
      matchCodeDocument(
        {
          pattern: {
            baseUri: { scheme: 'file', authority: '', fsPath: '/other' },
            pattern: '*.md',
          } as vscode.RelativePattern,
        },
        document,
      ),
    ).toBe(0);
    const windowsDocument = {
      ...document,
      uri: { scheme: 'file', authority: '', fsPath: 'C:\\Book\\Chapter.MD' },
    } as vscode.TextDocument;
    expect(
      matchCodeDocument(
        {
          pattern: {
            baseUri: { scheme: 'file', authority: '', fsPath: 'c:\\book' },
            pattern: '*.md',
          } as vscode.RelativePattern,
        },
        windowsDocument,
      ),
    ).toBe(10);
  });
  it('preserves snippets, enum meanings, replacement ranges, Markdown metadata, edits and accepted commands', async () => {
    const f = fixture(),
      execute = vi.fn().mockResolvedValue(undefined),
      api = createCodeLanguages(execute);
    const source = new CompletionItem(
      { label: '角色', description: 'Code' },
      CompletionItemKind.Snippet,
    );
    source.insertText = new SnippetString('${1:姓名}$0');
    source.keepWhitespace = true;
    source.range = {
      inserting: new Range(1, 0, 1, 2) as vscode.Range,
      replacing: new Range(1, 0, 1, 4) as vscode.Range,
    };
    source.documentation = new MarkdownString('**角色**', true);
    source.documentation.isTrusted = { enabledCommands: ['test.accept'] };
    source.additionalTextEdits = [
      { range: new Range(0, 0, 0, 0) as vscode.Range, newText: '# 角色\n' },
    ];
    source.sortText = '001';
    source.filterText = '@角色';
    source.commitCharacters = [';'];
    source.preselect = true;
    source.command = { title: '完成', command: 'test.accept', arguments: ['角色', 2] };
    const provide = vi.fn(() => new CompletionList([source], true));
    const registration = api.registerCompletionItemProvider(
      { language: 'markdown', scheme: 'file' },
      { provideCompletionItems: provide },
      '@',
    );
    const list = (await f.invoke()) as Monaco.languages.CompletionList;
    expect(provide).toHaveBeenCalledWith(f.document, new Position(1, 2), f.token.token, {
      triggerKind: CompletionTriggerKind.TriggerCharacter,
      triggerCharacter: '@',
    });
    expect(list.incomplete).toBe(true);
    const result = list.suggestions[0]!;
    expect(result).toMatchObject({
      kind: 200,
      insertText: '${1:姓名}$0',
      insertTextRules: 5,
      range: {
        insert: { startColumn: 1, endColumn: 3 },
        replace: { startColumn: 1, endColumn: 5 },
      },
      sortText: '001',
      filterText: '@角色',
      preselect: true,
      commitCharacters: [';'],
      additionalTextEdits: [{ text: '# 角色\n' }],
    });
    expect(result.documentation).toBe(source.documentation);
    await state.commands.get(result.command!.id)!(undefined, ...result.command!.arguments!);
    expect(execute).toHaveBeenCalledWith('test.accept', '角色', 2);
    registration.dispose();
    expect(state.providers[0]!.dispose).toHaveBeenCalledOnce();
    expect(state.commands.size).toBe(0);
  });
  it.each(['edit', 'cancel', 'close', 'unload'] as const)(
    'discards a pending result after %s',
    async (reason) => {
      const f = fixture();
      let resolve!: (value: vscode.CompletionItem[]) => void;
      const provide = vi.fn(
        () =>
          new Promise<vscode.CompletionItem[]>((done) => {
            resolve = done;
          }),
      );
      const registration = createCodeLanguages(vi.fn()).registerCompletionItemProvider('markdown', {
        provideCompletionItems: provide,
      });
      const pending = f.invoke();
      if (reason === 'edit') f.edit();
      if (reason === 'cancel') f.token.cancel();
      if (reason === 'close') f.close();
      if (reason === 'unload') registration.dispose();
      resolve([new CompletionItem('旧建议')]);
      expect(await pending).toBeUndefined();
      registration.dispose();
    },
  );
  it('resolves the original item, preserving insertion data, and does not call mismatched selectors', async () => {
    const f = fixture(),
      source = new CompletionItem('角色', CompletionItemKind.Text);
    const resolveCompletionItem = vi.fn((item: vscode.CompletionItem) => {
      item.detail = '完整说明';
      item.insertText = '不能改变插入值';
      return item;
    });
    const provideCompletionItems = vi.fn(() => [source]);
    const api = createCodeLanguages(vi.fn()),
      registration = api.registerCompletionItemProvider('markdown', {
        provideCompletionItems,
        resolveCompletionItem,
      });
    const result = (await f.invoke()) as Monaco.languages.CompletionList;
    const resolved = await state.providers[0]!.provider.resolveCompletionItem!(
      result.suggestions[0]!,
      f.token.token,
    );
    expect(resolveCompletionItem).toHaveBeenCalledWith(source, f.token.token);
    expect(resolved).toMatchObject({ detail: '完整说明', insertText: '角色', kind: 100 });
    registration.dispose();
    const other = api.registerCompletionItemProvider('plaintext', { provideCompletionItems });
    expect(await f.invoke()).toBeUndefined();
    expect(provideCompletionItems).toHaveBeenCalledOnce();
    other.dispose();
  });
  it('builds snippet placeholders and choices without turning literal text into snippet syntax', () => {
    const snippet = new SnippetString()
      .appendText('$x}\\')
      .appendPlaceholder('姓名')
      .appendChoice(['a,b', 'c|d'])
      .appendVariable('NAME', (s) => s.appendPlaceholder('默认'))
      .appendTabstop(0);
    expect(snippet.value).toBe('\\$x\\}\\\\${1:姓名}${2|a\\,b,c\\|d|}${NAME:${3:默认}}$0');
  });
  it('discards delayed resolution metadata when the original document version changes', async () => {
    const f = fixture();
    let resume!: () => void;
    const gate = new Promise<void>((done) => {
      resume = done;
    });
    const registration = createCodeLanguages(vi.fn()).registerCompletionItemProvider('markdown', {
      provideCompletionItems: () => [new CompletionItem('角色')],
      async resolveCompletionItem(item) {
        await gate;
        return { ...item, detail: '过期说明' };
      },
    });
    const list = (await f.invoke()) as Monaco.languages.CompletionList;
    const pending = state.providers[0]!.provider.resolveCompletionItem!(
      list.suggestions[0]!,
      f.token.token,
    );
    f.edit();
    resume();
    expect(await pending).not.toHaveProperty('detail');
    registration.dispose();
  });
});
