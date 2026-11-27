import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as native from 'node:fs/promises';
import { Blob as NodeBlob } from 'node:buffer';
import { join, posix } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import sample from '../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/05-async-file-edit.js?raw';
import transactionSample from '../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/06-file-transactions.js?raw';
import type { FsEntry } from '../src/services/filesystem';
import type { ScriptHostCallContext } from '@anh/compat-core/script-filesystem';
const state = vi.hoisted(() => ({
  rootEntry: null as FsEntry | null,
  workspaceId: '',
  openFiles: [] as {
    path: string;
    name: string;
    content: string;
    savedContent: string;
    isReadonly?: boolean;
  }[],
  documents: [] as { uri: { toString(): string }; isDirty: boolean }[],
  beforeBlob: undefined as (() => void) | undefined,
  platform: 'node',
  refresh: vi.fn(),
}));
vi.mock('src/stores/workspace', () => ({
  useWorkspaceStore: () => ({
    state,
    markFileSaved: (file: (typeof state.openFiles)[number], text: string) => {
      file.savedContent = text;
    },
    closeFile: (path: string) => { const index = state.openFiles.findIndex(file => file.path === path); if (index >= 0) state.openFiles.splice(index, 1); },
  }),
}));
vi.mock('monaco-editor', () => ({}));
vi.mock('src/services/storage', () => ({
  storage: { get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve() },
}));
vi.mock('src/services/codeApi', () => {
  class Uri {
    readonly authority = '';
    readonly scheme = 'file';
    constructor(readonly path: string) {}
    get fsPath() {
      return fileURLToPath(this.toString());
    }
    toString() {
      return new URL('file://' + this.path).href;
    }
    static file(path: string) {
      return new Uri(decodeURIComponent(pathToFileURL(path).pathname));
    }
    static joinPath(uri: Uri, ...paths: string[]) {
      return new Uri(posix.join(uri.path, ...paths));
    }
  }
  return {
    Uri,
    workspace: {
      get workspaceFolders() {
        return state.rootEntry ? [{ uri: Uri.file(state.rootEntry.path!) }] : [];
      },
      get textDocuments() {
        return state.documents;
      },
    },
  };
});
vi.mock('src/services/codeDocumentUri', async () => {
  const { Uri } = await import('src/services/codeApi');
  return { codeDocumentUri: (file: { path: string }) => Uri.file(file.path) };
});
vi.mock('src/services/monacoDocuments', () => ({
  getMonacoDocument: (...args: unknown[]) => state.refresh(...args),
}));
vi.mock('src/services/filesystem', async () => {
  const node = await import('../src/services/filesystem/adapters/node');
  return {
    default: {
      ...node,
      getPlatform: () => state.platform,
      getBlob: async (entry: FsEntry) => {
        const blob = await node.getBlob(entry);
        state.beforeBlob?.();
        return blob;
      },
    },
  };
});
import { createAnhScriptFileSystem } from '../src/anh/scriptFileSystem';
import { createScriptFileSystemApi } from '@anh/compat-core/script-filesystem';
import { ScriptSandbox } from '../src/anh/scriptSandbox';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import Fs from '../src/services/filesystem';
import { registerAnhFileOperations } from '../src/anh/fileOperations';
import { readTrackingDatabase, TRACKING_DIR } from '../src/services/trackingDatabase';
import { createTrackedMetadata, buildWritingFileSummary, type DatabaseConfig, type IDatabaseBackend } from '@anh/compat-core';
const codeSource = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = await import(codeSource + 'JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(codeSource + 'SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
let directory: string, module: QuickJSWASMModule;
const sandboxes: ScriptSandbox[] = [];
beforeAll(async () => {
  module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
});
beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('window', new EventTarget());
  directory = await native.mkdtemp(join(tmpdir(), 'anh-script-fs-'));
  state.rootEntry = { kind: 'directory', name: 'Book', path: directory };
  state.workspaceId = directory;
  state.openFiles = [];
  state.documents = [];
  state.beforeBlob = undefined;
  state.platform = 'node';
  state.refresh.mockClear();
});
afterEach(async () => {
  for (const sandbox of sandboxes.splice(0)) sandbox.dispose();
  await native.rm(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function fixture() {
  let valid = true;
  const context: ScriptHostCallContext = {
    session: {},
    assertCurrent() {
      if (!valid) throw new Error('request expired');
    },
  };
  const handler = createAnhScriptFileSystem();
  const call = (method: Parameters<typeof handler>[0]['method'], ...args: unknown[]) =>
    handler({ method, args }, context);
  return {
    call,
    handler,
    context,
    invalidate: () => {
      valid = false;
    },
  };
}
describe('original async Node filesystem calls in the Lite workspace', () => {
  it('runs the unchanged Code file-edit sample through actual QuickJS, reads disk and refreshes a clean open document', async () => {
    const path = join(directory, '正文.md'),
      original = '\ufeff# 灵感\r\n手机记录😀';
    await native.writeFile(path, original);
    state.openFiles.push({ path, name: '正文.md', content: original, savedContent: original });
    const f = fixture();
    const sandbox = new ScriptSandbox(
      module,
      [{ path: 'edit.js', code: sample }],
      () => {},
      500,
      (call) => {
        if (call.method === 'mcp') throw new Error('unexpected mcp call');
        return f.handler(call, f.context);
      },
    );
    sandboxes.push(sandbox);
    const result = await sandbox.executeAsync({
      type: 'run',
      path: 'edit.js',
      context: { activeDoc: { fullPath: path, name: '正文.md' } },
      args: { text: '\r\n回家继续' },
    });
    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ fileName: '正文.md', text: original + '\r\n回家继续' });
    expect(await native.readFile(path, 'utf8')).toBe(original + '\r\n回家继续');
    expect(state.openFiles[0]?.content).toBe(original + '\r\n回家继续');
    expect(state.openFiles[0]?.savedContent).toBe(state.openFiles[0]?.content);
    expect(state.refresh).toHaveBeenCalledOnce();
  });
  it('shares the facade with native Node while preserving Buffers, Stats, encodings and other native arguments', async () => {
    const fs = createScriptFileSystemApi((method, args) =>
      Reflect.apply(native[method], native, args),
    );
    const path = join(directory, 'native.txt');
    await fs.promises.writeFile(path, 'e9', 'hex');
    const buffer = await fs.promises.readFile(path);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect((buffer as Buffer).toString('hex')).toBe('e9');
    expect(await fs.promises.readFile(path, 'latin1')).toBe('é');
    expect(
      ((await fs.promises.stat(path)) as Awaited<ReturnType<typeof native.stat>>).isFile(),
    ).toBe(true);
  });
  it('supports binary read/write, append, stat and Dirents without converting bytes to text', async () => {
    const f = fixture(),
      fs = createScriptFileSystemApi((method, args) => f.call(method, ...args), true);
    await fs.promises.writeFile('data.bin', new Uint8Array([0, 255, 128]));
    await fs.promises.appendFile('data.bin', new Uint8Array([13, 10]));
    expect(await fs.promises.readFile('data.bin')).toEqual(new Uint8Array([0, 255, 128, 13, 10]));
    expect(await fs.promises.mkdir('ideas/mobile', { recursive: true })).toBe(
      join(directory, 'ideas'),
    );
    expect(await fs.promises.mkdir('ideas/mobile', { recursive: true })).toBeUndefined();
    await expect(fs.promises.mkdir('ideas')).rejects.toMatchObject({ code: 'EEXIST' });
    const entries = (await fs.promises.readdir('.', { withFileTypes: true })) as {
      name: string;
      isDirectory(): boolean;
      isFile(): boolean;
    }[];
    expect(entries.find((entry) => entry.name === 'ideas')?.isDirectory()).toBe(true);
    expect(entries.find((entry) => entry.name === 'data.bin')?.isFile()).toBe(true);
    const stat = (await fs.promises.stat('data.bin')) as {
      size: number;
      isFile(): boolean;
      mtime: Date;
    };
    expect(stat.size).toBe(5);
    expect(stat.isFile()).toBe(true);
    expect(stat.mtime).toBeInstanceOf(Date);
    await Promise.all([
      fs.promises.appendFile('queued.txt', 'a'),
      fs.promises.appendFile('queued.txt', 'b'),
    ]);
    expect(await native.readFile(join(directory, 'queued.txt'), 'utf8')).toBe('ab');
    await fs.promises.access('data.bin');
    await expect(fs.promises.access('missing')).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('refuses dirty text buffers, read-only tabs and binary replacement of an open text document', async () => {
    const path = join(directory, '正文.md');
    await native.writeFile(path, 'disk');
    const file = {
      path,
      name: '正文.md',
      content: 'phone unsaved',
      savedContent: 'disk',
      isReadonly: false,
    };
    state.openFiles.push(file);
    const f = fixture();
    await expect(f.call('writeFile', path, 'replacement')).rejects.toMatchObject({ code: 'EBUSY' });
    file.content = 'disk';
    file.isReadonly = true;
    await expect(f.call('writeFile', path, 'replacement')).rejects.toMatchObject({
      code: 'EACCES',
    });
    file.isReadonly = false;
    await expect(f.call('writeFile', path, [255])).rejects.toMatchObject({ code: 'EINVAL' });
    state.documents.push({ uri: { toString: () => pathToFileURL(path).href }, isDirty: true });
    await expect(f.call('writeFile', path, 'replacement')).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await native.readFile(path, 'utf8')).toBe('disk');
  });
  it('rejects a read-modify-write conflict and keeps exclusive writes and missing-parent semantics', async () => {
    const f = fixture();
    await native.writeFile(join(directory, 'a.md'), 'before');
    expect(await f.call('readFile', 'a.md', 'utf8')).toBe('before');
    await native.writeFile(join(directory, 'a.md'), 'external');
    await expect(f.call('writeFile', 'a.md', 'stale')).rejects.toMatchObject({ code: 'EBUSY' });
    await expect(f.call('appendFile', 'a.md', 'stale')).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await native.readFile(join(directory, 'a.md'), 'utf8')).toBe('external');
    await expect(f.call('writeFile', 'a.md', 'x', { flag: 'wx' })).rejects.toMatchObject({
      code: 'EEXIST',
    });
    await expect(f.call('writeFile', 'missing/new.md', 'x')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await f.call('writeFile', 'new.md', 'created', { flag: 'wx' });
    expect(await native.readFile(join(directory, 'new.md'), 'utf8')).toBe('created');
  });
  it('cancels a queued write before it enters the shared workspace mutation gate', async () => {
    const f = fixture();
    await native.writeFile(join(directory, 'a.md'), 'disk');
    let release: (() => void) | undefined;
    const blocking = withWorkspaceMutation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const writing = f.call('writeFile', 'a.md', 'late'),
      rejected = expect(writing).rejects.toThrow(/expired/);
    f.invalidate();
    release!();
    await blocking;
    await rejected;
    expect(await native.readFile(join(directory, 'a.md'), 'utf8')).toBe('disk');
  });
  it.each(['workspace', 'request', 'leave-and-return'] as const)(
    'cannot write when %s changes during an asynchronous read',
    async (reason) => {
      const f = fixture(),
        root = state.rootEntry;
      await native.writeFile(join(directory, 'a.md'), 'disk');
      state.beforeBlob = () => {
        if (reason === 'workspace') state.rootEntry = { ...root! };
        else if (reason === 'request') f.invalidate();
        else {
          state.rootEntry = { ...root! };
          state.workspaceId += '-generation';
          state.rootEntry = root;
        }
      };
      await expect(f.call('writeFile', 'a.md', 'late')).rejects.toThrow(/切换|expired/);
      expect(await native.readFile(join(directory, 'a.md'), 'utf8')).toBe('disk');
    },
  );
  it('refuses path escape, file URIs, symlinks outside the root, unknown operations and unsupported options', async () => {
    const f = fixture();
    for (const path of [
      '../outside.md',
      join(directory, '..', 'outside.md'),
      'file:///outside.md',
      'https://example.org/file',
    ])
      await expect(f.call('writeFile', path, 'x')).rejects.toMatchObject({ code: 'EACCES' });
    const outside = await native.mkdtemp(join(tmpdir(), 'anh-script-outside-'));
    try {
      await native.writeFile(join(outside, 'secret.md'), 'outside');
      await native.symlink(outside, join(directory, 'linked'), 'junction');
      await expect(f.call('readFile', 'linked/secret.md', 'utf8')).rejects.toMatchObject({
        code: 'EACCES',
      });
    } finally {
      await native.rm(join(directory, 'linked'), { force: true });
      await native.rm(outside, { recursive: true, force: true });
    }
    await expect(f.call('readFile', 'a.md', 'latin1')).rejects.toMatchObject({ code: 'ENOSYS' });
    await expect(f.call('mkdir', 'dir', { mode: 0o700 })).rejects.toMatchObject({ code: 'ENOSYS' });
    await expect(f.call('access', '.', 2)).rejects.toMatchObject({ code: 'ENOSYS' });
  });
  it('bounds file reads and writes before mutation', async () => {
    const f = fixture();
    await native.writeFile(join(directory, 'large'), new Uint8Array(2 * 1024 * 1024 + 1));
    await expect(f.call('readFile', 'large')).rejects.toMatchObject({ code: 'EFBIG' });
    await expect(f.call('writeFile', 'new', 'x'.repeat(2 * 1024 * 1024 + 1))).rejects.toMatchObject(
      { code: 'EFBIG' },
    );
    await expect(native.stat(join(directory, 'new'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('does not invent unavailable Web/Android creation timestamps and preserves native symbolic-link Dirents', async () => {
    const f = fixture(),
      fs = createScriptFileSystemApi((method, args) => f.call(method, ...args), true);
    await native.writeFile(join(directory, 'a.md'), 'disk');
    state.platform = 'web';
    const stat = (await fs.promises.stat('a.md')) as {
      mtime: Date;
      ctime?: Date;
      ctimeMs?: number;
    };
    expect(stat.mtime).toBeInstanceOf(Date);
    expect(stat.ctime).toBeUndefined();
    expect(stat.ctimeMs).toBeUndefined();
    state.platform = 'node';
    await native.mkdir(join(directory, 'inside'));
    await native.writeFile(join(directory, 'inside', 'a.md'), 'inside');
    await native.symlink(join(directory, 'inside'), join(directory, 'alias'), 'junction');
    const listing = (await fs.promises.readdir('.', { withFileTypes: true })) as {
      name: string;
      isSymbolicLink(): boolean;
      isFile(): boolean;
    }[];
    expect(listing.find((item) => item.name === 'alias')?.isSymbolicLink()).toBe(true);
    expect(listing.find((item) => item.name === 'alias')?.isFile()).toBe(false);
    await expect(fs.promises.readFile('alias/a.md', 'utf8')).rejects.toMatchObject({
      code: 'EACCES',
    });
  });
});


describe('Code script resource transactions', () => {
  it('runs the unchanged resource sample in real QuickJS and matches native Node output and bytes', async () => {
    const f = fixture(), sandbox = new ScriptSandbox(module, [{ path: 'transactions.js', code: transactionSample }], () => {}, 1000, call => {
      if (call.method === 'mcp') throw new Error('unexpected mcp call');
      return f.handler(call, f.context);
    });
    sandboxes.push(sandbox);
    const liteDir = join(directory, 'lite'), nativeDir = join(directory, 'native');
    const result = await sandbox.executeAsync({ type: 'run', path: 'transactions.js', context: {}, args: { directory: liteDir } });
    expect(result.error).toBeUndefined();
    const nativeModule = 'data:text/javascript;base64,' + Buffer.from(transactionSample).toString('base64');
    const { run } = await import(/* @vite-ignore */ nativeModule) as { run: (ctx: { fs: unknown }, args: { directory: string }) => Promise<unknown> };
    const nativeFs = await import('node:fs');
    expect(result.value).toEqual(await run({ fs: nativeFs }, { directory: nativeDir }));
    for (const name of ['novel.md', 'merged/asset.bin', 'merged/keep.txt']) expect(await native.readFile(join(liteDir, name))).toEqual(await native.readFile(join(nativeDir, name)));
  });
  it('merges cp directories, retains unrelated files, and implements force/errorOnExist and missing-parent behavior', async () => {
    const f = fixture();
    await native.mkdir(join(directory, 'source/nested'), { recursive: true }); await native.mkdir(join(directory, 'target'));
    await native.writeFile(join(directory, 'source/a'), 'new'); await native.writeFile(join(directory, 'source/nested/b'), 'b');
    await native.writeFile(join(directory, 'target/a'), 'old'); await native.writeFile(join(directory, 'target/keep'), 'keep');
    await f.call('cp', 'source', 'target', { recursive: true, force: false });
    expect(await native.readFile(join(directory, 'target/a'), 'utf8')).toBe('old'); expect(await native.readFile(join(directory, 'target/nested/b'), 'utf8')).toBe('b');
    await expect(f.call('cp', 'source', 'target', { recursive: true, force: false, errorOnExist: true })).rejects.toMatchObject({ code: 'ERR_FS_CP_EEXIST' });
    await f.call('cp', 'source', 'target', { recursive: true }); expect(await native.readFile(join(directory, 'target/a'), 'utf8')).toBe('new');
    expect(await native.readFile(join(directory, 'target/keep'), 'utf8')).toBe('keep');
    await f.call('cp', 'source/a', 'new/deep/a'); expect(await native.readFile(join(directory, 'new/deep/a'), 'utf8')).toBe('new');
    await f.call('cp', 'source/nested', 'source', { recursive: true }); expect(await native.readFile(join(directory, 'source/b'), 'utf8')).toBe('b');
  });
  it('preserves the read baseline across rename, copy-overwrite and self-copy and rejects later external edits', async () => {
    const f = fixture(); await native.writeFile(join(directory, 'a'), 'a'); await native.writeFile(join(directory, 'target'), 'target');
    expect(await f.call('readFile', 'a', 'utf8')).toBe('a'); await f.call('rename', 'a', 'b'); await f.call('writeFile', 'b', 'b');
    expect(await f.call('readFile', 'target', 'utf8')).toBe('target'); await f.call('copyFile', 'b', 'target'); await f.call('writeFile', 'target', 'copied');
    await f.call('copyFile', 'b', 'b'); await native.writeFile(join(directory, 'b'), 'external');
    await expect(f.call('rename', 'b', 'late')).rejects.toMatchObject({ code: 'EBUSY' });
    await expect(f.call('unlink', 'b')).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await native.readFile(join(directory, 'b'), 'utf8')).toBe('external');
  });
  it('catches a stale script read after recovery staging without replacing external bytes', async () => {
    const f = fixture(); await native.writeFile(join(directory, 'a'), 'before'); await f.call('readFile', 'a', 'utf8');
    const copy = Fs.copy.bind(Fs); vi.spyOn(Fs, 'copy').mockImplementationOnce(async (...args) => {
      const result = await copy(...args); await native.writeFile(join(directory, 'a'), 'external'); return result;
    });
    await expect(f.call('rename', 'a', 'b')).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await native.readFile(join(directory, 'a'), 'utf8')).toBe('external'); await expect(native.stat(join(directory, 'b'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rejects directory misuse, nonempty destinations, exclusive copies and unsupported options', async () => {
    const f = fixture(); await native.writeFile(join(directory, 'a'), 'a'); await native.mkdir(join(directory, 'dir')); await native.writeFile(join(directory, 'dir/a'), 'a');
    await expect(f.call('unlink', 'dir')).rejects.toMatchObject({ code: 'EISDIR' });
    await expect(f.call('rmdir', 'a')).rejects.toMatchObject({ code: 'ENOTDIR' });
    await expect(f.call('rmdir', 'dir')).rejects.toMatchObject({ code: 'ENOTEMPTY' });
    await expect(f.call('rm', 'dir')).rejects.toMatchObject({ code: 'ERR_FS_EISDIR' });
    await expect(f.call('copyFile', 'a', 'a', 1)).rejects.toMatchObject({ code: 'EEXIST' });
    await expect(f.call('copyFile', 'a', 'other', 4)).rejects.toMatchObject({ code: 'ENOSYS' });
    await expect(f.call('copyFile', 'a', 'other', 2 ** 32)).rejects.toMatchObject({ code: 'ENOSYS' });
    await expect(f.call('copyFile', 'dir', 'other')).rejects.toMatchObject({ code: 'EISDIR' });
    await expect(f.call('cp', 'dir', 'other')).rejects.toMatchObject({ code: 'ERR_FS_EISDIR' });
    await expect(f.call('cp', 'dir', 'dir/sub', { recursive: true })).rejects.toMatchObject({ code: 'ERR_FS_CP_EINVAL' });
    await expect(f.call('cp', 'a', 'other', { preserveTimestamps: true })).rejects.toMatchObject({ code: 'ENOSYS' });
    await native.mkdir(join(directory, 'source')); await expect(f.call('rename', 'source', 'dir')).rejects.toMatchObject({ code: 'ENOTEMPTY' });
    await f.call('rm', 'missing', { force: true }); await expect(f.call('unlink', 'missing')).rejects.toMatchObject({ code: 'ENOENT' });
    await f.call('rm', 'dir', { recursive: true }); await f.call('rmdir', 'source');
  });
  it('keeps dirty sources during rename, protects dirty targets and closes clean deleted buffers', async () => {
    await native.writeFile(join(directory, 'a.md'), 'a'); await native.writeFile(join(directory, 'target.md'), 'target');
    const source = { path: join(directory, 'a.md'), name: 'a.md', content: 'unsaved', savedContent: 'a' };
    const target = { path: join(directory, 'target.md'), name: 'target.md', content: 'dirty', savedContent: 'target' };
    state.openFiles.push(source, target); const f = fixture();
    await expect(f.call('copyFile', 'a.md', 'target.md')).rejects.toMatchObject({ code: 'EBUSY' });
    await expect(f.call('unlink', 'target.md')).rejects.toMatchObject({ code: 'EBUSY' });
    await f.call('rename', 'a.md', 'moved.md'); expect(source.path.replace(/\\/g, '/')).toContain('moved.md'); expect(source.content).toBe('unsaved');
    target.content = target.savedContent; await f.call('unlink', 'target.md'); expect(state.openFiles).toEqual([source]);
  });
  it('rolls back failed moves, keeps read ownership usable and rejects canceled queued mutations', async () => {
    const f = fixture(); await native.writeFile(join(directory, 'a'), 'a'); await f.call('readFile', 'a', 'utf8');
    const move = Fs.move.bind(Fs); vi.spyOn(Fs, 'move').mockImplementationOnce(async (...args) => { await move(...args); throw new Error('move failed'); });
    await expect(f.call('rename', 'a', 'b')).rejects.toThrow('move failed'); expect(await native.readFile(join(directory, 'a'), 'utf8')).toBe('a');
    await f.call('writeFile', 'a', 'still usable');
    let release!: () => void; const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; })); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const task = f.call('unlink', 'a'), failed = expect(task).rejects.toThrow('expired'); f.invalidate(); release(); await gate; await failed;
    expect(await native.readFile(join(directory, 'a'), 'utf8')).toBe('still usable');
  });
  it('handles file-to-directory replacement after deletion and follows case-only renames', async () => {
    const f = fixture(); await native.writeFile(join(directory, 'target'), 'old'); await f.call('readFile', 'target', 'utf8'); await f.call('unlink', 'target');
    await native.mkdir(join(directory, 'source')); await native.writeFile(join(directory, 'source/a'), 'a');
    await f.call('cp', 'source', 'target', { recursive: true }); expect(await native.readFile(join(directory, 'target/a'), 'utf8')).toBe('a');
    await f.call('readFile', 'target/a', 'utf8'); await f.call('rename', 'target', 'TARGET'); await f.call('writeFile', 'TARGET/a', 'new');
    expect(await native.readFile(join(directory, 'TARGET/a'), 'utf8')).toBe('new');
  });
  it('rejects root replacement, outside destinations and symlink descendants before copying or deleting', async () => {
    const f = fixture(); await native.writeFile(join(directory, 'a'), 'a'); await native.mkdir(join(directory, 'source'));
    await native.symlink(directory, join(directory, 'source/link'), 'junction');
    await expect(f.call('cp', 'source', 'copy', { recursive: true })).rejects.toMatchObject({ code: 'EACCES' });
    await expect(f.call('rename', 'a', '../outside')).rejects.toMatchObject({ code: 'EACCES' });
    await expect(f.call('rm', '.', { recursive: true, force: true })).rejects.toMatchObject({ code: 'EACCES' });
    await expect(f.call('cp', 'a', '.', { recursive: true })).rejects.toMatchObject({ code: 'EACCES' });
    expect(await native.readFile(join(directory, 'a'), 'utf8')).toBe('a');
  });
});

describe.each(['json', 'sqlite'] as const)('script transactions reopen in the Code %s backend', format => {
  const uuid = 'ab123456-0000-4000-8000-123456789012', directoryId = 'cd123456-0000-4000-8000-123456789012';
  const backend = () => {
    const config = { backend: format, workspaceRoot: directory, sqlite: { enableWAL: false } };
    return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
  };
  async function seed() {
    await native.mkdir(join(directory, '.vscode'));
    await native.mkdir(join(directory, 'Chapters'));
    await native.writeFile(join(directory, '.vscode/settings.json'), `{ // Code settings stay intact\n "AndreaNovelHelper.database.backend": "${format}", }`);
    await native.writeFile(join(directory, 'Chapters/Start.md'), '\ufeff原稿\r\n');
    await native.writeFile(join(directory, 'Chapters/asset.bin'), new Uint8Array([0, 255, 13, 10]));
    const stats = { totalMillis: 1000, charsAdded: 30, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 1800, achievedMilestones: [20] };
    const metadata = { ...createTrackedMetadata({ uuid, filePath: join(directory, 'Chapters/Start.md'), size: 11, mtime: 1000, hash: 'original' }), writingStats: stats, futureField: { retained: true } };
    const code = backend(); await code.initialize();
    try {
      await code.saveFileMetadata(uuid, metadata); await code.savePathMapping(metadata.filePath, uuid);
      await code.saveWritingFileSummary(buildWritingFileSummary(uuid, metadata.filePath, stats));
      const folder = createTrackedMetadata({ uuid: directoryId, filePath: join(directory, 'Chapters'), size: 0, mtime: 1000, hash: '', isDirectory: true });
      await code.saveFileMetadata(directoryId, folder); await code.savePathMapping(folder.filePath, directoryId);
      await code.saveIndex({ futureIndex: 'kept' });
    } finally { await code.close(); }
    await native.mkdir(join(directory, 'novel-helper/comments'), { recursive: true });
    await native.writeFile(join(directory, 'novel-helper/comments/keep.json'), '{"untouched":true}');
    return metadata;
  }
  it('retains rename history, gives copied subtrees new identities and preserves merged destination identity', async () => {
    const initial = await seed(), registration = registerAnhFileOperations(), f = fixture();
    const settings = await native.readFile(join(directory, '.vscode/settings.json'));
    try {
      await f.call('readFile', 'Chapters/Start.md', 'utf8');
      await f.call('rename', 'Chapters', 'Moved');
      let code = backend(); await code.initialize();
      try {
        expect(await code.getUuidByPath(join(directory, 'Moved/Start.md'))).toBe(uuid);
        expect(await code.getUuidByPath(join(directory, 'Moved'))).toBe(directoryId);
        expect(await code.loadFileMetadata(uuid)).toMatchObject({ writingStats: initial.writingStats, futureField: initial.futureField });
        expect((await code.loadWritingFileSummary(uuid))?.path.replace(/\\/g, '/')).toContain('Moved/Start.md');
      } finally { await code.close(); }
      await f.call('cp', 'Moved', 'Copied', { recursive: true });
      const copied = (await readTrackingDatabase(state.rootEntry!)).snapshot;
      const copyId = copied.pathMappings['Copied/Start.md']!, copiedFolder = copied.pathMappings.Copied!;
      expect(copyId).toBeTruthy(); expect(copyId).not.toBe(uuid);
      expect(copiedFolder).toBeTruthy(); expect(copiedFolder).not.toBe(directoryId);
      expect(copied.files[copyId]?.writingStats).toBeUndefined(); expect(copied.files[copyId]?.futureField).toBeUndefined();
      expect(copied.fileSummaries[copyId]).toBeUndefined();
      await native.writeFile(join(directory, 'Copied/keep.txt'), 'unrelated');
      await f.call('cp', 'Moved', 'Copied', { recursive: true });
      const merged = (await readTrackingDatabase(state.rootEntry!)).snapshot;
      expect(merged.pathMappings.Copied).toBe(copiedFolder);
      expect(merged.pathMappings['Copied/Start.md']).not.toBe(copyId);
      expect(merged.files[copyId]).toBeUndefined();
      await f.call('rm', 'Moved', { recursive: true });
      code = backend(); await code.initialize();
      try {
        expect(await code.loadFileMetadata(uuid)).toBeNull(); expect(await code.loadWritingFileSummary(uuid)).toBeNull();
        expect(await code.loadFileMetadata(directoryId)).toBeNull();
        expect(await code.getUuidByPath(join(directory, 'Copied/Start.md'))).toBe(merged.pathMappings['Copied/Start.md']);
        expect(await code.loadIndex()).toMatchObject({ futureIndex: 'kept' });
      } finally { await code.close(); }
      if (format === 'json') await expect(native.stat(join(directory, TRACKING_DIR, 'ab', uuid + '.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await native.readFile(join(directory, 'Copied/keep.txt'), 'utf8')).toBe('unrelated');
      expect([...await native.readFile(join(directory, 'Copied/asset.bin'))]).toEqual([0, 255, 13, 10]);
      expect(await native.readFile(join(directory, 'Copied/Start.md'), 'utf8')).toBe('\ufeff原稿\r\n');
      expect(await native.readFile(join(directory, '.vscode/settings.json'))).toEqual(settings);
      expect(await native.readFile(join(directory, 'novel-helper/comments/keep.json'), 'utf8')).toBe('{"untouched":true}');
    } finally { registration.dispose(); }
  });
  it('rolls back disk and original database when publication fails, then permits a fresh operation', async () => {
    await seed(); const registration = registerAnhFileOperations(), f = fixture();
    try {
      const before = (await readTrackingDatabase(state.rootEntry!)).snapshot;
      const writeText = Fs.writeText.bind(Fs), writeBinary = Fs.writeBinary.bind(Fs);
      const spy = format === 'json' ? vi.spyOn(Fs, 'writeText').mockImplementation(async (parent, name, text) => {
        if (name === 'index.json') throw new Error('database publication failed');
        return writeText(parent, name, text);
      }) : vi.spyOn(Fs, 'writeBinary').mockImplementation(async (parent, name, data) => {
        if (name === 'tracking.db') throw new Error('database publication failed');
        return writeBinary(parent, name, data);
      });
      await f.call('readFile', 'Chapters/Start.md', 'utf8');
      await expect(f.call('rename', 'Chapters', 'Failed')).rejects.toThrow('database publication failed');
      spy.mockRestore();
      expect(await native.readFile(join(directory, 'Chapters/Start.md'), 'utf8')).toBe('\ufeff原稿\r\n');
      await expect(native.stat(join(directory, 'Failed'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect((await readTrackingDatabase(state.rootEntry!)).snapshot).toEqual(before);
      await f.call('rename', 'Chapters', 'Recovered');
      const code = backend(); await code.initialize();
      try { expect(await code.getUuidByPath(join(directory, 'Recovered/Start.md'))).toBe(uuid); }
      finally { await code.close(); }
    } finally { registration.dispose(); }
  });
});
