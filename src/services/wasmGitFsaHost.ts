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

export interface FsaEntryMeta {
  kind: 'file' | 'directory';
  size: number;
  mtimeMs: number;
}

export interface FsaDirEntry extends FsaEntryMeta {
  name: string;
}

export interface FsaHost {
  stat(relPath: string): Promise<FsaEntryMeta | null>;
  readdirWithStats(relPath: string): Promise<FsaDirEntry[] | null>;
  readFile(relPath: string): Promise<{ bytes: Uint8Array; mtimeMs: number } | null>;
  writeFile(relPath: string, bytes: Uint8Array): Promise<number>;
  mkdir(relPath: string): Promise<void>;
  remove(relPath: string, recursive?: boolean): Promise<void>;
  renameFile(oldRel: string, newRel: string, bytes: Uint8Array): Promise<number>;
  wasGitConfigShadowed(): boolean;
  resetHandlesCache(): void;
}

const DEFAULT_SHADOW_GIT_CONFIG =
  '[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tsymlinks = false\n\tignorecase = true\n';
const UTF8_DECODER = new TextDecoder('utf-8');
const UTF8_ENCODER = new TextEncoder();

const shadowGitConfigs = new Map<string, { bytes: Uint8Array; modified: number; doc?: GitShadowConfigDocument }>();

function splitRel(relPath: string): string[] {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!normalized) return [];
  const out: string[] = [];
  for (const part of normalized.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out;
}

function isGitConfigParts(parts: readonly string[]): boolean {
  return parts.length === 2 && parts[0] === '.git' && parts[1] === 'config';
}

function isInsideGitHooks(parts: readonly string[]): boolean {
  return parts.length >= 2 && parts[0] === '.git' && parts[1] === 'hooks';
}

function domErrorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error && typeof (error as { name?: unknown }).name === 'string'
    ? (error as { name: string }).name
    : '';
}

function isSecurityError(error: unknown): boolean {
  const name = domErrorName(error);
  return name === 'SecurityError' || name === 'NotAllowedError';
}

async function runConcurrent<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  if (!items.length) return;
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      await fn(items[index++]!);
    }
  });
  await Promise.all(workers);
}

/**
 * Async File System Access (FSA) host bridge for wasm-git JSPI (`library_fsa.js`).
 *
 * Bridges Emscripten JSPI syscalls directly to a browser `FileSystemDirectoryHandle`
 * without copying the entire repository into memory upfront:
 * - Caches directory and file handles along traversed paths.
 * - `readdirWithStats` prefetches file sizes and mtimes in parallel batches (concurrency 16).
 * - Transparently handles Chromium's `.git/config` shadow store and virtual `.git/hooks`.
 * - Uses native `FileSystemFileHandle.move()` when available for atomic lockfile renames.
 */
export function createWasmGitFsaHost(root: FileSystemDirectoryHandle, workspaceKey?: string): FsaHost {
  const shadowKey = workspaceKey || root.name || 'workspace';
  let gitConfigShadowed = false;
  let persistedShadowPromise: Promise<GitShadowConfigDocument | null> | null = null;
  const dirCache = new Map<string, FileSystemDirectoryHandle>([['', root]]);
  const fileCache = new Map<string, FileSystemFileHandle>();

  function invalidateHandlePrefix(key: string): void {
    fileCache.delete(key);
    dirCache.delete(key);
    const prefix = key ? `${key}/` : '';
    if (!prefix) return;
    for (const k of Array.from(fileCache.keys())) {
      if (k.startsWith(prefix)) fileCache.delete(k);
    }
    for (const k of Array.from(dirCache.keys())) {
      if (k.startsWith(prefix)) dirCache.delete(k);
    }
  }

  async function getDirectory(parts: readonly string[], create = false): Promise<FileSystemDirectoryHandle | null> {
    const fullKey = parts.join('/');
    const hit = dirCache.get(fullKey);
    if (hit) return hit;

    let startIndex = 0;
    let current: FileSystemDirectoryHandle = root;
    for (let i = parts.length - 1; i >= 1; i--) {
      const ancestor = dirCache.get(parts.slice(0, i).join('/'));
      if (ancestor) {
        current = ancestor;
        startIndex = i;
        break;
      }
    }

    for (let i = startIndex; i < parts.length; i++) {
      const part = parts[i]!;
      const key = parts.slice(0, i + 1).join('/');
      try {
        current = await current.getDirectoryHandle(part, { create });
        dirCache.set(key, current);
      } catch (error) {
        if (!create) return null;
        throw error;
      }
    }
    return current;
  }

  async function getHandle(parts: readonly string[]): Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null> {
    if (!parts.length) return root;
    const key = parts.join('/');
    const cachedFile = fileCache.get(key);
    if (cachedFile) return cachedFile;
    const cachedDir = dirCache.get(key);
    if (cachedDir) return cachedDir;

    const parent = await getDirectory(parts.slice(0, -1), false);
    if (!parent) return null;
    const name = parts[parts.length - 1]!;
    try {
      const fh = await parent.getFileHandle(name);
      fileCache.set(key, fh);
      return fh;
    } catch (fileErr) {
      if (isSecurityError(fileErr)) throw fileErr;
      try {
        const dh = await parent.getDirectoryHandle(name);
        dirCache.set(key, dh);
        return dh;
      } catch (dirErr) {
        if (isSecurityError(dirErr)) throw dirErr;
        return null;
      }
    }
  }

  function loadPersistedShadowDoc(): Promise<GitShadowConfigDocument | null> {
    persistedShadowPromise ??= (async () => {
      const [workspaceDoc, idbDoc] = await Promise.all([
        readWorkspaceShadowGitConfig(root),
        readIndexedDbShadowGitConfig(shadowKey),
      ]);
      if (workspaceDoc && idbDoc) {
        return workspaceDoc.updatedAt >= idbDoc.updatedAt ? workspaceDoc : idbDoc;
      }
      return workspaceDoc ?? idbDoc;
    })();
    return persistedShadowPromise;
  }

  async function hasDiskGitHead(): Promise<boolean> {
    try {
      const h = await getHandle(['.git', 'HEAD']);
      return h?.kind === 'file';
    } catch {
      return false;
    }
  }

  async function resolveShadowGitConfig(
    diskIni: string | null = null,
    diskMtime = 0,
  ): Promise<{ bytes: Uint8Array; modified: number; doc?: GitShadowConfigDocument } | null> {
    const cached = shadowGitConfigs.get(shadowKey);
    if (cached && (!diskIni || cached.modified >= diskMtime)) {
      return cached;
    }
    const persisted = await loadPersistedShadowDoc();
    if (persisted) {
      const shouldOverlay = !diskIni || (persisted.source === 'lite' && persisted.updatedAt >= diskMtime);
      if (shouldOverlay) {
        const synthesized = renderSafeGitConfigIni(persisted, diskIni);
        const value = {
          bytes: UTF8_ENCODER.encode(synthesized),
          modified: Math.max(persisted.updatedAt, diskMtime || Date.now()),
          doc: persisted,
        };
        shadowGitConfigs.set(shadowKey, value);
        return value;
      }
    }
    if (diskIni !== null) return null;
    if (!(await hasDiskGitHead())) return null;
    const initial = {
      bytes: UTF8_ENCODER.encode(DEFAULT_SHADOW_GIT_CONFIG),
      modified: Date.now(),
    };
    shadowGitConfigs.set(shadowKey, initial);
    return initial;
  }

  async function persistShadowGitConfig(bytes: Uint8Array): Promise<number> {
    const now = Date.now();
    const text = UTF8_DECODER.decode(bytes);
    const doc = extractSafeGitConfigFromIni(text, 'lite', now);
    shadowGitConfigs.set(shadowKey, { bytes: bytes.slice(), modified: now, doc });
    persistedShadowPromise = Promise.resolve(doc);
    gitConfigShadowed = true;
    await Promise.all([
      writeWorkspaceShadowGitConfig(root, doc),
      writeIndexedDbShadowGitConfig(shadowKey, doc),
    ]);
    return now;
  }

  const host: FsaHost = {
    async stat(relPath: string): Promise<FsaEntryMeta | null> {
      const parts = splitRel(relPath);
      if (!parts.length) return { kind: 'directory', size: 4096, mtimeMs: 0 };
      if (isInsideGitHooks(parts)) {
        return parts.length === 2 ? { kind: 'directory', size: 4096, mtimeMs: 0 } : null;
      }
      try {
        const handle = await getHandle(parts);
        if (!handle) {
          if (isGitConfigParts(parts)) {
            const shadow = await resolveShadowGitConfig(null, 0);
            if (shadow) {
              gitConfigShadowed = true;
              return { kind: 'file', size: shadow.bytes.byteLength, mtimeMs: shadow.modified };
            }
          }
          return null;
        }
        if (handle.kind === 'directory') {
          return { kind: 'directory', size: 4096, mtimeMs: 0 };
        }
        const file = await handle.getFile();
        if (isGitConfigParts(parts)) {
          const shadow = await resolveShadowGitConfig(await file.text(), file.lastModified ?? 0);
          if (shadow) {
            gitConfigShadowed = true;
            return { kind: 'file', size: shadow.bytes.byteLength, mtimeMs: shadow.modified };
          }
        }
        return { kind: 'file', size: file.size, mtimeMs: file.lastModified ?? 0 };
      } catch (error) {
        if (isGitConfigParts(parts) && isSecurityError(error)) {
          gitConfigShadowed = true;
          const shadow = await resolveShadowGitConfig(null, 0);
          return shadow ? { kind: 'file', size: shadow.bytes.byteLength, mtimeMs: shadow.modified } : null;
        }
        return null;
      }
    },

    async readdirWithStats(relPath: string): Promise<FsaDirEntry[] | null> {
      const parts = splitRel(relPath);
      if (isInsideGitHooks(parts)) return parts.length === 2 ? [] : null;
      const dir = await getDirectory(parts, false);
      if (!dir) return null;

      const baseKey = parts.join('/');
      const iterable = dir as FileSystemDirectoryHandle & {
        entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
        keys?: () => AsyncIterableIterator<string>;
      };

      const rawFiles: Array<{ name: string; key: string; handle: FileSystemFileHandle }> = [];
      const result: FsaDirEntry[] = [];
      let sawConfig = false;

      if (typeof iterable.entries === 'function') {
        for await (const [name, child] of iterable.entries()) {
          const key = baseKey ? `${baseKey}/${name}` : name;
          if (parts.length === 1 && parts[0] === '.git' && name === 'config') sawConfig = true;
          if (child.kind === 'directory') {
            dirCache.set(key, child as FileSystemDirectoryHandle);
            result.push({ name, kind: 'directory', size: 4096, mtimeMs: 0 });
          } else {
            const fh = child as FileSystemFileHandle;
            fileCache.set(key, fh);
            rawFiles.push({ name, key, handle: fh });
          }
        }
      } else if (typeof iterable.keys === 'function') {
        for await (const name of iterable.keys()) {
          const key = baseKey ? `${baseKey}/${name}` : name;
          const child = await getHandle([...parts, name]).catch(() => null);
          if (!child) continue;
          if (parts.length === 1 && parts[0] === '.git' && name === 'config') sawConfig = true;
          if (child.kind === 'directory') {
            result.push({ name, kind: 'directory', size: 4096, mtimeMs: 0 });
          } else {
            rawFiles.push({ name, key, handle: child });
          }
        }
      }

      // Parallel stat prefetch: turns hundreds of serial libgit2 lstat() calls into 1 batched IPC wave.
      await runConcurrent(rawFiles, 16, async ({ name, handle }) => {
        try {
          const file = await handle.getFile();
          result.push({ name, kind: 'file', size: file.size, mtimeMs: file.lastModified ?? 0 });
        } catch {
          result.push({ name, kind: 'file', size: 0, mtimeMs: 0 });
        }
      });

      // Surface shadow `.git/config` in `.git` listing if disk blocked or omitted it.
      if (parts.length === 1 && parts[0] === '.git' && !sawConfig) {
        const shadow = await resolveShadowGitConfig(null, 0);
        if (shadow) {
          gitConfigShadowed = true;
          result.push({ name: 'config', kind: 'file', size: shadow.bytes.byteLength, mtimeMs: shadow.modified });
        }
      }

      return result;
    },

    async readFile(relPath: string): Promise<{ bytes: Uint8Array; mtimeMs: number } | null> {
      const parts = splitRel(relPath);
      if (!parts.length || isInsideGitHooks(parts)) return null;
      try {
        const handle = await getHandle(parts);
        if (!handle || handle.kind !== 'file') {
          if (isGitConfigParts(parts)) {
            const shadow = await resolveShadowGitConfig(null, 0);
            if (shadow) {
              gitConfigShadowed = true;
              return { bytes: shadow.bytes.slice(), mtimeMs: shadow.modified };
            }
          }
          return null;
        }
        const file = await handle.getFile();
        if (isGitConfigParts(parts)) {
          const diskText = await file.text();
          const shadow = await resolveShadowGitConfig(diskText, file.lastModified ?? 0);
          if (shadow) {
            gitConfigShadowed = true;
            return { bytes: shadow.bytes.slice(), mtimeMs: shadow.modified };
          }
          return { bytes: UTF8_ENCODER.encode(diskText), mtimeMs: file.lastModified ?? 0 };
        }
        return { bytes: new Uint8Array(await file.arrayBuffer()), mtimeMs: file.lastModified ?? 0 };
      } catch (error) {
        if (isGitConfigParts(parts) && isSecurityError(error)) {
          gitConfigShadowed = true;
          const shadow = await resolveShadowGitConfig(null, 0);
          return shadow ? { bytes: shadow.bytes.slice(), mtimeMs: shadow.modified } : null;
        }
        return null;
      }
    },

    async writeFile(relPath: string, bytes: Uint8Array): Promise<number> {
      const parts = splitRel(relPath);
      if (!parts.length) return Date.now();
      if (isInsideGitHooks(parts)) return Date.now();

      const parent = await getDirectory(parts.slice(0, -1), true);
      if (!parent) throw new Error(`Parent directory not found for ${relPath}`);
      const name = parts[parts.length - 1]!;
      let fh: FileSystemFileHandle;
      try {
        fh = await parent.getFileHandle(name, { create: true });
      } catch (error) {
        if (isGitConfigParts(parts) && isSecurityError(error)) {
          return persistShadowGitConfig(bytes);
        }
        throw error;
      }
      const writable = await fh.createWritable();
      await writable.write(Uint8Array.from(bytes).buffer);
      await writable.close();
      fileCache.set(parts.join('/'), fh);
      if (isGitConfigParts(parts)) {
        shadowGitConfigs.delete(shadowKey);
        persistedShadowPromise = null;
      }
      try {
        const updated = await fh.getFile();
        return updated.lastModified ?? Date.now();
      } catch {
        return Date.now();
      }
    },

    async mkdir(relPath: string): Promise<void> {
      const parts = splitRel(relPath);
      if (!parts.length || isInsideGitHooks(parts)) return;
      await getDirectory(parts, true);
    },

    async remove(relPath: string, recursive = false): Promise<void> {
      const parts = splitRel(relPath);
      if (!parts.length || isInsideGitHooks(parts)) return;
      const parent = await getDirectory(parts.slice(0, -1), false);
      if (!parent) return;
      const name = parts[parts.length - 1]!;
      try {
        await parent.removeEntry(name, { recursive });
        invalidateHandlePrefix(parts.join('/'));
      } catch (error) {
        if (isGitConfigParts(parts) && shadowGitConfigs.delete(shadowKey)) {
          persistedShadowPromise = null;
          await deleteIndexedDbShadowGitConfig(shadowKey);
          return;
        }
        if (domErrorName(error) === 'NotFoundError') return;
        throw error;
      }
    },

    async renameFile(oldRel: string, newRel: string, bytes: Uint8Array): Promise<number> {
      const oldParts = splitRel(oldRel);
      const newParts = splitRel(newRel);
      if (!newParts.length) return Date.now();

      // If target is `.git/config`, use writeFile (which handles shadow fallback cleanly) + remove lockfile.
      if (isGitConfigParts(newParts)) {
        const mtimeMs = await host.writeFile(newRel, bytes);
        await host.remove(oldRel, false).catch(() => undefined);
        return mtimeMs;
      }

      // Fast path: native Chromium FileSystemFileHandle.move(targetParent, targetName)
      try {
        const src = await getHandle(oldParts);
        const dstParent = await getDirectory(newParts.slice(0, -1), true);
        const movable = src as (FileSystemFileHandle & {
          move?: (destination: FileSystemDirectoryHandle, newName: string) => Promise<void>;
        }) | null;
        if (movable && movable.kind === 'file' && dstParent && typeof movable.move === 'function') {
          await movable.move(dstParent, newParts[newParts.length - 1]!);
          invalidateHandlePrefix(oldParts.join('/'));
          const movedHandle = await dstParent.getFileHandle(newParts[newParts.length - 1]!);
          fileCache.set(newParts.join('/'), movedHandle);
          const f = await movedHandle.getFile();
          return f.lastModified ?? Date.now();
        }
      } catch {
        // Fall through to copy + remove.
      }

      const mtimeMs = await host.writeFile(newRel, bytes);
      await host.remove(oldRel, false).catch(() => undefined);
      return mtimeMs;
    },

    wasGitConfigShadowed(): boolean {
      return gitConfigShadowed;
    },

    resetHandlesCache(): void {
      dirCache.clear();
      fileCache.clear();
      dirCache.set('', root);
    },
  };

  return host;
}
