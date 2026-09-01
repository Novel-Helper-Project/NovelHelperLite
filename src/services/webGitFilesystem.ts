import type { FsEntry } from 'src/services/filesystem';

type EncodingOption = string | { encoding?: string | null } | undefined;

type WebGitStats = {
  size: number;
  mode: number;
  mtimeMs: number;
  ctimeMs: number;
  isFile: () => boolean;
  isDirectory: () => boolean;
  isSymbolicLink: () => boolean;
};

function fsError(code: string, path: string, message: string): Error & { code: string; path: string } {
  return Object.assign(new Error(`${code}: ${message}, '${path}'`), { code, path });
}

function pathParts(path: string): string[] {
  const normalized = path.replace(/\\/gu, '/').replace(/\/+/gu, '/');
  const raw = normalized.split('/').filter(Boolean);
  if (raw[0] === 'repo') raw.shift();
  const parts: string[] = [];
  for (const part of raw) {
    if (part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw fsError('EACCES', path, 'path escapes the workspace root');
      parts.pop();
    } else parts.push(part);
  }
  return parts;
}

function encodingOf(option: EncodingOption): string | null {
  if (typeof option === 'string') return option;
  return option?.encoding || null;
}

async function ensurePermission(root: FileSystemDirectoryHandle): Promise<void> {
  const handle = root as FileSystemDirectoryHandle & {
    queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
  };
  const current = (await handle.queryPermission?.({ mode: 'readwrite' })) || 'prompt';
  if (current === 'granted') return;
  if ((await handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') {
    throw fsError('EACCES', '/repo', 'workspace write permission was not granted');
  }
}

async function getDirectory(
  root: FileSystemDirectoryHandle,
  parts: string[],
  create = false,
): Promise<FileSystemDirectoryHandle> {
  let current = root;
  for (const part of parts) {
    try {
      current = await current.getDirectoryHandle(part, { create });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TypeMismatchError') {
        throw fsError('ENOTDIR', `/repo/${parts.join('/')}`, 'not a directory');
      }
      throw fsError('ENOENT', `/repo/${parts.join('/')}`, 'no such directory');
    }
  }
  return current;
}

async function getHandle(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<FileSystemFileHandle | FileSystemDirectoryHandle> {
  const parts = pathParts(path);
  if (!parts.length) return root;
  const name = parts.pop();
  if (!name) return root;
  const parent = await getDirectory(root, parts);
  try {
    return await parent.getFileHandle(name);
  } catch {
    try {
      return await parent.getDirectoryHandle(name);
    } catch {
      throw fsError('ENOENT', path, 'no such file or directory');
    }
  }
}

function stats(kind: FileSystemHandle['kind'], size = 0, modified = 0): WebGitStats {
  return {
    size,
    mode: kind === 'file' ? 0o100644 : 0o040755,
    mtimeMs: modified,
    ctimeMs: modified,
    isFile: () => kind === 'file',
    isDirectory: () => kind === 'directory',
    isSymbolicLink: () => false,
  };
}

export type WebGitFilesystem = ReturnType<typeof createWebGitFilesystem>;

export function createWebGitFilesystem(entry: FsEntry) {
  const root = entry.webHandle as FileSystemDirectoryHandle | undefined;
  if (!root || root.kind !== 'directory') throw new Error('Web Git 需要浏览器工作区目录句柄');

  const promises = {
    async readFile(path: string, option?: EncodingOption): Promise<Uint8Array | string> {
      const handle = await getHandle(root, path);
      if (handle.kind !== 'file') throw fsError('EISDIR', path, 'is a directory');
      const file = await handle.getFile();
      if (/^utf-?8$/iu.test(encodingOf(option) || '')) return file.text();
      return new Uint8Array(await file.arrayBuffer());
    },

    async writeFile(path: string, content: string | Uint8Array | ArrayBuffer): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const name = parts.pop();
      if (!name) throw fsError('EISDIR', path, 'is a directory');
      const parent = await getDirectory(root, parts, true);
      const handle = await parent.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(content instanceof Uint8Array ? Uint8Array.from(content).buffer : content);
      await writable.close();
    },

    async unlink(path: string): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const name = parts.pop();
      if (!name) throw fsError('EISDIR', path, 'is a directory');
      const parent = await getDirectory(root, parts);
      try {
        await parent.removeEntry(name);
      } catch {
        throw fsError('ENOENT', path, 'no such file');
      }
    },

    async readdir(path: string): Promise<string[]> {
      const handle = await getHandle(root, path);
      if (handle.kind !== 'directory') throw fsError('ENOTDIR', path, 'not a directory');
      const iterable = handle as FileSystemDirectoryHandle & {
        keys: () => AsyncIterableIterator<string>;
      };
      const names: string[] = [];
      for await (const name of iterable.keys()) names.push(name);
      return names.sort((a, b) => a.localeCompare(b));
    },

    async mkdir(path: string): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      if (!parts.length) throw fsError('EEXIST', path, 'directory already exists');
      const name = parts.pop();
      if (!name) return;
      const parent = await getDirectory(root, parts, true);
      try {
        await parent.getDirectoryHandle(name);
        throw fsError('EEXIST', path, 'directory already exists');
      } catch (error) {
        if ((error as { code?: string }).code === 'EEXIST') throw error;
        await parent.getDirectoryHandle(name, { create: true });
      }
    },

    async rmdir(path: string, options?: { recursive?: boolean }): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const name = parts.pop();
      if (!name) throw fsError('EACCES', path, 'cannot remove workspace root');
      const parent = await getDirectory(root, parts);
      try {
        await parent.removeEntry(name, { recursive: !!options?.recursive });
      } catch {
        throw fsError('ENOTEMPTY', path, 'directory is not empty');
      }
    },

    async stat(path: string): Promise<WebGitStats> {
      const handle = await getHandle(root, path);
      if (handle.kind === 'file') {
        const file = await handle.getFile();
        return stats('file', file.size, file.lastModified);
      }
      return stats('directory');
    },

    async lstat(path: string): Promise<WebGitStats> {
      return promises.stat(path);
    },

    readlink(path: string): Promise<never> {
      return Promise.reject(fsError('EINVAL', path, 'symbolic links are not supported by the browser workspace API'));
    },

    symlink(_target: string, path: string): Promise<never> {
      return Promise.reject(fsError('ENOTSUP', path, 'symbolic links are not supported by the browser workspace API'));
    },

    async chmod(): Promise<void> {
      // File System Access does not expose POSIX modes.
    },
  };

  return { promises };
}
