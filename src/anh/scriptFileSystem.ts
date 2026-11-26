/** ANH script host. Node-shaped async calls use the real Web/Android workspace filesystem. */
import type {
  ScriptFileSystemHandler,
  ScriptHostCallContext,
} from '@anh/compat-core/script-filesystem';
import { Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { codeDocumentUri } from 'src/services/codeDocumentUri';
import { applyScriptFileMutation, isScriptFileMutation } from './scriptFileMutations';

const limit = 2 * 1024 * 1024;
function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}
const equal = (a: Uint8Array | null, b: Uint8Array | null) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((byte, i) => byte === b[i]));
function options(value: unknown, allowed: string[]) {
  const result: Record<string, unknown> =
    typeof value === 'string'
      ? { encoding: value }
      : value == null
        ? {}
        : (value as Record<string, unknown>);
  if (typeof result !== 'object' || Array.isArray(result))
    fail('EINVAL', 'Invalid filesystem options');
  for (const key of Object.keys(result))
    if (!allowed.includes(key)) fail('ENOSYS', `Unsupported filesystem option: ${key}`);
  return result;
}
function encoding(value: unknown, fallback: string | null) {
  if (value === undefined || value === null) return fallback;
  if (value !== 'utf8' && value !== 'utf-8')
    fail('ENOSYS', 'Lite script filesystem supports UTF-8 or binary data');
  return 'utf8';
}

export function createAnhScriptFileSystem(): ScriptFileSystemHandler {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  const sessions = new WeakMap<object, Map<string, Uint8Array | null>>();
  const queues = new WeakMap<object, Promise<unknown>>();
  const assert = (context: ScriptHostCallContext) => {
    context.assertCurrent();
    if (!root || !folder || store.state.rootEntry !== root || store.state.workspaceId !== id)
      fail('ECANCELED', '脚本工作区已切换或未打开');
  };
  function resource(value: unknown) {
    if (!folder || typeof value !== 'string' || !value || value.includes(String.fromCharCode(0)))
      fail('EINVAL', 'Expected a workspace file path');
    const path = value.replace(/\\/g, '/');
    if (/^[a-z][a-z\d+.-]*:/i.test(path) && !/^[a-z]:\//i.test(path))
      fail('EACCES', 'Use a filesystem path, not a URI');
    const base = folder.uri.path.replace(/\/$/, '');
    const isAbsolute = path.startsWith('/') || /^[a-z]:\//i.test(path);
    // Browser OPFS roots use relative fsPath strings; accept those original activeDoc paths too.
    const browserBase = folder.uri.fsPath.replace(/\\/g, '/').replace(/^\//, '').replace(/\/$/, '');
    const uri = isAbsolute
      ? Uri.file(path)
      : path === browserBase || path.startsWith(browserBase + '/')
        ? Uri.file('/' + path)
        : Uri.joinPath(folder.uri, path);
    const insensitive = /^\/[a-z]:/i.test(base),
      normalize = (v: string) => (insensitive ? v.toLowerCase() : v);
    if (
      uri.authority !== folder.uri.authority ||
      (normalize(uri.path) !== normalize(base) &&
        !normalize(uri.path).startsWith(normalize(base) + '/'))
    )
      fail('EACCES', 'Script path is outside the current workspace');
    const relative = uri.path.slice(base.length).replace(/^\//, '');
    if (
      path.split('/').some((part) => part === '..') ||
      relative.split('/').some((part) => part === '.' || part === '..')
    )
      fail('EACCES', 'Parent directory traversal is unavailable');
    return { uri, relative };
  }
  async function entry(path: string, context: ScriptHostCallContext) {
    assert(context);
    if (Fs.getPlatform() === 'node') {
      const fs = await import('node:fs/promises'),
        paths = await import('node:path');
      const physicalRoot = await fs.realpath(root!.path!);
      let candidate = paths.resolve(root!.path!, path);
      for (;;) {
        try {
          const physical = await fs.realpath(candidate),
            relative = paths.relative(physicalRoot, physical);
          if (
            relative === '..' ||
            relative.startsWith('..' + paths.sep) ||
            paths.isAbsolute(relative)
          )
            fail('EACCES', 'Script path resolves outside the current workspace');
          const expected = paths.resolve(physicalRoot, paths.relative(root!.path!, candidate));
          const normalize = (value: string) => (paths.sep === '\\' ? value.toLowerCase() : value);
          if (normalize(physical) !== normalize(expected))
            fail('EACCES', 'Script filesystem aliases are unavailable');
          break;
        } catch (error) {
          if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT')
            throw error;
          const parent = paths.dirname(candidate);
          if (parent === candidate) throw error;
          candidate = parent;
        }
      }
      assert(context);
    }
    const result = path ? await resolveProjectEntry(root!, path) : root!;
    assert(context);
    return result;
  }
  async function bytes(path: string, context: ScriptHostCallContext) {
    const file = await entry(path, context);
    if (!file) return null;
    if (file.kind !== 'file') fail('EISDIR', 'Expected a file');
    const stat = await Fs.stat(file);
    assert(context);
    if ((stat.size ?? 0) > limit) fail('EFBIG', 'Script file exceeds 2 MiB');
    const data = new Uint8Array(await (await Fs.getBlob(file)).arrayBuffer());
    assert(context);
    if (data.byteLength > limit) fail('EFBIG', 'Script file exceeds 2 MiB');
    return data;
  }
  function remember(
    baselines: Map<string, Uint8Array | null>,
    path: string,
    data: Uint8Array | null,
    commit = true,
  ) {
    const total =
      [...baselines].reduce(
        (sum, [key, value]) => sum + (key === path ? 0 : (value?.byteLength ?? 0)),
        0,
      ) + (data?.byteLength ?? 0);
    if ((!baselines.has(path) && baselines.size >= 64) || total > 8 * 1024 * 1024)
      fail('EFBIG', 'Script read baseline limit exceeded');
    if (commit) baselines.set(path, data);
  }
  const execute: ScriptFileSystemHandler = async (call, context) => {
    assert(context);
    if (
      !call ||
      (!['readFile', 'writeFile', 'appendFile', 'stat', 'readdir', 'mkdir', 'access'].includes(call.method) && !isScriptFileMutation(call.method)) ||
      !Array.isArray(call.args)
    )
      fail('ENOSYS', 'Unsupported script filesystem operation');
    const { uri, relative } = resource(call.args[0]);
    let baselines = sessions.get(context.session);
    if (!baselines) {
      baselines = new Map();
      sessions.set(context.session, baselines);
    }
    const saved = baselines;
    if (isScriptFileMutation(call.method)) return applyScriptFileMutation(call, context, saved, {
      root: root!, resource, entry, bytes, assert, remember,
    });
    if (call.method === 'readFile') {
      const opts = options(call.args[1], ['encoding', 'flag']);
      if (opts.flag !== undefined && opts.flag !== 'r')
        fail('ENOSYS', 'readFile supports only flag r');
      const text = encoding(opts.encoding, null);
      const data = await bytes(relative, context);
      if (!data) fail('ENOENT', `File not found: ${relative}`);
      remember(saved, relative, data);
      return text ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(data) : Array.from(data);
    }
    if (call.method === 'stat' || call.method === 'access') {
      if (call.method === 'access' && call.args[1] !== undefined && call.args[1] !== 0)
        fail('ENOSYS', 'access supports F_OK only');
      if (call.method === 'stat') {
        const opts = options(call.args[1], ['bigint']);
        if (opts.bigint) fail('ENOSYS', 'BigInt filesystem stats are unavailable');
      }
      const file = await entry(relative, context);
      if (!file) fail('ENOENT', `File not found: ${relative}`);
      const stat = await Fs.stat(file);
      assert(context);
      if (call.method === 'stat' && Fs.getPlatform() === 'node') {
        const fs = await import('node:fs/promises'),
          native = await fs.stat(file.path!);
        assert(context);
        return {
          type: native.isDirectory() ? 2 : 1,
          size: native.size,
          mtimeMs: native.mtimeMs,
          ctimeMs: native.ctimeMs,
          atimeMs: native.atimeMs,
          birthtimeMs: native.birthtimeMs,
          mode: native.mode,
          nlink: native.nlink,
        };
      }
      return call.method === 'access'
        ? undefined
        : {
            type: stat.kind === 'directory' ? 2 : 1,
            size: stat.size ?? 0,
            mtimeMs: stat.modified ?? 0,
          };
    }
    if (call.method === 'readdir') {
      const opts = options(call.args[1], ['encoding', 'withFileTypes']);
      encoding(opts.encoding, 'utf8');
      if (opts.withFileTypes !== undefined && typeof opts.withFileTypes !== 'boolean')
        fail('EINVAL', 'Invalid withFileTypes');
      const directory = await entry(relative, context);
      if (!directory) fail('ENOENT', `Directory not found: ${relative}`);
      if (directory.kind !== 'directory') fail('ENOTDIR', 'Expected a directory');
      const children =
        Fs.getPlatform() === 'node'
          ? (
              await (
                await import('node:fs/promises')
              ).readdir(directory.path!, { withFileTypes: true })
            ).map((child) => ({
              name: child.name,
              type: child.isSymbolicLink() ? 64 : child.isDirectory() ? 2 : 1,
            }))
          : (await Fs.list(directory)).map((child) => ({
              name: child.name,
              type: child.kind === 'directory' ? 2 : 1,
            }));
      assert(context);
      if (children.length > 4096) fail('EFBIG', 'Script directory listing limit exceeded');
      return children.map((child) =>
        opts.withFileTypes ? { name: child.name, type: child.type } : child.name,
      );
    }
    if (call.method === 'mkdir') {
      const opts = options(call.args[1], ['recursive']);
      if (opts.recursive !== undefined && typeof opts.recursive !== 'boolean')
        fail('EINVAL', 'Invalid recursive option');
      return withWorkspaceMutation(async () => {
        assert(context);
        const existing = await entry(relative, context);
        if (existing) {
          if (existing.kind !== 'directory' || !opts.recursive)
            fail('EEXIST', 'Path already exists');
          return undefined;
        }
        const parts = relative.split('/');
        let parent = root!,
          first: string | undefined;
        for (let i = 0; i < parts.length; i++) {
          const child = (await Fs.list(parent)).find((child) => child.name === parts[i]);
          assert(context);
          if (child) {
            if (child.kind !== 'directory') fail('ENOTDIR', 'Expected a directory');
            parent = child;
          } else {
            if (!opts.recursive && i < parts.length - 1)
              fail('ENOENT', 'Parent directory not found');
            assert(context);
            parent = await Fs.mkdir(parent, parts[i]!);
            assert(context);
            first ??= Uri.joinPath(folder!.uri, ...parts.slice(0, i + 1)).fsPath;
          }
        }
        window.dispatchEvent(new CustomEvent('workspace-files-changed'));
        return opts.recursive ? first : undefined;
      });
    }
    const opts = options(call.args[2], ['encoding', 'flag']);
    encoding(opts.encoding, 'utf8');
    const flag = opts.flag ?? (call.method === 'appendFile' ? 'a' : 'w');
    if (typeof flag !== 'string' || !['w', 'wx', 'a', 'ax'].includes(flag))
      fail('ENOSYS', 'Unsupported write flag');
    const input = call.args[1];
    const data =
      typeof input === 'string'
        ? new TextEncoder().encode(input)
        : Array.isArray(input) &&
            input.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
          ? new Uint8Array(input as number[])
          : fail('EINVAL', 'Expected text or Uint8Array');
    if (data.byteLength > limit) fail('EFBIG', 'Script write exceeds 2 MiB');
    return withWorkspaceMutation(async () => {
      assert(context);
      if (!relative) fail('EISDIR', 'Cannot write the workspace directory');
      const before = await bytes(relative, context);
      if (flag.endsWith('x') && before !== null) fail('EEXIST', 'File already exists');
      if (saved.has(relative) && !equal(saved.get(relative)!, before))
        fail('EBUSY', '文件在脚本读取后已被修改，请重新运行');
      const append = flag.startsWith('a');
      const next = append ? new Uint8Array((before?.length ?? 0) + data.length) : data;
      if (append) {
        if (before) next.set(before);
        next.set(data, before?.length ?? 0);
      }
      if (next.length > limit) fail('EFBIG', 'Script write exceeds 2 MiB');
      const openFiles = () =>
        store.state.openFiles.filter((file) => codeDocumentUri(file).toString() === uri.toString());
      const check = () => {
        assert(context);
        if (openFiles().some((file) => file.isReadonly)) fail('EACCES', 'File is read-only');
        if (
          openFiles().some((file) => file.content !== (file.savedContent ?? file.content)) ||
          workspace.textDocuments.some(
            (doc) => doc.uri.toString() === uri.toString() && doc.isDirty,
          )
        )
          fail('EBUSY', '正文有未保存的编辑，请先保存后运行脚本');
      };
      check();
      let text: string | undefined;
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(next);
      } catch {
        if (openFiles().length)
          fail('EINVAL', 'Cannot replace an open text document with non-UTF-8 bytes');
      }
      const parts = relative.split('/'),
        name = parts.pop()!;
      const parent: FsEntry | null = parts.length ? await entry(parts.join('/'), context) : root;
      if (!parent) fail('ENOENT', 'Parent directory not found');
      if (parent.kind !== 'directory') fail('ENOTDIR', 'Expected a directory');
      if (!equal(before, await bytes(relative, context))) fail('EBUSY', '文件在脚本写入前已被修改');
      check();
      remember(saved, relative, next, false);
      await Fs.writeBinary(parent, name, next);
      assert(context);
      saved.set(relative, next);
      if (text !== undefined)
        for (const file of openFiles()) {
          file.content = text;
          store.markFileSaved(file, text);
          getMonacoDocument(file, /\.(md|markdown)$/i.test(file.name) ? 'markdown' : 'plaintext');
        }
      window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      return undefined;
    });
  };
  return (call, context) => {
    const previous = queues.get(context.session) ?? Promise.resolve();
    const task = previous.then(() => execute(call, context));
    queues.set(context.session, task.catch(() => undefined));
    return task;
  };
}
