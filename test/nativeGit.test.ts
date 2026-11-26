import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Directory } from '@capacitor/filesystem';
const native = vi.hoisted(() => ({ getUri: vi.fn() }));
vi.mock('@capacitor/filesystem', async (original) => ({
  ...(await original<object>()),
  Filesystem: { getUri: native.getUri },
}));
import { resolveNativeWorkspacePath } from '../src/services/nativeGit';
beforeEach(() => native.getUri.mockReset());
describe('Android editor to JGit workspace mapping', () => {
  it.each([Directory.External, Directory.ExternalStorage, Directory.Documents])(
    'resolves the actual Capacitor base %s',
    async (directory) => {
      native.getUri.mockResolvedValue({
        uri: 'file:///storage/emulated/0/Documents/%E5%B0%8F%E8%AF%B4',
      });
      expect(
        await resolveNativeWorkspacePath({
          kind: 'directory',
          name: '小说',
          path: '小说',
          capDirectory: directory,
        }),
      ).toBe('/storage/emulated/0/Documents/小说');
      expect(native.getUri).toHaveBeenCalledWith({ path: '小说', directory });
    },
  );
  it('refuses SAF URIs rather than interpreting them as local paths', async () => {
    await expect(
      resolveNativeWorkspacePath({
        kind: 'directory',
        name: 'book',
        path: 'content://provider/book',
      }),
    ).rejects.toThrow('SAF');
    expect(native.getUri).not.toHaveBeenCalled();
    native.getUri.mockResolvedValue({ uri: 'content://provider/book' });
    await expect(
      resolveNativeWorkspacePath({ kind: 'directory', name: 'book', path: 'book' }),
    ).rejects.toThrow('本地路径');
  });
});
