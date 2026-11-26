/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Async host fixtures and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { EventEmitter, type FlatCommentThread } from '@anh/compat-core';
import { CommentTreeItem, PortableCommentsTreeDataProvider, registerPortableCommentsTree, type CommentsTreeHost } from '@anh/compat-core/comments-tree';
import { prepareCommentTransfer } from '@anh/compat-core/comments-transfer';

const control = vi.hoisted(() => ({ commands: new Map<string, (item?: unknown) => Promise<unknown>>(), folders: new Set<() => void>(), input: vi.fn(), pick: vi.fn(), open: vi.fn(), info: vi.fn(), error: vi.fn(), view: vi.fn() }));
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable } = await import('@anh/compat-core');
  return { EventEmitter, Disposable,
    TreeItem: class { constructor(public label: string, public collapsibleState: number) {} }, TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
    ThemeIcon: class { constructor(public id: string, public color?: unknown) {} }, ThemeColor: class { constructor(public id: string) {} },
    commands: { registerCommand(id: string, action: (item?: unknown) => Promise<unknown>) { if (control.commands.has(id)) throw new Error('collision'); control.commands.set(id, action); return new Disposable(() => control.commands.delete(id)); } },
    workspace: { onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); } },
    window: { createTreeView: control.view, showInputBox: control.input, showQuickPick: control.pick, showOpenDialog: control.open, showInformationMessage: control.info, showErrorMessage: control.error },
  };
});
const owned: { dispose(): void }[] = [];
function row(id = 'thread', uuid = 'doc', status: 'open' | 'resolved' = 'open'): FlatCommentThread {
  return { id, docUuid: uuid, filePath: '正文.md', relativePath: '正文.md', line: 4, status, createdAt: 1000, updatedAt: 2000, tags: ['伏笔'], messages: [{ id: 'message', author: '安娜', body: '手机记录的灵感', createdAt: 1000 }] };
}
function fixture(register = true) {
  const rows = [row(), { ...row('second', 'doc', 'resolved'), line: 0, messages: [{ id: 'reply', author: '贝拉', body: '另一个想法', createdAt: 2000 }] }];
  const changed = new EventEmitter<void>(); owned.push(changed);
  const host: CommentsTreeHost = { assertCurrent() {}, read: vi.fn(async check => { check(); return rows; }),
    change: vi.fn(async (row, change, check) => { check(); Object.assign(rows.find(value => value.id === row.id)!, change, { updatedAt: row.updatedAt + 1 }); changed.fire(); }),
    jump: vi.fn(async () => {}), open: vi.fn(async () => {}), rebind: vi.fn(async () => ({ moved: 2 })), uri: value => URI.file('/book/' + value.filePath), onDidChange: changed.event,
  };
  const create = vi.fn(() => host);
  const tree = register ? registerPortableCommentsTree({ subscriptions: owned } as unknown as vscode.ExtensionContext, create) : undefined;
  const provider = tree?.provider ?? new PortableCommentsTreeDataProvider(create); if (!tree) owned.push(provider);
  return { host, create, rows, changed, tree, provider, run: (id: string, item?: unknown) => control.commands.get('andrea.commentsExplorer.' + id)!(item) };
}
beforeEach(() => { vi.clearAllMocks(); control.view.mockReturnValue({ dispose: vi.fn() }); control.input.mockResolvedValue(undefined); control.pick.mockResolvedValue(undefined); control.open.mockResolvedValue(undefined); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); control.commands.clear(); expect(control.folders.size).toBe(0); });

describe('shared original comments tree', () => {
  it('renders original statistics, file progress, sorted threads, messages and stable parents with one source read', async () => {
    const f = fixture(), roots = await f.provider.getChildren(), file = roots.find(item => item.kind === 'commentFile')!;
    expect(roots.map(item => item.kind)).toEqual(['statistics', 'separator', 'commentFile']); expect(file.label).toContain('50%');
    expect((await f.provider.getChildren(roots[0])).map(item => item.label)).toContain('✅ 已解决: 1 条');
    const threads = await f.provider.getChildren(file); expect(threads.map(item => item.commentId)).toEqual(['second', 'thread']);
    const messages = await f.provider.getChildren(threads[1]); expect(messages[0]!.label).toContain('手机记录的灵感'); expect(messages[0]!.tooltip).toContain('安娜');
    expect(f.provider.getParent(messages[0]!)).toBe(threads[1]); expect(f.provider.getParent(threads[1]!)).toBe(file); expect(f.host.read).toHaveBeenCalledOnce();
    expect(control.view).toHaveBeenCalledWith('andrea.commentsExplorer', { treeDataProvider: f.provider, showCollapseAll: true });
  });
  it('searches body/author/filename through the file level and filters individual resolved threads in mixed files', async () => {
    const f = fixture(); f.provider.setSearchQuery('灵感');
    let file = (await f.provider.getChildren()).find(item => item.kind === 'commentFile')!;
    expect((await f.provider.getChildren(file)).map(item => item.commentId)).toEqual(['thread']);
    f.provider.setSearchQuery('贝拉'); f.provider.setStatusFilter('resolved');
    file = (await f.provider.getChildren()).find(item => item.kind === 'commentFile')!;
    expect((await f.provider.getChildren(file)).map(item => item.commentId)).toEqual(['second']);
    f.provider.setSearchQuery('missing'); expect((await f.provider.getChildren()).at(-1)!.label).toBe('未找到匹配的批注');
    f.provider.clearFilters(); expect(f.provider.getFilterStatus()).toEqual({ searchQuery: '', statusFilter: 'all', isFiltered: false });
  });
  it('uses canonical server rows for message navigation, rejects forged/stale nodes and updates current metadata', async () => {
    const f = fixture(), file = (await f.provider.getChildren()).find(item => item.kind === 'commentFile')!;
    const thread = (await f.provider.getChildren(file))[1]!, message = (await f.provider.getChildren(thread))[0]!;
    message.docUuid = 'forged'; message.lineNumber = 999; await f.run('openComment', message);
    expect(f.host.jump).toHaveBeenCalledWith(expect.objectContaining({ docUuid: 'doc', line: 4, id: 'thread' }), expect.any(Function));
    Object.assign(message, { kind: 'commentThread' }); await f.run('toggleStatus', message); expect(f.host.change).not.toHaveBeenCalled();
    await f.run('toggleStatus', new CommentTreeItem('forged', 0, 'commentThread')); expect(f.host.change).not.toHaveBeenCalled();
    await f.run('toggleStatus', thread); expect(f.rows[0]!.status).toBe('resolved');
    await f.run('toggleStatus', thread); expect(f.host.change).toHaveBeenCalledOnce(); expect(control.error).toHaveBeenCalled();
  });
  it('migrates every document thread despite active filters and cancels a target picker after a workspace roundtrip', async () => {
    const f = fixture(); f.provider.setStatusFilter('active');
    const file = (await f.provider.getChildren()).find(item => item.kind === 'commentFile')!;
    control.open.mockResolvedValueOnce([URI.file('/book/target.md')]); await f.run('rebindFileToDocument', file);
    expect(f.host.rebind).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'thread' }), expect.objectContaining({ id: 'second' })]), expect.anything(), expect.any(Function));
    const next = (await f.provider.getChildren()).find(item => item.kind === 'commentFile')!; let release!: (value: vscode.Uri[]) => void;
    control.open.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); const pending = f.run('rebindFileToDocument', next);
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); control.folders.forEach(listener => { listener(); listener(); }); release([URI.file('/book/late.md')]); await pending;
    expect(f.host.rebind).toHaveBeenCalledOnce();
  });
  it('merges concurrent reads and rereads once after a source event during a pending snapshot', async () => {
    const f = fixture(false); let release!: () => void;
    vi.mocked(f.host.read).mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); return [row('old')]; });
    const first = f.provider.getChildren(), second = f.provider.getChildren(); f.changed.fire(); release();
    const [a, b] = await Promise.all([first, second]); expect(a.some(item => item.kind === 'commentFile')).toBe(true); expect(b.some(item => item.kind === 'commentFile')).toBe(true); expect(f.host.read).toHaveBeenCalledTimes(2);
    const file = b.find(item => item.kind === 'commentFile')!; expect((await f.provider.getChildren(file)).map(item => item.commentId)).toEqual(['second', 'thread']);
  });
  it('releases views/listeners and newly registered commands on a conflict', () => {
    control.commands.set('andrea.commentsExplorer.search', async () => {});
    expect(fixture).toThrow('collision'); expect([...control.commands.keys()]).toEqual(['andrea.commentsExplorer.search']); expect(control.view.mock.results[0]!.value.dispose).toHaveBeenCalled(); expect(control.folders.size).toBe(0);
  });
});

describe('same Code whole-document migration plan', () => {
  function data() {
    const base = 'novel-helper/comments', files = new Map<string, string>();
    files.set(`${base}/old.json`, JSON.stringify({ version: '2.0', docUuid: 'old', threadIds: ['thread'], futureIndex: 7 }));
    files.set(`${base}/new.json`, JSON.stringify({ version: '2.0', docUuid: 'new', threadIds: ['existing'], target: true }));
    files.set(`${base}/data/thread.json`, JSON.stringify({ id: 'thread', docUuid: 'old', status: 'open', updatedAt: 2, anchor: { future: true }, messages: [{ id: 'm', body: '旧快照' }], future: [1, 2] }));
    const raw = '## 注解线程 thread\r\n\r\n### 消息 m - 作者 (1)\r\n\r\n手机 **灵感**\r\n\r\n';
    files.set(`${base}/content/old.md`, '# 源前言\r\n' + raw + '## 自定义说明\r\n\r\n原始排版\r\n');
    files.set(`${base}/content/new.md`, '# 目标前言\n\n## 注解线程 existing\n\n既有内容\n');
    return { base, files, raw, read: async (path: string) => files.get(path) ?? null };
  }
  it('preserves raw source/target Markdown, unknown fields, metadata snapshots and original index order', async () => {
    const f = data(), original = new Map(f.files), plan = await prepareCommentTransfer('old', 'new', f.read, () => {}, [{ id: 'thread', updatedAt: 2 }], 100);
    expect(plan.moved).toBe(1); expect(f.files).toEqual(original);
    expect(JSON.parse(plan.changes.get(`${f.base}/old.json`)!)).toMatchObject({ futureIndex: 7, threadIds: [] });
    expect(JSON.parse(plan.changes.get(`${f.base}/new.json`)!)).toMatchObject({ target: true, threadIds: ['existing', 'thread'] });
    expect(JSON.parse(plan.changes.get(`${f.base}/data/thread.json`)!)).toMatchObject({ docUuid: 'new', updatedAt: 100, anchor: { future: true }, future: [1, 2], messages: [{ body: '旧快照' }] });
    expect(plan.changes.get(`${f.base}/content/new.md`)).toBe(original.get(`${f.base}/content/new.md`)! + f.raw);
    expect(plan.changes.get(`${f.base}/content/old.md`)).toBe('# 源前言\r\n## 自定义说明\r\n\r\n原始排版\r\n');
  });
  it('keeps reserved-looking custom headings without treating them as filesystem identities', async () => {
    const f = data(), path = `${f.base}/content/old.md`;
    f.files.set(path, f.files.get(path)! + '\n## constructor\n自定义内容\n## __proto__\n说明\n');
    const plan = await prepareCommentTransfer('old', 'new', f.read, () => {});
    expect(plan.changes.get(path)).toContain('## constructor\n自定义内容\n## __proto__\n说明\n');
    expect(plan.expected.has(`${f.base}/data/constructor.json`)).toBe(false);
  });
  it('rejects stale source versions, identity collisions, missing metadata and duplicate Markdown before writing', async () => {
    const f = data(); await expect(prepareCommentTransfer('old', 'new', f.read, () => {}, [{ id: 'thread', updatedAt: 1 }])).rejects.toThrow('已变化');
    f.files.set(`${f.base}/new.json`, JSON.stringify({ docUuid: 'new', threadIds: ['thread'] })); await expect(prepareCommentTransfer('old', 'new', f.read, () => {})).rejects.toThrow('冲突');
    f.files.delete(`${f.base}/new.json`); f.files.set(`${f.base}/content/old.md`, f.raw + f.raw); await expect(prepareCommentTransfer('old', 'new', f.read, () => {})).rejects.toThrow('重复线程');
    f.files.delete(`${f.base}/data/thread.json`); await expect(prepareCommentTransfer('old', 'new', f.read, () => {})).rejects.toThrow('缺失');
  });
});
