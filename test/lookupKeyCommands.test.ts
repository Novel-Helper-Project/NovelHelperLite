/* eslint-disable @typescript-eslint/require-await -- Editor mocks retain Code's asynchronous contract. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const state = vi.hoisted(() => ({
  root: 'file:///original', editor: undefined as vscode.TextEditor | undefined,
  commands: new Map<string, () => Promise<void>>(), subs: [] as vscode.Disposable[], messages: [] as string[],
  changes: new Set<(event: vscode.TextDocumentChangeEvent) => void>(), closes: new Set<() => void>(), roots: new Set<() => void>(), tabs: new Set<() => void>(),
  cancelProgress: undefined as (() => void) | undefined, reports: [] as unknown[],
}));
vi.mock('../src/services/codeApi', async () => {
  const { Range, Disposable, EventEmitter } = await import('@anh/compat-core');
  const subscribe = <T>(listeners: Set<(event: T) => void>, listener: (event: T) => void) => { listeners.add(listener); return new Disposable(() => { listeners.delete(listener); }); };
  return {
    Range, Disposable, ProgressLocation: { Notification: 15 },
    commands: { registerCommand: (id: string, run: () => Promise<void>) => { state.commands.set(id, run); return new Disposable(() => { state.commands.delete(id); }); } },
    workspace: {
      get workspaceFolders() { return [{ uri: { toString: () => state.root } }]; },
      onDidChangeTextDocument: (listener: (event: vscode.TextDocumentChangeEvent) => void) => subscribe(state.changes, listener),
      onDidCloseTextDocument: (listener: () => void) => subscribe(state.closes, listener),
      onDidChangeWorkspaceFolders: (listener: () => void) => subscribe(state.roots, listener),
    },
    window: {
      get activeTextEditor() { return state.editor; },
      onDidChangeActiveTextEditor: (listener: () => void) => subscribe(state.tabs, listener),
      showInformationMessage: (message: string) => state.messages.push(message), showWarningMessage: (message: string) => state.messages.push(message), showErrorMessage: (message: string) => state.messages.push(message),
      withProgress: async (_options: unknown, task: (progress: unknown, token: unknown) => Promise<void>) => {
        const event = new EventEmitter<void>(); let cancelled = false;
        state.cancelProgress = () => { cancelled = true; event.fire(); };
        try { await task({ report: (value: unknown) => state.reports.push(value) }, { get isCancellationRequested() { return cancelled; }, onCancellationRequested: event.event }); }
        finally { state.cancelProgress = undefined; event.dispose(); }
      },
    },
  };
});
import { Position } from '@anh/compat-core';
import { registerPortableLookupKeyCommands, type LookupKeyCommandsHost } from '@anh/compat-core/lookup-keys';
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const candidate = (value: string) => ({ group: 'test', value, label: value, detail: '' });
function setup(candidates = vi.fn<LookupKeyCommandsHost['candidates']>().mockImplementation(async (_role, kind) => [candidate(kind === 'pinyin' ? 'zs' : 'chang san')]), path = '/original/roles.ojson5', current = () => true) {
  const source = '// retain\n[{name:"张三",uuid:"original",vendor:{n:Infinity}}]'; let text = source;
  const document = { version: 1, isClosed: false, uri: { scheme: 'file', fsPath: path }, getText: () => text, positionAt: (offset: number) => new Position(0, offset) };
  const edits: string[] = [];
  const editor = { document, edit: vi.fn(async (run: (builder: { replace(range: vscode.Range, value: string): void }) => void) => {
    run({ replace: (_range, value) => { edits.push(value); text = value; document.version++; state.changes.forEach(listener => listener({ document } as unknown as vscode.TextDocumentChangeEvent)); } }); return true;
  }) };
  state.editor = editor as unknown as vscode.TextEditor;
  const registration = registerPortableLookupKeyCommands({ subscriptions: state.subs } as vscode.ExtensionContext, { candidates, isCurrent: current });
  return { editor, document, edits, candidates, registration, source, run: () => state.commands.get('AndreaNovelHelper.generateLookupKeysForCurrentFile')!() };
}
beforeEach(() => { state.root = 'file:///original'; state.messages = []; state.reports = []; state.editor = undefined; });
afterEach(() => {
  state.subs.reverse().forEach(value => value.dispose()); state.subs = [];
  expect(state.commands.size + state.changes.size + state.closes.size + state.roots.size + state.tabs.size).toBe(0);
});
describe('original batch lookup command on the portable Code API', () => {
  it('collects both kinds then applies exactly one editor edit retaining original source metadata', async () => {
    const fixture = setup(); await fixture.run(); expect(fixture.editor.edit).toHaveBeenCalledOnce(); expect(fixture.candidates).toHaveBeenCalledTimes(2);
    expect(fixture.edits[0]).toContain('// retain'); expect(fixture.edits[0]).toContain('vendor:{n:Infinity}'); expect(fixture.edits[0]).toContain('uuid:"original"');
    expect(state.messages).toContain('已为 1 个条目生成查询键，新增 2 个值。'); expect(state.reports).toHaveLength(1);
  });
  it.each(['typing', 'tab', 'root', 'close', 'unload', 'progress', 'stop', 'host'] as const)('does not overwrite current work after %s', async kind => {
    let resolve!: (values: ReturnType<typeof candidate>[]) => void, current = true;
    const candidates = vi.fn<LookupKeyCommandsHost['candidates']>().mockImplementation(() => new Promise(done => { resolve = done; }));
    const fixture = setup(candidates, undefined, () => current), operation = fixture.run(); await tick();
    if (kind === 'typing') { fixture.document.version++; state.changes.forEach(listener => listener({ document: fixture.document } as unknown as vscode.TextDocumentChangeEvent)); }
    else if (kind === 'tab') { state.editor = undefined; state.tabs.forEach(listener => listener()); }
    else if (kind === 'root') { state.root = 'file:///other'; state.roots.forEach(listener => listener()); }
    else if (kind === 'close') { fixture.document.isClosed = true; state.closes.forEach(listener => listener()); }
    else if (kind === 'unload') state.subs.forEach(value => value.dispose());
    else if (kind === 'progress') state.cancelProgress!();
    else if (kind === 'stop') fixture.registration.cancel();
    else current = false;
    resolve([candidate('late')]); await operation;
    expect(fixture.edits).toEqual([]); expect(fixture.document.getText()).toBe(fixture.source); expect(state.messages).toEqual([]);
    if (kind !== 'host') expect(candidates.mock.calls[0]![3].signal?.aborted).toBe(true);
  });
  it('reports provider errors and permits a later successful retry', async () => {
    const candidates = vi.fn<LookupKeyCommandsHost['candidates']>().mockRejectedValueOnce(new Error('HTTP 401')).mockResolvedValue([candidate('zs')]);
    const fixture = setup(candidates); await fixture.run(); expect(state.messages).toContain('生成查询键失败: HTTP 401'); expect(fixture.edits).toEqual([]);
    await fixture.run(); expect(fixture.edits).toHaveLength(1);
  });
  it('avoids edits on no-op and unsupported formats, and reports rejected editor edits', async () => {
    const fixture = setup(vi.fn<LookupKeyCommandsHost['candidates']>().mockResolvedValue([])); await fixture.run(); expect(fixture.edits).toEqual([]); expect(state.messages).toContain('当前文件没有可新增的查询键');
    fixture.document.uri.fsPath = '/original/other.txt'; await fixture.run(); expect(fixture.candidates).toHaveBeenCalledTimes(2);
    fixture.document.uri.fsPath = '/original/roles.json5'; fixture.candidates.mockResolvedValue([candidate('zs')]); fixture.editor.edit.mockResolvedValueOnce(false);
    await fixture.run(); expect(state.messages.some(message => message.includes('编辑器拒绝'))).toBe(true); expect(fixture.edits).toEqual([]);
  });
});
