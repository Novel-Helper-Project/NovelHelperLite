import { markRaw, toRaw } from 'vue';
import type { FsEntry, FsStat } from '../types';
import { checkFileSystemSupport } from '../support';
import {
  callExtHost,
  isStructuredCloneableDirectoryHandle,
  isStructuredCloneableFileHandle,
} from 'src/host/mainThreadHost';
import type { WebFsTreeNode } from 'src/services/webFsWorkerOps';

function markTreeHandlesRaw(nodes: WebFsTreeNode[]): Array<FsEntry & { children?: FsEntry[] }> {
  return nodes.map((node) => ({
    kind: node.kind,
    name: node.name,
    path: node.path,
    webHandle: markRaw(node.webHandle),
    ...(node.children ? { children: markTreeHandlesRaw(node.children) } : {}),
  }));
}

export async function pickDirectory(): Promise<FsEntry> {
  const support = checkFileSystemSupport();
  if (!support.supported) {
    let message = `❌ 文件系统访问不可用\n\n`;
    message += `🔍 检测结果：${support.browser || '未知浏览器'}\n`;
    message += `❓ 原因：${support.reason || '未知原因'}\n\n`;
    message += `💡 建议解决方案：\n${support.suggestion || '请使用支持的浏览器'}`;
    throw new Error(message);
  }

  const picker = (window as typeof window & {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  if (!picker) {
    const support2 = checkFileSystemSupport();
    throw new Error(`❌ 文件系统访问不可用\n\n🔍 检测结果：${support2.browser || '未知浏览器'}\n❓ 原因：API 检测失败\n\n💡 建议：${support2.suggestion || '请刷新页面重试'}`);
  }

  const handle = markRaw(await picker({ mode: 'readwrite' }));
  return { kind: 'directory', name: handle.name, path: handle.name, webHandle: handle };
}

export async function list(dir: FsEntry): Promise<FsEntry[]> {
  const dh = toRaw(dir.webHandle) as FileSystemDirectoryHandle;
  if (!dh || dh.kind !== 'directory') throw new Error('无效的目录句柄');
  const iterableDir = dh as FileSystemDirectoryHandle & {
    entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
  };
  const items: FsEntry[] = [];
  for await (const [name, handle] of iterableDir.entries()) {
    const rawHandle = markRaw(handle);
    items.push({
      kind: rawHandle.kind === 'directory' ? 'directory' : 'file',
      name,
      path: `${dir.path ?? dh.name}/${name}`,
      webHandle: rawHandle.kind === 'directory' ? (rawHandle as FileSystemDirectoryHandle) : (rawHandle as FileSystemFileHandle),
    });
  }
  items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
  return items;
}

export async function stat(entry: FsEntry): Promise<FsStat> {
  if (entry.kind === 'file') {
    const fh = entry.webHandle as FileSystemFileHandle;
    const f = await fh.getFile();
    return { kind: 'file', size: f.size, modified: f.lastModified };
  }
  return { kind: 'directory' };
}

export async function readText(entry: FsEntry): Promise<string> {
  const fh = toRaw(entry.webHandle) as FileSystemFileHandle;
  if (isStructuredCloneableFileHandle(fh)) {
    return await callExtHost('webFs.readText', { handle: fh });
  }
  const f = await fh.getFile();
  return await f.text();
}

export async function getBlob(entry: FsEntry): Promise<Blob> {
  const fh = toRaw(entry.webHandle) as FileSystemFileHandle;
  const f = await fh.getFile();
  return f;
}

function wrapWebSecurityError(targetPath: string, error: unknown): never {
  if (error instanceof DOMException && (error.name === 'SecurityError' || error.name === 'NotAllowedError')) {
    throw new Error(`浏览器安全策略阻止访问 '${targetPath}'（${error.message}），请换一个普通用户文件夹后重试`);
  }
  throw error;
}

export async function writeText(targetDir: FsEntry, name: string, content: string): Promise<FsEntry> {
  const rawHandle: unknown = toRaw(targetDir.webHandle);
  const dh = rawHandle as FileSystemDirectoryHandle;
  const targetPath = `${targetDir.path ?? dh.name}/${name}`;
  await ensureWebWritePermission(dh);
  if (isStructuredCloneableDirectoryHandle(rawHandle)) {
    try {
      const { handle } = await callExtHost('webFs.writeText', { dirHandle: rawHandle, name, content });
      return { kind: 'file', name, path: targetPath, webHandle: markRaw(handle) };
    } catch (error) {
      wrapWebSecurityError(targetPath, error);
    }
  }
  let fh: FileSystemFileHandle;
  try {
    fh = await dh.getFileHandle(name, { create: true });
  } catch (error) {
    wrapWebSecurityError(targetPath, error);
  }
  const writable = await fh.createWritable();
  await writable.write(content);
  await writable.close();
  return { kind: 'file', name, path: targetPath, webHandle: markRaw(fh) };
}

export async function mkdir(targetDir: FsEntry, name: string, options?: { exclusive?: boolean }): Promise<FsEntry> {
  const dh = targetDir.webHandle as FileSystemDirectoryHandle;
  const targetPath = `${targetDir.path ?? dh.name}/${name}`;
  await ensureWebWritePermission(dh);
  if (options?.exclusive) {
    try {
      await dh.getDirectoryHandle(name);
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'SecurityError' || error.name === 'NotAllowedError')) {
        wrapWebSecurityError(targetPath, error);
      }
      if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
      // File System Access has no atomic exclusive mkdir. The workbench gate
      // serializes app writes; external writers still require conflict checks.
      let sub: FileSystemDirectoryHandle;
      try {
        sub = await dh.getDirectoryHandle(name, { create: true });
      } catch (createError) {
        wrapWebSecurityError(targetPath, createError);
      }
      return { kind: 'directory', name, path: targetPath, webHandle: sub };
    }
    throw Object.assign(new Error(`目录已存在：${name}`), { code: 'EEXIST' });
  }
  let sub: FileSystemDirectoryHandle;
  try {
    sub = await dh.getDirectoryHandle(name, { create: true });
  } catch (error) {
    wrapWebSecurityError(targetPath, error);
  }
  return { kind: 'directory', name, path: targetPath, webHandle: sub };
}

export async function remove(entry: FsEntry, parent?: FsEntry): Promise<void> {
  const dh = parent?.webHandle as FileSystemDirectoryHandle | undefined;
  if (!dh || dh.kind !== 'directory') throw new Error('删除需要父目录句柄');
  await ensureWebWritePermission(dh);
  await dh.removeEntry(entry.name, { recursive: entry.kind === 'directory' });
}

export async function writeBinary(targetDir: FsEntry, name: string, content: Uint8Array): Promise<FsEntry> {
  const rawHandle: unknown = toRaw(targetDir.webHandle);
  const dh = rawHandle as FileSystemDirectoryHandle;
  const targetPath = `${targetDir.path ?? dh.name}/${name}`;
  await ensureWebWritePermission(dh);
  if (isStructuredCloneableDirectoryHandle(rawHandle)) {
    try {
      const { handle } = await callExtHost('webFs.writeBinary', { dirHandle: rawHandle, name, content });
      return { kind: 'file', name, path: targetPath, webHandle: markRaw(handle) };
    } catch (error) {
      wrapWebSecurityError(targetPath, error);
    }
  }
  let fh: FileSystemFileHandle;
  try {
    fh = await dh.getFileHandle(name, { create: true });
  } catch (error) {
    wrapWebSecurityError(targetPath, error);
  }
  const writable = await fh.createWritable();
  try {
    await writable.write(new Blob([new Uint8Array(content)]));
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  return { kind: 'file', name, path: targetPath, webHandle: markRaw(fh) };
}

export async function copy(
  entry: FsEntry,
  targetDir: FsEntry,
  options?: { newName?: string },
): Promise<FsEntry> {
  const rawDestDir: unknown = toRaw(targetDir.webHandle);
  const destDir = rawDestDir as FileSystemDirectoryHandle;
  if (!destDir || destDir.kind !== 'directory') throw new Error('无效的目标目录');
  await ensureWebWritePermission(destDir);
  const destName = options?.newName || entry.name;

  const join = (base: string, name: string) => {
    const cleanedBase = base.replace(/\/+$/u, '');
    const cleanedName = name.replace(/^\/+/u, '');
    if (!cleanedBase) return cleanedName;
    return `${cleanedBase}/${cleanedName}`;
  };

  const rawSourceHandle: unknown = toRaw(entry.webHandle);
  if (
    isStructuredCloneableDirectoryHandle(rawDestDir) &&
    ((entry.kind === 'file' && isStructuredCloneableFileHandle(rawSourceHandle)) ||
      (entry.kind === 'directory' && isStructuredCloneableDirectoryHandle(rawSourceHandle)))
  ) {
    const { handle } = await callExtHost('webFs.copy', {
      sourceHandle: rawSourceHandle as FileSystemHandle,
      sourceKind: entry.kind,
      destDirHandle: rawDestDir,
      targetName: destName,
    });
    const base = targetDir.path ?? destDir.name;
    return {
      kind: entry.kind,
      name: destName,
      path: join(base, destName),
      webHandle: markRaw(handle) as FileSystemFileHandle | FileSystemDirectoryHandle,
    };
  }

  async function copyEntry(
    source: FsEntry,
    destinationDir: FileSystemDirectoryHandle,
    destinationBase: string,
    overrideName?: string,
  ): Promise<FsEntry> {
    const targetName = overrideName || source.name;
    if (source.kind === 'file') {
      const sourceHandle = source.webHandle as FileSystemFileHandle | undefined;
      if (!sourceHandle) throw new Error('缺少源文件句柄');
      const targetHandle = await destinationDir.getFileHandle(targetName, { create: true });
      const writable = await targetHandle.createWritable();
      const sourceBlob = await sourceHandle.getFile();
      await writable.write(await sourceBlob.arrayBuffer());
      await writable.close();
      return {
        kind: 'file',
        name: targetName,
        path: join(destinationBase, targetName),
        webHandle: targetHandle,
      };
    }

    const sourceDir = source.webHandle as FileSystemDirectoryHandle | undefined;
    if (!sourceDir || sourceDir.kind !== 'directory') throw new Error('缺少源目录句柄');
    const nestedTarget = await destinationDir.getDirectoryHandle(targetName, { create: true });
    const iterable = sourceDir as FileSystemDirectoryHandle & {
      entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    for await (const [childName, childHandle] of iterable.entries()) {
      const childEntry: FsEntry = {
        kind: childHandle.kind === 'directory' ? 'directory' : 'file',
        name: childName,
        path: join(source.path ?? sourceDir.name, childName),
        webHandle:
          childHandle.kind === 'directory'
            ? (childHandle as FileSystemDirectoryHandle)
            : (childHandle as FileSystemFileHandle),
      };
      await copyEntry(childEntry, nestedTarget, join(destinationBase, targetName));
    }
    return {
      kind: 'directory',
      name: targetName,
      path: join(destinationBase, targetName),
      webHandle: nestedTarget,
    };
  }

  const base = targetDir.path ?? destDir.name;
  return await copyEntry(entry, destDir, base, destName);
}

export async function move(
  entry: FsEntry,
  targetDir: FsEntry,
  options?: { newName?: string; sourceParent?: FsEntry },
): Promise<FsEntry> {
  const copied = await copy(
    entry,
    targetDir,
    options?.newName ? { newName: options.newName } : undefined,
  );
  const parent = options?.sourceParent;
  if (!parent) throw new Error('移动文件需要源目录句柄');
  await remove(entry, parent);
  return copied;
}

const SKIP_RECURSIVE_TREE_DIRS = new Set(['.git', 'node_modules']);

export async function buildTree(dir: FsEntry): Promise<Array<FsEntry & { children?: FsEntry[] }>> {
  const rawDh = toRaw(dir.webHandle);
  if (isStructuredCloneableDirectoryHandle(rawDh)) {
    const nodes = await callExtHost('webFs.buildTree', {
      dirHandle: rawDh,
      basePath: dir.path ?? rawDh.name,
    });
    return markTreeHandlesRaw(nodes);
  }
  const rootChildren = await list(dir);
  const dirs = rootChildren.filter((e) => e.kind === 'directory');
  const files = rootChildren.filter((e) => e.kind !== 'directory');
  const dirResults: Array<FsEntry & { children?: FsEntry[] }> = new Array(dirs.length);
  const concurrency = 8;
  let next = 0;
  const worker = async () => {
    while (next < dirs.length) {
      const idx = next++;
      const entry = dirs[idx]!;
      if (SKIP_RECURSIVE_TREE_DIRS.has(entry.name)) {
        dirResults[idx] = { ...entry, children: [] };
      } else {
        const subtree = await buildTree(entry);
        dirResults[idx] = { ...entry, children: subtree };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, dirs.length) }, worker));
  const result: Array<FsEntry & { children?: FsEntry[] }> = [...dirResults, ...files];
  result.sort((a, b) => (a.kind === b.kind ? (a.name ?? '').localeCompare(b.name ?? '') : a.kind === 'directory' ? -1 : 1));
  return result;
}

async function ensureWebWritePermission(dh: FileSystemDirectoryHandle): Promise<void> {
  const anyDh = dh as unknown as {
    queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
    requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  };
  const state = (await anyDh.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
  if (state !== 'granted') {
    const res = await anyDh.requestPermission?.({ mode: 'readwrite' });
    if (res !== 'granted') throw new Error('写入权限未授予');
  }
}
