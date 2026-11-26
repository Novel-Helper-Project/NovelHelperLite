import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Directory } from '@capacitor/filesystem';
import { readWritingGitGuard } from '../src/anh/writingGitGuard';
const native = vi.hoisted(() => ({ getUri: vi.fn(), status: vi.fn(), hasGit: true }));
vi.mock('@capacitor/filesystem', async original => ({
  ...(await original<object>()), Filesystem: { getUri: native.getUri },
}));
vi.mock('@capacitor/core', async original => ({
  ...(await original<object>()), registerPlugin: () => ({ status: native.status }),
}));
vi.mock('src/services/filesystem', () => ({ default: {
  getPlatform: () => 'capacitor',
  list: () => Promise.resolve(native.hasGit ? [{ kind: 'directory', name: '.git' }] : []),
} }));
const root = { kind: 'directory' as const, name: '小说', path: '小说', capDirectory: Directory.Documents };
beforeEach(() => {
  native.hasGit = true;
  native.getUri.mockReset().mockResolvedValue({ uri: 'file:///storage/emulated/0/Documents/%E5%B0%8F%E8%AF%B4' });
  native.status.mockReset().mockResolvedValue({ clean: false, files: ['手机 灵感.md'], conflicts: ['冲突.md'] });
});
describe('Android native JGit writing guard', () => {
  it('uses the resolved native workspace and actual per-file JGit paths', async () => {
    const guard = (await readWritingGitGuard(root, () => {}))!;
    expect(native.status).toHaveBeenCalledWith({ path: '/storage/emulated/0/Documents/小说' });
    expect(await guard.shouldCount('手机 灵感.md')).toBe(true);
    expect(await guard.shouldCount('冲突.md')).toBe(true);
    expect(await guard.shouldCount('unchanged.md')).toBe(false);
    expect(await guard.shouldCount('UNCHANGED.md')).toBe(false);
  });
  it('preserves Android path case and never infers files from the aggregate clean flag', async () => {
    native.status.mockResolvedValue({ clean: false, files: ['Chapter.md'], conflicts: [] });
    const guard = (await readWritingGitGuard(root, () => {}))!;
    expect(await guard.shouldCount('Chapter.md')).toBe(true);
    expect(await guard.shouldCount('chapter.md')).toBe(false);
    native.status.mockResolvedValue({ clean: true });
    expect(await readWritingGitGuard(root, () => {})).toBeUndefined();
  });
  it('declines reuse when Git/SAF fails, the repo is absent, or status payload is incomplete', async () => {
    native.status.mockRejectedValue(new Error('JGit unavailable'));
    expect(await readWritingGitGuard(root, () => {})).toBeUndefined();
    native.getUri.mockResolvedValue({ uri: 'content://provider/book' });
    expect(await readWritingGitGuard(root, () => {})).toBeUndefined();
    native.status.mockClear(); native.hasGit = false;
    expect(await readWritingGitGuard(root, () => {})).toBeUndefined();
    expect(native.status).not.toHaveBeenCalled();
  });
  it('does not swallow a workspace retirement during native status', async () => {
    let retired = false;
    native.status.mockImplementation(() => { retired = true; return Promise.resolve({ files: [], conflicts: [] }); });
    await expect(readWritingGitGuard(root, () => { if (retired) throw new Error('retired'); })).rejects.toThrow('retired');
  });
});
