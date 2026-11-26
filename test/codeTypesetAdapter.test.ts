import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Monaco from 'monaco-editor';
import type { OpenFile } from '../src/stores/workspace';
const state = vi.hoisted(() => ({ values: {} as Record<string, unknown>, available: true, enabled: true }));
vi.mock('../src/services/codeApi', () => ({
  attachCodeEditor: () => ({ dispose: vi.fn() }),
  executeCodeCommand: vi.fn(),
  hasCodeCommand: () => state.available,
  onDidChangeCodeCommands: () => ({ dispose: vi.fn() }),
  commands: { registerCommand: () => ({ dispose: vi.fn() }) },
}));
vi.mock('../src/services/codeKeybindings', () => ({ isCodeKeybindingEnabled: () => state.available && state.enabled }));
vi.mock('../src/services/codeConfiguration', () => ({
  codeConfiguration: {
    getConfiguration: () => ({ get: (key: string) => state.values[key] }),
    load: () => Promise.resolve(),
    onDidChangeConfiguration: () => ({ dispose: vi.fn() }),
  },
}));
vi.mock('monaco-editor', () => {
  class Range {
    constructor(
      readonly startLineNumber: number,
      readonly startColumn: number,
      readonly endLineNumber: number,
      readonly endColumn: number,
    ) {}
    static fromPositions(
      a: { lineNumber: number; column: number },
      b: { lineNumber: number; column: number },
    ) {
      return new this(a.lineNumber, a.column, b.lineNumber, b.column);
    }
  }
  class Selection extends Range {
    getPosition() {
      return { lineNumber: this.endLineNumber, column: this.endColumn };
    }
    getSelectionStart() {
      return { lineNumber: this.startLineNumber, column: this.startColumn };
    }
    isEmpty() {
      return this.startLineNumber === this.endLineNumber && this.startColumn === this.endColumn;
    }
    equalsSelection(other: Selection) {
      return JSON.stringify(this) === JSON.stringify(other);
    }
  }
  return { Range, Selection, KeyCode: { Enter: 3 }, editor: { EditorOption: { readOnly: 1 } } };
});
import * as monaco from 'monaco-editor';
import { registerCodeTypeset } from '../src/services/codeTypeset';
const cleanups: { dispose(): void }[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup.dispose();
  vi.useRealTimers();
  state.values = {};
  state.available = true;
  state.enabled = true;
});
function fixture(initial = '') {
  let text = initial,
    version = 1;
  let selection = new monaco.Selection(1, initial.length + 1, 1, initial.length + 1);
  let compositionStart = () => {},
    compositionEnd = () => {},
    action = () => {};
  let beforeInput: (event: Event) => void = () => {};
  const positionAt = (offset: number) => {
    const lines = text.slice(0, offset).split('\n');
    return { lineNumber: lines.length, column: lines.at(-1)!.length + 1 };
  };
  const offsetAt = (p: { lineNumber: number; column: number }) =>
    text
      .split('\n')
      .slice(0, p.lineNumber - 1)
      .reduce((sum, line) => sum + line.length + 1, 0) +
    p.column -
    1;
  const setCursor = (offset: number) => {
    const p = positionAt(offset);
    selection = new monaco.Selection(p.lineNumber, p.column, p.lineNumber, p.column);
  };
  const model = {
    getValue: () => text,
    getVersionId: () => version,
    isDisposed: () => false,
    getLanguageId: () => 'plaintext',
    getOptions: () => ({ tabSize: 4, insertSpaces: true }),
    getOffsetAt: offsetAt,
    getPositionAt: positionAt,
  };
  const raw = {
    getModel: () => model,
    getSelections: () => [selection],
    getSelection: () => selection,
    getOption: () => false,
    createContextKey: () => ({ set: vi.fn(), reset: vi.fn() }),
    setSelections: (selections: monaco.Selection[]) => {
      selection = selections[0]!;
    },
    getDomNode: () => ({
      addEventListener: (_type: string, callback: (event: Event) => void) => {
        beforeInput = callback;
      },
      removeEventListener: vi.fn(),
    }),
    addAction: (options: { run: () => void }) => {
      action = options.run;
      return { dispose: vi.fn() };
    },
    onDidCompositionStart: (callback: () => void) => {
      compositionStart = callback;
      return { dispose: vi.fn() };
    },
    onDidCompositionEnd: (callback: () => void) => {
      compositionEnd = callback;
      return { dispose: vi.fn() };
    },
    pushUndoStop: vi.fn(),
    focus: vi.fn(),
    trigger: vi.fn(),
    updateOptions: vi.fn(),
    executeEdits: vi.fn(
      (
        _source: string,
        edits: Monaco.editor.IIdentifiedSingleEditOperation[],
        cursorState?: Monaco.Selection[],
      ) => {
        for (const edit of edits) {
          const start = offsetAt({
            lineNumber: edit.range.startLineNumber,
            column: edit.range.startColumn,
          });
          const end = offsetAt({
            lineNumber: edit.range.endLineNumber,
            column: edit.range.endColumn,
          });
          text = text.slice(0, start) + edit.text + text.slice(end);
          version++;
        }
        if (Array.isArray(cursorState)) selection = cursorState[0]!;
        return true;
      },
    ),
  };
  const binding = registerCodeTypeset(
    raw as unknown as Monaco.editor.IStandaloneCodeEditor,
    () => ({ uid: 777, name: 'book.txt' }) as OpenFile,
  );
  cleanups.push(binding);
  const input = (inputType: string, data: string | null, isComposing = false) => {
    const event = {
      inputType,
      data,
      isComposing,
      cancelable: true,
      defaultPrevented: false,
      preventDefault: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    };
    beforeInput(event as unknown as Event);
    return event;
  };
  return {
    raw,
    binding,
    input,
    start: () => compositionStart(),
    end: () => compositionEnd(),
    enter: () => action(),
    text: () => text,
    type: (value: string) => {
      const offset = offsetAt(selection.getPosition());
      text = text.slice(0, offset) + value + text.slice(offset);
      version++;
      setCursor(offset + value.length);
    },
  };
}
describe('Lite writing adapter input safety', () => {
  it('leaves mobile paragraph input native when the actual keybinding context is disabled', () => {
    const f = fixture('正文。  '); state.enabled = false;
    const input = f.input('insertParagraph', null);
    expect(input.preventDefault).not.toHaveBeenCalled(); expect(f.text()).toBe('正文。  ');
  });
  it('stops ANH mobile paragraph/pair handling and pending IME edits after its command unloads', async () => {
    vi.useFakeTimers(); state.values = { 'andrea.typeset.enableChineseIMEFix': true };
    const f = fixture(); f.start(); f.type('“'); f.end(); state.available = false;
    await vi.advanceTimersByTimeAsync(60); expect(f.text()).toBe('“');
    const paragraph = f.input('insertParagraph', null), pair = f.input('insertText', '（');
    expect(paragraph.preventDefault).not.toHaveBeenCalled(); expect(pair.preventDefault).not.toHaveBeenCalled();
    expect(f.raw.executeEdits).not.toHaveBeenCalled();
  });
  it('does not convert IME candidate Enter or composition text into a paragraph', () => {
    const f = fixture('正文');
    f.start();
    f.enter();
    const event = f.input('insertParagraph', null, true);
    expect(f.raw.executeEdits).not.toHaveBeenCalled();
    expect(f.raw.trigger).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
  it('keeps multiline paste out of the pair and paragraph handlers', () => {
    const f = fixture('正文');
    const event = f.input('insertFromPaste', '“甲”\n乙');
    expect(f.raw.executeEdits).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
  it('handles a cancelable mobile newline in one undoable edit', () => {
    const f = fixture('正文。  ');
    const event = f.input('insertParagraph', null);
    expect(f.text()).toBe('正文。\n\n    ');
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(f.raw.executeEdits).toHaveBeenCalledOnce();
    expect(f.raw.pushUndoStop).toHaveBeenCalledTimes(2);
  });
  it('completes only one committed IME opener and keeps the caret inside', async () => {
    vi.useFakeTimers();
    state.values = { 'andrea.typeset.enableChineseIMEFix': true };
    const f = fixture();
    f.start();
    f.type('“');
    f.end();
    await vi.advanceTimersByTimeAsync(60);
    expect(f.text()).toBe('“”');
    expect(f.raw.getSelection().endColumn).toBe(2);
  });
  it('cancels delayed IME edits after typing, multi-character commits or disposal', async () => {
    vi.useFakeTimers();
    state.values = { 'andrea.typeset.enableChineseIMEFix': true };
    const f = fixture();
    f.start();
    f.type('“');
    f.end();
    f.type('甲');
    await vi.advanceTimersByTimeAsync(60);
    expect(f.text()).toBe('“甲');
    const g = fixture();
    g.start();
    g.type('正文“');
    g.end();
    await vi.advanceTimersByTimeAsync(60);
    expect(g.text()).toBe('正文“');
    const h = fixture();
    h.start();
    h.type('“');
    h.end();
    h.binding.dispose();
    await vi.advanceTimersByTimeAsync(60);
    expect(h.text()).toBe('“');
  });
});
