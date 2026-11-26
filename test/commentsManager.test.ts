/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Promise-based host fixtures; assertions inspect mocked methods. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { JSDOM } from 'jsdom';
import { collectCommentManagerTags, flattenCommentThread, type CommentThreadData, type FlatCommentThread } from '@anh/compat-core';
const state = vi.hoisted(() => ({ commands: new Map<string, () => void>(), folders: new Set<() => void>(), panels: [] as vscode.WebviewPanel[], serializers: new Map<string, vscode.WebviewPanelSerializer>() }));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  return { ...core, ViewColumn: { Active: -1, Beside: -2 },
    commands: { registerCommand(id: string, action: () => void) { if (state.commands.has(id)) throw new Error('collision'); state.commands.set(id, action); return new core.Disposable(() => state.commands.delete(id)); } },
    workspace: { onDidChangeWorkspaceFolders(action: () => void) { state.folders.add(action); return new core.Disposable(() => state.folders.delete(action)); } },
    window: { createWebviewPanel() { return state.panels.at(-1)!; }, registerWebviewPanelSerializer(id: string, value: vscode.WebviewPanelSerializer) { if (state.serializers.has(id)) throw new Error('collision'); state.serializers.set(id, value); return new core.Disposable(() => state.serializers.delete(id)); } },
  };
});
import { EventEmitter } from '@anh/compat-core';
import { commentsManagerHtml, createCommentsManagerSession, registerPortableCommentsManager, type CommentsManagerHost } from '@anh/compat-core/comments-manager';

const owned: { dispose(): void }[] = [];
let frame: JSDOM | undefined;
function row(id = 'thread', docUuid = 'doc'): FlatCommentThread {
  return { id, docUuid, filePath: '章节/正文.md', relativePath: '章节/正文.md', line: 3, status: 'open', createdAt: 1, updatedAt: 2, tags: ['伏笔'], messages: [{ id: 'm', author: '作者', body: '手机灵感 <img src=x onerror=alert(1)>', createdAt: 1 }] };
}
function fixture() {
  const records = [row()], sent: Record<string, unknown>[] = [];
  const host: CommentsManagerHost = { assertCurrent() {}, read: vi.fn(async () => records.map(value => ({ ...value }))),
    change: vi.fn(async (value, change, check) => { check(); Object.assign(records.find(item => item.id === value.id)!, change, { updatedAt: value.updatedAt + 1 }); }),
    jump: vi.fn(async (_value, check) => { check(); }),
  };
  const post = vi.fn(async (value: unknown) => { sent.push(value as Record<string, unknown>); return true; });
  const session = createCommentsManagerSession(host, post); owned.push(session);
  return { records, sent, host, post, session };
}
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { resolve, promise }; }
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { frame?.window.close(); frame = undefined; owned.splice(0).reverse().forEach(value => value.dispose()); expect(state.commands.size).toBe(0); expect(state.serializers.size).toBe(0); expect(state.folders.size).toBe(0); state.panels.length = 0; });

describe('shared original Code comments overview', () => {
  it('runs the original HTML search, filters, grouping, tag edit, status and jump protocol with escaped content', async () => {
    const f = fixture(); f.records.push({ ...row('other', 'other-doc'), filePath: '另一篇.md', relativePath: '另一篇.md', status: 'resolved', tags: ['设定'], messages: [{ id: 'n', author: '乙', body: '另一条', createdAt: 1 }] });
    frame = new JSDOM(commentsManagerHtml({ cspSource: 'https://host.invalid' }), { runScripts: 'outside-only' });
    const view = frame.window, jobs: Promise<void>[] = [];
    Object.assign(view, { acquireVsCodeApi: () => ({ postMessage: (value: unknown) => { jobs.push(f.session.receive(value)); } }) });
    f.post.mockImplementation(async value => { view.dispatchEvent(new view.MessageEvent('message', { data: value })); return true; });
    view.eval(view.document.querySelector('script')!.textContent); await Promise.all(jobs.splice(0));
    expect(view.document.querySelectorAll('.doc-group')).toHaveLength(2); expect(view.document.querySelector('img')).toBeNull(); expect(view.document.body.textContent).toContain('<img');
    const search = view.document.getElementById('search') as HTMLInputElement; search.value = '手机灵感'; search.dispatchEvent(new view.Event('input')); expect(view.document.querySelectorAll('.comment-row')).toHaveLength(1);
    const status = view.document.getElementById('status') as HTMLSelectElement; status.value = 'resolved'; status.dispatchEvent(new view.Event('change')); expect(view.document.body.textContent).toContain('没有匹配'); status.value = 'all'; status.dispatchEvent(new view.Event('change'));
    (view.document.getElementById('modeFlat') as HTMLButtonElement).click(); expect(view.document.querySelector('.doc-group')).toBeNull();
    const tags = view.document.querySelector('.tag-editor') as HTMLInputElement; tags.value = ' 灵感, 灵感, 后续 '; tags.dispatchEvent(new view.Event('change')); await Promise.all(jobs.splice(0)); expect(f.records[0]!.tags).toEqual(['后续', '灵感']);
    (view.document.querySelector('[data-action="status"]') as HTMLButtonElement).click(); await Promise.all(jobs.splice(0)); expect(f.records[0]!.status).toBe('resolved');
    (view.document.querySelector('[data-action="jump"]') as HTMLButtonElement).click(); await Promise.all(jobs.splice(0)); expect(f.host.jump).toHaveBeenCalledWith(expect.objectContaining({ id: 'thread', line: 3 }), expect.any(Function));
  });
  it('uses only published canonical identity and rejects unknown IDs, invalid status and non-string tags', async () => {
    const f = fixture(); await f.session.refresh();
    await f.session.receive({ command: 'commentsManager.jumpToComment', threadId: 'thread', docUuid: 'evil', line: 9999, filePath: '../../outside' });
    expect(f.host.jump).toHaveBeenCalledWith(expect.objectContaining({ docUuid: 'doc', line: 3, filePath: '章节/正文.md' }), expect.any(Function));
    for (const message of [{ command: 'commentsManager.updateStatus', threadId: 'unknown', status: 'resolved' }, { command: 'commentsManager.updateStatus', threadId: 'thread', status: 'evil' }, { command: 'commentsManager.updateTags', threadId: 'thread', tags: [3] }]) {
      await f.session.refresh(); await f.session.receive(message); expect(f.sent.at(-1)?.command).toBe('commentsManager.error');
    }
    expect(f.host.change).not.toHaveBeenCalled();
  });
  it('serializes mutations, coalesces refreshes and rejects an expired write after queued work', async () => {
    const f = fixture(); await f.session.refresh(); const wait = deferred(); let current = true;
    f.host.assertCurrent = () => { if (!current) throw new Error('retired'); };
    vi.mocked(f.host.change).mockImplementation(async (_value, _change, check) => { await wait.promise; check(); });
    const write = f.session.receive({ command: 'commentsManager.updateStatus', threadId: 'thread', status: 'resolved' });
    await Promise.resolve(); const first = f.session.refresh(), second = f.session.refresh(); expect(first).toBe(second);
    current = false; wait.resolve(); const sent = f.sent.length; await Promise.all([write, first]); expect(f.sent).toHaveLength(sent); expect(f.records[0]!.status).toBe('open');
  });
  it('does not authorize data whose publication failed and clears previous identities after read errors', async () => {
    const f = fixture(); f.post.mockResolvedValueOnce(false); await f.session.refresh(); await f.session.receive({ command: 'commentsManager.updateStatus', threadId: 'thread', status: 'resolved' }); expect(f.host.change).not.toHaveBeenCalled();
    await f.session.refresh(); vi.mocked(f.host.read).mockRejectedValueOnce(new Error('broken index')); await f.session.refresh(); expect(f.sent.at(-1)?.message).toBe('broken index');
    await f.session.receive({ command: 'commentsManager.jumpToComment', threadId: 'thread' }); expect(f.host.jump).not.toHaveBeenCalled();
  });
  it('refreshes again when a change arrives during an in-flight read', async () => {
    const f = fixture(), wait = deferred();
    vi.mocked(f.host.read).mockImplementationOnce(async () => { const snapshot = f.records.map(row => ({ ...row })); await wait.promise; return snapshot; });
    const pending = f.session.refresh(); await Promise.resolve(); f.records[0]!.status = 'resolved';
    expect(f.session.refresh()).toBe(pending); wait.resolve(); await pending;
    expect(f.sent.at(-1)?.comments).toEqual([expect.objectContaining({ status: 'resolved' })]); expect(f.host.read).toHaveBeenCalledTimes(2);
  });
  it('rejects duplicate identities and drops late read results after disposal', async () => {
    const f = fixture(); f.records.push(row()); await f.session.refresh(); expect(f.sent.at(-1)?.message).toContain('重复');
    const wait = deferred(); vi.mocked(f.host.read).mockImplementation(async () => { await wait.promise; return [row()]; });
    const pending = f.session.refresh(); await Promise.resolve(); const before = f.sent.length; f.session.dispose(); wait.resolve(); await pending; expect(f.sent).toHaveLength(before);
  });
  it('keeps original model ordering, metadata normalization and orphan UUID fallback', () => {
    const value = flattenCommentThread({ ...row(), anchor: { ranges: [{ start: { line: 7, ch: 0 }, end: { line: 7, ch: 1 } }] }, tags: [' a ', 'a', 4, ''] } as unknown as CommentThreadData, '', '');
    expect(value).toMatchObject({ relativePath: 'doc', line: 7, tags: ['a'] }); expect(collectCommentManagerTags([value, row()])).toEqual(['伏笔', 'a']);
  });
  it('owns the standard panel, serializer, split placement, workspace retirement and partial registration rollback', async () => {
    const f = fixture(), receive = new EventEmitter<unknown>(), closed = new EventEmitter<void>(), changed = new EventEmitter<vscode.WebviewPanelOnDidChangeViewStateEvent>();
    const dispose = vi.fn(() => closed.fire());
    const panel = { viewColumn: 3, visible: true, title: '', webview: { cspSource: 'https://host.invalid', options: {}, html: '', postMessage: f.post, onDidReceiveMessage: receive.event }, reveal: vi.fn(), dispose, onDidDispose: closed.event, onDidChangeViewState: changed.event } as unknown as vscode.WebviewPanel;
    state.panels.push(panel);
    const context = { subscriptions: owned } as unknown as vscode.ExtensionContext;
    registerPortableCommentsManager(context, () => f.host); state.commands.get('AndreaNovelHelper.openCommentsManager')!();
    expect(panel.webview.html).toContain('commentsManager.ready'); receive.fire({ command: 'commentsManager.ready' }); await vi.waitFor(() => expect(f.sent.length).toBeGreaterThan(0));
    state.commands.get('AndreaNovelHelper.openCommentsManager')!(); expect(panel.reveal).toHaveBeenCalledWith(3, false);
    for (const listener of state.folders) listener(); expect(dispose).toHaveBeenCalledOnce();
    const registration = owned.at(-1)!; registration.dispose();
    state.serializers.set('andrea.commentsManager', {} as vscode.WebviewPanelSerializer);
    expect(() => registerPortableCommentsManager(context, () => f.host)).toThrow('collision'); expect(state.commands.size).toBe(0); state.serializers.clear();
    receive.dispose(); closed.dispose(); changed.dispose();
  });
});
