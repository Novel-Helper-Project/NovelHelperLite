/** Node-shaped script resource operations over Lite Editor's actual identity transactions. */
import type { ScriptFileSystemCall, ScriptHostCallContext } from '@anh/compat-core/script-filesystem';
import type { FsEntry } from 'src/services/filesystem';
import Fs from 'src/services/filesystem';
import { performCodeWorkspaceFileOperation } from 'src/services/codeWorkspaceFileOperations';
import { registerWorkspaceFileParticipant, type WorkspaceFileOperation } from 'src/services/workspaceFileOperations';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { useWorkspaceStore } from 'src/stores/workspace';

export const isScriptFileMutation = (method: string) => ['rename', 'copyFile', 'cp', 'unlink', 'rm', 'rmdir'].includes(method);
type Baselines = Map<string, Uint8Array | null>;
export interface ScriptFileMutationHost {
  root: FsEntry;
  resource(value: unknown): { relative: string };
  entry(path: string, context: ScriptHostCallContext): Promise<FsEntry | null>;
  bytes(path: string, context: ScriptHostCallContext): Promise<Uint8Array | null>;
  assert(context: ScriptHostCallContext): void;
  remember(baselines: Baselines, path: string, bytes: Uint8Array | null): void;
}
function fail(code: string, message: string): never { throw Object.assign(new Error(message), { code }); }
function options(value: unknown, allowed: string[]) {
  if (value == null) return {} as Record<string, unknown>;
  if (typeof value !== 'object' || Array.isArray(value)) fail('EINVAL', 'Expected filesystem options');
  const opts = value as Record<string, unknown>;
  for (const key of Object.keys(opts)) if (!allowed.includes(key)) fail('ENOSYS', `Unsupported filesystem option: ${key}`);
  for (const key of allowed) if (opts[key] !== undefined && typeof opts[key] !== 'boolean') fail('EINVAL', `Invalid ${key} option`);
  return opts;
}
const equal = (a: Uint8Array | null | undefined, b: Uint8Array | null) => a === b || (!!a && !!b && a.length === b.length && a.every((byte, i) => byte === b[i]));
function rethrow(error: unknown): never {
  const code = (error as { code?: string })?.code;
  const mapped: Record<string, string> = { FileNotFound: 'ENOENT', FileExists: 'EEXIST', FileIsADirectory: 'EISDIR', FileNotADirectory: 'ENOTDIR', NoPermissions: 'EACCES', Unavailable: 'EBUSY' };
  if (code && mapped[code]) fail(mapped[code], error instanceof Error ? error.message : String(error));
  throw error;
}

export function applyScriptFileMutation(call: ScriptFileSystemCall, context: ScriptHostCallContext, saved: Baselines, host: ScriptFileMutationHost): Promise<void> {
  return withWorkspaceMutation(async token => {
    host.assert(context);
    const source = host.resource(call.args[0]).relative;
    if (!source) fail('EACCES', 'Cannot mutate the workspace root');
    const binary = call.method === 'rename' || call.method === 'copyFile' || call.method === 'cp';
    const target = binary ? host.resource(call.args[1]).relative : undefined;
    if (target === '') fail('EACCES', 'Cannot replace the workspace root');
    const fold = (path: string) => /^[A-Za-z]:[\\/]/.test(host.root.path || '') ? path.toLowerCase() : path;
    const under = (path: string, base: string) => fold(path) === fold(base) || fold(path).startsWith(fold(base) + '/');
    const verifyReads = async (paths: string[]) => {
      for (const [path, baseline] of saved) if (paths.some(base => under(path, base))) {
        const actual = await host.bytes(path, context);
        if (!equal(baseline, actual)) fail('EBUSY', `文件在脚本读取后已被修改：${path}`);
      }
      host.assert(context);
    };
    const checkBuffers = (operation: Omit<WorkspaceFileOperation, 'root'>) => {
      host.assert(context);
      const rootPath = (host.root.path || host.root.name).replace(/\\/g, '/').replace(/\/$/, '');
      for (const file of useWorkspaceStore().state.openFiles) {
        if (file.resourceUri) continue;
        const path = file.path.replace(/\\/g, '/');
        const matches = (relative: string) => under(path, rootPath + '/' + relative);
        const replaced = operation.kind === 'delete' ? matches(operation.source) : operation.target && matches(operation.target) && !matches(operation.source);
        if (replaced && file.content !== (file.savedContent ?? '')) fail('EBUSY', `请先保存未保存的文档：${file.name}`);
        if ((replaced || operation.kind === 'rename' && matches(operation.source)) && file.isReadonly) fail('EACCES', `文档只读：${file.name}`);
      }
    };
    const perform = async (operation: Omit<WorkspaceFileOperation, 'root'>) => {
      checkBuffers(operation);
      await verifyReads([operation.source, ...(operation.target ? [operation.target] : [])]);
      const next = new Map(saved);
      const observations = new Map<string, Uint8Array | null>();
      const caseRename = operation.kind === 'rename' && fold(operation.source) === fold(operation.target!);
      if (operation.kind === 'delete' || operation.kind === 'rename') {
        for (const path of saved.keys()) if (under(path, operation.source)) {
          if (caseRename) next.delete(path); else host.remember(next, path, null);
        }
      }
      if (operation.target) {
        for (const path of saved.keys()) if (under(path, operation.target)) {
          if (caseRename && under(path, operation.source)) continue;
          const origin = operation.source + path.slice(operation.target.length);
          if ((await host.entry(origin, context))?.kind === 'directory') { next.delete(path); continue; }
          const bytes = await host.bytes(origin, context); observations.set(origin, bytes);
          host.remember(next, path, bytes);
        }
        if (operation.kind === 'rename') for (const [path, bytes] of saved) if (under(path, operation.source)) {
          host.remember(next, operation.target + path.slice(operation.source.length), bytes);
        }
      }
      const current = () => checkBuffers(operation);
      // Validate read ownership after recovery staging, immediately before the transaction mutates.
      const validation = registerWorkspaceFileParticipant(async (_operation, perform, operationToken) => {
        if (operationToken === token) {
          await verifyReads([operation.source, ...(operation.target ? [operation.target] : [])]);
          for (const [path, baseline] of observations) if (!equal(baseline, await host.bytes(path, context))) fail('EBUSY', `复制来源已变化：${path}`);
        }
        await perform();
      });
      try { await performCodeWorkspaceFileOperation({ ...operation, root: host.root }, current, token); }
      finally { validation.dispose(); }
      host.assert(context);
      saved.clear(); for (const [path, bytes] of next) saved.set(path, bytes);
    };
    const existing = await host.entry(source, context);
    if (!binary) {
      const opts = options(call.args[1], call.method === 'rm' ? ['recursive', 'force'] : []);
      if (!existing) { if (call.method === 'rm' && opts.force) return; fail('ENOENT', `Path not found: ${source}`); }
      if (call.method === 'unlink' && existing.kind === 'directory') fail('EISDIR', 'unlink requires a file');
      if (call.method === 'rmdir' && existing.kind !== 'directory') fail('ENOTDIR', 'rmdir requires a directory');
      if (call.method === 'rm' && existing.kind === 'directory' && !opts.recursive) fail('ERR_FS_EISDIR', 'Directory removal requires recursive: true');
      if (call.method === 'rmdir' && (await Fs.list(existing)).length) fail('ENOTEMPTY', 'Directory is not empty');
      await perform({ kind: 'delete', source, recursive: !!opts.recursive }); return;
    }
    if (!existing) fail('ENOENT', `Path not found: ${source}`);
    const destination = await host.entry(target!, context);
    const same = fold(source) === fold(target!);
    if (call.method === 'copyFile') {
      const mode = call.args[2] ?? 0;
      if (typeof mode !== 'number' || !Number.isInteger(mode) || mode < 0) fail('EINVAL', 'Invalid copyFile mode');
      if (mode > 3) fail('ENOSYS', 'Forced copy-on-write or unknown copy flags are unavailable');
      if (existing.kind === 'directory' || destination?.kind === 'directory') fail('EISDIR', 'copyFile requires files');
      if (destination && (mode & 1)) fail('EEXIST', 'Copy destination already exists');
      if (same) return;
      await perform({ kind: 'copy', source, target: target!, overwrite: !(mode & 1) }); return;
    }
    if (call.method === 'rename') {
      if (same && source === target) return;
      if (destination && !same) {
        if (existing.kind !== destination.kind) fail(Fs.getPlatform() === 'node' && /^[A-Za-z]:/.test(host.root.path || '') ? 'EPERM' : existing.kind === 'file' ? 'EISDIR' : 'ENOTDIR', 'Rename source and destination types differ');
        if (destination.kind === 'directory' && (await Fs.list(destination)).length) fail('ENOTEMPTY', 'Rename destination directory is not empty');
      }
      if (under(target!, source) && !same || under(source, target!) && !same) fail('EINVAL', 'Rename paths cannot contain each other');
      await perform({ kind: 'rename', source, target: target!, overwrite: true }); return;
    }
    const opts = options(call.args[2], ['recursive', 'force', 'errorOnExist']);
    if (same || under(target!, source)) fail('ERR_FS_CP_EINVAL', 'Copy destination cannot be the source or its descendant');
    if (existing.kind === 'directory' && !opts.recursive) fail('ERR_FS_EISDIR', 'Directory copy requires recursive: true');
    const force = opts.force !== false;
    const plan: { source: string; target: string; directory: boolean }[] = [];
    let count = 0;
    const visit = async (from: string, to: string, depth = 0, selected = true) => {
      if (++count > 4096 || depth > 32) fail('EFBIG', 'Script copy exceeds 4096 entries or 32 levels');
      const entry = await host.entry(from, context), dest = await host.entry(to, context);
      if (!entry) fail('ENOENT', `Copy source vanished: ${from}`);
      if (entry.kind === 'directory') {
        if (dest?.kind === 'file') fail('ERR_FS_CP_DIR_TO_NON_DIR', 'Cannot copy a directory onto a file');
        if (selected) plan.push({ source: from, target: to, directory: !!dest });
        for (const child of await Fs.list(entry)) await visit(from + '/' + child.name, to + '/' + child.name, depth + 1, selected && !!dest);
      } else {
        if (dest?.kind === 'directory') fail('ERR_FS_CP_NON_DIR_TO_DIR', 'Cannot copy a file onto a directory');
        if (dest && !force) { if (opts.errorOnExist) fail('ERR_FS_CP_EEXIST', 'Copy destination already exists'); return; }
        if (selected) plan.push({ source: from, target: to, directory: false });
      }
    };
    await visit(source, target!);
    await verifyReads([source, target!]);
    const ensureDirectory = async (path: string) => {
      let parent = host.root;
      let relative = '';
      for (const part of path.split('/').filter(Boolean)) {
        host.assert(context);
        relative += (relative ? '/' : '') + part;
        const child = await host.entry(relative, context);
        if (child?.kind === 'file') fail('ENOTDIR', 'Expected a copy destination directory');
        parent = child ?? await Fs.mkdir(parent, part);
        host.assert(context);
      }
    };
    for (const item of plan) {
      if (item.directory) await ensureDirectory(item.target);
      else {
        await ensureDirectory(item.target.split('/').slice(0, -1).join('/'));
        await perform({ kind: 'copy', source: item.source, target: item.target, overwrite: force });
      }
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('workspace-files-changed'));
  }).catch(rethrow);
}
