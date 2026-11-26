import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { WorkspaceEdit, TextEdit, Position, Range, snapshotWorkspaceEdit, executeWorkspaceEdit, saveWorkspaceFile } from '@anh/compat-core';
import { collectCodeFileEdits, codeFileOperationEvents } from '../src/services/codeFileOperationEvents';

const uri = (path: string) => ({ scheme: 'file', path, toString: () => 'file://' + path }) as vscode.Uri;
const cast = (edit: WorkspaceEdit) => edit as unknown as vscode.WorkspaceEdit;
afterEach(() => vi.useRealTimers());
describe('Code-owned WorkspaceEdit contract', () => {
  it('snapshots mutable text, metadata and binary contents without losing resource barriers', async () => {
    const edit = new WorkspaceEdit(), a = uri('/a'), b = uri('/b'), bytes = new Uint8Array([1, 2]);
    const text = new TextEdit(new Range(0, 0, 0, 0), 'first'), metadata = { label: 'original', needsConfirmation: true };
    edit.createFile(a, { contents: bytes }); edit.set(a, [[text, metadata]]); edit.renameFile(a, b); edit.insert(b, new Position(0, 0), 'second');
    expect(edit.entries().map(([resource]) => resource.path)).toEqual(['/a', '/b']); expect(edit.size).toBe(2);
    const snapshot = snapshotWorkspaceEdit(cast(edit));
    bytes[0] = 9; text.newText = 'changed'; metadata.label = 'changed'; edit.deleteFile(b);
    const log: string[] = [];
    expect(await executeWorkspaceEdit(snapshot, { current() {}, text: entries => { log.push(...entries.flatMap(([u, edits]) => edits.map(e => u.path + ':' + e.newText))); return Promise.resolve(true); },
      resource: operation => { log.push(operation.kind); return Promise.resolve(); } })).toBe(true);
    expect(log).toEqual(['create', '/a:first', 'rename', '/b:second']);
    expect(snapshot[0]).toMatchObject({ options: { contents: new Uint8Array([1, 2]) } });
    expect(snapshot[1]).toMatchObject({ metadata: { label: 'original' } });
  });
  it('set replaces only textual edits and a resource failure prevents later steps', async () => {
    const edit = new WorkspaceEdit(), a = uri('/a');
    edit.insert(a, new Position(0, 0), 'discard'); edit.createFile(a); edit.set(a, [TextEdit.insert(new Position(0, 0), 'retained')]); edit.deleteFile(a);
    edit.insert(a, new Position(0, 0), 'never');
    const snapshot = snapshotWorkspaceEdit(cast(edit)), log: string[] = [];
    expect(snapshot.map(op => op.kind)).toEqual(['create', 'text', 'delete', 'text']);
    expect(await executeWorkspaceEdit(snapshot, { current() {}, text: () => { log.push('text'); return Promise.resolve(true); }, resource: operation => {
      log.push(operation.kind); if (operation.kind === 'delete') throw new Error('refused'); return Promise.resolve();
    } })).toBe(false);
    expect(log).toEqual(['create', 'text', 'delete']);
    edit.set(a, []); expect(edit.has(a)).toBe(false); expect(edit.get(a)).toEqual([]); expect(edit.size).toBe(1);
  });
  it('passes a pure text batch in one atomic host call, preserving same-position inserts', async () => {
    const edit = new WorkspaceEdit(), a = uri('/a'), b = uri('/b'), text = vi.fn((entries: [vscode.Uri, vscode.TextEdit[]][]) => { void entries; return Promise.resolve(false); });
    edit.insert(a, new Position(0, 0), '1'); edit.insert(b, new Position(0, 0), 'x'); edit.insert(a, new Position(0, 0), '2');
    expect(await executeWorkspaceEdit(snapshotWorkspaceEdit(cast(edit)), { current() {}, text, resource: () => Promise.resolve() })).toBe(false);
    expect(text).toHaveBeenCalledOnce(); expect(text.mock.calls[0]?.[0]).toEqual([[a, [TextEdit.insert(new Position(0, 0), '1'), TextEdit.insert(new Position(0, 0), '2')]], [b, [TextEdit.insert(new Position(0, 0), 'x')]]]);
  });
});
describe('Editor file will events', () => {
  it('awaits async additional edits, ignores listener failures and rejects late waitUntil calls', async () => {
    let late!: vscode.FileWillCreateEvent['waitUntil'];
    const edit = cast(new WorkspaceEdit());
    const listener = codeFileOperationEvents.onWillCreateFiles(event => {
      expect(event.token.isCancellationRequested).toBe(false); late = value => event.waitUntil(value);
      event.waitUntil(Promise.resolve().then(() => edit)); event.waitUntil(Promise.reject(new Error('listener failed')));
    });
    try {
      expect(await collectCodeFileEdits({ kind: 'create', uri: uri('/a') })).toEqual([edit]);
      expect(() => late(Promise.resolve(edit))).toThrow('waitUntil');
    } finally { listener.dispose(); }
    expect(await collectCodeFileEdits({ kind: 'create', uri: uri('/a') })).toEqual([]);
  });
  it('cancels overdue listeners and discards their eventual edits', async () => {
    vi.useFakeTimers(); let token!: vscode.CancellationToken, finish!: (edit: vscode.WorkspaceEdit) => void;
    const listener = codeFileOperationEvents.onWillDeleteFiles(event => { token = event.token; event.waitUntil(new Promise(resolve => { finish = resolve; })); });
    try {
      const result = collectCodeFileEdits({ kind: 'delete', uri: uri('/a') });
      await vi.advanceTimersByTimeAsync(1500); expect(await result).toEqual([]); expect(token.isCancellationRequested).toBe(true);
      finish(cast(new WorkspaceEdit())); await Promise.resolve();
    } finally { listener.dispose(); }
  });
  it('retains completed listener edits when another listener times out', async () => {
    vi.useFakeTimers(); const edit = cast(new WorkspaceEdit());
    const a = codeFileOperationEvents.onWillCreateFiles(event => event.waitUntil(Promise.resolve(edit)));
    const b = codeFileOperationEvents.onWillCreateFiles(event => event.waitUntil(new Promise(() => {})));
    try {
      const result = collectCodeFileEdits({ kind: 'create', uri: uri('/a') });
      await vi.advanceTimersByTimeAsync(1500); expect(await result).toEqual([edit]);
    } finally { a.dispose(); b.dispose(); }
  });
});
describe('Original relationship save workflow', () => {
  function host() {
    const document = { getText: () => 'old', positionAt: (n: number) => new Position(0, n), save: vi.fn(() => Promise.resolve(true)) };
    const workspace = { fs: { stat: vi.fn(() => Promise.resolve({ type: 1 })) }, openTextDocument: vi.fn(() => Promise.resolve(document)), applyEdit: vi.fn((edit: vscode.WorkspaceEdit) => { void edit; return Promise.resolve(true); }) };
    return { document, workspace, api: { WorkspaceEdit, TextEdit, Position, Range, workspace } as unknown as Parameters<typeof saveWorkspaceFile>[0] };
  }
  it('creates only on FileNotFound and requires durable save success', async () => {
    const h = host(); h.workspace.fs.stat.mockRejectedValueOnce({ code: 'FileNotFound' });
    await saveWorkspaceFile(h.api, uri('/a'), 'new');
    expect(snapshotWorkspaceEdit(h.workspace.applyEdit.mock.calls[0]![0])).toMatchObject([{ kind: 'create', options: {} }, { kind: 'text', edit: { newText: 'new' } }]);
    h.document.save.mockResolvedValueOnce(false);
    await expect(saveWorkspaceFile(h.api, uri('/a'), 'next')).rejects.toThrow('save document');
  });
  it('propagates permission errors and session retirement before applying any edit', async () => {
    const h = host(); h.workspace.fs.stat.mockRejectedValueOnce({ code: 'NoPermissions' });
    await expect(saveWorkspaceFile(h.api, uri('/a'), 'new')).rejects.toMatchObject({ code: 'NoPermissions' }); expect(h.workspace.applyEdit).not.toHaveBeenCalled();
    let checks = 0;
    await expect(saveWorkspaceFile(h.api, uri('/a'), 'new', () => { if (++checks === 2) throw new Error('retired'); })).rejects.toThrow('retired');
    expect(h.workspace.applyEdit).not.toHaveBeenCalled();
  });
});
