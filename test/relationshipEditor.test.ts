import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenFile } from '../src/stores/workspace';
import type { RelationshipCanvas } from '@anh/compat-core/relationship-document';
const state = vi.hoisted(() => ({
  store: { state: { rootEntry: {} as unknown, workspaceId: 'book', openFiles: [] as OpenFile[] } },
  model: undefined as unknown,
  document: undefined as unknown,
  library: vi.fn(), tracking: vi.fn(), resolve: vi.fn(), open: vi.fn(), show: vi.fn(), saveFile: vi.fn(),
}));
vi.mock('../src/stores/workspace', () => ({ useWorkspaceStore: () => state.store }));
vi.mock('../src/services/monacoDocuments', () => ({ getMonacoDocument: () => state.model }));
vi.mock('../src/services/codeTextDocuments', () => ({ getCodeTextDocument: () => state.document }));
vi.mock('../src/services/roleCompatibility', () => ({ loadRoleLibrarySnapshot: state.library }));
vi.mock('../src/services/codeWorkspace', () => ({ resolveCodeEntry: state.resolve, resolveCodeWorkspacePath: () => ({ root: state.store.state.rootEntry }) }));
vi.mock('@anh/compat-core', async importOriginal => ({ ...await importOriginal<object>(), saveWorkspaceFile: state.saveFile }));
vi.mock('../src/services/codeApi', () => ({
  Uri: { file: (fsPath: string) => ({ fsPath }), joinPath: (_uri: unknown, ...paths: string[]) => ({ fsPath: `/book/${paths.join('/')}` }) },
  workspace: { workspaceFolders: [{ uri: { fsPath: '/book' } }], openTextDocument: state.open },
  window: { showTextDocument: state.show },
  WorkspaceEdit: class {}, Range: class {}, Position: class {},
}));
import { createAnhRelationshipEditor } from '../src/anh/relationshipEditor';
const source = '// Code\r\n{future:[NaN,Infinity,-0],nodes:[{id:"a",text:"构思",data:{roleUuid:"anna",future:null},extra:0xFF},{id:"b",text:"贝拉"}],lines:[{from:"a",to:"b",text:"友人",future:NaN}]}\r\n';
type Message = { type: string; data: RelationshipCanvas; revision: number; ok?: boolean; error?: string; roles?: unknown[]; articles?: unknown[] };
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
  const file = { uid: 17, path: '/book/cast.rjson5', name: 'cast.rjson5', content: text } as OpenFile;
  state.store.state.openFiles = [file];
  const model = createModel(text), save = vi.fn(() => Promise.resolve(true));
  state.model = model;
  state.document = { getText: model.getValue, save };
  const host = createAnhRelationshipEditor(file), messages: Message[] = [];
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
  state.saveFile.mockResolvedValue(undefined);
});
describe('Original Code relationship editor document host', () => {
  it('routes associated-file saves through the shared Code workflow and reports actual failures', async () => {
    const { host, messages } = session();
    host.postMessage({ type: 'saveFileContent', filePath: '/book/anna.ojson5', content: '' });
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe('fileSaveSuccess'));
    expect(state.saveFile).toHaveBeenCalledOnce(); expect(state.saveFile.mock.calls[0]?.[2]).toBe('');
    state.saveFile.mockRejectedValueOnce(new Error('disk full'));
    host.postMessage({ type: 'saveFileContent', filePath: '/book/anna.ojson5', content: 'new' });
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe('fileSaveError')); expect(messages.at(-1)?.error).toContain('disk full');
    host.dispose();
  });
  it('opens without writing, shares changes and undo with the source, and saves explicitly', async () => {
    const { host, model, messages, save } = session();
    host.postMessage({ type: 'requestRelationshipData' });
    expect(model.pushEditOperations).not.toHaveBeenCalled();
    const data = messages[0]!.data; data.nodes[0]!.text = '手机关系灵感';
    host.postMessage({ type: 'dataChanged', revision: messages[0]!.revision, data });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(true));
    expect(model.getValue()).toContain('手机关系灵感'); expect(save).not.toHaveBeenCalled();
    expect(model.getValue()).toContain('future:[NaN,Infinity,-0]');
    expect(await host.save()).toBe(true);
    model.undo(); expect(model.getValue()).toBe(source);
    expect(messages.at(-1)?.type).toBe('relationshipData');
    host.dispose(); expect(model.listenerCount()).toBe(0);
  });
  it('edits legal JSON5 literals through the visual host while preserving concrete source and undo', async () => {
    const text = source.replace('text:"构思"', 'te\\u0078t:\'构"思\'').replace('future:[NaN,Infinity,-0]', 'future:[NaN,Infinity,-0,"\\v"]');
    const { host, model, messages, save } = session(text);
    host.postMessage({ type: 'requestRelationshipData' });
    expect(messages[0]!.data.nodes[0]!.text).toBe('构"思');
    expect(model.getValue()).toBe(text);
    const data = messages[0]!.data; data.nodes[0]!.text = '手机"关系灵感';
    host.postMessage({ type: 'dataChanged', revision: messages[0]!.revision, data });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(true));
    expect(model.getValue()).toContain('te\\u0078t:');
    expect(model.getValue()).toContain('extra:0xFF');
    expect(model.getValue()).toContain('future:[NaN,Infinity,-0,"\\v"]');
    expect(save).not.toHaveBeenCalled();
    expect(await host.save()).toBe(true);
    model.undo(); expect(model.getValue()).toBe(text);
    host.dispose();
  });
  it('keeps split views independent and rejects the previous revision after a source edit', async () => {
    const first = session(), second = createAnhRelationshipEditor(first.file), messages: Message[] = [];
    second.onMessage(value => messages.push(value as Message));
    second.postMessage({ type: 'requestRelationshipData' });
    const stale = structuredClone(messages[0]!);
    first.model.external(source.replace('构思', '源文件修改'));
    second.postMessage({ type: 'dataChanged', data: stale.data, revision: stale.revision });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(false));
    expect(first.model.getValue()).toContain('源文件修改');
    first.host.dispose(); second.dispose();
  });
  it.each(['{broken', '{relationships:[]}'])('refuses invalid or list source %s without converting it to an empty canvas', async text => {
    const { host, messages, model } = session(text);
    host.postMessage({ type: 'requestRelationshipData' });
    expect(messages[0]?.type).toBe('relationshipError');
    host.postMessage({ type: 'saveRelationshipData', data: { nodes: [], lines: [] } });
    await vi.waitFor(() => expect(messages.at(-1)?.ok).toBe(false));
    expect(model.getValue()).toBe(text); host.dispose();
  });
  it('groups original role UUIDs and opens only a currently loaded source', async () => {
    state.library.mockResolvedValue({ roles: [
      { uuid: 'anna', name: '安娜', type: '角色', packagePath: '角色包', sourcePath: 'novel-helper/cast.ojson5', customFields: { future: false } },
      { uuid: 'sensitive', name: '词', type: '敏感词', sourcePath: 'novel-helper/words.ojson5' },
    ], issues: [] });
    const { host, messages } = session();
    host.postMessage({ type: 'requestRoleList' });
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe('roleList'));
    expect(messages.at(-1)?.data).toEqual([{ packagePath: '角色包', roles: [expect.objectContaining({ uuid: 'anna', customFields: { future: false } })] }]);
    host.postMessage({ type: 'getRoleFilePath', roleUuid: 'anna' });
    await vi.waitFor(() => expect(state.show).toHaveBeenCalledOnce());
    expect(state.open.mock.calls[0]?.[0].fsPath.replace(/\\/g, '/')).toBe('/book/novel-helper/cast.ojson5');
    host.postMessage({ type: 'jumpToRoleDefinition', roleUuid: 'foreign' });
    await vi.waitFor(() => expect(messages.at(-1)?.type).toBe('relationshipResourceError'));
    expect(state.show).toHaveBeenCalledOnce(); host.dispose();
  });
  it('drops delayed resources and source opens across a workspace switch', async () => {
    const pending = deferred<{ roles: unknown[]; issues: unknown[] }>();
    state.library.mockReturnValue(pending.promise);
    const { host, messages } = session(); host.postMessage({ type: 'requestRoleList' });
    state.store.state.workspaceId = 'other'; pending.resolve({ roles: [], issues: [] });
    await Promise.resolve(); await Promise.resolve();
    expect(messages).toEqual([]); expect(await host.save()).toBe(false); host.dispose();
  });
  it('refuses writes, saves and late resources after disposal', async () => {
    const { host, model, messages, save } = session();
    host.postMessage({ type: 'requestRelationshipData' }); host.dispose();
    host.postMessage({ type: 'dataChanged', data: messages[0]?.data });
    expect(await host.save()).toBe(false); expect(save).not.toHaveBeenCalled();
    expect(model.pushEditOperations).not.toHaveBeenCalled(); expect(messages).toHaveLength(1);
  });
});
