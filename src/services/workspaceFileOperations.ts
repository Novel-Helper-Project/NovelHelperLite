import Fs, { type FsEntry } from './filesystem';
import { resolveProjectEntry } from './projectCompatibility';
import { withWorkspaceMutation, type WorkspaceMutationToken } from './workspaceMutation';
import { createWorkspaceFileRecovery, removeWorkspaceFileRecovery } from './workspaceFileRecovery';
import { FileSystemError } from './codeFileSystems';

export type WorkspaceFileOperation = {
  kind: 'create' | 'delete' | 'rename' | 'copy'; root: FsEntry; source: string; target?: string;
  contents?: Uint8Array; directory?: boolean;
  recursive?: boolean; overwrite?: boolean; useTrash?: boolean;
  /** Opaque contribution data, interpreted only by registered extension participants. */
  metadata?: Readonly<Record<string, unknown>>;
};
export type WorkspaceFileParticipant = (operation: WorkspaceFileOperation, perform: () => Promise<void>, token: WorkspaceMutationToken, validate: () => Promise<void>, assertCurrent: () => void) => Promise<void>;
const participants = new Set<WorkspaceFileParticipant>();
export function registerWorkspaceFileParticipant(participant: WorkspaceFileParticipant) {
  participants.add(participant);
  return { dispose: () => { participants.delete(participant); } };
}
type Manifest = Map<string, string>;
function relativePath(value: string): string {
  if (!value || value.startsWith('/') || value.includes('\\') || value.includes(':') || value.includes('\0') || value.split('/').some(part => !part || part === '.' || part === '..'))
    throw FileSystemError.NoPermissions('必须使用工作区内的相对路径，不能操作根目录');
  return value;
}
async function safeNodePath(root: FsEntry, relative: string) {
  if (Fs.getPlatform() !== 'node') return;
  const [fs, path] = await Promise.all([import('node:fs/promises'), import('node:path')]);
  let current = root.path!;
  for (const part of ['', ...relative.split('/')]) {
    current = part ? path.join(current, part) : current;
    try { if ((await fs.lstat(current)).isSymbolicLink()) throw FileSystemError.NoPermissions('文件操作不跟随符号链接'); }
    catch (error) { if ((error as { code?: string }).code === 'ENOENT') return; throw error; }
  }
}
async function manifest(root: FsEntry, entry: FsEntry | null, base = '', output: Manifest = new Map()): Promise<Manifest> {
  if (!entry) return output;
  if (output.size >= 20000 || base.split('/').length > 64) throw FileSystemError.Unavailable('文件操作超过 20000 项或 64 层目录限制');
  if (Fs.getPlatform() === 'node') {
    const fs = await import('node:fs/promises');
    if ((await fs.lstat(entry.path!)).isSymbolicLink()) throw FileSystemError.NoPermissions('文件操作不跟随符号链接');
  }
  if (entry.kind === 'directory') {
    output.set(base, 'directory');
    for (const child of await Fs.list(entry)) await manifest(root, child, base ? base + '/' + child.name : child.name, output);
  } else {
    const bytes = await (await Fs.getBlob(entry)).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    output.set(base, Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(''));
  }
  return output;
}
const equal = (a: Manifest, b: Manifest) => a.size === b.size && [...a].every(([path, hash]) => b.get(path) === hash);
const subset = (a: Manifest, b: Manifest) => [...a].every(([path, hash]) => b.get(path) === hash);
async function parentOf(root: FsEntry, path: string): Promise<FsEntry> {
  const parent = path.includes('/') ? await resolveProjectEntry(root, path.slice(0, path.lastIndexOf('/'))) : root;
  if (!parent) throw FileSystemError.FileNotFound(path);
  if (parent.kind !== 'directory') throw FileSystemError.FileNotADirectory(path);
  return parent;
}
/** Native I/O where available; portable snapshots provide ordinary-error recovery, not crash atomicity. */
export function performWorkspaceFileOperation(operation: WorkspaceFileOperation, assertCurrent: () => void = () => {}, beforeMutation: () => void = () => {}, token?: WorkspaceMutationToken): Promise<FsEntry | undefined> {
  const request = { ...operation, ...(operation.contents ? { contents: operation.contents.slice() } : {}) }; // Snapshot queued callers.
  return withWorkspaceMutation(async token => {
    const { root, kind } = request, source = relativePath(request.source);
    if (request.directory && (kind !== 'create' || request.contents !== undefined || request.overwrite))
      throw FileSystemError.NoPermissions('新建目录不能附带文件内容、覆盖或用于其他文件操作');
    const target = kind === 'delete' || kind === 'create' ? undefined : relativePath(request.target ?? '');
    if (request.useTrash) throw FileSystemError.Unavailable('当前平台尚未提供系统回收站');
    assertCurrent();
    await safeNodePath(root, source);
    if (target) await safeNodePath(root, target);
    const entry = await resolveProjectEntry(root, source);
    if (!entry && kind !== 'create') throw FileSystemError.FileNotFound(source);
    if (kind === 'create' && request.directory && entry) throw FileSystemError.FileExists(source);
    if (kind === 'create' && entry?.kind === 'directory') throw FileSystemError.FileIsADirectory(source);
    if (kind === 'create' && entry && !request.overwrite) throw FileSystemError.FileExists(source);
    if (source === target) {
      if (kind === 'copy') throw FileSystemError.FileExists(source);
      return entry!;
    }
    if (target && (target.startsWith(source + '/') || source.startsWith(target + '/')))
      throw FileSystemError.NoPermissions('源目录和目标目录不能互相包含');
    const sourceParent = await parentOf(root, source), targetParent = target ? await parentOf(root, target) : undefined;
    const existing = target ? await resolveProjectEntry(root, target) : null;
    if (target && !existing && Fs.getPlatform() === 'web' && targetParent?.webHandle?.kind === 'directory') {
      try {
        const handle = entry!.kind === 'directory'
          ? await targetParent.webHandle.getDirectoryHandle(target.split('/').at(-1)!)
          : await targetParent.webHandle.getFileHandle(target.split('/').at(-1)!);
        if (entry?.webHandle && await handle.isSameEntry(entry.webHandle) && kind === 'rename')
          throw FileSystemError.Unavailable('浏览器文件后端无法安全执行同一文件的大小写别名重命名');
        throw FileSystemError.FileExists(target);
      } catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error; }
    }
    if (target && !existing && kind === 'copy' && Fs.getPlatform() === 'node') {
      const [fs, path] = await Promise.all([import('node:fs/promises'), import('node:path')]);
      try {
        if (await fs.realpath(path.join(root.path!, target)) === await fs.realpath(entry!.path!)) throw FileSystemError.FileExists(target);
      } catch (error) { if ((error as { code?: string }).code !== 'ENOENT') throw error; }
    }
    if (existing && !request.overwrite) throw FileSystemError.FileExists(target);
    const beforeSource = await manifest(root, entry), beforeTarget = await manifest(root, existing);
    if (kind === 'delete' && entry!.kind === 'directory' && beforeSource.size > 1 && !request.recursive)
      throw FileSystemError.NoPermissions('非空目录需要 recursive: true');
    assertCurrent(); beforeMutation();
    const name = target?.split('/').at(-1);
    const creation = new Uint8Array(request.contents ?? []);
    const createdManifest = kind === 'create' ? new Map([['', request.directory ? 'directory' : Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', creation)), byte => byte.toString(16).padStart(2, '0')).join('')]]) : new Map<string, string>();
    const recovery = await createWorkspaceFileRecovery(root);
    let touchedSource = false, touchedTarget = false, result: FsEntry | undefined, retain = false;
    const afterSource = kind === 'create' ? createdManifest : kind === 'copy' ? beforeSource : new Map<string, string>();
    const current = async (path: string) => {
      await safeNodePath(root, path);
      return manifest(root, await resolveProjectEntry(root, path));
    };
    const verify = async (path: string, expected: Manifest) => {
      if (!equal(await current(path), expected)) throw FileSystemError.Unavailable(`${path} 已被其他程序修改或复制不完整`);
    };
    const restore = async (path: string, parent: FsEntry, baseline: Manifest, allowed: Manifest[], backupName: string) => {
      const state = await current(path);
      if (equal(state, baseline)) return;
      if (!allowed.some(expected => subset(state, expected))) throw new Error(`${path} 包含其他修改，保留现场`);
      const present = await resolveProjectEntry(root, path);
      if (present) await Fs.remove(present, parent);
      if (baseline.size) {
        const saved = await resolveProjectEntry(recovery, backupName);
        if (!saved) throw new Error(`恢复副本缺失：${backupName}`);
        await Fs.copy(saved, parent, { newName: path.split('/').at(-1)! });
      }
      await verify(path, baseline);
    };
    try {
      if (entry) {
        await Fs.copy(entry, recovery, { newName: 'source' });
        if (!equal(await manifest(recovery, await resolveProjectEntry(recovery, 'source')), beforeSource)) throw new Error('源文件在建立恢复副本时发生变化');
      }
      if (existing) {
        await Fs.copy(existing, recovery, { newName: 'target' });
        if (!equal(await manifest(recovery, await resolveProjectEntry(recovery, 'target')), beforeTarget)) throw new Error('目标文件在建立恢复副本时发生变化');
      }
      const perform = async () => {
        assertCurrent(); beforeMutation();
        await verify(source, beforeSource);
        if (target) await verify(target, beforeTarget);
        assertCurrent(); beforeMutation();
        if (existing) { touchedTarget = true; await Fs.remove(existing, targetParent); }
        if (kind === 'create' && request.directory) {
          // Claim ownership only after mkdir succeeds: an exclusive-create
          // failure must never remove an existing/concurrently created directory.
          try { result = await Fs.mkdir(sourceParent, source.split('/').at(-1)!, { exclusive: true }); }
          catch (error) { if ((error as { code?: string }).code === 'EEXIST') throw FileSystemError.FileExists(source); throw error; }
          touchedSource = true;
        }
        else if (kind === 'create') { touchedSource = true; result = await Fs.writeBinary(sourceParent, source.split('/').at(-1)!, creation); }
        else if (kind === 'delete') { touchedSource = true; await Fs.remove(entry!, sourceParent); }
        else {
          touchedTarget = true; touchedSource = kind === 'rename';
          result = await (kind === 'rename' ? Fs.move(entry!, targetParent!, { newName: name!, sourceParent }) : Fs.copy(entry!, targetParent!, { newName: name! }));
          await verify(target!, beforeSource);
        }
        await verify(source, afterSource);
        assertCurrent(); beforeMutation();
      };
      const validate = async () => {
        if (target) await verify(target, beforeSource);
        await verify(source, afterSource);
        assertCurrent(); beforeMutation();
      };
      let run = perform;
      for (const participant of [...participants].reverse()) {
        const next = run; run = () => participant(request, next, token, validate, assertCurrent);
      }
      await run();
      return result;
    } catch (error) {
      const failures: string[] = [];
      // Keep recovery independent of the active workspace; a switched session still needs restoration.
      const caseRename = kind === 'rename' && source.toLowerCase() === target?.toLowerCase();
      const restoreTarget = async () => { if (touchedTarget) try { await restore(target!, targetParent!, beforeTarget, [beforeSource, beforeTarget], 'target'); } catch (failure) { failures.push(String(failure)); } };
      // A case-only native rename aliases the same physical path on Windows.
      if (caseRename) await restoreTarget();
      if (touchedSource && !(caseRename && failures.length)) try { await restore(source, sourceParent, beforeSource, [beforeSource, createdManifest], 'source'); } catch (failure) { failures.push(String(failure)); }
      if (!caseRename) await restoreTarget();
      if (failures.length) {
        retain = true;
        throw new Error(`文件操作失败，恢复副本保留在 ${recovery.capDirectory ?? ''}:${recovery.path}；${failures.join('；')}；${String(error)}`);
      }
      throw error;
    } finally {
      if (!retain) try { await removeWorkspaceFileRecovery(recovery); } catch (error) { console.warn('清理文件恢复副本失败', recovery.path, error); }
    }
  }, token);
}
