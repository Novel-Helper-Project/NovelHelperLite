/* eslint-disable @typescript-eslint/require-await -- Async editor and picker doubles implement the Code host contract. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const control = vi.hoisted(() => ({
  config: {} as Record<string, unknown>, commands: new Map<string, () => Promise<void>>(), subs: [] as vscode.Disposable[],
  editor: undefined as vscode.TextEditor | undefined, root: 'file:///original', messages: [] as string[],
  picks: vi.fn<(items: string[], options: unknown) => Promise<string | undefined>>(), clipboard: vi.fn(), open: vi.fn(), show: vi.fn(),
  changes: new Set<(event: vscode.TextDocumentChangeEvent) => void>(), closes: new Set<(document: vscode.TextDocument) => void>(), roots: new Set<() => void>(),
  status: { show: vi.fn(), hide: vi.fn(), dispose: vi.fn() },
}));
vi.mock('../src/services/codeApi', async () => {
  const { Selection, Position } = await import('@anh/compat-core');
  const subscribe = <T>(listeners: Set<(event: T) => void>, listener: (event: T) => void) => { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; };
  return {
    Selection, Position, StatusBarAlignment: { Right: 2 }, Disposable: class { constructor(public dispose: () => void) {} },
    commands: { registerCommand: (name: string, run: () => Promise<void>) => { control.commands.set(name, run); return { dispose() { control.commands.delete(name); } }; } },
    workspace: {
      getConfiguration: () => ({ get: (key: string, fallback: unknown) => control.config[key] ?? fallback }),
      get workspaceFolders() { return [{ uri: { toString: () => control.root } }]; },
      onDidChangeWorkspaceFolders: (listener: () => void) => subscribe(control.roots, listener),
      onDidChangeTextDocument: (listener: (event: vscode.TextDocumentChangeEvent) => void) => subscribe(control.changes, listener),
      onDidCloseTextDocument: (listener: (document: vscode.TextDocument) => void) => subscribe(control.closes, listener),
      openTextDocument: (value: unknown) => control.open(value),
    },
    window: {
      get activeTextEditor() { return control.editor; },
      showQuickPick: (items: string[], options: unknown) => control.picks(items, options),
      showInformationMessage: (text: string) => control.messages.push(text), showWarningMessage: (text: string) => control.messages.push(text), showErrorMessage: (text: string) => control.messages.push(text),
      showTextDocument: (document: unknown, options: unknown) => control.show(document, options), createStatusBarItem: () => control.status,
    },
    env: { clipboard: { writeText: (text: string) => control.clipboard(text) } },
  };
});
import { Selection } from '@anh/compat-core';
import { registerPortableTranslation } from '@anh/compat-core/client-llm';
const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
function setup(translate = vi.fn<(...args: unknown[]) => Promise<string>>().mockResolvedValue('译文🌙\n下一段'), current = () => true) {
  const doc = { version: 1, isClosed: false, languageId: 'markdown', uri: { toString: () => 'file:///original/正文.md' }, getText: () => '原文🌙\n下一段' };
  const writes: { range: vscode.Range; text: string }[] = [];
  const editor = { document: doc, selection: new Selection(0, 0, 1, 3), edit: vi.fn(async (run: (builder: { replace(range: vscode.Range, text: string): void }) => void) => { run({ replace: (range, text) => writes.push({ range, text }) }); return true; }) };
  control.editor = editor as unknown as vscode.TextEditor;
  const registration = registerPortableTranslation({ subscriptions: control.subs } as vscode.ExtensionContext, { translate, isCurrent: current });
  return { doc, editor, writes, translate, registration, run: () => control.commands.get('andrea.typo.translateSelection')!() };
}
beforeEach(() => {
  control.config = { 'translate.alwaysUseDefaultTarget': true, 'translate.defaultTarget': '英文', 'translate.alwaysUseDefaultAction': true, 'translate.defaultAction': 'replaceSelection' };
  control.root = 'file:///original'; control.messages = []; control.editor = undefined;
  control.picks.mockReset(); control.clipboard.mockReset(); control.open.mockReset(); control.show.mockReset();
  control.status.show.mockClear(); control.status.hide.mockClear(); control.status.dispose.mockClear();
});
afterEach(() => {
  control.subs.reverse().forEach(item => item.dispose()); control.subs = [];
  expect(control.commands.size).toBe(0); expect(control.changes.size).toBe(0); expect(control.closes.size).toBe(0); expect(control.roots.size).toBe(0);
});

describe('original translation command on a portable Code host', () => {
  it('uses original settings, snapshot selection and one standard undoable edit', async () => {
    const fixture = setup(); await fixture.run();
    expect(fixture.translate).toHaveBeenCalledWith('原文🌙\n下一段', '英文', { signal: expect.any(AbortSignal) as unknown });
    expect(fixture.editor.edit).toHaveBeenCalledOnce(); expect(fixture.writes).toEqual([{ range: new Selection(0, 0, 1, 3), text: '译文🌙\n下一段' }]);
    expect(control.status.show).toHaveBeenCalledOnce(); expect(control.status.hide).toHaveBeenCalledOnce();
  });
  it.each(['openInNewTab', 'copyToClipboard'])('supports original %s output without modifying the source', async action => {
    control.config['translate.defaultAction'] = action; const fixture = setup(); const doc = { title: 'result' }; control.open.mockResolvedValue(doc);
    await fixture.run(); expect(fixture.writes).toEqual([]);
    if (action === 'openInNewTab') { expect(control.open).toHaveBeenCalledWith({ content: '译文🌙\n下一段', language: 'markdown' }); expect(control.show).toHaveBeenCalledWith(doc, { preview: false }); }
    else { expect(control.clipboard).toHaveBeenCalledWith('译文🌙\n下一段'); }
  });
  it('presents original target and output pickers and respects cancellation', async () => {
    Object.assign(control.config, { 'translate.alwaysUseDefaultTarget': false, 'translate.targets': ['英文', '繁体中文'], 'translate.alwaysUseDefaultAction': false });
    control.picks.mockResolvedValueOnce('翻译为繁体中文').mockResolvedValueOnce('在新标签页显示'); control.open.mockResolvedValue({}); const fixture = setup(); await fixture.run();
    expect(control.picks.mock.calls[0]![0]).toEqual(['翻译为英文', '翻译为繁体中文']); expect(fixture.translate.mock.calls[0]![1]).toBe('繁体中文'); expect(control.show).toHaveBeenCalledOnce();
    control.picks.mockResolvedValueOnce(undefined); await fixture.run(); expect(fixture.translate).toHaveBeenCalledOnce();
  });
  it.each(['version', 'close', 'selection', 'tab', 'workspace', 'unload', 'stop'] as const)('rejects a late response after %s changes', async kind => {
    const response = deferred<string>(); const translate = vi.fn<(...args: unknown[]) => Promise<string>>().mockReturnValue(response.promise); const fixture = setup(translate); const operation = fixture.run(); await tick();
    if (kind === 'version') { fixture.doc.version++; control.changes.forEach(listener => listener({ document: fixture.doc } as unknown as vscode.TextDocumentChangeEvent)); }
    else if (kind === 'close') { fixture.doc.isClosed = true; control.closes.forEach(listener => listener(fixture.doc as unknown as vscode.TextDocument)); }
    else if (kind === 'selection') { fixture.editor.selection = new Selection(1, 0, 1, 2); }
    else if (kind === 'tab') { control.editor = {} as vscode.TextEditor; }
    else if (kind === 'workspace') { control.root = 'file:///other'; control.roots.forEach(listener => listener()); }
    else if (kind === 'unload') { control.subs.forEach(item => item.dispose()); }
    else fixture.registration.abortAll();
    response.resolve('迟到译文'); await operation; expect(fixture.writes).toEqual([]); expect(control.clipboard).not.toHaveBeenCalled(); expect(control.show).not.toHaveBeenCalled();
    if (!['selection', 'tab'].includes(kind)) expect((translate.mock.calls[0]![2] as { signal: AbortSignal }).signal.aborted).toBe(true);
  });
  it('checks source version again after the output picker resolves', async () => {
    control.config['translate.alwaysUseDefaultAction'] = false; const picked = deferred<string>(); control.picks.mockReturnValue(picked.promise);
    const fixture = setup(); const operation = fixture.run(); await tick(); fixture.doc.version++; picked.resolve('替换选区'); await operation; expect(fixture.writes).toEqual([]);
  });
  it('does not send requests after source change while choosing a target', async () => {
    control.config['translate.alwaysUseDefaultTarget'] = false; const picked = deferred<string>(); control.picks.mockReturnValue(picked.promise);
    const fixture = setup(); const operation = fixture.run(); await tick(); fixture.doc.version++; picked.resolve('翻译为英文'); await operation; expect(fixture.translate).not.toHaveBeenCalled();
  });
  it('blocks duplicate execution and clears busy state after failure', async () => {
    const response = deferred<string>(); const translate = vi.fn<(...args: unknown[]) => Promise<string>>().mockReturnValueOnce(response.promise).mockResolvedValue('后续译文');
    const fixture = setup(translate), first = fixture.run(); await tick(); await fixture.run(); expect(translate).toHaveBeenCalledOnce(); response.resolve(''); await first;
    expect(fixture.writes).toEqual([]); await fixture.run(); expect(fixture.writes.at(-1)!.text).toBe('后续译文');
  });
  it('displays failures and allows a later command without leaking status', async () => {
    const translate = vi.fn<(...args: unknown[]) => Promise<string>>().mockRejectedValueOnce(new Error('HTTP 401')).mockResolvedValue('译文'); const fixture = setup(translate);
    await fixture.run(); expect(control.messages).toContain('翻译失败: HTTP 401'); expect(control.status.hide).toHaveBeenCalledOnce(); await fixture.run(); expect(fixture.writes).toHaveLength(1);
  });
  it('keeps a native Code registration usable for a subsequent workspace', async () => {
    const fixture = setup(); control.root = 'file:///second'; control.roots.forEach(listener => listener()); await fixture.run(); expect(fixture.writes).toHaveLength(1);
  });
});
