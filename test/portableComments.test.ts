import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentMetadata } from '@anh/compat-core';
import type * as vscode from 'vscode';
import { EventEmitter, Selection, Position } from '@anh/compat-core';
const state = vi.hoisted(() => ({
  editors: [] as vscode.TextEditor[],
  config: {} as Record<string, unknown>,
  input: undefined as string | undefined,
  inputWait: undefined as Promise<string | undefined> | undefined,
  diagnostics: new Map<string, readonly vscode.Diagnostic[]>(),
  marks: [] as { options: vscode.DecorationRenderOptions; disposed: boolean }[],
  events: new Map<string, { fire(value: unknown): void }>(),
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const { MarkdownString } = await import('../src/services/codeRuntimePrimitives');
  const makeEvent = (name?: string) => {
    const emitter = new core.EventEmitter<unknown>();
    if (name) state.events.set(name, emitter);
    return emitter.event;
  };
  return {
    ...core,
    MarkdownString,
    DiagnosticSeverity: { Information: 2 },
    Diagnostic: class {
      constructor(
        public range: vscode.Range,
        public message: string,
        public severity: number,
      ) {}
    },
    workspace: {
      getConfiguration: () => ({
        get: (key: string, fallback: unknown) => state.config[key] ?? fallback,
      }),
      onDidChangeTextDocument: makeEvent('change'),
      onDidCloseTextDocument: makeEvent('close'),
      onDidChangeConfiguration: makeEvent(),
      onDidChangeWorkspaceFolders: makeEvent(),
    },
    window: {
      get visibleTextEditors() {
        return state.editors;
      },
      get activeTextEditor() {
        return state.editors[0];
      },
      onDidChangeVisibleTextEditors: makeEvent(),
      onDidChangeActiveTextEditor: makeEvent(),
      showInputBox: () => state.inputWait ?? Promise.resolve(state.input),
      createTextEditorDecorationType: (options: vscode.DecorationRenderOptions) => {
        const item = {
          options,
          disposed: false,
          dispose() {
            this.disposed = true;
          },
        };
        state.marks.push(item);
        return item;
      },
    },
    languages: {
      createDiagnosticCollection: () => ({
        set: (uri: vscode.Uri, values: readonly vscode.Diagnostic[]) =>
          state.diagnostics.set(uri.toString(), values),
        delete: (uri: vscode.Uri) => state.diagnostics.delete(uri.toString()),
        dispose: () => state.diagnostics.clear(),
      }),
    },
  };
});
import {
  PortableComments,
  type LiteCommentsHost,
} from '../../andrea-novel-helper/src/lite/comments';
import {
  createCommentAnchor,
  resolveCommentRanges,
} from '../../andrea-novel-helper/src/comments/portableCommentAnchors';
import { makeCommentHover } from '../../andrea-novel-helper/src/comments/portableCommentPresentation';

function fixture(text = '前言😀角色\r\n\r\n角色后记') {
  const lines = text.split(/\r?\n/),
    offsets = [0];
  for (const match of text.matchAll(/\r?\n/g)) offsets.push(match.index + match[0].length);
  const doc = {
    uri: { scheme: 'file', toString: () => 'file:///book/a.md' },
    fileName: '/book/a.md',
    languageId: 'markdown',
    isClosed: false,
    version: 1,
    lineCount: lines.length,
    positionAt: (offset: number) => {
      const index = Math.max(
        0,
        offsets.reduce((last, start, index) => (start <= offset ? index : last), 0),
      );
      return new Position(index, Math.min(offset - offsets[index]!, lines[index]!.length));
    },
    offsetAt: (pos: vscode.Position) =>
      offsets[Math.min(pos.line, lines.length - 1)]! +
      Math.min(pos.character, lines[Math.min(pos.line, lines.length - 1)]!.length),
    getText: (range?: vscode.Range) =>
      range ? text.slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : text,
    lineAt: (line: number) => ({ text: lines[line]! }),
  } as unknown as vscode.TextDocument;
  const calls: { type: unknown; values: readonly vscode.DecorationOptions[] }[] = [];
  const editor = {
    document: doc,
    selections: [new Selection(0, 4, 0, 6)],
    selection: new Selection(0, 4, 0, 6),
    setDecorations: (type: unknown, values: readonly vscode.DecorationOptions[]) =>
      calls.push({ type, values }),
  } as unknown as vscode.TextEditor;
  return { doc, editor, calls };
}
function thread(doc: vscode.TextDocument) {
  return {
    version: '2.0',
    id: 't1',
    docUuid: 'doc1',
    status: 'open' as const,
    createdAt: 1,
    updatedAt: 1,
    contentFile: 't1.md',
    anchor: createCommentAnchor(doc, [new Selection(0, 4, 0, 6), new Selection(2, 0, 2, 2)]),
    messages: [{ id: 'm1', author: '作者', createdAt: 1, body: '保留这段灵感' }],
  };
}
const controllers: PortableComments[] = [];
beforeEach(() => {
  state.editors = [];
  state.config = {};
  state.marks = [];
  state.input = undefined;
  state.inputWait = undefined;
  state.diagnostics.clear();
});
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose();
  vi.useRealTimers();
});
function host(overrides: Partial<LiteCommentsHost> = {}) {
  const changed = new EventEmitter<void>();
  return {
    icons: { light: {} as vscode.Uri, dark: {} as vscode.Uri },
    isCurrent: () => true,
    onDidChange: changed.event,
    load: () => Promise.resolve([]),
    relink: vi.fn(() => Promise.resolve([])),
    add: vi.fn(() => Promise.resolve('new')),
    change: vi.fn(() => Promise.resolve()),
    open: vi.fn(),
    ...overrides,
  };
}

describe('Original Code comment logic on the standard editor API', () => {
  it('debounces persistence on text changes without rewriting on visibility refresh or after close', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      h = host(),
      controller = new PortableComments(h);
    controllers.push(controller);
    state.editors = [f.editor];
    state.config = { 'relink.strict': false, 'cleanup.mode': 'delete-range' };
    await controller.refresh(f.doc);
    expect(h.relink).not.toHaveBeenCalled();
    state.events.get('change')!.fire({ document: f.doc });
    Object.assign(f.doc, { version: 2 });
    state.events.get('change')!.fire({ document: f.doc });
    await vi.advanceTimersByTimeAsync(249);
    expect(h.relink).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(h.relink).toHaveBeenCalledExactlyOnceWith(
      f.doc,
      { strict: false, cleanup: 'delete-range' },
      expect.any(Function),
    );
    state.events.get('change')!.fire({ document: f.doc });
    state.events.get('close')!.fire(f.doc);
    await vi.advanceTimersByTimeAsync(500);
    expect(h.relink).toHaveBeenCalledOnce();
  });
  it('invalidates an accepted relink before its write on edit, close, refresh, workspace change or unload', async () => {
    for (const action of ['edit', 'close', 'refresh', 'workspace', 'unload']) {
      const f = fixture();
      let release!: () => void,
        writes = 0,
        current = true;
      const h = host({
        isCurrent: () => current,
        relink: (_document, _options, assert) =>
          new Promise<void>((resolve) => {
            release = resolve;
          }).then(() => {
            assert();
            writes++;
            return [thread(f.doc)];
          }),
      });
      const controller = new PortableComments(h);
      controllers.push(controller);
      const pending = controller.refresh(f.doc, true);
      if (action === 'edit') Object.assign(f.doc, { version: 2 });
      if (action === 'close') Object.assign(f.doc, { isClosed: true });
      if (action === 'refresh') await controller.refresh(f.doc);
      if (action === 'workspace') current = false;
      if (action === 'unload') controller.dispose();
      release();
      await pending;
      expect(writes).toBe(0);
    }
  });
  it('captures UTF-16 selections, CRLF contexts and the original paragraph indices', () => {
    const f = fixture(),
      anchor = thread(f.doc).anchor;
    expect(anchor.ranges).toEqual([
      { start: { line: 0, ch: 4 }, end: { line: 0, ch: 6 } },
      { start: { line: 2, ch: 0 }, end: { line: 2, ch: 2 } },
    ]);
    expect(anchor.selTexts).toEqual(['角色', '角色']);
    expect(anchor.contexts[0]?.before).toBe('前言😀');
    expect(anchor.para).toEqual([
      { startIndex: 0, endIndex: 0 },
      { startIndex: 1, endIndex: 1 },
    ]);
    const moved = fixture('新增\n前言😀角色\r\n\r\n角色后记');
    expect(resolveCommentRanges(moved.doc, anchor)[0]?.start).toEqual(new Position(1, 4));
    expect(resolveCommentRanges(f.doc, { ranges: [], contexts: [], selTexts: [] })).toEqual([]);
  });
  it('shows original open/resolved/deleted marks, conversation hovers and Information diagnostics in both splits', async () => {
    const f = fixture(),
      second = fixture();
    Object.assign(second.editor, { document: f.doc });
    state.editors = [f.editor, second.editor];
    const original = thread(f.doc),
      resolved = { ...original, id: 'resolved', status: 'resolved' as const },
      deleted = { ...original, id: 'deleted', deleted: true };
    const h = host({
        load: () => Promise.resolve([original, resolved, deleted]),
        error: (error) => {
          throw error;
        },
      }),
      controller = new PortableComments(h);
    controllers.push(controller);
    await controller.refresh(f.doc);
    expect(state.diagnostics.get(f.doc.uri.toString())).toHaveLength(1);
    expect(state.diagnostics.get(f.doc.uri.toString())?.[0]).toMatchObject({
      message: '批注: 保留这段灵感 (1 条消息)',
      severity: 2,
      code: 'comment',
    });
    const body = state.marks.find((type) => type.options.textDecoration);
    expect(f.calls.filter((call) => call.type === body).at(-1)?.values).toHaveLength(2);
    expect(second.calls.filter((call) => call.type === body).at(-1)?.values).toHaveLength(2);
    expect(
      f.calls
        .flatMap((call) => call.values)
        .some((value) => JSON.stringify(value.hoverMessage).includes('完整对话记录')),
    ).toBe(true);
    const gutter = state.marks.find((type) => type.options.gutterIconSize);
    expect(f.calls.filter((call) => call.type === gutter).at(-1)?.values).toHaveLength(2);
    const hover = makeCommentHover(original);
    expect(hover.isTrusted).toBe(false);
    expect(hover.value).toContain('保留这段灵感');
    controller.dispose();
    expect(state.marks.every((type) => type.disposed)).toBe(true);
    expect(state.diagnostics.size).toBe(0);
  });
  it('honors original highlight/ruler/hover/gutter settings without rewriting metadata', async () => {
    const f = fixture();
    state.editors = [f.editor];
    state.config = {
      'style.mode': 'highlight',
      'style.highlightOffset': 0.2,
      showGutterInfo: false,
      hoverEnabled: false,
    };
    const original = thread(f.doc),
      before = JSON.stringify(original),
      controller = new PortableComments(host({ load: () => Promise.resolve([original]) }));
    controllers.push(controller);
    await controller.refresh(f.doc);
    expect(state.marks).toHaveLength(1);
    expect(state.marks[0]?.options).toMatchObject({
      light: { backgroundColor: 'rgba(0,0,0,0.2)' },
      dark: { backgroundColor: 'rgba(255,255,255,0.2)' },
    });
    expect(
      f.calls.flatMap((call) => call.values).every((value) => value.hoverMessage === undefined),
    ).toBe(true);
    expect(JSON.stringify(original)).toBe(before);
  });
  it('discards slow reads after a document edit, close, newer refresh, workspace switch or disposal', async () => {
    for (const action of ['edit', 'close', 'newer', 'workspace', 'dispose']) {
      const f = fixture();
      state.editors = [];
      let release!: (value: readonly CommentMetadata[]) => void;
      let current = true;
      const h = host({
        isCurrent: () => current,
        load: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      });
      const controller = new PortableComments(h);
      controllers.push(controller);
      const pending = controller.refresh(f.doc);
      if (action === 'edit') Object.assign(f.doc, { version: 2 });
      if (action === 'close') Object.assign(f.doc, { isClosed: true });
      if (action === 'workspace') current = false;
      if (action === 'dispose') controller.dispose();
      if (action === 'newer') {
        h.load = () => Promise.resolve([]);
        await controller.refresh(f.doc);
      }
      release([thread(f.doc)]);
      await pending;
      expect(state.diagnostics.get(f.doc.uri.toString()) ?? []).toHaveLength(0);
    }
  });
  it('routes add/resolve/reopen through the captured document and rejects late input after edits', async () => {
    const f = fixture();
    state.editors = [f.editor];
    state.input = '新的批注';
    state.config = { authorName: ' 手机作者 ' };
    const original = thread(f.doc),
      h = host({ load: () => Promise.resolve([original]) }),
      controller = new PortableComments(h);
    controllers.push(controller);
    await controller.add();
    expect(h.add).toHaveBeenCalledWith(
      f.doc,
      expect.objectContaining({ selTexts: ['角色'] }),
      '新的批注',
      '手机作者',
      expect.any(Function),
    );
    await controller.change('resolved', 't1');
    await controller.change('open', 't1');
    expect(h.change).toHaveBeenCalledWith(
      f.doc,
      't1',
      { status: 'resolved' },
      expect.any(Function),
    );
    let release!: (value: string) => void;
    state.inputWait = new Promise((resolve) => {
      release = resolve;
    });
    const pending = controller.add().then(
      () => null,
      (error) => error as Error,
    );
    Object.assign(f.doc, { version: 2 });
    release('旧输入');
    expect(await pending).toBeInstanceOf(Error);
    expect(h.add).toHaveBeenCalledTimes(1);
  });
});
