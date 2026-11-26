import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FsEntry } from '../src/services/filesystem';
const mock = vi.hoisted(() => ({ load: vi.fn(), configuration: () => {} }));
vi.mock('../src/services/roleCompatibility', () => ({ loadRoleLibrarySnapshot: mock.load }));
vi.mock('../src/services/codeConfiguration', () => ({
  codeConfiguration: {
    onDidChangeConfiguration: (listener: () => void) => {
      mock.configuration = listener;
      return { dispose() {} };
    },
  },
}));
import {
  setAnhRoleLibraryRoot,
  readAnhRoleLibrary,
  reloadAnhRoleLibrary,
  refreshAnhRoleLibraryAfterFileGesture,
  invalidateAnhRoleLibrary,
  onDidChangeAnhRoleLibrary,
} from '../src/anh/roleLibrary';
const root: FsEntry = { kind: 'directory', name: 'book', path: '/book' };
const library = (name: string) => ({
  roles: [{ name, type: '角色' }],
  relationships: [],
  issues: [],
  settings: {},
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  mock.load.mockReset();
  setAnhRoleLibraryRoot(root);
});
afterEach(() => {
  setAnhRoleLibraryRoot(null);
  vi.unstubAllGlobals();
});
it('coalesces concurrent consumers and serves the same warm snapshot', async () => {
  const pending = deferred<ReturnType<typeof library>>();
  mock.load.mockReturnValueOnce(pending.promise);
  const first = readAnhRoleLibrary(root),
    second = readAnhRoleLibrary(root);
  pending.resolve(library('同一角色'));
  const result = await first;
  expect(await second).toBe(result);
  expect(await readAnhRoleLibrary(root)).toBe(result);
  expect(mock.load).toHaveBeenCalledTimes(1);
});
it('forces one fresh load shared by consumers awakened by the rescan event', async () => {
  mock.load.mockResolvedValueOnce(library('旧角色')).mockResolvedValueOnce(library('新角色'));
  await readAnhRoleLibrary(root);
  let awakened: Promise<unknown> | undefined;
  const subscription = onDidChangeAnhRoleLibrary(() => {
    awakened = readAnhRoleLibrary(root);
  });
  try {
    const result = await reloadAnhRoleLibrary(root, () => {});
    expect(await awakened).toBe(result);
    expect(result.roles[0]?.name).toBe('新角色');
    expect(mock.load).toHaveBeenCalledTimes(2);
  } finally {
    subscription.dispose();
  }
});
it('never lets an older generation overwrite the current cache', async () => {
  const stale = deferred<ReturnType<typeof library>>();
  mock.load.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(library('新角色'));
  const first = readAnhRoleLibrary(root);
  invalidateAnhRoleLibrary();
  const fresh = await readAnhRoleLibrary(root);
  stale.resolve(library('旧角色'));
  await first;
  expect(await readAnhRoleLibrary(root)).toBe(fresh);
});
it('invalidates on workspace file and configuration changes', async () => {
  mock.load.mockImplementation(() => Promise.resolve(library('角色')));
  const first = await readAnhRoleLibrary(root);
  window.dispatchEvent(new Event('workspace-files-changed'));
  const second = await readAnhRoleLibrary(root);
  expect(second).not.toBe(first);
  mock.configuration();
  expect(await readAnhRoleLibrary(root)).not.toBe(second);
  window.dispatchEvent(new Event('role-highlights-changed'));
  expect(await readAnhRoleLibrary(root)).not.toBe(second);
  expect(mock.load).toHaveBeenCalledTimes(4);
});
it('rejects a rescan invalidated during loading and cannot publish after session retirement', async () => {
  const pending = deferred<ReturnType<typeof library>>();
  mock.load.mockReturnValueOnce(pending.promise);
  let current = true;
  const result = reloadAnhRoleLibrary(root, () => {
    if (!current) throw new Error('retired');
  });
  current = false;
  setAnhRoleLibraryRoot(null);
  pending.resolve(library('旧工作区'));
  await expect(result).rejects.toThrow('retired');
  mock.load.mockResolvedValueOnce(library('新工作区'));
  expect((await readAnhRoleLibrary(root)).roles[0]?.name).toBe('新工作区');
});
it('does not turn load errors into an empty successful reload', async () => {
  mock.load.mockRejectedValueOnce(new Error('read denied'));
  await expect(reloadAnhRoleLibrary(root, () => {})).rejects.toThrow('read denied');
  mock.load.mockResolvedValueOnce(library('恢复'));
  expect((await readAnhRoleLibrary(root)).roles[0]?.name).toBe('恢复');
});
it('refreshes the latest generation when a committed gesture receives a delayed file notification', async () => {
  const stale = deferred<ReturnType<typeof library>>(); mock.load.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(library('最新文件'));
  const refreshed = refreshAnhRoleLibraryAfterFileGesture(root, () => {});
  window.dispatchEvent(new Event('workspace-files-changed')); stale.resolve(library('过期文件'));
  const result = await refreshed; expect(result.roles[0]?.name).toBe('最新文件'); expect(await readAnhRoleLibrary(root)).toBe(result); expect(mock.load).toHaveBeenCalledTimes(2);
});
it('bounds post-gesture refresh attempts when files keep changing', async () => {
  mock.load.mockImplementation(() => { invalidateAnhRoleLibrary(); return Promise.resolve(library('持续变化')); });
  await expect(refreshAnhRoleLibraryAfterFileGesture(root, () => {})).rejects.toThrow('持续改变'); expect(mock.load).toHaveBeenCalledTimes(3);
});
it('does not retry post-gesture refresh after workspace retirement or a load error', async () => {
  const pending = deferred<ReturnType<typeof library>>(); mock.load.mockReturnValueOnce(pending.promise);
  let current = true; const result = refreshAnhRoleLibraryAfterFileGesture(root, () => { if (!current) throw new Error('retired'); });
  current = false; invalidateAnhRoleLibrary(); pending.resolve(library('旧工程')); await expect(result).rejects.toThrow('retired'); expect(mock.load).toHaveBeenCalledTimes(1);
  mock.load.mockRejectedValueOnce(new Error('read denied')); await expect(refreshAnhRoleLibraryAfterFileGesture(root, () => {})).rejects.toThrow('read denied'); expect(mock.load).toHaveBeenCalledTimes(2);
});
