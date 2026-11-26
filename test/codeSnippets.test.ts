import { describe, expect, it, vi } from 'vitest';
import type * as Monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { ModelBasedVariableResolver, registerSnippetVariableResolver } from 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetVariables.js';
// @ts-expect-error Monaco's actual TextMate parser has no published declaration.
import { SnippetParser as Parser } from 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetParser.js';
vi.mock('monaco-editor', async () => {
  // @ts-expect-error Monaco's internal selection class has no published declaration.
  const { Selection } = await import('monaco-editor/esm/vs/editor/common/core/selection.js') as { Selection: typeof Monaco.Selection };
  return { Uri: URI, Selection, editor: { EditorOption: { readOnly: 1 } } };
});
import { Selection } from 'monaco-editor';
import { Position, Range } from '@anh/compat-core';
import { insertCodeSnippet } from '../src/services/codeSnippets';
import { codeSnippetVariable } from '../src/services/codeSnippetVariables';
import { SnippetString } from '../src/services/codeCompletionPrimitives';
import type { OpenFile } from '../src/stores/workspace';

function fixture() {
  let version = 1, readonly = false, alive = true;
  const model = {
    isDisposed: () => false, getVersionId: () => version,
    validateRange: (range: Monaco.Range) => ({ equalsRange: () => range.startLineNumber === 1 && range.endLineNumber === 1 && range.startColumn >= 1 && range.endColumn <= 30 }),
    getOffsetAt: (position: Monaco.Position) => position.column - 1,
  } as unknown as Monaco.editor.ITextModel;
  let selections = [new Selection(1, 2, 1, 4)], currentModel: Monaco.editor.ITextModel | null = model;
  const insert = vi.fn(), setSelections = vi.fn((values: Monaco.Selection[]) => { selections = values; });
  const editor = { getModel: () => currentModel, getOption: () => readonly, getSelections: () => selections,
    setSelections, getContribution: () => ({ insert }) } as unknown as Monaco.editor.IStandaloneCodeEditor;
  const run = (snippet = new SnippetString('${1:安娜}和$1$0'), location?: Parameters<vscode.TextEditor['insertSnippet']>[1], options?: Parameters<vscode.TextEditor['insertSnippet']>[2], clipboard = () => Promise.resolve('剪贴板')) =>
    insertCodeSnippet(editor, snippet, location, options, () => alive, clipboard);
  return { run, insert, setSelections, selections: () => selections, change: () => version++, close: () => { alive = false; },
    readonly: () => { readonly = true; }, switchModel: () => { currentModel = null; }, move: () => { selections = [new Selection(1, 6, 1, 6)]; } };
}

describe('native Monaco snippet sessions behind Code TextEditor', () => {
  it('delegates literal syntax and default selections to Monaco instead of flattening placeholders', async () => {
    const f = fixture(); expect(await f.run()).toBe(true);
    expect(f.insert).toHaveBeenCalledWith('${1:安娜}和$1$0', { undoStopBefore: true, undoStopAfter: true, adjustWhitespace: true });
    expect(f.setSelections).not.toHaveBeenCalled();
  });
  it('converts explicit positions and multiple ranges, preserving undo and whitespace options', async () => {
    const f = fixture();
    expect(await f.run(undefined, [new Position(0, 1), new Position(0, 9)], { undoStopBefore: false, undoStopAfter: false, keepWhitespace: true })).toBe(true);
    expect(f.selections().map(s => s.startColumn)).toEqual([2, 10]);
    expect(f.insert).toHaveBeenLastCalledWith(expect.any(String), { undoStopBefore: false, undoStopAfter: false, adjustWhitespace: false });
    expect(await f.run(undefined, [new Range(0, 0, 0, 2), new Range(0, 5, 0, 7)])).toBe(true);
    expect(f.selections().map(s => [s.startColumn, s.endColumn])).toEqual([[1, 3], [6, 8]]);
  });
  it('rejects invalid, duplicate, overlapping and empty targets without moving the original caret', async () => {
    const f = fixture();
    for (const locations of [[], [new Position(3, 0)], [new Position(0, 1), new Position(0, 1)], [new Range(0, 0, 0, 4), new Range(0, 3, 0, 6)]]) expect(await f.run(undefined, locations)).toBe(false);
    expect(f.insert).not.toHaveBeenCalled(); expect(f.setSelections).not.toHaveBeenCalled();
  });
  it.each(['change', 'close', 'readonly', 'switchModel', 'move'] as const)('rejects a delayed clipboard insertion after %s', async action => {
    const f = fixture(); let resolve!: (text: string) => void;
    const pending = f.run(new SnippetString('${CLIPBOARD:fallback}'), new Position(0, 0), undefined, () => new Promise<string>(done => { resolve = done; }));
    f[action](); resolve('旧输入'); expect(await pending).toBe(false);
    expect(f.insert).not.toHaveBeenCalled(); expect(f.setSelections).not.toHaveBeenCalled();
  });
  it('captures input/options across a clipboard wait and leaves denied clipboard fallback to Monaco', async () => {
    const f = fixture(), snippet = new SnippetString('$CLIPBOARD ${1:名字}');
    const options = { undoStopBefore: false, undoStopAfter: true, keepWhitespace: true }; let resolve!: (value: string) => void;
    const pending = f.run(snippet, undefined, options, () => new Promise<string>(done => { resolve = done; }));
    snippet.value = '改变'; options.undoStopBefore = true; resolve('剪贴板'); expect(await pending).toBe(true);
    expect(f.insert).toHaveBeenLastCalledWith('$CLIPBOARD ${1:名字}', { undoStopBefore: false, undoStopAfter: true, adjustWhitespace: false, clipboardText: '剪贴板' });
    expect(await f.run(new SnippetString('${CLIPBOARD:回退}'), undefined, undefined, () => Promise.reject(new Error('denied')))).toBe(true);
    expect(f.insert).toHaveBeenLastCalledWith('${CLIPBOARD:回退}', expect.not.objectContaining({ clipboardText: expect.any(String) }));
  });
});

describe('retained model snippet resource identity', () => {
  it('preserves root directories, dotfile basenames and handle-only workspace names', () => {
    const rootFile = { path: '/正文.md' } as OpenFile;
    expect(codeSnippetVariable(rootFile, 'TM_DIRECTORY')?.replace(/\\/g, '/')).toBe('/');
    const file = { path: 'C:/Book/.角色', workspaceRoot: { kind: 'directory', name: 'Book' } } as OpenFile;
    expect(codeSnippetVariable(file, 'TM_FILENAME_BASE')).toBe('.角色');
    expect(codeSnippetVariable(file, 'WORKSPACE_FOLDER')).toBe('Book');
    file.path = 'C:/正文.md';
    expect(codeSnippetVariable(file, 'TM_DIRECTORY')?.replace(/\\/g, '/')).toBe('c:/');
  });
  it('uses the actual public path through rename while Monaco resolves transforms and retains tabstops', () => {
    const model = { uri: URI.parse('inmemory://anh/document/199') };
    const file = { uid: 199, path: '/Book/章节/正文.md', workspaceRoot: { kind: 'directory', name: 'Book', path: '/Book' } } as OpenFile;
    const resolver = new ModelBasedVariableResolver({ getUriLabel: uri => uri.fsPath }, model);
    const binding = registerSnippetVariableResolver(model, name => codeSnippetVariable(file, name));
    const ParserClass = Parser as new () => { parse(text: string): { resolveVariables(resolver: ModelBasedVariableResolver): { toString(): string }; placeholders: { index: number }[] } };
    try {
      expect(resolver.resolve({ name: 'TM_FILENAME' })).toBe('正文.md');
      expect(resolver.resolve({ name: 'WORKSPACE_FOLDER' })).toBe('/Book');
      expect(resolver.resolve({ name: 'RELATIVE_FILEPATH' })).toBe('章节/正文.md');
      const parsed = new ParserClass().parse('${TM_FILENAME/(.*)\\..+$/$1/} ${1:安娜} $1');
      expect(parsed.resolveVariables(resolver).toString()).toBe('正文 安娜 安娜');
      expect(parsed.placeholders.map(p => p.index)).toEqual([1, 1]);
      file.path = '/Book/新目录/新名.txt';
      expect(resolver.resolve({ name: 'TM_FILENAME_BASE' })).toBe('新名');
      expect(resolver.resolve({ name: 'TM_DIRECTORY_BASE' })).toBe('新目录');
      expect(resolver.resolve({ name: 'RELATIVE_FILEPATH' })).toBe('新目录/新名.txt');
    } finally { binding.dispose(); }
    expect(resolver.resolve({ name: 'TM_FILENAME' })).toBe('199');
  });
});
