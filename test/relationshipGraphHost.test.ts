import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoleRelationshipGraphData } from '@anh/compat-core';
const state = vi.hoisted(() => ({
  store: { state: { rootEntry: null as unknown, workspaceId: 'first' } },
  load: vi.fn(), resolve: vi.fn(), open: vi.fn(), show: vi.fn(),
}));
vi.mock('../src/stores/workspace', () => ({ useWorkspaceStore: () => state.store }));
vi.mock('../src/services/roleCompatibility', () => ({ loadRoleLibrarySnapshot: state.load }));
vi.mock('../src/services/codeWorkspace', () => ({ resolveCodeEntry: state.resolve }));
vi.mock('../src/services/codeApi', async () => ({
  EventEmitter: (await import('@anh/compat-core')).EventEmitter,
  Uri: { file: (fsPath: string) => ({ fsPath }), joinPath: (_uri: unknown, ...paths: string[]) => ({ fsPath: `/book/${paths.join('/')}` }) },
  workspace: { workspaceFolders: [{ uri: { fsPath: '/book' } }], openTextDocument: state.open },
  window: { showTextDocument: state.show },
}));
import { createAnhRelationshipGraphHost } from '../src/anh/relationshipGraph';
type Message = { command: string; data?: RoleRelationshipGraphData; message?: string };
const library = (name = '安娜') => ({
  roles: [{ name, uuid: 'anna', type: '主角', sourcePath: 'novel-helper/roles.ojson5' },
    { name: '贝拉', uuid: 'bella', type: '配角', sourcePath: 'novel-helper/roles.ojson5' }],
  relationships: [{ sourceRole: name, targetRole: '贝拉', type: '朋友', literalValue: '相识', metadata: { sourceRoleUuid: 'anna', targetRoleUuid: 'bella' } }],
  issues: [], settings: {},
});
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function session(onSourceOpened = vi.fn()) {
  const host = createAnhRelationshipGraphHost(onSourceOpened), messages: Message[] = [];
  const unsubscribe = host.onMessage(value => messages.push(value as Message));
  return { host, messages, unsubscribe, onSourceOpened };
}
beforeEach(() => {
  vi.clearAllMocks();
  state.store.state.rootEntry = { kind: 'directory', path: '/book' };
  state.store.state.workspaceId = 'first';
  state.load.mockResolvedValue(library());
  state.resolve.mockImplementation(() => Promise.resolve({ root: state.store.state.rootEntry }));
  state.open.mockResolvedValue({ fileName: '/book/novel-helper/roles.ojson5' });
  state.show.mockResolvedValue({});
});
describe('Original graph page host lifecycle', () => {
  it('reports a missing workspace without attempting resource reads', async () => {
    state.store.state.rootEntry = null;
    const { host, messages } = session(); host.postMessage({ command: 'roleRelationshipGraph.ready' });
    await vi.waitFor(() => expect(messages[0]?.message).toBe('请先打开工作区'));
    expect(state.load).not.toHaveBeenCalled(); host.dispose();
  });
  it('publishes the original graph and navigates to a loaded source through the actual document host contract', async () => {
    const { host, messages, onSourceOpened } = session();
    host.postMessage({ command: 'roleRelationshipGraph.ready' });
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    expect(messages[0]?.data?.stats).toMatchObject({ roleCount: 2, relationshipEdgeCount: 1 });
    expect(messages[0]?.data?.nodes[0]?.sourcePath).toBe('/book/novel-helper/roles.ojson5');
    host.postMessage({ command: 'roleRelationshipGraph.openSource', sourcePath: '/book/novel-helper/roles.ojson5' });
    await vi.waitFor(() => expect(onSourceOpened).toHaveBeenCalledOnce());
    expect(state.show).toHaveBeenCalledWith({ fileName: '/book/novel-helper/roles.ojson5' }, { preview: false });
    host.dispose();
  });
  it.each(['dispose', 'workspace-id', 'workspace-root'])('discards a delayed snapshot after %s', async reason => {
    const pending = deferred<ReturnType<typeof library>>(); state.load.mockReturnValue(pending.promise);
    const { host, messages } = session();
    host.postMessage({ command: 'roleRelationshipGraph.ready' });
    if (reason === 'dispose') host.dispose();
    else if (reason === 'workspace-id') state.store.state.workspaceId = 'other';
    else state.store.state.rootEntry = { path: '/other' };
    pending.resolve(library());
    await pending.promise; await Promise.resolve();
    expect(messages).toEqual([]); host.dispose();
  });
  it('keeps the newest refresh when older work resolves later', async () => {
    const first = deferred<ReturnType<typeof library>>(), second = deferred<ReturnType<typeof library>>();
    state.load.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { host, messages } = session();
    host.postMessage({ command: 'roleRelationshipGraph.ready' });
    host.postMessage({ command: 'roleRelationshipGraph.refresh' });
    expect(state.load).toHaveBeenCalledOnce();
    first.resolve(library('旧角色')); await vi.waitFor(() => expect(state.load).toHaveBeenCalledTimes(2));
    expect(messages).toEqual([]);
    second.resolve(library('新角色')); await vi.waitFor(() => expect(messages).toHaveLength(1));
    expect(messages).toHaveLength(1);
    expect(messages[0]?.data?.nodes[0]?.name).toBe('新角色'); host.dispose();
  });
  it('rejects unlisted source paths and source opens that cross workspace changes', async () => {
    const { host, messages, onSourceOpened } = session();
    host.postMessage({ command: 'roleRelationshipGraph.ready' });
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    host.postMessage({ command: 'roleRelationshipGraph.openSource', sourcePath: '/private/other.json5' });
    expect(state.resolve).not.toHaveBeenCalled();
    const pending = deferred<{ root: unknown }>(), root = state.store.state.rootEntry;
    state.resolve.mockReturnValue(pending.promise);
    host.postMessage({ command: 'roleRelationshipGraph.openSource', sourcePath: '/book/novel-helper/roles.ojson5' });
    state.store.state.rootEntry = { path: '/new' }; pending.resolve({ root });
    await pending.promise; await Promise.resolve();
    expect(state.open).not.toHaveBeenCalled(); expect(onSourceOpened).not.toHaveBeenCalled(); host.dispose();
  });
  it('releases page subscriptions and refuses all messages after disposal', async () => {
    const { host, messages, unsubscribe } = session(); unsubscribe();
    host.postMessage({ command: 'roleRelationshipGraph.ready' });
    await vi.waitFor(() => expect(state.load).toHaveBeenCalledOnce());
    expect(messages).toEqual([]); host.dispose();
    host.postMessage({ command: 'roleRelationshipGraph.refresh' });
    expect(state.load).toHaveBeenCalledOnce();
  });
  it('preserves valid graph data while reporting malformed resource issues', async () => {
    state.load.mockResolvedValue({ ...library(), issues: [{ path: 'broken.rjson5', message: '无效 JSON5' }] });
    const { host, messages } = session(); host.postMessage({ command: 'roleRelationshipGraph.ready' });
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(messages[0]?.data?.nodes).toHaveLength(2);
    expect(messages[1]?.message).toContain('broken.rjson5'); host.dispose();
  });
});
