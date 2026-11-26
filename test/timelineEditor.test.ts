import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenFile } from '../src/stores/workspace';
import type { TimelineData } from '@anh/compat-core/timeline-document';
const state = vi.hoisted(() => ({
  store: { state: { rootEntry: {} as unknown, workspaceId: 'book', openFiles: [] as OpenFile[] } },
  model: undefined as unknown,
  document: undefined as unknown,
  library: vi.fn(), tracking: vi.fn(), resolve: vi.fn(), open: vi.fn(), show: vi.fn(),
}));
vi.mock('../src/stores/workspace', () => ({ useWorkspaceStore: () => state.store }));
vi.mock('../src/services/monacoDocuments', () => ({ getMonacoDocument: () => state.model }));
vi.mock('../src/services/codeTextDocuments', () => ({ getCodeTextDocument: () => state.document }));
vi.mock('../src/services/roleCompatibility', () => ({ loadRoleLibrarySnapshot: state.library }));
vi.mock('../src/services/trackingDatabase', () => ({ readTrackingDatabase: state.tracking }));
vi.mock('../src/services/codeWorkspace', () => ({ resolveCodeEntry: state.resolve }));
vi.mock('../src/services/codeApi', () => ({
  Uri: { file: (fsPath: string) => ({ fsPath }), joinPath: (_uri: unknown, ...paths: string[]) => ({ fsPath: `/book/${paths.join('/')}` }) },
  workspace: { workspaceFolders: [{ uri: { fsPath: '/book' } }], openTextDocument: state.open },
  window: { showTextDocument: state.show },
}));
import { createAnhTimelineEditor } from '../src/anh/timelineEditor';
const source = '// Code\r\n{future:[NaN,Infinity,-0],events:[{id:"e",title:"构思",date:"2026-11-19",type:"main",group:"主线",description:"",extra:0xFF}],connections:[]}\r\n';
type Message = { type: string; data: TimelineData; revision: number; ok?: boolean; error?: string; roles?: unknown[]; articles?: unknown[] };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function createModel(text = source) {
  const listeners = new Set<() => void>(), undo: string[] = [];
  let value = text;
  const change = (next: string) => { value = next; for (const listener of listeners) listener(); };
  return {
    isDisposed: () => false,
    getValue: () => value,
    getFullModelRange: () => ({}),
    pushStackElement: vi.fn(),
    pushEditOperations: vi.fn((_selections, edits: { text: string }[]) => { undo.push(value); change(edits[0]!.text); }),
    onDidChangeContent(listener: () => void) { listeners.add(listener); return { dispose: () => listeners.delete(listener) }; },
    external: change,
    undo: () => change(undo.pop()!),
    listenerCount: () => listeners.size,
  };
}
function session(text = source) {
  const file = { uid: 17, path: '/book/plot.tjson5', name: 'plot.tjson5', content: text } as OpenFile;
  state.store.state.openFiles = [file];
  const model = createModel(text), save = vi.fn(() => Promise.resolve(true));
  state.model = model;
  state.document = { getText: model.getValue, save };
  const host = createAnhTimelineEditor(file), messages: Message[] = [];
  host.onMessage(value => messages.push(value as Message));
  return { file, host, messages, model, save };
}
beforeEach(() => {
  vi.clearAllMocks();
  state.store.state.rootEntry = { path: '/book' };
  state.store.state.workspaceId = 'book';
  state.library.mockResolvedValue({ roles: [{ uuid: 'anna', name: '安娜', type: '角色', sourcePath: 'novel-helper/cast.ojson5' }], issues: [] });
  state.tracking.mockResolvedValue({ format: 'sqlite', snapshot: {
    files: { chapter: { uuid: 'chapter', filePath: 'C:/old-machine/book/正文.md' }, outline: { uuid: 'outline' }, config: { uuid: 'config' } },
    pathMappings: { '正文.md': 'chapter', '第一章_outline.md': 'outline', 'novel-helper/notes/灵感.md': 'config' },
  } });
  state.resolve.mockImplementation(() => Promise.resolve({ root: state.store.state.rootEntry }));
  state.open.mockImplementation((uri: unknown) => Promise.resolve(uri));
  state.show.mockResolvedValue({});
});
describe('Original Code timelines in ANH Lite documents', () => {
  it('does not edit on open; visual updates share the source model, undo and explicit save', async () => {
    const { host, messages, model, save } = session();
    host.postMessage({ type: 'requestTimelineData' });
    expect(messages[0]?.data.events[0]?.title).toBe('构思');
    expect(model.getValue()).toBe(source); expect(model.pushEditOperations).not.toHaveBeenCalled();
    const data = messages[0]!.data, revision = messages[0]!.revision;
    data.events[0]!.title = '手机灵感';
    host.postMessage({ type: 'dataChanged', data, revision });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(true));
    expect(model.getValue()).toContain('手机灵感');
    expect(model.getValue()).toContain('extra:0xFF');
    expect(save).not.toHaveBeenCalled();
    expect(await host.save()).toBe(true); expect(save).toHaveBeenCalledOnce();
    model.undo();
    expect(model.getValue()).toBe(source);
    expect(messages.at(-1)?.type).toBe('timelineData');
    expect(messages.at(-1)?.data.events[0]?.title).toBe('构思');
    host.dispose(); expect(model.listenerCount()).toBe(0);
  });
  it('edits legal JSON5 literals through the visual host while preserving concrete source and undo', async () => {
    const text = source.replace('title:"构思"', 'ti\\u0074le:\'构"思\'').replace('future:[NaN,Infinity,-0]', 'future:[NaN,Infinity,-0,"\\v"]');
    const { host, model, messages, save } = session(text);
    host.postMessage({ type: 'requestTimelineData' });
    expect(messages[0]!.data.events[0]!.title).toBe('构"思');
    expect(model.getValue()).toBe(text);
    const data = messages[0]!.data; data.events[0]!.title = '手机"时间线灵感';
    host.postMessage({ type: 'dataChanged', revision: messages[0]!.revision, data });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(true));
    expect(model.getValue()).toContain('ti\\u0074le:');
    expect(model.getValue()).toContain('extra:0xFF');
    expect(model.getValue()).toContain('future:[NaN,Infinity,-0,"\\v"]');
    expect(save).not.toHaveBeenCalled();
    expect(await host.save()).toBe(true);
    model.undo(); expect(model.getValue()).toBe(text);
    host.dispose();
  });
  it('two split views of the same document receive source changes and reject a stale visual edit', async () => {
    const first = session();
    const second = createAnhTimelineEditor(first.file), other: Message[] = [];
    second.onMessage(value => other.push(value as Message));
    first.host.postMessage({ type: 'requestTimelineData' }); second.postMessage({ type: 'requestTimelineData' });
    const stale = { ...other[0]!, data: structuredClone(other[0]!.data) };
    const data = first.messages[0]!.data; data.events[0]!.title = '左侧修改';
    first.host.postMessage({ type: 'dataChanged', data, revision: first.messages[0]!.revision });
    await vi.waitFor(() => expect(first.messages.at(-1)?.ok).toBe(true));
    expect(other.at(-1)?.data.events[0]?.title).toBe('左侧修改');
    stale.data.events[0]!.title = '过期右侧';
    second.postMessage({ type: 'dataChanged', data: stale.data, revision: stale.revision });
    await vi.waitFor(() => expect(other.at(-1)?.ok).toBe(false));
    expect(first.model.getValue()).toContain('左侧修改');
    first.host.dispose(); second.dispose();
  });
  it('invalid source remains editable as text and can never be overwritten by an empty graph', async () => {
    const { host, messages, model } = session('{broken');
    host.postMessage({ type: 'requestTimelineData' });
    expect(messages.at(-1)?.type).toBe('timelineError');
    host.postMessage({ type: 'saveTimelineData', data: { events: [], connections: [] } });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(false));
    expect(model.getValue()).toBe('{broken');
    model.external(source); expect(messages.at(-1)?.type).toBe('timelineData');
    host.dispose();
  });
  it.each(['json', 'sqlite'])('uses the original %s UUID mappings and current-device source paths for bindings', async format => {
    state.tracking.mockResolvedValue({ ...(await state.tracking()), format });
    const { host, messages } = session();
    host.postMessage({ type: 'requestRolesAndArticles' });
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe('rolesAndArticlesData'));
    expect(messages.at(-1)?.articles).toEqual([{ uuid: 'chapter', title: '正文.md', path: '正文.md', fullPath: '/book/正文.md' }]);
    expect(messages.at(-1)?.roles).toMatchObject([{ uuid: 'anna', name: '安娜' }]);
    host.postMessage({ type: 'jumpToDefinition', resourceType: 'article', resourceUuid: 'chapter' });
    await vi.waitFor(() => expect(state.show).toHaveBeenCalledWith({ fsPath: '/book/正文.md' }, { preview: false }));
    host.postMessage({ type: 'jumpToRoleDefinition', roleUuid: 'anna' });
    await vi.waitFor(() => expect(state.show).toHaveBeenCalledTimes(2));
    expect(state.open).toHaveBeenLastCalledWith({ fsPath: '/book/novel-helper/cast.ojson5' });
    host.dispose();
  });
  it.each(['root', 'workspace', 'closed', 'disposed'])('discards delayed resources and refuses writes after %s', async reason => {
    const pending = deferred<{ roles: never[]; issues: never[] }>(); state.library.mockReturnValue(pending.promise);
    const { host, messages, model, save } = session();
    host.postMessage({ type: 'requestTimelineData' }); const initial = messages[0]!;
    host.postMessage({ type: 'requestRolesAndArticles' });
    if (reason === 'root') state.store.state.rootEntry = { path: '/new' };
    else if (reason === 'workspace') state.store.state.workspaceId = 'other';
    else if (reason === 'closed') state.store.state.openFiles = [];
    else host.dispose();
    pending.resolve({ roles: [], issues: [] }); await pending.promise; await Promise.resolve();
    host.postMessage({ type: 'dataChanged', data: { events: [], connections: [] }, revision: initial.revision });
    expect(messages).toHaveLength(1); expect(model.getValue()).toBe(source);
    expect(await host.save()).toBe(false); expect(save).not.toHaveBeenCalled(); host.dispose();
  });
  it('keeps valid resources when one database fails and rejects arbitrary UUID navigation', async () => {
    state.tracking.mockRejectedValue(new Error('数据库损坏'));
    const { host, messages } = session(); host.postMessage({ type: 'requestRolesAndArticles' });
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(messages[0]?.roles).toHaveLength(1); expect(messages[0]?.articles).toEqual([]);
    expect(messages[1]?.error).toContain('数据库损坏');
    host.postMessage({ type: 'jumpToDefinition', resourceType: 'article', resourceUuid: '/private/file' });
    await vi.waitFor(() => expect(messages).toHaveLength(3)); expect(state.resolve).not.toHaveBeenCalled();
    host.dispose();
  });
  it('does not navigate across a workspace change during source resolution', async () => {
    const { host, messages } = session(); host.postMessage({ type: 'requestRolesAndArticles' });
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    const root = state.store.state.rootEntry, pending = deferred<{ root: unknown }>();
    state.resolve.mockReturnValue(pending.promise);
    host.postMessage({ type: 'jumpToDefinition', resourceType: 'article', resourceUuid: 'chapter' });
    state.store.state.workspaceId = 'new'; pending.resolve({ root });
    await pending.promise; await Promise.resolve();
    expect(state.open).not.toHaveBeenCalled(); host.dispose();
  });
});
