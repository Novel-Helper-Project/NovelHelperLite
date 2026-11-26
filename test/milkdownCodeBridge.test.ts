import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('monaco-editor', () => {
  const mkUri = (value: string) => {
    const schemeIdx = value.indexOf('://');
    const scheme = schemeIdx >= 0 ? value.slice(0, schemeIdx) : 'file';
    const path = schemeIdx >= 0 ? value.slice(schemeIdx + 3) : value;
    return {
      scheme,
      authority: '',
      path,
      fsPath: path,
      query: '',
      fragment: '',
      toString: () => value,
      with: () => mkUri(value),
    };
  };
  return {
    Uri: {
      parse: (value: string) => mkUri(value),
      file: (path: string) => mkUri(`file://${path}`),
    },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    Selection: class {
      constructor(
        public selectionStartLineNumber: number,
        public selectionStartColumn: number,
        public positionLineNumber: number,
        public positionColumn: number,
      ) {}
    },
    languages: {
      getLanguages: () => [{ id: 'markdown' }, { id: 'plaintext' }],
      register: vi.fn(),
      registerCompletionItemProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerHoverProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerDefinitionProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerReferenceProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerLinkProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerCodeActionProvider: vi.fn(() => ({ dispose: vi.fn() })),
      setLanguageConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
      CompletionItemKind: { Text: 0 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4, KeepWhitespace: 1 },
      CompletionTriggerKind: { Invoke: 0, TriggerCharacter: 1, TriggerForIncompleteCompletions: 2 },
    },
    editor: {
      getModels: () => [],
      setModelMarkers: vi.fn(),
      registerCommand: vi.fn(() => ({ dispose: vi.fn() })),
      EditorOption: { readOnly: 91 },
    },
  };
});

import {
  buildMilkdownPositionMap,
  mdOffsetToPmPos,
  mdRangeToPmRange,
  pmPosToMdOffset,
  type MilkdownDocLike,
  type MilkdownTextNodeLike,
} from '../src/services/milkdownPositionMap';
import {
  attachCustomCodeEditor,
  CancellationTokenSource,
  CompletionItem,
  CompletionTriggerKind,
  getCodeEditorContext,
  Hover,
  languages,
  Location,
  MarkdownString,
  Position,
  Range,
  Selection,
  Uri,
  window as codeWindow,
} from '../src/services/codeApi';
import {
  getCodeCompletionTriggerCharacters,
  queryCodeCompletions,
} from '../src/services/codeLanguages';
import {
  queryCodeDefinitions,
  queryCodeDocumentLinks,
  queryCodeHovers,
  queryCodeReferences,
} from '../src/services/codeNavigation';
import {
  applyMilkdownLayoutPreset,
  DEFAULT_MILKDOWN_APPEARANCE,
  milkdownAppearance,
  resetMilkdownAppearance,
  sanitizeMilkdownAppearance,
} from '../src/services/milkdownAppearance';
import { createTextEditorDecorationType } from '../src/services/codeDecorations';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import type { OpenFile } from '../src/stores/workspace';

beforeEach(() => {
  setActivePinia(createPinia());
});

function createFakeDoc(
  runs: Array<{ pos: number; text: string; link?: boolean }>,
): MilkdownDocLike {
  const maxPos = runs.reduce((acc, r) => Math.max(acc, r.pos + r.text.length + 1), 2);
  return {
    content: { size: maxPos },
    descendants(cb) {
      for (const r of runs) {
        const node: MilkdownTextNodeLike = {
          isText: true,
          text: r.text,
          ...(r.link ? { marks: [{ type: { name: 'link' } }] } : {}),
        };
        cb(node, r.pos);
      }
    },
  };
}

function createFakeModel(text: string, languageId = 'markdown'): monaco.editor.ITextModel {
  const lines = text.split('\n');
  let version = 1;
  return {
    uri: Uri.parse('inmemory://test/milkdown.md') as unknown as monaco.Uri,
    isDisposed: () => false,
    getLanguageId: () => languageId,
    getVersionId: () => version,
    getValue: () => text,
    getLineCount: () => lines.length,
    getLineContent: (lineNumber: number) => lines[lineNumber - 1] ?? '',
    getEOL: () => '\n',
    getOptions: () => ({ tabSize: 2, indentSize: 2, insertSpaces: true }),
    updateOptions: () => undefined,
    getOffsetAt: (pos: { lineNumber: number; column: number }) => {
      let off = 0;
      for (let i = 0; i < pos.lineNumber - 1; i++) off += (lines[i]?.length ?? 0) + 1;
      return off + (pos.column - 1);
    },
    getPositionAt: (offset: number) => {
      let rem = offset;
      for (let i = 0; i < lines.length; i++) {
        const len = lines[i]!.length;
        if (rem <= len) return { lineNumber: i + 1, column: rem + 1 };
        rem -= len + 1;
      }
      return { lineNumber: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
    },
    getWordAtPosition: () => null,
    getWordUntilPosition: () => ({ word: '', startColumn: 1, endColumn: 1 }),
    getValueInRange: () => text,
    pushStackElement: () => undefined,
    pushEditOperations: () => {
      version++;
      return null;
    },
    onDidChangeContent: () => ({ dispose: () => undefined }),
  } as unknown as monaco.editor.ITextModel;
}

describe('milkdownPositionMap', () => {
  it('maps CJK headings and paragraphs round-trip accurately', () => {
    const md = '# 测试标题\n\n张三丰 Andrea和张三丰\n\n张三丰 博丽灵梦';
    const doc = createFakeDoc([
      { pos: 1, text: '测试标题' },
      { pos: 7, text: '张三丰 Andrea和张三丰' },
      { pos: 22, text: '张三丰 博丽灵梦' },
    ]);

    const map = buildMilkdownPositionMap(doc, md);

    const titleStart = md.indexOf('测试标题');
    expect(mdRangeToPmRange(map, titleStart, titleStart + 4)).toEqual({ from: 1, to: 5 });

    const reimuStart = md.indexOf('博丽灵梦');
    const reimuPm = mdRangeToPmRange(map, reimuStart, reimuStart + 4);
    expect(reimuPm).toEqual({ from: 26, to: 30 });
    expect(pmPosToMdOffset(map, 26)).toBe(reimuStart);
    expect(pmPosToMdOffset(map, 28)).toBe(reimuStart + 2);
  });

  it('maps ranges spanning inline markdown emphasis and skips link target URLs', () => {
    const md = '**张三**丰 与 [博丽灵梦](https://example.com/博丽灵梦) 和 博丽灵梦';
    const doc = createFakeDoc([
      { pos: 1, text: '张三' },
      { pos: 3, text: '丰 与 ' },
      { pos: 7, text: '博丽灵梦', link: true },
      { pos: 11, text: ' 和 博丽灵梦' },
    ]);

    const map = buildMilkdownPositionMap(doc, md);

    // Span across **张三**丰
    const zhangStart = md.indexOf('张三');
    const fengEnd = md.indexOf('丰') + 1;
    expect(mdRangeToPmRange(map, zhangStart, fengEnd)).toEqual({ from: 1, to: 4 });

    // Second plain-text 博丽灵梦 should map to end of doc, not inside the link URL.
    const lastReimu = md.lastIndexOf('博丽灵梦');
    expect(mdRangeToPmRange(map, lastReimu, lastReimu + 4)).toEqual({ from: 14, to: 18 });
    expect(mdOffsetToPmPos(map, lastReimu)).toBe(14);
  });
});

describe('Code API custom editor + Milkdown provider queries', () => {
  it('registers custom editor facade and queries completion, hover, definition providers', async () => {
    const text = '# 测试\n\n博丽灵梦';
    const model = createFakeModel(text, 'markdown');
    const file: OpenFile = {
      uid: 91001,
      name: 'chapter.md',
      path: '/workspace/chapter.md',
      content: text,
      savedContent: text,
      activeEditorId: 'milkdown',
      editorMode: 'milkdown',
    };

    const appliedDecorations: Array<{ key: string; count: number }> = [];
    let currentSel: vscode.Selection = new Selection(2, 0, 2, 2);
    let focused = true;

    const handle = attachCustomCodeEditor({
      file: () => file,
      getModel: () => model,
      getSelection: () => currentSel,
      getSelections: () => [currentSel],
      setSelections: (sels) => {
        if (sels[0]) currentSel = sels[0];
      },
      getVisibleRanges: () => [new Range(0, 0, 2, 4)],
      hasTextFocus: () => focused,
      isReadonly: () => false,
      focus: () => {
        focused = true;
      },
      setDecorations: (type, ranges) => {
        appliedDecorations.push({ key: type.key, count: ranges.length });
      },
      clearDecorations: () => undefined,
      applyEdits: () => true,
      revealRange: () => undefined,
    });

    const decoType = createTextEditorDecorationType({ color: '#ff6600' });
    const compDisposable = languages.registerCompletionItemProvider(
      'markdown',
      {
        provideCompletionItems() {
          const item = new CompletionItem('博丽灵梦');
          item.detail = '类型: 主角';
          return [item];
        },
      },
      '@',
    );
    const hoverDisposable = languages.registerHoverProvider('markdown', {
      provideHover() {
        return new Hover(new MarkdownString('**博丽灵梦** — 博丽神社的巫女'));
      },
    });
    const defDisposable = languages.registerDefinitionProvider('markdown', {
      provideDefinition() {
        return new Location(Uri.file('/workspace/roles.json5'), new Position(3, 0));
      },
    });

    const selectionSpy = vi.fn();
    const selSub = codeWindow.onDidChangeTextEditorSelection(selectionSpy);

    try {
      expect(codeWindow.activeTextEditor).toBe(handle.editor);
      expect(codeWindow.visibleTextEditors).toContain(handle.editor);
      expect(getCodeEditorContext(file.uid)).toEqual({
        editorLangId: 'markdown',
        editorTextFocus: true,
        editorHasSelection: true,
        editorHasMultipleSelections: false,
        editorReadonly: false,
      });

      handle.editor.setDecorations(decoType, [new Range(2, 0, 2, 4)]);
      expect(appliedDecorations).toEqual([{ key: decoType.key, count: 1 }]);

      handle.notifySelectionChange(1);
      expect(selectionSpy).toHaveBeenCalledTimes(1);

      const triggers = getCodeCompletionTriggerCharacters(handle.editor.document);
      expect(triggers.has('@')).toBe(true);

      const cancel = new CancellationTokenSource();
      const completions = await queryCodeCompletions(
        handle.editor.document,
        new Position(2, 2),
        { triggerKind: CompletionTriggerKind.Invoke, triggerCharacter: undefined },
        cancel.token,
      );
      expect(completions.items.some((entry) => entry.item.label === '博丽灵梦')).toBe(true);

      const hovers = await queryCodeHovers(handle.editor.document, new Position(2, 1), cancel.token);
      expect(hovers.length).toBeGreaterThanOrEqual(1);
      expect(hovers.some((h) => h.contents.some((c) => c.value.includes('博丽神社的巫女')))).toBe(
        true,
      );

      const defs = await queryCodeDefinitions(
        handle.editor.document,
        new Position(2, 1),
        cancel.token,
      );
      expect(defs.length).toBeGreaterThanOrEqual(1);

      const linkDisposable = languages.registerDocumentLinkProvider('markdown', {
        provideDocumentLinks() {
          return [{ range: new Range(2, 0, 2, 4), target: Uri.file('/workspace/chapter2.md') }];
        },
      });
      const refDisposable = languages.registerReferenceProvider('markdown', {
        provideReferences() {
          return [new Location(Uri.file('/workspace/chapter.md'), new Position(2, 0))];
        },
      });
      try {
        const links = await queryCodeDocumentLinks(handle.editor.document, cancel.token);
        expect(links.length).toBeGreaterThanOrEqual(1);
        const refs = await queryCodeReferences(
          handle.editor.document,
          new Position(2, 1),
          cancel.token,
        );
        expect(refs.length).toBeGreaterThanOrEqual(1);
      } finally {
        linkDisposable.dispose();
        refDisposable.dispose();
      }
      cancel.dispose();
    } finally {
      selSub.dispose();
      compDisposable.dispose();
      hoverDisposable.dispose();
      defDisposable.dispose();
      decoType.dispose();
      handle.dispose();
    }
  });
});

describe('milkdownAppearance presets and sanitization', () => {
  it('applies Word and manuscript presets cleanly and clamps out-of-range settings', () => {
    resetMilkdownAppearance();
    expect(milkdownAppearance.layout).toBe(DEFAULT_MILKDOWN_APPEARANCE.layout);

    applyMilkdownLayoutPreset('word', { suggestTheme: true });
    expect(milkdownAppearance.layout).toBe('word');
    expect(milkdownAppearance.theme).toBe('word-paper');
    expect(milkdownAppearance.firstLineIndent).toBe(true);
    expect(milkdownAppearance.pageWidth).toBe(816);

    const sanitized = sanitizeMilkdownAppearance({
      layout: 'invalid' as unknown as 'word',
      fontSize: 999,
      lineHeight: 0.2,
      pageWidth: 100,
    });
    expect(sanitized.layout).toBe(DEFAULT_MILKDOWN_APPEARANCE.layout);
    expect(sanitized.fontSize).toBe(24);
    expect(sanitized.lineHeight).toBe(1.35);
    expect(sanitized.pageWidth).toBe(560);

    resetMilkdownAppearance();
  });
});
