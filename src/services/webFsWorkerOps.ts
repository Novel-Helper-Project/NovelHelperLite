import { Minimatch } from 'minimatch';

/**
 * Pure Worker-executable File System Access API operations.
 * Keeps file reads, UTF-8 decoding, writes, recursive copies, Explorer tree builds,
 * and periodic workspace watch scans off the browser Main Thread.
 *
 * NOTE: Permission prompts (`showDirectoryPicker` / `requestPermission`) must remain on MainThread;
 * handles passed here are assumed to already hold required permissions.
 */

export interface WebFsTreeNode {
  kind: 'file' | 'directory';
  name: string;
  path: string;
  webHandle: FileSystemFileHandle | FileSystemDirectoryHandle;
  children?: WebFsTreeNode[];
}

export interface WebFsWatchStamp {
  kind: 'file' | 'directory';
  size?: number;
  modified?: number;
}

export interface WebFsWatchSnapshotArgs {
  rootHandle: FileSystemDirectoryHandle;
  base: string[];
  pattern: string;
  nocase: boolean;
  maxEntries: number;
}

const SKIP_RECURSIVE_TREE_DIRS = new Set(['.git', 'node_modules']);
const MISSING_ERROR_NAMES = new Set(['NotFoundError', 'TypeMismatchError']);

type IterableDirHandle = FileSystemDirectoryHandle & {
  entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
};

function isMissingHandleError(error: unknown): boolean {
  const err = error as { name?: unknown } | null | undefined;
  return typeof err?.name === 'string' && MISSING_ERROR_NAMES.has(err.name);
}

function joinPath(base: string, name: string): string {
  const cleanedBase = base.replace(/\/+$/u, '');
  const cleanedName = name.replace(/^\/+/u, '');
  if (!cleanedBase) return cleanedName;
  return `${cleanedBase}/${cleanedName}`;
}

export async function webFsReadText(handle: FileSystemFileHandle): Promise<string> {
  const file = await handle.getFile();
  return await file.text();
}

export async function webFsReadBytes(handle: FileSystemFileHandle): Promise<Uint8Array> {
  const file = await handle.getFile();
  return new Uint8Array(await file.arrayBuffer());
}

export async function webFsWriteText(
  dirHandle: FileSystemDirectoryHandle,
  name: string,
  content: string,
): Promise<{ handle: FileSystemFileHandle }> {
  const fileHandle = await dirHandle.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  return { handle: fileHandle };
}

export async function webFsWriteFileHandle(
  handle: FileSystemFileHandle,
  content: string,
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
}

export async function webFsWriteBinary(
  dirHandle: FileSystemDirectoryHandle,
  name: string,
  content: Uint8Array,
): Promise<{ handle: FileSystemFileHandle }> {
  const fileHandle = await dirHandle.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(new Blob([new Uint8Array(content)]));
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  return { handle: fileHandle };
}

export async function webFsCopy(args: {
  sourceHandle: FileSystemHandle;
  sourceKind: 'file' | 'directory';
  destDirHandle: FileSystemDirectoryHandle;
  targetName: string;
}): Promise<{ handle: FileSystemHandle }> {
  async function copyRecursive(
    source: FileSystemHandle,
    kind: 'file' | 'directory',
    destinationDir: FileSystemDirectoryHandle,
    name: string,
  ): Promise<FileSystemHandle> {
    if (kind === 'file') {
      const sourceFile = source as FileSystemFileHandle;
      const targetFile = await destinationDir.getFileHandle(name, { create: true });
      const writable = await targetFile.createWritable();
      try {
        const blob = await sourceFile.getFile();
        await writable.write(await blob.arrayBuffer());
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      }
      return targetFile;
    }

    const sourceDir = source as IterableDirHandle;
    const nestedDest = await destinationDir.getDirectoryHandle(name, { create: true });
    for await (const [childName, childHandle] of sourceDir.entries()) {
      await copyRecursive(
        childHandle,
        childHandle.kind === 'directory' ? 'directory' : 'file',
        nestedDest,
        childName,
      );
    }
    return nestedDest;
  }

  const handle = await copyRecursive(
    args.sourceHandle,
    args.sourceKind,
    args.destDirHandle,
    args.targetName,
  );
  return { handle };
}

export async function webFsBuildTree(
  dirHandle: FileSystemDirectoryHandle,
  basePath: string,
  concurrency = 8,
): Promise<WebFsTreeNode[]> {
  const iterable = dirHandle as IterableDirHandle;
  const dirs: WebFsTreeNode[] = [];
  const files: WebFsTreeNode[] = [];

  for await (const [name, handle] of iterable.entries()) {
    const path = joinPath(basePath, name);
    if (handle.kind === 'directory') {
      dirs.push({
        kind: 'directory',
        name,
        path,
        webHandle: handle as FileSystemDirectoryHandle,
      });
    } else {
      files.push({
        kind: 'file',
        name,
        path,
        webHandle: handle as FileSystemFileHandle,
      });
    }
  }

  const dirResults: WebFsTreeNode[] = new Array(dirs.length);
  let next = 0;
  const worker = async () => {
    while (next < dirs.length) {
      const idx = next++;
      const entry = dirs[idx]!;
      if (SKIP_RECURSIVE_TREE_DIRS.has(entry.name)) {
        dirResults[idx] = { ...entry, children: [] };
      } else {
        const children = await webFsBuildTree(
          entry.webHandle as FileSystemDirectoryHandle,
          entry.path,
          concurrency,
        );
        dirResults[idx] = { ...entry, children };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, dirs.length) }, worker));

  const result: WebFsTreeNode[] = [...dirResults, ...files];
  result.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1,
  );
  return result;
}

export async function webFsWatchSnapshot(
  args: WebFsWatchSnapshotArgs,
): Promise<Array<[string, WebFsWatchStamp]>> {
  const matcher = new Minimatch(args.pattern, { dot: true, nocase: args.nocase });
  const result: Array<[string, WebFsWatchStamp]> = [];
  let count = 0;
  const maxEntries = args.maxEntries;

  const checkLimit = () => {
    if (count > maxEntries) {
      throw new Error(`文件监听扫描超过 ${maxEntries} 个条目；请缩小 RelativePattern 范围`);
    }
  };

  let currentDir: FileSystemDirectoryHandle = args.rootHandle;
  for (const part of args.base) {
    let matchedChild: FileSystemDirectoryHandle | undefined;
    try {
      for await (const [name, handle] of (currentDir as IterableDirHandle).entries()) {
        const same = args.nocase ? name.toLowerCase() === part.toLowerCase() : name === part;
        if (same && handle.kind === 'directory') {
          matchedChild = handle as FileSystemDirectoryHandle;
          break;
        }
      }
    } catch (error) {
      if (isMissingHandleError(error)) return result;
      throw error;
    }
    if (!matchedChild) return result;
    currentDir = matchedChild;
  }

  const explicitExcluded = (name: string) =>
    args.base.includes(name) || args.pattern.includes(name);
  const pruneGit = !explicitExcluded('.git');
  const pruneNodeModules = !explicitExcluded('node_modules');

  const filesToStat: Array<{ path: string; handle: FileSystemFileHandle }> = [];
  const queue: Array<{ handle: FileSystemDirectoryHandle; path: string; depth: number }> = [
    { handle: currentDir, path: '', depth: 0 },
  ];

  while (queue.length > 0) {
    const { handle, path, depth } = queue.shift()!;
    checkLimit();
    if (path && matcher.match(path)) {
      result.push([path, { kind: 'directory' }]);
    }
    if (path && !matcher.match(path, true)) continue;
    if (depth >= 64) throw new Error('文件监听目录层级超过 64 层');

    let children: Array<[string, FileSystemHandle]>;
    try {
      children = [];
      for await (const pair of (handle as IterableDirHandle).entries()) {
        children.push(pair);
      }
    } catch (error) {
      if (isMissingHandleError(error)) continue;
      throw error;
    }

    for (const [name, child] of children) {
      if (
        child.kind === 'directory' &&
        ((pruneGit && name === '.git') || (pruneNodeModules && name === 'node_modules'))
      ) {
        continue;
      }
      count++;
      checkLimit();
      if (!name || name === '.' || name === '..' || /[/\\]/.test(name)) {
        throw new Error('文件监听收到非法条目名');
      }
      const childPath = path ? `${path}/${name}` : name;
      if (child.kind === 'directory') {
        queue.push({ handle: child as FileSystemDirectoryHandle, path: childPath, depth: depth + 1 });
      } else if (matcher.match(childPath)) {
        filesToStat.push({ path: childPath, handle: child as FileSystemFileHandle });
      }
    }
  }

  // Bounded 8-way concurrent stat inside Worker.
  let nextIdx = 0;
  const statConcurrency = 8;
  const statWorker = async () => {
    while (nextIdx < filesToStat.length) {
      const item = filesToStat[nextIdx++]!;
      try {
        const file = await item.handle.getFile();
        result.push([item.path, { kind: 'file', size: file.size, modified: file.lastModified }]);
      } catch (error) {
        if (!isMissingHandleError(error)) throw error;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(statConcurrency, filesToStat.length) }, statWorker),
  );

  return result;
}
