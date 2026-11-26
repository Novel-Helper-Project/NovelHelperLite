import type { FsEntry } from 'src/services/filesystem';
import {
  extractSafeGitConfigFromIni,
  renderSafeGitConfigIni,
  type GitShadowConfigDocument,
} from '@anh/compat-core';
import {
  deleteIndexedDbShadowGitConfig,
  readIndexedDbShadowGitConfig,
  readWorkspaceShadowGitConfig,
  writeIndexedDbShadowGitConfig,
  writeWorkspaceShadowGitConfig,
} from './webGitShadowStore';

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

function isBlockedGitHooksDir(parts: string[]): boolean {
  return parts.length === 2 && parts[0] === '.git' && parts[1] === 'hooks';
}

function isInsideGitHooks(parts: string[]): boolean {
  return parts.length >= 2 && parts[0] === '.git' && parts[1] === 'hooks';
}

function isGitConfigPath(parts: string[]): boolean {
  return parts.length === 2 && parts[0] === '.git' && parts[1] === 'config';
}

const DEFAULT_SHADOW_GIT_CONFIG =
  '[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tsymlinks = false\n\tignorecase = true\n';

const shadowGitConfigs = new Map<string, { bytes: Uint8Array; modified: number; doc?: GitShadowConfigDocument }>();

function contentToBytes(content: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof content === 'string') return new TextEncoder().encode(content);
  if (content instanceof Uint8Array) return content.slice();
  return new Uint8Array(content.slice(0));
}

function contentToText(content: string | Uint8Array | ArrayBuffer): string {
  if (typeof content === 'string') return content;
  const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
  return new TextDecoder('utf-8').decode(bytes);
}

function isBlockedGitConfigError(error: unknown, parts: string[]): boolean {
  if (!isGitConfigPath(parts)) return false;
  const typed = error as { code?: string; path?: string } | null;
  return typed?.code === 'EACCES' && typed.path === '/repo/.git/config';
}

function domErrorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error && typeof (error as { name?: unknown }).name === 'string'
    ? (error as { name: string }).name
    : '';
}

function domErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function securityFsError(path: string, error: unknown): Error & { code: string; path: string } {
  return fsError(
    'EACCES',
    path,
    `浏览器安全策略阻止访问 '${path}'（${domErrorMessage(error)}）。请避开系统受限目录；若浏览器禁止写入 Git 目录，可取消勾选 Git 初始化或改用桌面端 Code / Android 原生 Git`,
  );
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
  const shadowKey = entry.path || root.name || 'workspace';
  let gitConfigShadowed = false;
  let persistedShadowPromise: Promise<GitShadowConfigDocument | null> | null = null;
  const dirCache = new Map<string, FileSystemDirectoryHandle>([['', root]]);
  const fileCache = new Map<string, FileSystemFileHandle>();

  function cacheKey(parts: readonly string[]): string {
    return parts.join('/');
  }

  function invalidateCache(parts: readonly string[]): void {
    const key = cacheKey(parts);
    fileCache.delete(key);
    dirCache.delete(key);
    const prefix = key ? `${key}/` : '';
    if (prefix) {
      for (const k of fileCache.keys()) {
        if (k.startsWith(prefix)) fileCache.delete(k);
      }
      for (const k of dirCache.keys()) {
        if (k.startsWith(prefix)) dirCache.delete(k);
      }
    }
  }

  async function getCachedDirectory(
    parts: readonly string[],
    create = false,
  ): Promise<FileSystemDirectoryHandle> {
    const fullKey = cacheKey(parts);
    const hit = dirCache.get(fullKey);
    if (hit) return hit;

    // Start from the deepest cached ancestor directory to avoid redundant root-down IPC walks.
    let startIndex = 0;
    let current = root!;
    for (let i = parts.length - 1; i >= 1; i--) {
      const ancestor = dirCache.get(parts.slice(0, i).join('/'));
      if (ancestor) {
        current = ancestor;
        startIndex = i;
        break;
      }
    }

    for (let index = startIndex; index < parts.length; index++) {
      const part = parts[index]!;
      const subParts = parts.slice(0, index + 1);
      const currentPath = `/repo/${subParts.join('/')}`;
      try {
        current = await current.getDirectoryHandle(part, { create });
        dirCache.set(subParts.join('/'), current);
      } catch (error) {
        const name = domErrorName(error);
        if (name === 'TypeMismatchError') {
          throw fsError('ENOTDIR', currentPath, 'not a directory');
        }
        if (name === 'SecurityError' || name === 'NotAllowedError') {
          throw securityFsError(currentPath, error);
        }
        if (name === 'NotFoundError') {
          throw fsError('ENOENT', currentPath, 'no such directory');
        }
        throw fsError('EIO', currentPath, domErrorMessage(error));
      }
    }
    return current;
  }

  async function getCachedHandle(path: string): Promise<FileSystemFileHandle | FileSystemDirectoryHandle> {
    const parts = pathParts(path);
    if (!parts.length) return root!;
    const fullKey = cacheKey(parts);
    const cachedFile = fileCache.get(fullKey);
    if (cachedFile) return cachedFile;
    const cachedDir = dirCache.get(fullKey);
    if (cachedDir) return cachedDir;

    const name = parts[parts.length - 1]!;
    const parent = await getCachedDirectory(parts.slice(0, -1));
    try {
      const fh = await parent.getFileHandle(name);
      fileCache.set(fullKey, fh);
      return fh;
    } catch (fileError) {
      const fileErrorName = domErrorName(fileError);
      if (fileErrorName === 'SecurityError' || fileErrorName === 'NotAllowedError') {
        throw securityFsError(path, fileError);
      }
      try {
        const dh = await parent.getDirectoryHandle(name);
        dirCache.set(fullKey, dh);
        return dh;
      } catch (dirError) {
        const dirErrorName = domErrorName(dirError);
        if (dirErrorName === 'SecurityError' || dirErrorName === 'NotAllowedError') {
          throw securityFsError(path, dirError);
        }
        if (dirErrorName === 'NotFoundError' || dirErrorName === 'TypeMismatchError') {
          throw fsError('ENOENT', path, 'no such file or directory');
        }
        throw fsError('EIO', path, domErrorMessage(dirError));
      }
    }
  }

  async function hasDiskGitHead(): Promise<boolean> {
    try {
      const head = await getCachedHandle('/repo/.git/HEAD');
      return head.kind === 'file';
    } catch {
      return false;
    }
  }

  function loadPersistedShadowDoc(): Promise<GitShadowConfigDocument | null> {
    persistedShadowPromise ??= (async () => {
      const workspaceDoc = await readWorkspaceShadowGitConfig(root!);
      const idbDoc = await readIndexedDbShadowGitConfig(shadowKey);
      if (workspaceDoc && idbDoc) {
        return workspaceDoc.updatedAt >= idbDoc.updatedAt ? workspaceDoc : idbDoc;
      }
      return workspaceDoc ?? idbDoc;
    })();
    return persistedShadowPromise;
  }

  async function resolveShadowGitConfig(
    diskIni: string | null = null,
    diskMtime = 0,
  ): Promise<{ bytes: Uint8Array; modified: number; doc?: GitShadowConfigDocument } | null> {
    const cached = shadowGitConfigs.get(shadowKey);
    if (cached && (!diskIni || cached.modified >= diskMtime)) {
      return cached;
    }
    const persistedDoc = await loadPersistedShadowDoc();
    if (persistedDoc) {
      const shouldOverlay = !diskIni || (persistedDoc.source === 'lite' && persistedDoc.updatedAt >= diskMtime);
      if (shouldOverlay) {
        const synthesized = renderSafeGitConfigIni(persistedDoc, diskIni);
        const entryValue = {
          bytes: new TextEncoder().encode(synthesized),
          modified: Math.max(persistedDoc.updatedAt, diskMtime || Date.now()),
          doc: persistedDoc,
        };
        shadowGitConfigs.set(shadowKey, entryValue);
        return entryValue;
      }
    }
    if (diskIni !== null) return null;
    if (!(await hasDiskGitHead())) return null;
    const initial = {
      bytes: new TextEncoder().encode(DEFAULT_SHADOW_GIT_CONFIG),
      modified: Date.now(),
    };
    shadowGitConfigs.set(shadowKey, initial);
    return initial;
  }

  async function persistShadowGitConfig(content: string | Uint8Array | ArrayBuffer): Promise<void> {
    const now = Date.now();
    const text = contentToText(content);
    const bytes = contentToBytes(content);
    const doc = extractSafeGitConfigFromIni(text, 'lite', now);
    shadowGitConfigs.set(shadowKey, { bytes, modified: now, doc });
    persistedShadowPromise = Promise.resolve(doc);
    gitConfigShadowed = true;
    await Promise.all([
      writeWorkspaceShadowGitConfig(root!, doc),
      writeIndexedDbShadowGitConfig(shadowKey, doc),
    ]);
  }

  const promises = {
    async readFile(path: string, option?: EncodingOption): Promise<Uint8Array | string> {
      const parts = pathParts(path);
      try {
        const handle = await getCachedHandle(path);
        if (handle.kind !== 'file') throw fsError('EISDIR', path, 'is a directory');
        const file = await handle.getFile();
        if (isGitConfigPath(parts)) {
          const diskText = await file.text();
          const shadow = await resolveShadowGitConfig(diskText, file.lastModified ?? 0);
          if (shadow) {
            gitConfigShadowed = true;
            if (/^utf-?8$/iu.test(encodingOf(option) || '')) return new TextDecoder('utf-8').decode(shadow.bytes);
            return shadow.bytes.slice();
          }
          if (/^utf-?8$/iu.test(encodingOf(option) || '')) return diskText;
          return new TextEncoder().encode(diskText);
        }
        if (/^utf-?8$/iu.test(encodingOf(option) || '')) return file.text();
        return new Uint8Array(await file.arrayBuffer());
      } catch (error) {
        if (isBlockedGitConfigError(error, parts)) {
          gitConfigShadowed = true;
          const shadow = await resolveShadowGitConfig(null, 0);
          if (!shadow) throw fsError('ENOENT', path, 'no such file or directory');
          if (/^utf-?8$/iu.test(encodingOf(option) || '')) return new TextDecoder('utf-8').decode(shadow.bytes);
          return shadow.bytes.slice();
        }
        throw error;
      }
    },

    async writeFile(path: string, content: string | Uint8Array | ArrayBuffer): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const originalParts = [...parts];
      if (isInsideGitHooks(parts)) {
        throw fsError('EACCES', path, '浏览器安全策略不允许写入 .git/hooks');
      }
      const name = parts.pop();
      if (!name) throw fsError('EISDIR', path, 'is a directory');
      const parent = await getCachedDirectory(parts, true);
      let handle: FileSystemFileHandle;
      try {
        handle = await parent.getFileHandle(name, { create: true });
      } catch (error) {
        const errName = domErrorName(error);
        if (errName === 'SecurityError' || errName === 'NotAllowedError') {
          // Chromium's File System Access API blocks writing `.git/config` for security.
          // Respect the browser sandbox by storing strictly allowlisted Git config in
          // `novel-helper/.anh-fsdb/git-config.json` + IndexedDB while keeping
          // `.git/HEAD`, `.git/index`, `.git/objects`, and `.git/refs` on real disk.
          if (isGitConfigPath(originalParts)) {
            await persistShadowGitConfig(content);
            return;
          }
          throw securityFsError(path, error);
        }
        throw error;
      }
      const writable = await handle.createWritable();
      await writable.write(content instanceof Uint8Array ? Uint8Array.from(content).buffer : content);
      await writable.close();
      fileCache.set(cacheKey(originalParts), handle);
      if (isGitConfigPath(originalParts)) {
        shadowGitConfigs.delete(shadowKey);
        persistedShadowPromise = null;
      }
    },

    async unlink(path: string): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const originalParts = [...parts];
      const name = parts.pop();
      if (!name) throw fsError('EISDIR', path, 'is a directory');
      const parent = await getCachedDirectory(parts);
      try {
        await parent.removeEntry(name);
        invalidateCache(originalParts);
      } catch (error) {
        if (isGitConfigPath(originalParts) && shadowGitConfigs.delete(shadowKey)) {
          persistedShadowPromise = null;
          await deleteIndexedDbShadowGitConfig(shadowKey);
          return;
        }
        const errName = domErrorName(error);
        if (errName === 'SecurityError' || errName === 'NotAllowedError') {
          throw securityFsError(path, error);
        }
        throw fsError('ENOENT', path, 'no such file');
      }
    },

    async readdir(path: string): Promise<string[]> {
      const parts = pathParts(path);
      const handle = await getCachedHandle(path);
      if (handle.kind !== 'directory') throw fsError('ENOTDIR', path, 'not a directory');
      const baseKey = cacheKey(parts);
      const iterable = handle as FileSystemDirectoryHandle & {
        entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
        keys: () => AsyncIterableIterator<string>;
      };
      const names: string[] = [];
      if (typeof iterable.entries === 'function') {
        for await (const [name, child] of iterable.entries()) {
          names.push(name);
          const childKey = baseKey ? `${baseKey}/${name}` : name;
          if (child.kind === 'directory') {
            dirCache.set(childKey, child as FileSystemDirectoryHandle);
          } else {
            fileCache.set(childKey, child as FileSystemFileHandle);
          }
        }
      } else {
        for await (const name of iterable.keys()) names.push(name);
      }
      return names.sort((a, b) => a.localeCompare(b));
    },

    async mkdir(path: string): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const originalParts = [...parts];
      if (!parts.length) throw fsError('EEXIST', path, 'directory already exists');
      // Chromium's File System Access API blocks creating `.git/hooks` (BlockType::kBlockWrite),
      // while isomorphic-git never uses Git hooks and only creates the empty folder during init/clone.
      if (isBlockedGitHooksDir(parts)) {
        await getCachedDirectory(['.git'], true);
        return;
      }
      const name = parts.pop();
      if (!name) return;
      const parent = await getCachedDirectory(parts, true);
      try {
        await parent.getDirectoryHandle(name);
        throw fsError('EEXIST', path, 'directory already exists');
      } catch (error) {
        if ((error as { code?: string }).code === 'EEXIST') throw error;
        const errName = domErrorName(error);
        if (errName === 'SecurityError' || errName === 'NotAllowedError') {
          throw securityFsError(path, error);
        }
        try {
          const created = await parent.getDirectoryHandle(name, { create: true });
          dirCache.set(cacheKey(originalParts), created);
        } catch (createError) {
          const createErrName = domErrorName(createError);
          if (createErrName === 'SecurityError' || createErrName === 'NotAllowedError') {
            throw securityFsError(path, createError);
          }
          throw createError;
        }
      }
    },

    async rmdir(path: string, options?: { recursive?: boolean }): Promise<void> {
      await ensurePermission(root);
      const parts = pathParts(path);
      const originalParts = [...parts];
      const name = parts.pop();
      if (!name) throw fsError('EACCES', path, 'cannot remove workspace root');
      const parent = await getCachedDirectory(parts);
      try {
        await parent.removeEntry(name, { recursive: !!options?.recursive });
        invalidateCache(originalParts);
      } catch {
        throw fsError('ENOTEMPTY', path, 'directory is not empty');
      }
    },

    async stat(path: string): Promise<WebGitStats> {
      const parts = pathParts(path);
      try {
        const handle = await getCachedHandle(path);
        if (handle.kind === 'file') {
          const file = await handle.getFile();
          if (isGitConfigPath(parts)) {
            const shadow = await resolveShadowGitConfig(await file.text(), file.lastModified ?? 0);
            if (shadow) {
              gitConfigShadowed = true;
              return stats('file', shadow.bytes.byteLength, shadow.modified);
            }
          }
          return stats('file', file.size, file.lastModified);
        }
        return stats('directory');
      } catch (error) {
        if (isBlockedGitConfigError(error, parts)) {
          gitConfigShadowed = true;
          const shadow = await resolveShadowGitConfig(null, 0);
          if (!shadow) throw fsError('ENOENT', path, 'no such file or directory');
          return stats('file', shadow.bytes.byteLength, shadow.modified);
        }
        throw error;
      }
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

  return {
    promises,
    wasGitConfigShadowed: () => gitConfigShadowed,
  };
}
