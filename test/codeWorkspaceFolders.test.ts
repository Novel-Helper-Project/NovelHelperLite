import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FsEntry } from '../src/services/filesystem';
import type * as WorkspaceFolders from '../src/services/codeWorkspaceFolders';
const control = vi.hoisted(() => ({
  state: { rootEntry: null as FsEntry | null, workspaceId: 'initial', openFiles: [] as { uid: number; content: string; savedContent: string; webviewId?: string }[] },
  saved: new Map<string, unknown>(), pick: vi.fn(), warning: vi.fn(), quick: vi.fn(),
}));
vi.mock('monaco-editor', async () => ({ Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI }));
vi.mock('src/stores/workspace', () => ({ useWorkspaceStore: () => ({ state: control.state }) }));
vi.mock('src/services/filesystem', () => ({ default: { getPlatform: () => 'web', pickDirectory: control.pick } }));
vi.mock('src/services/storage', () => ({ storage: {
  get: (key: string) => Promise.resolve(control.saved.get(key)),
  set: (key: string, value: unknown) => { control.saved.set(key, value); return Promise.resolve(); },
} }));
vi.mock('src/services/codeWindowUi', () => ({ showCodeMessage: control.warning }));
vi.mock('src/services/codeQuickInput', () => ({ showCodeQuickPick: control.quick }));
let api: typeof WorkspaceFolders;
function folder() {
  const handle = { kind: 'directory', name: '同名小说',
    isSameEntry: (other: unknown) => Promise.resolve(other === handle),
    queryPermission: vi.fn().mockResolvedValue('granted'), requestPermission: vi.fn().mockResolvedValue('granted') };
  const entry: FsEntry = { kind: 'directory', name: handle.name, path: handle.name, webHandle: handle as unknown as FileSystemDirectoryHandle };
  return { entry, handle };
}
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks(); control.saved.clear();
  control.state.rootEntry = null; control.state.workspaceId = 'initial'; control.state.openFiles = [];
  api = await import('../src/services/codeWorkspaceFolders');
});
describe('standard directory dialog and workspace commands', () => {
  it('keeps same-named browser directories distinct and preserves their real capabilities', async () => {
    const a = folder(), b = folder();
    control.pick.mockResolvedValueOnce(a.entry).mockResolvedValueOnce(b.entry);
    const first = (await api.showCodeOpenDialog({ canSelectFolders: true, canSelectFiles: false }))![0]!;
    const second = (await api.showCodeOpenDialog({ canSelectFolders: true, canSelectFiles: false }))![0]!;
    expect(first.toString()).not.toBe(second.toString());
    expect((await api.resolveCodeWorkspaceLocation(first)).webHandle).toBe(a.handle);
    expect((await api.resolveCodeWorkspaceLocation(second)).webHandle).toBe(b.handle);
    expect((await api.registerCodeWorkspaceLocation(a.entry)).toString()).toBe(first.toString());
  });
  it('returns cancellation without opening a directory or inventing an unsupported picker result', async () => {
    control.pick.mockRejectedValueOnce(new DOMException('cancel', 'AbortError'));
    expect(await api.showCodeOpenDialog({ canSelectFolders: true })).toBeUndefined();
    await expect(api.showCodeOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: true })).rejects.toThrow('单个');
  });
  it('requests revoked permission on a user action and opens the original handle through the registered host', async () => {
    const value = folder(); value.handle.queryPermission.mockResolvedValue('prompt');
    const uri = await api.registerCodeWorkspaceLocation(value.entry);
    const open = vi.fn((entry: FsEntry, assert: () => void) => { assert(); control.state.rootEntry = entry; return Promise.resolve(); });
    const registration = api.registerCodeWorkspaceOpener(open);
    try {
      expect(await api.openCodeWorkspace(uri)).toBe(true);
      expect(value.handle.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
      expect(control.state.rootEntry?.webHandle).toBe(value.handle);
      control.quick.mockResolvedValue(undefined); await api.showCodeRecentWorkspaces();
      expect(control.quick).toHaveBeenCalledWith([expect.objectContaining({ label: value.entry.name })], expect.anything());
    } finally { registration.dispose(); }
    await expect(api.openCodeWorkspace(uri)).rejects.toThrow('尚未就绪');
  });
  it('preserves dirty buffers when switching is cancelled or permission is denied', async () => {
    const value = folder(), uri = await api.registerCodeWorkspaceLocation(value.entry), open = vi.fn();
    const registration = api.registerCodeWorkspaceOpener(open);
    try {
      control.state.openFiles = [{ uid: 1, content: '未保存灵感', savedContent: '原文' }];
      control.warning.mockResolvedValue(undefined);
      expect(await api.openCodeWorkspace(uri)).toBe(false); expect(open).not.toHaveBeenCalled();
      expect(control.state.openFiles[0]?.content).toBe('未保存灵感');
      control.state.openFiles = []; value.handle.queryPermission.mockResolvedValue('prompt'); value.handle.requestPermission.mockResolvedValue('denied');
      await expect(api.openCodeWorkspace(uri)).rejects.toThrow('授权'); expect(open).not.toHaveBeenCalled();
    } finally { registration.dispose(); }
  });
  it('retires an older prepared open and rejects new edits made while permission is pending', async () => {
    const a = folder(), b = folder(), first = await api.registerCodeWorkspaceLocation(a.entry), second = await api.registerCodeWorkspaceLocation(b.entry);
    let release!: () => void;
    const registration = api.registerCodeWorkspaceOpener(async (entry, assert) => {
      if (entry === a.entry) await new Promise<void>(resolve => { release = resolve; });
      assert(); control.state.rootEntry = entry;
    });
    try {
      const old = api.openCodeWorkspace(first), rejected = expect(old).rejects.toThrow('失效');
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      await api.openCodeWorkspace(second); release(); await rejected;
      expect(control.state.rootEntry).toBe(b.entry);
      control.state.rootEntry = null;
      a.handle.queryPermission.mockImplementation(() => new Promise(resolve => { release = () => resolve('granted'); }));
      const edit = api.openCodeWorkspace(first), editRejected = expect(edit).rejects.toThrow('编辑内容已变化');
      await vi.waitFor(() => expect(a.handle.queryPermission).toHaveBeenCalledTimes(2));
      control.state.openFiles.push({ uid: 2, content: '新灵感', savedContent: '' }); release(); await editRejected;
      expect(control.state.rootEntry).toBeNull();
    } finally { registration.dispose(); }
  });
});
