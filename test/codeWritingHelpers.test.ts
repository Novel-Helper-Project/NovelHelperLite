/* eslint-disable @typescript-eslint/unbound-method -- Assertions inspect mocked editor methods without invoking them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { Range, Selection } from '@anh/compat-core';
import { CancellationTokenSource, TextEditorRevealType } from '../src/services/codeRuntimePrimitives';
import { CodeActionKind } from '../src/services/codeActionPrimitives';
import { quickInput } from '../src/services/codeQuickInput';
import { statusBarItems } from '../src/services/codeStatusBar';
import { registerMarkdownToolbar } from '../../andrea-novel-helper/src/typeset/markdownToolbar';
import { AutoScrollProvider } from '../../andrea-novel-helper/src/Provider/autoScrollProvider';

const host = vi.hoisted(() => ({
  editor: undefined as vscode.TextEditor | undefined,
  visible: [] as vscode.TextEditor[],
  root: 'book',
  settings: {} as Record<string, unknown>,
  writes: [] as { key: string; value: unknown; target: unknown }[],
  events: new Map<string, { event: vscode.Event<unknown>; fire(value: unknown): void }>(),
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  providers: [] as vscode.CodeActionProvider[],
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const primitives = await import('../src/services/codeRuntimePrimitives');
  const status = await import('../src/services/codeStatusBar');
  const quick = await import('../src/services/codeQuickInput');
  const actions = await import('../src/services/codeActionPrimitives');
  const event = (name: string) => (listener: (value: unknown) => unknown) => {
    let emitter = host.events.get(name);
    if (!emitter) { emitter = new core.EventEmitter<unknown>(); host.events.set(name, emitter); }
    return emitter.event(listener);
  };
  return {
    ...core, ...primitives, ...actions,
    window: {
      get activeTextEditor() { return host.editor; },
      get visibleTextEditors() { return host.visible; },
      createStatusBarItem: status.createCodeStatusBarItem,
      showQuickPick: quick.showCodeQuickPick,
      showInputBox: quick.showCodeInputBox,
      onDidChangeActiveTextEditor: event('active'),
      onDidChangeTextEditorSelection: event('selection'),
    },
    workspace: {
      get workspaceFolders() { return host.root ? [{ uri: { toString: () => host.root } }] : undefined; },
      getConfiguration: (section: string) => ({
        get: (key: string, fallback: unknown) => host.settings[`${section}.${key}`] ?? fallback,
        update: (key: string, value: unknown, target: unknown) => {
          const full = `${section}.${key}`;
          host.writes.push({ key: full, value, target }); host.settings[full] = value;
          host.events.get('config')?.fire({ affectsConfiguration: (name: string) => full === name || full.startsWith(name + '.') });
          return Promise.resolve();
        },
      }),
      onDidChangeTextDocument: event('text'),
      onDidCloseTextDocument: event('close'),
      onDidChangeWorkspaceFolders: event('workspace'),
      onDidChangeConfiguration: event('config'),
    },
    commands: { registerCommand: (id: string, run: (...args: unknown[]) => unknown) => {
      host.commands.set(id, run); return new core.Disposable(() => host.commands.delete(id));
    } },
    languages: { registerCodeActionsProvider: (_selector: unknown, provider: vscode.CodeActionProvider) => {
      host.providers.push(provider); return new core.Disposable(() => host.providers.splice(host.providers.indexOf(provider), 1));
    } },
  };
});

let subscriptions: vscode.Disposable[];
const context = () => ({ subscriptions } as vscode.ExtensionContext);
const fire = (event: string, value?: unknown) => host.events.get(event)?.fire(value);
const command = (id: string, ...args: unknown[]) => host.commands.get(id)!(...args);
function editorFixture(initial: string, languageId = 'markdown') {
  let text = initial, version = 1, closed = false;
  const offset = (position: vscode.Position) => {
    const lines = text.split('\n');
    return lines.slice(0, position.line).reduce((count, line) => count + line.length + 1, 0)
      + Math.min(position.character, (lines[position.line] ?? '').replace(/\r$/, '').length);
  };
  const uri = `file:///book/${languageId}-${Math.random()}.md`;
  const document = {
    uri: { toString: () => uri }, languageId,
    get version() { return version; }, get isClosed() { return closed; },
    get lineCount() { return text.split('\n').length; },
    lineAt: (line: number) => ({ text: text.split('\n')[line]!.replace(/\r$/, '') }),
    getText: (range?: vscode.Range) => range ? text.slice(offset(range.start), offset(range.end)) : text,
  } as vscode.TextDocument;
  const editor = {
    document, selection: new Selection(0, 0, 0, 2),
    visibleRanges: [new Range(0, 0, 20, 0)],
    revealRange: vi.fn(),
    edit: vi.fn((run: (builder: vscode.TextEditorEdit) => void) => {
      const edits: { range: vscode.Range; value: string }[] = [];
      run({ replace: (range: vscode.Range, value: string) => edits.push({ range, value }) } as unknown as vscode.TextEditorEdit);
      for (const edit of edits.sort((a, b) => offset(b.range.start) - offset(a.range.start))) {
        text = text.slice(0, offset(edit.range.start)) + edit.value + text.slice(offset(edit.range.end));
      }
      version++; return Promise.resolve(true);
    }),
  } as unknown as vscode.TextEditor;
  const change = (value: string) => { text = value; version++; fire('text', { document, contentChanges: [{ text: value }] }); };
  const focus = () => { host.editor = editor; if (!host.visible.includes(editor)) host.visible.push(editor); fire('active', editor); };
  return { editor, document, change, focus, close: () => { closed = true; fire('close', document); } };
}
beforeEach(() => {
  subscriptions = []; host.editor = undefined; host.visible = []; host.root = 'book';
  host.settings = {}; host.writes = []; host.events.clear(); host.commands.clear(); host.providers = [];
});
afterEach(() => {
  for (const item of [...subscriptions].reverse()) item.dispose();
  quickInput.value?.cancel();
  for (const item of [...statusBarItems.value]) item.dispose();
  vi.useRealTimers();
});

describe('Code Markdown toolbar shared with ANH Lite', () => {
  it('applies inline formatting with undo boundaries and leaves the selection intact', async () => {
    const doc = editorFixture('正文'); doc.focus(); registerMarkdownToolbar(context());
    expect(statusBarItems.value.find(item => item.id === 'andrea.markdownToolbar')?.visible).toBe(true);
    const selection = doc.editor.selection;
    expect(await command('AndreaNovelHelper.applyMarkdownFormat', 'bold', selection)).toBe(true);
    expect(doc.document.getText()).toBe('**正文**'); expect(doc.editor.selection).toBe(selection);
    expect(doc.editor.edit).toHaveBeenCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
  });
  it('formats complete CRLF lines, excludes a terminal empty column, and clears image text without leaving !', async () => {
    const doc = editorFixture('甲\r\n乙\r\n丙'); doc.focus(); registerMarkdownToolbar(context());
    await command('AndreaNovelHelper.applyMarkdownFormat', 'task', new Range(0, 0, 2, 0));
    expect(doc.document.getText()).toBe('- [ ] 甲\r\n- [ ] 乙\r\n丙');
    doc.change('![灵感](picture.png) **正文**');
    await command('AndreaNovelHelper.applyMarkdownFormat', 'clear', new Range(0, 0, 0, 100));
    expect(doc.document.getText()).toBe('灵感 正文');
  });
  it('scopes CodeActions to refactor.markdown and rejects stale versions and other split documents', async () => {
    const doc = editorFixture('正文'); doc.focus(); registerMarkdownToolbar(context());
    const token = new CancellationTokenSource();
    const provide = (only: vscode.CodeActionKind) => host.providers[0]!.provideCodeActions(doc.document, doc.editor.selection, { diagnostics: [], only, triggerKind: 1 }, token.token);
    expect(await provide(CodeActionKind.QuickFix)).toEqual([]);
    const actions = await provide(CodeActionKind.Refactor) as vscode.CodeAction[];
    expect(actions.length).toBeGreaterThan(10);
    expect(actions.every(action => action.kind?.value === 'refactor.markdown.format')).toBe(true);
    const action = actions[0]!.command!;
    doc.change('新的正文');
    expect(await command(action.command, ...action.arguments!)).toBe(false);
    const other = editorFixture('另一文档'); other.focus();
    expect(await command(action.command, ...action.arguments!)).toBe(false);
    expect(other.editor.edit).not.toHaveBeenCalled(); token.dispose();
  });
  it.each(['selection', 'text', 'active', 'workspace', 'dispose'])('prevents an asynchronous link prompt from editing after %s changes', async reason => {
    const doc = editorFixture('正文'); doc.focus(); const lifetime = registerMarkdownToolbar(context());
    const result = command('AndreaNovelHelper.applyMarkdownFormat', 'link', doc.editor.selection);
    expect(quickInput.value?.kind).toBe('input');
    if (reason === 'selection') doc.editor.selection = new Selection(0, 0, 0, 1);
    if (reason === 'text') doc.change('已修改');
    if (reason === 'active') editorFixture('另一页').focus();
    if (reason === 'workspace') { host.root = 'other'; fire('workspace'); }
    if (reason === 'dispose') lifetime.dispose();
    if (quickInput.value) { quickInput.value.change('https://example.com'); await quickInput.value.accept(); }
    expect(await result).toBe(false); expect(doc.editor.edit).not.toHaveBeenCalled();
    expect(quickInput.value).toBeNull();
  });
  it('persists the existing Code toolbar setting to the workspace and releases all UI/commands', async () => {
    const doc = editorFixture('正文'); doc.focus(); const lifetime = registerMarkdownToolbar(context());
    await command('AndreaNovelHelper.toggleMarkdownToolbar');
    expect(host.writes).toEqual([{ key: 'AndreaNovelHelper.markdownToolbarEnabled', value: false, target: 2 }]);
    expect(statusBarItems.value[0]?.visible).toBe(false);
    lifetime.dispose(); lifetime.dispose();
    expect(host.commands.size).toBe(0); expect(host.providers).toEqual([]); expect(statusBarItems.value).toEqual([]);
  });
  it('keeps the formatting menu alive when the same editor regains focus', async () => {
    const doc = editorFixture('正文'); doc.focus(); registerMarkdownToolbar(context());
    const menu = command('AndreaNovelHelper.showMarkdownFormatMenu');
    await vi.waitFor(() => expect(quickInput.value?.items.length).toBeGreaterThan(10));
    fire('active', doc.editor); quickInput.value!.choose(0);
    expect(await menu).toBe(true); expect(doc.document.getText()).toBe('**正文**');
  });
});

describe('Code automatic scrolling shared with ANH Lite', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, n) => `行${n}`).join('\n');
  const activate = (settings: Record<string, unknown> = {}) => {
    Object.assign(host.settings, { 'AndreaNovelHelper.autoScroll.enabled': true, 'AndreaNovelHelper.autoScroll.debounceDelay': 100, ...settings });
    const provider = new AutoScrollProvider(); provider.activate(context()); return provider;
  };
  it('ignores background edits, cancels the old split timer, and reveals only the currently active editor', () => {
    vi.useFakeTimers(); const a = editorFixture(lines(100)), b = editorFixture(lines(50)); a.focus(); activate();
    b.change(lines(55)); vi.advanceTimersByTime(100); expect(a.editor.revealRange).not.toHaveBeenCalled();
    a.change(lines(101)); b.focus(); vi.advanceTimersByTime(100);
    expect(a.editor.revealRange).not.toHaveBeenCalled();
    expect(b.editor.revealRange).toHaveBeenCalledExactlyOnceWith(new Range(34, 0, 34, 0), TextEditorRevealType.AtTop);
  });
  it('updates its baseline after deleting lines, cancels stale edits, and scrolls on subsequent typing', () => {
    vi.useFakeTimers(); const doc = editorFixture(lines(100)); doc.focus(); activate();
    doc.change(lines(101)); doc.change(lines(50)); vi.advanceTimersByTime(100);
    expect(doc.editor.revealRange).not.toHaveBeenCalled();
    doc.change(lines(51)); vi.advanceTimersByTime(100);
    expect(doc.editor.revealRange).toHaveBeenCalledWith(new Range(30, 0, 30, 0), TextEditorRevealType.AtTop);
  });
  it.each(['disable', 'workspace', 'dispose', 'close', 'hide'])('retires pending scrolling on %s', async reason => {
    vi.useFakeTimers(); const doc = editorFixture(lines(100)); doc.focus(); const provider = activate(); doc.change(lines(101));
    if (reason === 'disable') await provider.toggleAutoScroll();
    if (reason === 'workspace') { host.root = 'other'; fire('workspace'); }
    if (reason === 'dispose') provider.dispose();
    if (reason === 'close') doc.close();
    if (reason === 'hide') host.visible = [];
    vi.advanceTimersByTime(100); expect(doc.editor.revealRange).not.toHaveBeenCalled();
  });
  it('keeps the original ratio/word-wrap calculation and permits manual scrolling while disabled', () => {
    const doc = editorFixture(lines(100)); doc.focus(); const provider = activate({ 'AndreaNovelHelper.autoScroll.enabled': false, 'AndreaNovelHelper.autoScroll.ratio': 0.5, 'editor.wordWrap': 'on' });
    provider.scrollToEndNow();
    expect(doc.editor.revealRange).toHaveBeenCalledWith(new Range(84, 0, 84, 0), TextEditorRevealType.AtTop);
  });
  it('serializes toggles and changes only enabled in the Code workspace settings', async () => {
    const provider = activate({ 'AndreaNovelHelper.autoScroll.ratio': 0.5 });
    await Promise.all([provider.toggleAutoScroll(), provider.toggleAutoScroll()]);
    expect(host.writes).toEqual([false, true].map(value => ({ key: 'AndreaNovelHelper.autoScroll.enabled', value, target: 2 })));
    expect(host.settings['AndreaNovelHelper.autoScroll.ratio']).toBe(0.5);
  });
  it('retires queued writes when leaving and returning to the same workspace', async () => {
    const provider = activate(), pending = provider.toggleAutoScroll();
    host.root = 'other'; fire('workspace'); host.root = 'book'; fire('workspace');
    await pending; expect(host.writes).toEqual([]);
  });
  it('does not cancel an active document scroll when a background document closes', () => {
    vi.useFakeTimers(); const doc = editorFixture(lines(100)), background = editorFixture('后台');
    doc.focus(); activate(); doc.change(lines(101)); background.close(); vi.advanceTimersByTime(100);
    expect(doc.editor.revealRange).toHaveBeenCalledOnce();
  });
  it('keeps ratio input alive when the same editor regains focus', async () => {
    const doc = editorFixture('正文'); doc.focus(); const provider = activate();
    const result = provider.setScrollRatio();
    await vi.waitFor(() => expect(quickInput.value?.items.length).toBe(9));
    fire('active', doc.editor); quickInput.value!.choose(1); await result;
    expect(host.writes.at(-1)?.value).toBe(0.7);
  });
  it('accepts the original default 100% and validates custom values strictly', async () => {
    const provider = activate();
    const preset = provider.setScrollRatio();
    await vi.waitFor(() => expect(quickInput.value?.items[0]?.label).toBe('100%'));
    quickInput.value!.choose(0); await preset;
    expect(host.writes.at(-1)).toEqual({ key: 'AndreaNovelHelper.autoScroll.ratio', value: 1, target: 2 });
    const custom = provider.setScrollRatio();
    await vi.waitFor(() => expect(quickInput.value?.items.length).toBe(9));
    quickInput.value!.choose(8);
    await vi.waitFor(() => expect(quickInput.value?.kind).toBe('input'));
    quickInput.value!.change('0.8garbage'); await quickInput.value!.accept();
    expect(quickInput.value?.error).toContain('0.1 到 1.0');
    quickInput.value!.change('0.85'); await quickInput.value!.accept(); await custom;
    expect(host.writes.at(-1)?.value).toBe(0.85);
  });
  it.each(['active', 'workspace', 'config', 'dispose'])('cancels pending ratio input on %s and never writes stale choices', async reason => {
    const doc = editorFixture('正文'); doc.focus(); const provider = activate(); const result = provider.setScrollRatio();
    if (reason === 'active') editorFixture('新文档').focus();
    if (reason === 'workspace') { host.root = 'other'; fire('workspace'); }
    if (reason === 'config') fire('config', { affectsConfiguration: () => true });
    if (reason === 'dispose') provider.dispose();
    await result; expect(quickInput.value).toBeNull(); expect(host.writes).toEqual([]);
  });
});
