import Fs, { type FsEntry } from './filesystem';
import { resolveNativeWorkspacePath } from './nativeWorkspacePath';

/** Platform scratch space, deliberately outside the selected project. */
export async function createWorkspaceFileRecovery(root: FsEntry): Promise<FsEntry> {
  const name = `lite-editor-recovery-${crypto.randomUUID()}`;
  if (Fs.getPlatform() === 'node') {
    const [fs, path, os] = await Promise.all([import('node:fs/promises'), import('node:path'), import('node:os')]);
    const location = await fs.realpath(os.tmpdir()), base = await fs.realpath(root.path!);
    const relative = path.relative(base, location);
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)))
      throw new Error('当前工作区包含系统临时目录，无法在工程外建立恢复副本');
    return { kind: 'directory', name, path: await fs.mkdtemp(path.join(location, name + '-')) };
  }
  if (Fs.getPlatform() === 'web') {
    const storage = await navigator.storage.getDirectory();
    const handle = root.webHandle as FileSystemDirectoryHandle;
    if (await handle.resolve(storage) !== null)
      throw new Error('当前工作区包含浏览器存储根目录，无法在工程外建立恢复副本');
    return { kind: 'directory', name, path: name, webHandle: await storage.getDirectoryHandle(name, { create: true }) };
  }
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const temporary: FsEntry = { kind: 'directory', name, path: name, capDirectory: Directory.Cache };
  const [base, target] = await Promise.all([resolveNativeWorkspacePath(root), resolveNativeWorkspacePath(temporary)]);
  if (target === base || target.startsWith(base.replace(/\/$/, '') + '/'))
    throw new Error('当前工作区包含应用缓存目录，无法在工程外建立恢复副本');
  await Filesystem.mkdir({ path: name, directory: Directory.Cache });
  return temporary;
}

export async function removeWorkspaceFileRecovery(entry: FsEntry): Promise<void> {
  if (Fs.getPlatform() === 'web') {
    await (await navigator.storage.getDirectory()).removeEntry(entry.name, { recursive: true });
  } else await Fs.remove(entry);
}
