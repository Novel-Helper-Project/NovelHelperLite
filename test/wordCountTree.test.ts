/* Mock hosts retain async contracts; Node path helpers below are stateless. */
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import {
  analyzeText,
  mergeStats,
  createTrackedMetadata,
  DataTransfer,
  DataTransferItem,
  emptyTrackingSnapshot,
  snapshotWorkspaceEdit,
  orderPathKey,
  type TextStats,
  WORD_COUNT_SNAPSHOT_PATH,
  parseWordCountSnapshot,
} from '@anh/compat-core';
import { registerAnhWordCountTree, wordCountRelativePath } from '../src/anh/wordCountTree';
import { registerAnhWordCountOrder, assertAnhOrderWritable } from '../src/anh/wordCountOrder';
import { registerAnhFileOperations } from '../src/anh/fileOperations';
import { readOrderDocument, WORD_COUNT_ORDER_PATH } from '../src/anh/wordCountOrderDocument';
import { readTrackingDatabase, updateTrackingDatabase } from '../src/services/trackingDatabase';
import { trackDocument } from '../src/services/fileTracking';
import { readProjectText, writeProjectText } from '../src/services/projectCompatibility';
import { refreshExplorerOrder, persistExplorerOrder } from '../src/services/explorerOrder';
import { performCodeWorkspaceFileOperation } from '../src/services/codeWorkspaceFileOperations';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import { workspaceRelativePath } from '../src/services/workspacePaths';
import { CancellationTokenSource } from '../src/services/codeRuntimePrimitives';
import { codeFileOperationEvents } from '../src/services/codeFileOperationEvents';
import Fs, { type FsEntry } from '../src/services/filesystem';
import type { CodeTreeView } from '../src/services/codeTreeViews';
import {
  PortableWordCountProvider,
  type PortableWordCountHost,
} from '@anh/compat-core/word-count-provider';
import {
  WordCountItem,
  NewItemNode,
  getOrCalculateWordCountFileStats,
  type WordCountTreeNode,
  type WordCountFileStatsHost,
} from '@anh/compat-core/word-count-tree';
import { registerPortableWordCountFileCommands } from '@anh/compat-core/word-count-file-commands';
import { registerPortableWordCountClipboard, WordCountPastePublicationError } from '@anh/compat-core/word-count-clipboard';
import { registerPortableWordCountRescan, type WordCountRescanHost } from '@anh/compat-core/word-count-rescan';

const state = reactive({
  rootEntry: null as FsEntry | null,
  workspaceId: '',
  openFiles: [] as {
    path: string;
    workspaceRoot: FsEntry;
    content: string;
    savedContent: string;
    isReadonly?: boolean;
  }[],
});
const api = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  messages: [] as string[],
  input: [] as string[],
  open: [] as unknown[],
  config: {} as Record<string, unknown>,
  status: [] as string[],
  progress: [] as { message?: string; increment?: number }[],
  info: vi.fn(async () => '启用'),
  prompt: vi.fn<() => Promise<string | undefined>>(),
  confirm: vi.fn<() => Promise<string | undefined>>(),
}));
vi.mock('src/stores/workspace', () => ({
  useWorkspaceStore: () => ({
    state,
    closeFile: (path: string) => { state.openFiles = state.openFiles.filter(file => file.path !== path); },
  }),
}));
vi.mock('src/services/filesystem/platform', () => ({ getPlatform: () => 'node' }));
vi.mock('quasar', () => ({ Notify: { create: vi.fn() } }));
vi.mock('src/services/storage', () => ({
  storage: { get: async () => null, set: async () => {}, remove: async () => {} },
}));
vi.mock('monaco-editor', async () => ({
  Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI,
}));
vi.mock('src/services/codeConfiguration', () => ({
  codeConfiguration: {
    load: async () => {},
    onDidChangeConfiguration: () => ({ dispose() {} }),
    resolveConfiguration: (values: Record<string, unknown>) => ({
      get: (name: string, fallback: unknown) => values[name] ?? api.config[name] ?? fallback,
    }),
    getConfiguration: (section = '') => ({
      get: (name: string, fallback: unknown) =>
        api.config[(section ? section + '.' : '') + name] ?? fallback,
    }),
  },
}));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable, EventEmitter, WorkspaceEdit } = await import('@anh/compat-core');
  const { MarkdownString, ThemeIcon } = await import('../src/services/codeRuntimePrimitives');
  const { TreeItem, TreeItemCollapsibleState, createCodeTreeView } =
    await import('../src/services/codeTreeViews');
  const configEvent = new EventEmitter<vscode.ConfigurationChangeEvent>();
  const event = new EventEmitter<vscode.Uri>();
  return {
    Uri: URI,
    Disposable,
    EventEmitter,
    WorkspaceEdit,
    MarkdownString,
    ThemeIcon,
    TreeItem,
    TreeItemCollapsibleState,
    RelativePattern: class {
      constructor(
        public baseUri: vscode.Uri,
        public pattern: string,
      ) {}
    },
    FileType: { File: 1, Directory: 2 },
    ProgressLocation: { Notification: 15 },
    workspace: {
      get workspaceFolders() {
        return state.rootEntry
          ? [{ uri: URI.file(state.rootEntry.path!), name: 'book', index: 0 }]
          : [];
      },
      get textDocuments() {
        return [];
      },
      getConfiguration: (section = '') => ({
        get: (key: string, fallback: unknown) =>
          api.config[(section ? section + '.' : '') + key] ?? fallback,
      }),
      onDidChangeConfiguration: configEvent.event,
      createFileSystemWatcher: () => ({
        onDidCreate: event.event,
        onDidChange: event.event,
        onDidDelete: event.event,
        dispose() {},
      }),
      fs: {
        stat: async (uri: vscode.Uri) => {
          try {
            const stat = await fs.stat(uri.fsPath);
            return { type: stat.isDirectory() ? 2 : 1, size: stat.size, mtime: stat.mtimeMs };
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw Object.assign(new Error('missing'), { code: 'FileNotFound' });
            throw error;
          }
        },
      },
      applyEdit: async (edit: vscode.WorkspaceEdit) => {
        for (const operation of snapshotWorkspaceEdit(edit)) {
          if (operation.kind !== 'rename') throw new Error('Unexpected test file gesture');
          await performCodeWorkspaceFileOperation({
            kind: 'rename',
            root: state.rootEntry!,
            source: path.relative(state.rootEntry!.path!, operation.uri.fsPath).replace(/\\/g, '/'),
            target: path
              .relative(state.rootEntry!.path!, operation.target.fsPath)
              .replace(/\\/g, '/'),
          });
        }
        return true;
      },
    },
    commands: {
      registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
        api.handlers.set(id, handler);
        return new Disposable(() => api.handlers.delete(id));
      },
      executeCommand: async (id: string, ...args: unknown[]) => {
        if (id === 'vscode.open') {
          api.open.push(args[0]);
          return;
        }
        return api.handlers.get(id)?.(...args);
      },
    },
    window: {
      setStatusBarMessage: (message: string) => { api.status.push(message); return new Disposable(() => {}); },
      createTreeView: createCodeTreeView,
      createOutputChannel: () => ({
        appendLine: (text: string) => api.messages.push(text),
        dispose() {},
      }),
      withProgress: async (
        _options: unknown,
        task: (progress: vscode.Progress<{ message?: string }>) => unknown,
      ) => task({ report(value) { api.progress.push(value); } }),
      showQuickPick: async (items: unknown[]) => items[0],
      showInputBox: api.prompt,
      showInformationMessage: api.info,
      showErrorMessage: async (message: string) => api.messages.push(message),
      showWarningMessage: async (message: string) => { api.messages.push(message); return api.confirm(); },
    },
  };
});

let root: FsEntry,
  context: vscode.ExtensionContext,
  feature: NonNullable<ReturnType<typeof registerAnhWordCountTree>>;
let order: ReturnType<typeof registerAnhWordCountOrder> | undefined;
let participant: ReturnType<typeof registerAnhFileOperations> | undefined;
beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget());
  state.rootEntry = {
    kind: 'directory',
    name: 'book',
    path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-wordcount-tree-')),
  };
  root = state.rootEntry;
  state.workspaceId = 'book';
  state.openFiles = [];
  api.handlers.clear();
  api.messages.length = 0;
  api.input.length = 0;
  api.open.length = 0;
  api.status.length = 0;
  api.progress.length = 0;
  api.info.mockClear();
  api.prompt.mockReset().mockImplementation(async () => api.input.shift());
  api.confirm.mockReset().mockResolvedValue(undefined);
  api.config = {
    'AndreaNovelHelper.supportedFileTypes': ['markdown', 'plaintext', 'ojson5'],
    'AndreaNovelHelper.wordCount.referenceVisibleExtensions': ['csv'],
  };
  const values = new Map<string, unknown>();
  context = {
    subscriptions: [],
    workspaceState: {
      keys: () => [...values.keys()],
      get: (key: string, fallback: unknown) => values.get(key) ?? fallback,
      update: async (key: string, value: unknown) => {
        values.set(key, value);
      },
    },
  } as unknown as vscode.ExtensionContext;
});
afterEach(async () => {
  for (const disposable of [...context.subscriptions].reverse()) await disposable.dispose();
  order?.dispose();
  order = undefined;
  participant?.dispose();
  participant = undefined;
  await withWorkspaceMutation(async () => {});
  state.rootEntry = null;
  await fs.rm(root.path!, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const absolute = (name: string) => URI.file(path.join(root.path!, name)).fsPath;
const invoke = (id: string, ...args: unknown[]) =>
  api.handlers.get('AndreaNovelHelper.' + id)!(...args);
const nodes = async () =>
  (await feature.provider.getChildren()).filter(
    (node): node is WordCountItem => node instanceof WordCountItem,
  );
const counts = async () =>
  Object.fromEntries((await nodes()).map((node) => [node.label, node.description]));
async function setup(format: 'json' | 'sqlite') {
  await writeProjectText(
    root,
    '.vscode/settings.json',
    JSON.stringify({ 'AndreaNovelHelper.database.backend': format }),
  );
  await writeProjectText(root, '第二章.txt', '手机灵感 hello world');
  await writeProjectText(root, '第十章.txt', '回家写作');
  await writeProjectText(root, '参考.csv', 'not counted');
  await writeProjectText(root, '忽略/草稿.txt', 'excluded');
  await writeProjectText(root, '.wcignore', '忽略/\n.vscode/\n');
  await writeProjectText(
    root,
    '资料/人物.ojson5',
    '[{name:"小明",description:"来自远方",uuid:"excluded-uuid",color:"#aaaaaa"}]',
  );
  const snapshot = emptyTrackingSnapshot();
  for (const [index, name] of ['第二章.txt', '第十章.txt', '资料/人物.ojson5'].entries()) {
    const uuid = 'chapter-' + index;
    snapshot.pathMappings[name] = uuid;
    snapshot.files[uuid] = {
      ...createTrackedMetadata({
        uuid,
        filePath: 'D:/desktop/book/' + name,
        size: 1,
        mtime: 1,
        hash: 'old-hash',
      }),
    };
    snapshot.files[uuid].wordCountStats = analyzeText(
      'stale cache must not be trusted '.repeat(50),
    );
  }
  await updateTrackingDatabase(root, (current) => Object.assign(current, snapshot));
  order = registerAnhWordCountOrder();
  await refreshExplorerOrder(root);
  participant = registerAnhFileOperations(assertAnhOrderWritable);
  feature = registerAnhWordCountTree(context)!;
  await feature.provider.ensureComputed();
}

const gitRun = (...args: string[]) => new Promise<string>((resolve, reject) => {
  execFile('git', ['-C', root.path!, ...args], { windowsHide: true },
    (error, stdout) => error ? reject(new Error(error.message, { cause: error })) : resolve(stdout));
});
async function prepareGitCache(format: 'json' | 'sqlite') {
  await setup(format);
  for (const name of ['第二章.txt', '第十章.txt', '资料/人物.ojson5']) await trackDocument(root, name);
  await gitRun('init');
  await gitRun('add', '--', '第二章.txt', '第十章.txt', '资料/人物.ojson5');
  await gitRun('-c', 'user.name=Cache Test', '-c', 'user.email=cache@example.invalid', 'commit', '-m', 'fixture');
  await invoke('wordCount.forceRecountAll');
  await feature.provider.ensureComputed();
}

describe.each(['json', 'sqlite'] as const)('GitGuard persistent cache (%s)', format => {
  it.each([false, true])('applies Code skipStartupStatCheck=%s to preserved memory and keeps database identity', async skip => {
    await prepareGitCache(format);
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    const before = (await readTrackingDatabase(root)).snapshot, uuid = before.pathMappings['第二章.txt']!;
    const original = before.files[uuid]!.wordCountStats;
    const updated = '在手机外修改后的正文 updated source hello';
    await fs.writeFile(absolute('第二章.txt'), updated);
    // The original tracker advances byte identity and clears stale persisted counts.
    // The count provider must neither invent metadata nor restore that invalidated old count.
    await trackDocument(root, '第二章.txt');
    api.config['AndreaNovelHelper.wordCount.skipStartupStatCheck'] = skip;
    const count = vi.spyOn(feature.host, 'countFile');
    // Keep the existing in-memory entries, as a refresh for another file does in normal use.
    feature.provider.refresh(absolute('未改动的其他项.txt')); await feature.provider.ensureComputed();
    const expected = skip ? original : analyzeText(updated);
    if (skip) expect(count).not.toHaveBeenCalled(); else expect(count.mock.calls.map(([file]) => file)).toEqual([absolute('第二章.txt')]);
    const after = (await readTrackingDatabase(root)).snapshot;
    expect(after.pathMappings).toEqual(before.pathMappings); expect(after.files[uuid]!.wordCountStats).toEqual(skip ? undefined : expected);
    expect((await counts())['第二章.txt']).toBe(`(${expected!.total})`);
    expect(api.messages).toEqual([]);
  });
  it.each([false, true])('retains configured parallelStatCheck=%s physical memory slots across refreshes', async parallel => {
    await setup(format);
    for (let i = 0; i < 3; i++) await writeProjectText(root, `补充${i}.txt`, '补充的手机正文');
    feature.provider.refresh(undefined, true); await feature.provider.ensureComputed();
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    const total = feature.provider.getWorkspaceTotalStats();
    api.config['AndreaNovelHelper.wordCount.parallelStatCheck'] = parallel;
    api.config['AndreaNovelHelper.wordCount.skipStartupStatCheck'] = false;
    const read = feature.host.stat.bind(feature.host), count = vi.spyOn(feature.host, 'countFile');
    const persist = vi.spyOn(feature.host as Required<Pick<PortableWordCountHost, 'persistCounts'>>, 'persistCounts');
    const save = vi.spyOn(feature.host as Required<Pick<PortableWordCountHost, 'writeSnapshot'>>, 'writeSnapshot');
    let hold = true, active = 0, peak = 0, release!: () => void;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    const stat = vi.spyOn(feature.host, 'stat').mockImplementation(async file => {
      const blocked = hold; peak = Math.max(peak, ++active);
      try { const result = await read(file); if (blocked) await blocker; return result; }
      finally { active--; }
    });
    const limit = parallel ? 4 : 1;
    feature.provider.refresh(absolute('其他项.txt')); const old = feature.provider.ensureComputed();
    let next: Promise<void> | undefined;
    try {
      await vi.waitFor(() => expect(active).toBe(limit));
      api.progress.length = 0; hold = false;
      feature.provider.refresh(absolute('其他项.txt')); next = feature.provider.ensureComputed();
      await vi.waitFor(() => expect(api.progress.some(value => value.message?.includes('检查缓存中'))).toBe(true));
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(stat).toHaveBeenCalledTimes(limit); expect(peak).toBe(limit);
      expect(persist).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled();
    } finally { release(); await Promise.all([old, next]); }
    expect(active).toBe(0); expect(peak).toBe(limit); expect(stat).toHaveBeenCalledTimes(limit + 6);
    expect(count).not.toHaveBeenCalled(); expect(persist).not.toHaveBeenCalled(); expect(save).toHaveBeenCalledTimes(1);
    expect(feature.provider.getWorkspaceTotalStats()).toEqual(total); expect(api.messages).toEqual([]);
  });
  it.each(['legacy', 'v1'] as const)('prioritizes discovered Code %s snapshot hints before other caches and saves the same v1 format', async schema => {
    await prepareGitCache(format);
    // The visible tree also scans resource markers through readDirectory. Isolate count startup ordering.
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    await writeProjectText(root, WORD_COUNT_SNAPSHOT_PATH, JSON.stringify({ version: 1,
      files: schema === 'legacy' ? ['第二章.txt', '../outside.txt'] : [{ rel: '第二章.txt', stats: { total: 99999 } }] }));
    const events: string[] = [], prepare = feature.host.prepare.bind(feature.host), readDirectory = feature.host.readDirectory.bind(feature.host);
    vi.spyOn(feature.host, 'prepare').mockImplementation(async signal => {
      const policy = await prepare(signal), readCache = policy.readPersistentCache!;
      return { ...policy, readPersistentCache: async (file, observed) => { events.push('cache:' + file); return readCache(file, observed); } };
    });
    vi.spyOn(feature.host, 'readDirectory').mockImplementation(file => { events.push('directory:' + file); return readDirectory(file); });
    const count = vi.spyOn(feature.host, 'countFile');
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(events.find(event => event.startsWith('cache:'))).toBe('cache:' + absolute('第二章.txt')); expect(count).not.toHaveBeenCalled();
    const saved = JSON.parse((await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH))!) as { version: number; files: { rel: string; stats: TextStats }[] };
    expect(saved.version).toBe(1);
    expect(saved.files.find(file => file.rel === '第二章.txt')?.stats).toEqual(analyzeText('手机灵感 hello world'));
    expect(parseWordCountSnapshot(saved).sort()).toEqual(['第二章.txt', '第十章.txt', '资料/人物.ojson5'].sort());
  });
  it('trusts v1 snapshot directly without stat or count when skipStartupStatCheck is enabled and still honors forceRecountAll', async () => {
    await setup(format);
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    const trustedStats = analyzeText('宽容模式缓存字数示例');
    await writeProjectText(root, WORD_COUNT_SNAPSHOT_PATH, JSON.stringify({
      version: 1,
      files: [
        { rel: '第二章.txt', mtime: 100, size: 10, stats: trustedStats },
        { rel: '第十章.txt', mtime: 100, size: 10, stats: analyzeText('回家写作') },
        { rel: '资料/人物.ojson5', mtime: 100, size: 10, stats: analyzeText('小明\n来自远方') },
      ],
    }));
    api.config['AndreaNovelHelper.wordCount.skipStartupStatCheck'] = true;
    const stat = vi.spyOn(feature.host, 'stat');
    const count = vi.spyOn(feature.host, 'countFile');
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(stat).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    expect((await counts())['第二章.txt']).toBe(`(${trustedStats.total})`);
    await invoke('wordCount.forceRecountAll'); await feature.provider.ensureComputed();
    expect(count).toHaveBeenCalled();
    expect((await counts())['第二章.txt']).toBe(`(${analyzeText('手机灵感 hello world').total})`);
    api.config['AndreaNovelHelper.wordCount.skipStartupStatCheck'] = false;
  });
  it('bounds cache prefetch across nested branches and never restores symlink or ignored snapshot hints', async () => {
    await prepareGitCache(format);
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    const files = Array.from({ length: 10 }, (_, i) => `卷${i}/章节.txt`);
    for (const file of files) await writeProjectText(root, file, '跨平台接续');
    await fs.symlink(absolute('资料'), absolute('linked'), process.platform === 'win32' ? 'junction' : 'dir');
    await writeProjectText(root, WORD_COUNT_SNAPSHOT_PATH, JSON.stringify({ files: ['linked/人物.ojson5', '忽略/草稿.txt'] }));
    const prepare = feature.host.prepare.bind(feature.host);
    let active = 0, peak = 0, release!: () => void;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    const reads: string[] = [];
    vi.spyOn(feature.host, 'prepare').mockImplementation(async signal => {
      const policy = await prepare(signal), readCache = policy.readPersistentCache!;
      return { ...policy, readPersistentCache: async (file, observed) => {
        peak = Math.max(peak, ++active); reads.push(file);
        try { await blocker; return await readCache(file, observed); } finally { active--; }
      } };
    });
    feature.provider.refresh(); const pending = feature.provider.ensureComputed();
    try { await vi.waitFor(() => expect(active).toBe(4)); }
    finally { release(); await pending; }
    expect(peak).toBe(4);
    expect(reads).not.toContain(absolute('linked/人物.ojson5')); expect(reads).not.toContain(absolute('忽略/草稿.txt'));
    expect(feature.provider.getWorkspaceTotalStats()?.total).toBe(analyzeText('手机灵感 hello world').total + analyzeText('回家写作').total +
      analyzeText('小明\n来自远方').total + files.length * analyzeText('跨平台接续').total);
  });
  it('keeps the same four validation slots across overlapping refresh generations', async () => {
    await prepareGitCache(format);
    await writeProjectText(root, '第四章.txt', '接续正文'); await trackDocument(root, '第四章.txt');
    await gitRun('add', '--', '第四章.txt');
    await gitRun('-c', 'user.name=Cache Test', '-c', 'user.email=cache@example.invalid', 'commit', '-m', 'fourth chapter');
    await invoke('wordCount.forceRecountAll'); await feature.provider.ensureComputed();
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    const prepare = feature.host.prepare.bind(feature.host), count = vi.spyOn(feature.host, 'countFile');
    let release!: () => void, firstSignal: AbortSignal | undefined, active = 0, peak = 0;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    const snapshots = vi.spyOn(feature.host as Required<Pick<PortableWordCountHost, 'readSnapshot'>>, 'readSnapshot').mockResolvedValue(undefined);
    vi.spyOn(feature.host, 'prepare').mockImplementation(async signal => {
      const policy = await prepare(signal), readCache = policy.readPersistentCache!; firstSignal ??= signal;
      return { ...policy, readPersistentCache: async (file, observed) => {
        peak = Math.max(peak, ++active);
        try { if (signal === firstSignal) await blocker; return await readCache(file, observed); }
        finally { active--; }
      } };
    });
    feature.provider.refresh(); const old = feature.provider.ensureComputed();
    let next: Promise<void> | undefined;
    try {
      await vi.waitFor(() => expect(active).toBe(4));
      feature.provider.refresh(); next = feature.provider.ensureComputed();
      await vi.waitFor(() => expect(snapshots).toHaveBeenCalledTimes(2));
      expect(firstSignal?.aborted).toBe(true); expect(active).toBe(4);
    } finally { release(); await old; await next; }
    expect(peak).toBe(4); expect(count).not.toHaveBeenCalled();
    expect(feature.provider.getWorkspaceTotalStats()?.total).toBeGreaterThan(analyzeText('接续正文').total);
  });
  it('retires a pending startup directory scan before counting or writing the snapshot', async () => {
    await setup(format);
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    let release!: () => void;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    const read = feature.host.readDirectory.bind(feature.host);
    const listing = vi.spyOn(feature.host, 'readDirectory').mockImplementationOnce(async file => {
      const entries = await read(file); await blocker; return entries;
    });
    const count = vi.spyOn(feature.host, 'countFile'), snapshot = vi.spyOn(feature.host, 'writeSnapshot');
    feature.provider.refresh(); const pending = feature.provider.ensureComputed();
    try { await vi.waitFor(() => expect(listing).toHaveBeenCalled()); feature.provider.dispose(); }
    finally { release(); await pending; }
    expect(count).not.toHaveBeenCalled(); expect(snapshot).not.toHaveBeenCalled();
  });
  it.each(['root', 'child'] as const)('preserves previous totals after a failed %s listing and never saves a false empty root snapshot', async kind => {
    await setup(format);
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    const before = feature.provider.getWorkspaceTotalStats(), content = await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH);
    const read = feature.host.readDirectory.bind(feature.host);
    vi.spyOn(feature.host, 'readDirectory').mockImplementation(file => file === absolute(kind === 'root' ? '' : '资料')
      ? Promise.reject(new Error('directory read denied')) : read(file));
    const write = vi.spyOn(feature.host, 'writeSnapshot');
    api.progress.length = 0;
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(feature.provider.getWorkspaceTotalStats()).toEqual(before);
    expect(api.messages.some(message => message.includes('directory read denied'))).toBe(true);
    if (kind === 'root') {
      expect(api.progress.some(value => value.message?.includes('准备就绪'))).toBe(false);
      expect(write).not.toHaveBeenCalled(); expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).toBe(content);
    }
  });
  it('shows scanning progress before a blocked root read and publishes nothing after retirement', async () => {
    await setup(format);
    await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
    let release!: () => void;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    const read = feature.host.readDirectory.bind(feature.host);
    const scanned = vi.spyOn(feature.host, 'readDirectory').mockImplementation(async file => { await blocker; return read(file); });
    const save = vi.spyOn(feature.host, 'writeSnapshot');
    api.progress.length = 0;
    feature.provider.refresh(); const pending = feature.provider.ensureComputed();
    try {
      await vi.waitFor(() => expect(scanned).toHaveBeenCalled());
      expect(api.progress).toHaveLength(1); expect(api.progress[0]?.message).toContain('扫描文件中');
      feature.provider.refresh();
    } finally { release(); await pending; }
    expect(api.progress).toHaveLength(1); expect(save).not.toHaveBeenCalled(); expect(api.messages).toEqual([]);
  });
  it('honors the original snapshot disable and deleteOnDisable settings', async () => {
    await setup(format);
    expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).not.toBeNull();
    api.config['AndreaNovelHelper.startupSnapshot.enabled'] = false;
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).toBeNull();
    const original = '{"files":["old.txt"]}'; await writeProjectText(root, WORD_COUNT_SNAPSHOT_PATH, original);
    api.config['AndreaNovelHelper.startupSnapshot.deleteOnDisable'] = false;
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).toBe(original);
  });
  it('rejects a retired snapshot write while waiting for the shared workspace mutation gate', async () => {
    await setup(format);
    const before = await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH), controller = new AbortController();
    let release!: () => void;
    const lock = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    try {
      const pending = feature.host.writeSnapshot!({ version: 1, files: [] }, controller.signal);
      controller.abort(new Error('retired snapshot write')); release(); await lock;
      await expect(pending).rejects.toThrow('retired snapshot write');
      expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).toBe(before);
    } finally { release(); await lock; }
  });
  it.each(['dirty', 'readonly'] as const)('preserves a %s snapshot document while continuing to display counts', async mode => {
    await setup(format);
    const before = (await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH))!;
    state.openFiles.push({ path: absolute(WORD_COUNT_SNAPSHOT_PATH), workspaceRoot: root,
      content: mode === 'dirty' ? 'unsaved snapshot' : before, savedContent: before, isReadonly: mode === 'readonly' });
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).toBe(before);
    expect(api.messages.some(message => message.includes('字数快照'))).toBe(true);
    expect(feature.provider.getWorkspaceTotalStats()?.total).toBeGreaterThan(0);
  });
  it('reopens the same Code metadata and reuses verified counts without counting again', async () => {
    await prepareGitCache(format);
    const before = (await readTrackingDatabase(root)).snapshot;
    for (const name of ['第二章.txt', '第十章.txt', '资料/人物.ojson5']) {
      const metadata = before.files[before.pathMappings[name]!]!;
      expect(metadata.wordCountStatsHash).toBe(metadata.hash);
      expect(metadata.wordCountStatsExtension).toBe(metadata.fileExtension);
    }
    for (const disposable of [...context.subscriptions].reverse()) await disposable.dispose();
    context.subscriptions.length = 0;
    feature = registerAnhWordCountTree(context)!;
    const count = vi.spyOn(feature.host, 'countFile');
    await feature.provider.ensureComputed();
    expect(count).not.toHaveBeenCalled();
    expect((await readTrackingDatabase(root)).snapshot).toEqual(before);
    expect(feature.provider.getWorkspaceTotalStats()?.total).toBeGreaterThan(0);
  });
  it.each(['dirty', 'staged', 'untracked'] as const)('recounts %s source through actual Git', async kind => {
    await prepareGitCache(format);
    const name = kind === 'untracked' ? '新增 灵感.txt' : '第二章.txt';
    await writeProjectText(root, name, '新的手机灵感 new words');
    await trackDocument(root, name);
    if (kind === 'staged') await gitRun('add', '--', name);
    const count = vi.spyOn(feature.host, 'countFile');
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(count.mock.calls.map(([file]) => file)).toEqual([absolute(name)]);
    expect((await counts())[name]).toContain(String(analyzeText('新的手机灵感 new words').total));
  });
  it('recalculates legacy unbound stats once while preserving UUID and writing history', async () => {
    await prepareGitCache(format);
    await updateTrackingDatabase(root, snapshot => {
      const metadata = snapshot.files[snapshot.pathMappings['第二章.txt']!]!;
      delete metadata.wordCountStatsHash; delete metadata.wordCountStatsExtension;
      metadata.future = { retained: true };
      metadata.writingStats = { totalMillis: 60000, charsAdded: 80, charsDeleted: 2,
        lastActiveTime: 1000, sessionsCount: 1, averageCPM: 80, achievedMilestones: [50] };
    });
    const before = (await readTrackingDatabase(root)).snapshot;
    const count = vi.spyOn(feature.host, 'countFile');
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(count.mock.calls.map(([file]) => file)).toEqual([absolute('第二章.txt')]);
    const after = (await readTrackingDatabase(root)).snapshot;
    const uuid = before.pathMappings['第二章.txt']!;
    expect(after.pathMappings).toEqual(before.pathMappings);
    expect(after.files[uuid]).toMatchObject({ uuid, writingStats: before.files[uuid]!.writingStats,
      future: { retained: true }, wordCountStatsHash: after.files[uuid]!.hash });
    count.mockClear(); feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(count).not.toHaveBeenCalled();
  });
  it('hashes bytes even when Git assumes an unchanged file and size/mtime match', async () => {
    await prepareGitCache(format);
    const file = absolute('第十章.txt'), before = await fs.stat(file);
    await gitRun('update-index', '--assume-unchanged', '--', '第十章.txt');
    await fs.writeFile(file, '新的灵感');
    await fs.utimes(file, before.atime, before.mtime);
    const count = vi.spyOn(feature.host, 'countFile');
    feature.provider.refresh(); await feature.provider.ensureComputed();
    expect(count.mock.calls.map(([file]) => file)).toEqual([file]);
    expect((await counts())['第十章.txt']).toContain(String(analyzeText('新的灵感').total));
  });
  it('bypasses clean caches for force-here file/subtree and force-all', async () => {
    await prepareGitCache(format);
    const count = vi.spyOn(feature.host, 'countFile');
    await invoke('wordCount.forceRecountHere', URI.file(absolute('第二章.txt')));
    await feature.provider.ensureComputed();
    expect(count.mock.calls.map(([file]) => file)).toEqual([absolute('第二章.txt')]);
    count.mockClear();
    await invoke('wordCount.forceRecountHere', URI.file(absolute('资料')));
    await feature.provider.ensureComputed();
    expect(count.mock.calls.map(([file]) => file)).toEqual([absolute('资料/人物.ojson5')]);
    count.mockClear(); await invoke('wordCount.forceRecountAll'); await feature.provider.ensureComputed();
    expect(count.mock.calls.map(([file]) => file).sort()).toEqual(['第二章.txt', '第十章.txt', '资料/人物.ojson5'].map(absolute).sort());
  });
});

it.each([
  ['C:/Books/Ünicode', 'c:/books/ünicode/chapter.txt', true],
  ['//HOST/Share/Ünicode', '//host/share/ünicode/chapter.txt', true],
  ['/phone/Book', '/phone/book/chapter.txt', false],
  ['C:/Books/Novel', 'C:/Books/Novel-other/chapter.txt', false],
  ['C:/Books/Novel', 'C:/Books/Novel/../other/chapter.txt', false],
] as const)('checks original file command boundaries for %s', async (base, child, accepted) => {
  const { workspace } = await import('vscode');
  const stat = vi.spyOn(workspace.fs, 'stat').mockResolvedValue({ type: 1, ctime: 0, mtime: 0, size: 1 });
  registerPortableWordCountFileCommands(context, {
    root: URI.file(base), isCurrent: () => true, apply: async () => false, refresh() {},
  });
  const target = URI.file(child);
  await invoke('wordCount.open', target);
  expect(api.open).toEqual(accepted ? [target] : []);
  expect(stat.mock.calls).toHaveLength(accepted ? 1 : 0);
  expect(api.handlers.has('AndreaNovelHelper.wordCount.revealInOS')).toBe(false);
});

function rescanHost(): WordCountRescanHost {
  return {
    root: URI.file(root.path!), isCurrent: () => true,
    scan: vi.fn(async () => ({ scannedFiles: 0, markerFiles: [], resourceFolders: new Set<string>() })),
    refresh: vi.fn(), reloadRoles: vi.fn(async () => []),
  };
}
it.each(['missing', 'outside'] as const)('rejects %s rescan targets before scanning or reloading', async kind => {
  const host = rescanHost(); registerPortableWordCountRescan(context, host);
  await invoke('wordCount.rescanResourceFilesInFolder', URI.file(kind === 'missing' ? absolute('missing') : path.dirname(root.path!)));
  expect(host.scan).not.toHaveBeenCalled(); expect(host.reloadRoles).not.toHaveBeenCalled();
  expect(api.info).not.toHaveBeenCalled();
  expect(api.messages).toEqual([expect.stringContaining('资源重扫失败')]);
});
it('serializes rapid rescans and keeps the original five-example limit', async () => {
  const host = rescanHost();
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  host.scan = vi.fn(async (_uri: vscode.Uri, check: () => void) => {
    await blocked; check();
    return { scannedFiles: 7, markerFiles: Array.from({ length: 7 }, (_, i) => absolute(`${i}.ojson5`)), resourceFolders: new Set<string>() };
  });
  registerPortableWordCountRescan(context, host);
  const first = invoke('wordCount.rescanResourceFilesInFolder'), second = invoke('wordCount.rescanResourceFilesInFolder');
  await vi.waitFor(() => expect(host.scan).toHaveBeenCalledTimes(1));
  release(); await first; await second;
  expect(host.scan).toHaveBeenCalledTimes(2);
  expect(api.info).toHaveBeenLastCalledWith(expect.stringContaining('示例: 0.ojson5, 1.ojson5, 2.ojson5, 3.ojson5, 4.ojson5 等 2 个'));
});
it.each(['scan', 'reload'] as const)('suppresses publication when disposed during %s', async phase => {
  const host = rescanHost();
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  if (phase === 'scan') host.scan = vi.fn(async () => { await blocked; return { scannedFiles: 0, markerFiles: [], resourceFolders: new Set<string>() }; });
  else host.reloadRoles = vi.fn(async () => { await blocked; return []; });
  registerPortableWordCountRescan(context, host);
  const pending = invoke('wordCount.rescanResourceFilesInFolder');
  await vi.waitFor(() => expect(phase === 'scan' ? host.scan : host.reloadRoles).toHaveBeenCalledTimes(1));
  context.subscriptions.at(-1)!.dispose(); release(); await pending;
  expect(api.info).not.toHaveBeenCalled(); expect(api.messages).toEqual([]);
  if (phase === 'scan') expect(host.reloadRoles).not.toHaveBeenCalled();
});

describe.each(['json', 'sqlite'] as const)(
  'original Code writing tree with %s identities',
  (format) => {
    it('rescans fresh markers and shares the actual reloaded library with tree and decorations', async () => {
      await setup(format);
      await writeProjectText(root, 'project-config.json5', '{ autoDiscovery: true }');
      const service = await import('../src/anh/roleLibrary');
      const { createAnhRoleTreeHost } = await import('../src/anh/roleTree');
      const { createAnhRoleDecorationsHost } = await import('../src/anh/roleDecorations');
      service.setAnhRoleLibraryRoot(root);
      const before = await service.readAnhRoleLibrary(root);
      expect(before.roles.map(role => role.name)).toContain('小明');
      const tree = createAnhRoleTreeHost(), decorations = createAnhRoleDecorationsHost();
      context.subscriptions.push(tree, decorations);
      await tree.refresh();
      await writeProjectText(root, '资料/新增/角色.ojson5', '[{name:"手机灵感",uuid:"new-role"}]');
      await fs.symlink(absolute('资料/新增'), absolute('资料/别名.ojson5'), process.platform === 'win32' ? 'junction' : 'dir');
      await fs.unlink(absolute('资料/人物.ojson5'));
      await invoke('wordCount.rescanResourceFilesInFolder', { resourceUri: URI.file(absolute('资料')) });
      expect(api.info).toHaveBeenLastCalledWith(expect.stringContaining('资料 命中 1 个资源文件，示例: 角色.ojson5'));
      expect(api.messages).toEqual([]);
      const after = await service.readAnhRoleLibrary(root);
      expect(after).not.toBe(before);
      expect(after.roles.map(role => role.name)).toContain('手机灵感');
      expect(after.roles.map(role => role.name)).not.toContain('小明');
      await tree.refresh();
      expect(tree.getRoles().map(role => role.name)).toEqual(after.roles.map(role => role.name));
      const snapshot = await decorations.snapshot({ languageId: 'plaintext' } as vscode.TextDocument);
      expect(snapshot.key).toBe(after);
      expect(snapshot.roles).toBe(after.roles);
      expect((await nodes()).find(node => node.label === '资料')?.description).toContain('🔑');
      service.setAnhRoleLibraryRoot(null);
    });
    it('warns about actual role parse issues and never reports a failed scan as success', async () => {
      await setup(format);
      await writeProjectText(root, 'project-config.json5', '{ autoDiscovery: true }');
      await writeProjectText(root, '资料/损坏.ojson5', '[{name:');
      await invoke('wordCount.rescanResourceFilesInFolder', URI.file(absolute('第二章.txt')));
      expect(api.messages).toEqual(expect.arrayContaining([expect.stringContaining('角色库有 1 个读取问题')]));
      expect(api.messages.some(message => message.includes('损坏.ojson5'))).toBe(true);
      await feature.provider.ensureComputed();
      api.info.mockClear(); api.messages.length = 0;
      const service = await import('../src/anh/roleLibrary');
      const reload = vi.spyOn(service, 'reloadAnhRoleLibrary');
      const list = vi.spyOn(Fs, 'list');
      list.mockRejectedValueOnce(new Error('rescan read denied'));
      await invoke('wordCount.rescanResourceFilesInFolder', URI.file(absolute('资料')));
      expect(api.info).not.toHaveBeenCalled();
      expect(api.messages).toContainEqual(expect.stringContaining('资源重扫失败'));
      expect(api.messages.some(message => message.includes('重扫完成'))).toBe(false);
      expect(reload).not.toHaveBeenCalled();
    });
    it('counts saved content exactly, ignores rules/reference bytes, reads UUIDs and marks nested resource folders', async () => {
      await setup(format);
      const result = await nodes();
      expect(feature.tree.title).toBe('写作资源管理器（小说助手）');
      expect(result.map((node) => node.label)).toEqual([
        '资料',
        'novel-helper',
        '第二章.txt',
        '第十章.txt',
        '.wcignore',
        '参考.csv',
      ]);
      expect((await counts())['第二章.txt']).toBe(`(${analyzeText('手机灵感 hello world').total})`);
      expect((await counts())['参考.csv']).toBe('');
      expect((await counts())['.wcignore']).toBe('');
      expect((await counts())['资料']).toBe(`🔑 (${analyzeText('小明\n来自远方').total})`);
      expect(
        String(
          (result.find((node) => node.label === '第二章.txt')!.tooltip as vscode.MarkdownString)
            .value,
        ),
      ).toContain('chapter-0');
      expect(feature.provider.getWorkspaceTotalStats()).toEqual(
        ['手机灵感 hello world', '回家写作', '小明\n来自远方'].map(analyzeText).reduce(mergeStats),
      );
      expect(api.messages).toEqual([]);
    });
    it('uses original manual indices and keeps the entire directory order on drag, including invisible children', async () => {
      await setup(format);
      const all = await fs.readdir(root.path!);
      await persistExplorerOrder(
        root,
        root.path!,
        [
          '第十章.txt',
          '第二章.txt',
          ...all.filter((name) => !['第十章.txt', '第二章.txt'].includes(name)),
        ].map(absolute),
      );
      feature.provider.refresh();
      await feature.provider.ensureComputed();
      const tree = feature.tree as unknown as CodeTreeView<WordCountTreeNode>;
      const items = await nodes(),
        ten = items.find((node) => node.resourceUri.fsPath === absolute('第十章.txt'))!,
        two = items.find((node) => node.resourceUri.fsPath === absolute('第二章.txt'))!;
      const data = new DataTransfer(),
        token = new CancellationTokenSource();
      data.set(
        'application/vnd.andrea.wordcount.item',
        new DataTransferItem(JSON.stringify([two.resourceUri.fsPath])),
      );
      await tree.options.dragAndDropController!.handleDrop!(ten, data, token.token);
      const { snapshot } = await readTrackingDatabase(root);
      const document = await readOrderDocument(root, snapshot);
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).not.toBeNull();
      expect(document.model.getIndex(absolute('第二章.txt'))).toBeGreaterThan(
        document.model.getIndex(absolute('第十章.txt'))!,
      );
      for (const name of all) expect(document.model.getIndex(absolute(name))).toBeDefined();
      expect(snapshot.pathMappings['第二章.txt']).toBe('chapter-0');
      expect(api.messages).toEqual([]);
    });
    it('runs all seven original ordering commands against the same UUID indices and complete directory', async () => {
      await setup(format);
      api.config['AndreaNovelHelper.wordCount.order.step'] = 25;
      await writeProjectText(root, '第10章.txt', 'numeric chapter');
      const folder = { resourceUri: URI.file(root.path!) },
        file = { resourceUri: URI.file(absolute('第二章.txt')) };
      const read = async () =>
        (await readOrderDocument(root, (await readTrackingDatabase(root)).snapshot)).model;
      await invoke('wordCount.enableManualOrdering', folder);
      let model = await read();
      expect(model.isManual(root.path!)).toBe(true);
      const names = await fs.readdir(root.path!);
      const indices = names.map((name) => model.getIndex(absolute(name))!);
      expect(indices.every((index) => index % 25 === 0)).toBe(true);
      expect(new Set(indices).size).toBe(names.length);
      const initial = await readProjectText(root, WORD_COUNT_ORDER_PATH);
      await invoke('wordCount.enableManualOrdering', folder);
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe(initial);
      api.input.push('42.5');
      await invoke('wordCount.setIndexManual', file);
      model = await read();
      expect(model.snapshot().indexes['f:chapter-0']).toBe(42.5);
      await invoke('wordCount.clearIndex', file);
      expect((await read()).getIndex(absolute('第二章.txt'))).toBeUndefined();
      await invoke('wordCount.generateIndexFromName', {
        resourceUri: URI.file(absolute('第10章.txt')),
      });
      expect((await read()).getIndex(absolute('第10章.txt'))).toBe(10);
      await invoke('wordCount.disableManualOrdering', folder);
      expect((await read()).isManual(root.path!)).toBe(false);
      await invoke('wordCount.toggleManualOrdering', folder);
      expect((await read()).isManual(root.path!)).toBe(true);
      await invoke('wordCount.bulkGenerateIndices', folder);
      model = await read();
      expect(names.map((name) => model.getIndex(absolute(name))!).sort((a, b) => a - b)).toEqual(
        names.map((_, index) => (index + 1) * 10),
      );
      expect((await readTrackingDatabase(root)).snapshot.pathMappings['第二章.txt']).toBe(
        'chapter-0',
      );
      expect(api.messages).toEqual([]);
    });
    it('copies saved bytes with fresh identities, original collision names and complete-directory configured indices', async () => {
      await setup(format);
      api.config['AndreaNovelHelper.wordCount.order.step'] = 25;
      await writeProjectText(root, '.hidden.txt', 'hidden');
      await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      api.input.push('1000'); await invoke('wordCount.setIndexManual', URI.file(absolute('.hidden.txt')));
      state.openFiles.push({ path: absolute('第二章.txt'), workspaceRoot: root, content: '未保存的手机灵感', savedContent: '手机灵感 hello world' });
      await invoke('wordCount.copy', URI.file(absolute('第二章.txt')));
      await invoke('wordCount.paste', URI.file(absolute('第十章.txt')));
      await invoke('wordCount.paste', URI.file(root.path!));
      expect(await readProjectText(root, '第二章_copy1.txt')).toBe('手机灵感 hello world');
      expect(await readProjectText(root, '第二章_copy2.txt')).toBe('手机灵感 hello world');
      const snapshot = (await readTrackingDatabase(root)).snapshot;
      const first = snapshot.pathMappings['第二章_copy1.txt']!, second = snapshot.pathMappings['第二章_copy2.txt']!;
      expect(new Set([first, second, 'chapter-0']).size).toBe(3);
      expect(snapshot.files[first]!.writingStats).toBeUndefined();
      const model = (await readOrderDocument(root, snapshot)).model;
      expect(model.getIndex(absolute('第二章_copy1.txt'))).toBe(1025);
      expect(model.getIndex(absolute('第二章_copy2.txt'))).toBe(1050);
      expect(state.openFiles[0]!.content).toBe('未保存的手机灵感');
      expect(api.status).toContain('已复制 1 项');
      expect(api.messages).toEqual([]);
    });
    it('cuts a directory with nested UUIDs, original directory order, dirty tabs and scissors presentation', async () => {
      await setup(format);
      await writeProjectText(root, '草稿/.hidden.txt', 'hidden');
      api.config['AndreaNovelHelper.wordCount.order.step'] = 25;
      await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      await invoke('wordCount.enableManualOrdering', URI.file(absolute('资料')));
      await invoke('wordCount.enableManualOrdering', URI.file(absolute('草稿')));
      api.input.push('500'); await invoke('wordCount.setIndexManual', URI.file(absolute('草稿/.hidden.txt')));
      const before = (await readOrderDocument(root, (await readTrackingDatabase(root)).snapshot)).model.snapshot();
      const directoryId = Object.entries(before.dirUuidMap).find(([path]) => orderPathKey(path) === orderPathKey(absolute('资料')))![1];
      state.openFiles.push({ path: absolute('资料/人物.ojson5'), workspaceRoot: root, content: '角色的新灵感', savedContent: 'original' });
      await invoke('wordCount.cut', URI.file(absolute('资料')));
      expect((await nodes()).find(node => orderPathKey(node.resourceUri.fsPath) === orderPathKey(absolute('资料')))!.description).toMatch(/^✂/);
      await invoke('wordCount.paste', URI.file(absolute('草稿')));
      const snapshot = (await readTrackingDatabase(root)).snapshot;
      expect(snapshot.pathMappings['草稿/资料/人物.ojson5']).toBe('chapter-2');
      expect(snapshot.pathMappings['资料/人物.ojson5']).toBeUndefined();
      const model = (await readOrderDocument(root, snapshot)).model;
      expect(model.getIndex(absolute('草稿/资料'))).toBe(525);
      expect(model.snapshot().indexes[`d:${directoryId}`]).toBe(525);
      expect(model.isManual(absolute('草稿/资料'))).toBe(true);
      expect(orderPathKey(state.openFiles[0]!.path)).toBe(orderPathKey(absolute('草稿/资料/人物.ojson5')));
      expect(state.openFiles[0]!.content).toBe('角色的新灵感');
      expect(api.messages).toEqual([]);
    });
    it('retains only failed cuts from multi-selection and retries without duplicating successful moves', async () => {
      await setup(format); await writeProjectText(root, '草稿/anchor.txt', 'anchor');
      const tree = feature.tree as unknown as CodeTreeView<WordCountTreeNode>;
      await tree.refresh();
      tree.select(tree.roots.find(node => node.item.label === '第二章.txt')!);
      tree.select(tree.roots.find(node => node.item.label === '第十章.txt')!, true);
      expect(tree.selection).toHaveLength(2);
      await invoke('wordCount.cut');
      const move = Fs.move;
      const fail = vi.spyOn(Fs, 'move').mockImplementation((source, target, options) => {
        if (source.name === '第十章.txt') return Promise.reject(new Error('one move failed'));
        return move(source, target, options);
      });
      await invoke('wordCount.paste', URI.file(absolute('草稿')));
      expect(await readProjectText(root, '第二章.txt')).toBeNull();
      expect(await readProjectText(root, '草稿/第二章.txt')).toBe('手机灵感 hello world');
      expect(await readProjectText(root, '第十章.txt')).toBe('回家写作');
      expect(api.messages.some(message => message.includes('one move failed'))).toBe(true);
      fail.mockRestore();
      await invoke('wordCount.paste', URI.file(absolute('草稿')));
      expect(await readProjectText(root, '草稿/第十章.txt')).toBe('回家写作');
      expect(await readProjectText(root, '草稿/第二章_copy1.txt')).toBeNull();
      expect((await readTrackingDatabase(root)).snapshot.pathMappings['草稿/第十章.txt']).toBe('chapter-1');
    });
    it('rejects recursive directory paste and serializes an immediate copy/paste gesture', async () => {
      await setup(format);
      await invoke('wordCount.copy', URI.file(absolute('资料')));
      await invoke('wordCount.paste', URI.file(absolute('资料')));
      expect(await readProjectText(root, '资料/资料/人物.ojson5')).toBeNull();
      expect(api.messages.some(message => message.includes('自身或子目录'))).toBe(true);
      const copying = invoke('wordCount.copy', URI.file(absolute('第二章.txt')));
      const pasting = invoke('wordCount.paste', URI.file(root.path!));
      await Promise.all([copying, pasting]);
      expect(await readProjectText(root, '第二章_copy1.txt')).toBe('手机灵感 hello world');
    });
    it('copies a selected parent once when its child and invoked node are also selected', async () => {
      await setup(format);
      const tree = feature.tree as unknown as CodeTreeView<WordCountTreeNode>;
      await tree.refresh();
      const parent = tree.roots.find(node => node.item.resourceUri && orderPathKey(node.item.resourceUri.fsPath) === orderPathKey(absolute('资料')))!;
      await tree.toggle(parent, true);
      const child = parent.children![0]!;
      tree.select(parent); tree.select(child, true);
      await invoke('wordCount.copy', child.element);
      await invoke('wordCount.paste', URI.file(root.path!));
      expect(await readProjectText(root, '资料_copy1/人物.ojson5')).toBe(await readProjectText(root, '资料/人物.ojson5'));
      expect(await readProjectText(root, '人物.ojson5')).toBeNull();
      const snapshot = (await readTrackingDatabase(root)).snapshot;
      expect(snapshot.pathMappings['资料_copy1/人物.ojson5']).toBeTruthy();
      expect(snapshot.pathMappings['资料_copy1/人物.ojson5']).not.toBe('chapter-2');
      expect(api.status).toContain('已复制 1 项');
      expect(api.messages).toEqual([]);
    });
    it('does not write copied bytes or identities after the queued clipboard extension is disposed', async () => {
      await setup(format);
      const workspaceEdits = await import('../src/services/codeWorkspaceEdits');
      await invoke('wordCount.copy', URI.file(absolute('第二章.txt')));
      const before = (await readTrackingDatabase(root)).snapshot;
      let release!: () => void;
      const blocking = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const gesture = vi.spyOn(workspaceEdits, 'performCodeWorkspaceFileGesture');
      const pending = invoke('wordCount.paste', URI.file(root.path!));
      try {
        await vi.waitFor(() => expect(gesture).toHaveBeenCalled());
        for (const subscription of context.subscriptions) subscription.dispose();
      } finally { release(); await blocking; await pending; }
      expect(await readProjectText(root, '第二章_copy1.txt')).toBeNull();
      expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual(before.pathMappings);
      expect(await readProjectText(root, '第二章.txt')).toBe('手机灵感 hello world');
    });
    it('compensates copied bytes and new identities when appending the original order cannot be saved', async () => {
      await setup(format); await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      const before = (await readTrackingDatabase(root)).snapshot, text = await readProjectText(root, WORD_COUNT_ORDER_PATH);
      const write = Fs.writeText;
      const fail = vi.spyOn(Fs, 'writeText').mockImplementation((directory, name, value) => {
        if (name === 'wordcount-order.json') return Promise.reject(new Error('order save refused'));
        return write(directory, name, value);
      });
      await invoke('wordCount.copy', URI.file(absolute('第二章.txt')));
      await invoke('wordCount.paste', URI.file(root.path!));
      expect(await readProjectText(root, '第二章_copy1.txt')).toBeNull();
      expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual(before.pathMappings);
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe(text);
      fail.mockRestore();
      await invoke('wordCount.paste', URI.file(root.path!));
      expect(await readProjectText(root, '第二章_copy1.txt')).toBe('手机灵感 hello world');
    });
    it('uses original file menus and real will/did gestures while retaining UUIDs, order and tab content', async () => {
      await setup(format);
      const original = URI.file(absolute('第二章.txt'));
      await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      const before = (await readTrackingDatabase(root)).snapshot;
      const index = (await readOrderDocument(root, before)).model.getIndex(original.fsPath);
      state.openFiles.push({ path: original.fsPath, workspaceRoot: root, content: '尚未保存的灵感', savedContent: '手机灵感 hello world' });
      const events: string[] = [];
      const registrations = [
        codeFileOperationEvents.onWillRenameFiles(event => { events.push('willRename'); expect(event.files[0]!.oldUri.fsPath).toBe(original.fsPath); }),
        codeFileOperationEvents.onDidRenameFiles(() => events.push('didRename')),
        codeFileOperationEvents.onWillDeleteFiles(() => events.push('willDelete')),
        codeFileOperationEvents.onDidDeleteFiles(() => events.push('didDelete')),
      ];
      try {
        await invoke('wordCount.open', { resourceUri: original });
        await invoke('wordCount.open', URI.file(absolute('资料')));
        expect(api.open).toEqual([original]);
        api.input.push('手机开篇.txt');
        await invoke('wordCount.rename', { resourceUri: original });
        expect(events).toEqual(['willRename', 'didRename']);
        expect(await readProjectText(root, '第二章.txt')).toBeNull();
        expect(await readProjectText(root, '手机开篇.txt')).toBe('手机灵感 hello world');
        expect(orderPathKey(state.openFiles[0]!.path)).toBe(orderPathKey(absolute('手机开篇.txt')));
        expect(state.openFiles[0]!.content).toBe('尚未保存的灵感');
        const after = (await readTrackingDatabase(root)).snapshot;
        expect(after.pathMappings['手机开篇.txt']).toBe('chapter-0');
        expect(after.pathMappings['第二章.txt']).toBeUndefined();
        expect(after.files['chapter-0']!.wordCountStats).toEqual(before.files['chapter-0']!.wordCountStats);
        expect((await readOrderDocument(root, after)).model.getIndex(absolute('手机开篇.txt'))).toBe(index);
        state.openFiles[0]!.savedContent = state.openFiles[0]!.content;
        api.confirm.mockResolvedValue('确定');
        await invoke('wordCount.delete', URI.file(absolute('手机开篇.txt')));
        expect(events).toEqual(['willRename', 'didRename', 'willDelete', 'didDelete']);
        expect(await readProjectText(root, '手机开篇.txt')).toBeNull();
        expect(state.openFiles).toEqual([]);
        const deleted = (await readTrackingDatabase(root)).snapshot;
        expect(deleted.pathMappings['手机开篇.txt']).toBeUndefined();
        expect((await readOrderDocument(root, deleted)).model.snapshot().indexes['f:chapter-0']).toBeUndefined();
      } finally { registrations.forEach(registration => registration.dispose()); }
    });
    it('renames and deletes a directory using the original nested identities and directory order UUID', async () => {
      await setup(format);
      const folder = URI.file(absolute('资料'));
      await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      await invoke('wordCount.enableManualOrdering', folder);
      const before = (await readOrderDocument(root, (await readTrackingDatabase(root)).snapshot)).model.snapshot();
      const directoryId = Object.entries(before.dirUuidMap).find(([path]) => orderPathKey(path) === orderPathKey(folder.fsPath))![1];
      state.openFiles.push({ path: absolute('资料/人物.ojson5'), workspaceRoot: root, content: '未保存的角色灵感', savedContent: '原角色' });
      api.input.push('人物库');
      await invoke('wordCount.rename', folder);
      const snapshot = (await readTrackingDatabase(root)).snapshot;
      expect(snapshot.pathMappings['人物库/人物.ojson5']).toBe('chapter-2');
      expect(snapshot.pathMappings['资料/人物.ojson5']).toBeUndefined();
      const renamed = (await readOrderDocument(root, snapshot)).model;
      expect(renamed.isManual(absolute('人物库'))).toBe(true);
      expect(orderPathKey(state.openFiles[0]!.path)).toBe(orderPathKey(absolute('人物库/人物.ojson5')));
      expect(state.openFiles[0]!.content).toBe('未保存的角色灵感');
      expect(Object.entries(renamed.snapshot().dirUuidMap).find(([path]) => orderPathKey(path) === orderPathKey(absolute('人物库')))![1]).toBe(directoryId);
      api.confirm.mockResolvedValue('确定');
      await invoke('wordCount.delete', URI.file(absolute('人物库')));
      expect(await readProjectText(root, '人物库/人物.ojson5')).not.toBeNull();
      state.openFiles[0]!.savedContent = state.openFiles[0]!.content;
      await invoke('wordCount.delete', URI.file(absolute('人物库')));
      expect(await readProjectText(root, '人物库/人物.ojson5')).toBeNull();
      const deleted = (await readTrackingDatabase(root)).snapshot;
      expect(deleted.pathMappings['人物库/人物.ojson5']).toBeUndefined();
      expect((await readOrderDocument(root, deleted)).model.snapshot().indexes[`d:${directoryId}`]).toBeUndefined();
    });
    it('rejects invalid names, destination conflicts, root/database edits, dirty deletion and late dialogs', async () => {
      await setup(format);
      const original = URI.file(absolute('第二章.txt'));
      for (const name of ['../escape.txt', 'sub/name.txt', '   ', '.', '..', '第十章.txt']) {
        api.input.push(name);
        await invoke('wordCount.rename', original);
        expect(await readProjectText(root, '第二章.txt')).toBe('手机灵感 hello world');
      }
      const prompts = api.prompt.mock.calls.length;
      await invoke('wordCount.rename', URI.file(root.path!));
      await invoke('wordCount.rename', URI.file(absolute('novel-helper')));
      expect(api.prompt.mock.calls).toHaveLength(prompts);
      state.openFiles.push({ path: original.fsPath, workspaceRoot: root, content: 'dirty', savedContent: 'saved' });
      api.confirm.mockResolvedValue('确定');
      await invoke('wordCount.delete', original);
      expect(await readProjectText(root, '第二章.txt')).toBe('手机灵感 hello world');
      expect(state.openFiles[0]!.content).toBe('dirty');
      state.openFiles = [];
      let answer!: (value: string) => void;
      api.prompt.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
      const pending = invoke('wordCount.rename', original);
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
      state.rootEntry = null; state.rootEntry = root;
      answer('迟到.txt'); await pending;
      expect(await readProjectText(root, '迟到.txt')).toBeNull();
      expect(await readProjectText(root, '第二章.txt')).toBe('手机灵感 hello world');
    });
    it('rejects a file command retired while waiting at the workspace mutation gate', async () => {
      await setup(format);
      let release!: () => void;
      const blocking = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      api.input.push('排队.txt');
      const pending = invoke('wordCount.rename', URI.file(absolute('第二章.txt')));
      await vi.waitFor(() => expect(api.prompt).toHaveBeenCalled());
      // Allow the completed prompt to enqueue the edit, then retire its extension.
      await Promise.resolve(); await Promise.resolve();
      for (const subscription of context.subscriptions) subscription.dispose();
      release(); await blocking; await pending;
      expect(await readProjectText(root, '排队.txt')).toBeNull();
      expect(await readProjectText(root, '第二章.txt')).toBe('手机灵感 hello world');
    });
    it('rejects invalid indices, dirty order buffers and an index prompt from a retired session', async () => {
      await setup(format);
      const node = { resourceUri: URI.file(absolute('第二章.txt')) };
      api.input.push('NaN');
      await invoke('wordCount.setIndexManual', node);
      expect(api.messages).toContain('请输入有效数字');
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
      state.openFiles.push({
        path: absolute(WORD_COUNT_ORDER_PATH),
        workspaceRoot: root,
        content: 'unsaved order',
        savedContent: '{}',
      });
      await invoke('wordCount.enableManualOrdering', { resourceUri: URI.file(root.path!) });
      expect(api.messages.some((message) => message.includes('未保存'))).toBe(true);
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
      state.openFiles = [];
      let release!: (value: string) => void;
      api.prompt.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = invoke('wordCount.setIndexManual', node);
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      state.rootEntry = null;
      state.rootEntry = root;
      release('123');
      await pending;
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
    });
    it('refuses incomplete directory indices when a child arrives between listing and the order transaction', async () => {
      await setup(format);
      const list = Fs.list.bind(Fs);
      vi.spyOn(Fs, 'list').mockImplementationOnce(async (entry) => {
        const entries = await list(entry);
        await fs.writeFile(absolute('后来新增.txt'), 'new chapter');
        return entries;
      });
      await invoke('wordCount.enableManualOrdering', { resourceUri: URI.file(root.path!) });
      expect(api.messages.some((message) => message.includes('目录内容已改变'))).toBe(true);
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
      expect(await readProjectText(root, '后来新增.txt')).toBe('new chapter');
    });
    it('invalidates stale counts on save and writes precise counts to the same identity without losing history', async () => {
      await setup(format);
      const history = {
        totalMillis: 123,
        charsAdded: 9,
        charsDeleted: 1,
        sessionsCount: 1,
        lastActiveTime: 5,
        averageCPM: 4,
      };
      await updateTrackingDatabase(root, (snapshot) => {
        snapshot.files['chapter-0']!.writingStats = history;
        snapshot.files['chapter-0']!.futureExtension = { retained: true };
      });
      expect(await trackDocument(root, '第二章.txt')).toBe('chapter-0');
      expect(
        (await readTrackingDatabase(root)).snapshot.files['chapter-0']!.wordCountStats,
      ).toBeUndefined();
      feature.provider.refresh();
      await feature.provider.ensureComputed();
      const saved = (await readTrackingDatabase(root)).snapshot;
      expect(saved.pathMappings['第二章.txt']).toBe('chapter-0');
      expect(saved.files['chapter-0']!.wordCountStats).toEqual(analyzeText('手机灵感 hello world'));
      expect(saved.files['chapter-0']!.writingStats).toEqual(history);
      expect(saved.files['chapter-0']!.futureExtension).toEqual({ retained: true });
      expect(await trackDocument(root, '第二章.txt')).toBe('chapter-0');
      expect(
        (await readTrackingDatabase(root)).snapshot.files['chapter-0']!.wordCountStats,
      ).toEqual(analyzeText('手机灵感 hello world'));
      expect(api.messages).toEqual([]);
    });
    it('refuses to persist an exact count when the source bytes change before database write', async () => {
      await setup(format);
      await trackDocument(root, '第二章.txt');
      const host = feature.host as Required<PortableWordCountHost>;
      const persist = host.persistCounts.bind(host);
      vi.spyOn(host, 'persistCounts').mockImplementationOnce(async (counts, signal) => {
        await fs.writeFile(absolute('第二章.txt'), '外部修改后的正文');
        return persist(counts, signal);
      });
      feature.provider.refresh();
      await feature.provider.ensureComputed();
      expect(
        (await readTrackingDatabase(root)).snapshot.files['chapter-0']!.wordCountStats,
      ).toBeUndefined();
      expect(await readProjectText(root, '第二章.txt')).toBe('外部修改后的正文');
      expect(api.messages).toEqual([]);
    });
    it('keeps dirty database buffers and their original persisted cache while displaying fresh counts', async () => {
      await setup(format);
      await trackDocument(root, '第二章.txt');
      const old = analyzeText('old cache');
      await updateTrackingDatabase(root, (snapshot) => {
        snapshot.files['chapter-0']!.wordCountStats = old;
      });
      const dbPath =
        format === 'sqlite'
          ? 'novel-helper/.anh-fsdb/tracking.db'
          : 'novel-helper/.anh-fsdb/ch/chapter-0.json';
      state.openFiles.push({
        path: absolute(dbPath),
        workspaceRoot: root,
        content: 'unsaved database edit',
        savedContent: 'previous content',
      });
      feature.provider.refresh();
      await feature.provider.ensureComputed();
      expect((await counts())['第二章.txt']).toBe(`(${analyzeText('手机灵感 hello world').total})`);
      expect(
        (await readTrackingDatabase(root)).snapshot.files['chapter-0']!.wordCountStats,
      ).toEqual(old);
      expect(state.openFiles[0]!.content).toBe('unsaved database edit');
      expect(api.messages.some((message) => message.includes('未保存编辑'))).toBe(true);
    });
    it('creates a nested article and folder via existing file transactions and refuses a late workspace prompt', async () => {
      await setup(format);
      api.input.push('手机便签');
      await invoke('wordCount.createNewFile', new NewItemNode(absolute('资料'), 'newFile'));
      expect(api.messages).toEqual([]);
      expect(await readProjectText(root, '资料/手机便签.md')).toBe('');
      expect(api.open).toHaveLength(1);
      api.input.push('新卷');
      await invoke('wordCount.createNewFolder', new NewItemNode(root.path!, 'newFolder'));
      expect((await fs.stat(absolute('新卷'))).isDirectory()).toBe(true);
      state.rootEntry = null;
      state.rootEntry = root;
      api.input.push('不应创建');
      await expect(Promise.resolve().then(() => invoke('wordCount.createNewFile'))).rejects.toThrow(
        '工作区已切换',
      );
      expect(await readProjectText(root, '不应创建.md')).toBeNull();
    });
    it('appends original new-file and new-folder commands after hidden indices with stable new identities and standard events', async () => {
      await setup(format);
      api.config['AndreaNovelHelper.wordCount.order.step'] = 25;
      await writeProjectText(root, '.hidden.md', 'hidden');
      await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      api.input.push('1000'); await invoke('wordCount.setIndexManual', URI.file(absolute('.hidden.md')));
      const will: string[] = [], did: string[] = [];
      context.subscriptions.push(codeFileOperationEvents.onWillCreateFiles(event => { will.push(...event.files.map(uri => uri.fsPath)); }),
        codeFileOperationEvents.onDidCreateFiles(event => { did.push(...event.files.map(uri => uri.fsPath)); }));
      api.input.push('手机新章'); await invoke('wordCount.createNewFile');
      await writeProjectText(root, '.ftignore', '新卷');
      api.input.push('新卷'); await invoke('wordCount.createNewFolder');
      const snapshot = (await readTrackingDatabase(root)).snapshot;
      const uuid = snapshot.pathMappings['手机新章.md']!;
      expect(uuid).toBeTruthy(); expect(Object.keys(snapshot.files).filter(id => id === uuid)).toHaveLength(1);
      const model = (await readOrderDocument(root, snapshot)).model;
      expect(model.snapshot().indexes[`f:${uuid}`]).toBe(1025);
      const folderId = Object.entries(model.snapshot().dirUuidMap).find(([name]) => orderPathKey(name) === orderPathKey(absolute('新卷')))![1];
      expect(model.snapshot().indexes[`d:${folderId}`]).toBe(1050);
      expect(snapshot.pathMappings['新卷']).toBeUndefined();
      expect(will.map(orderPathKey)).toEqual([absolute('手机新章.md'), absolute('新卷')].map(orderPathKey));
      expect(did).toEqual(will); expect(api.open).toHaveLength(1);
      expect(api.messages).toEqual([]);
    });
    it('runs all four original adjacent commands against full file and directory order, including hidden neighbors', async () => {
      await setup(format);
      await writeProjectText(root, '.hidden.txt', 'hidden');
      await fs.mkdir(absolute('甲卷')); await fs.mkdir(absolute('乙卷')); await fs.mkdir(absolute('.隐藏卷'));
      await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      for (const [name, index] of [['第二章.txt', 10], ['.hidden.txt', 20], ['第十章.txt', 30], ['甲卷', 100], ['.隐藏卷', 150], ['乙卷', 200]] as const) {
        api.input.push(String(index)); await invoke('wordCount.setIndexManual', URI.file(absolute(name)));
      }
      for (const [command, anchor, name] of [
        ['insertFileAbove', '第十章.txt', '十前'], ['insertFileBelow', '第二章.txt', '二后'],
        ['insertFolderAbove', '乙卷', '乙前'], ['insertFolderBelow', '甲卷', '甲后'],
      ]) { api.input.push(name!); await invoke('wordCount.' + command, { resourceUri: URI.file(absolute(anchor!)) }); }
      const snapshot = (await readTrackingDatabase(root)).snapshot, model = (await readOrderDocument(root, snapshot)).model;
      for (const [name, index] of [['十前.md', 25], ['二后.md', 15], ['乙前', 175], ['甲后', 125]] as const) {
        expect(await fs.stat(absolute(name))).toBeTruthy(); expect(model.getIndex(absolute(name))).toBe(index);
      }
      expect(snapshot.pathMappings['第二章.txt']).toBe('chapter-0');
      expect(snapshot.pathMappings['第十章.txt']).toBe('chapter-1');
      expect(api.messages).toEqual([]);
    });
    it('reuses original resequencing for tight indices and binds an unindexed adjacent anchor', async () => {
      await setup(format);
      await writeProjectText(root, '紧凑/a.md', 'a'); await writeProjectText(root, '紧凑/b.md', 'b');
      await invoke('wordCount.enableManualOrdering', URI.file(absolute('紧凑')));
      for (const [name, index] of [['a.md', 10], ['b.md', 11]] as const) {
        api.input.push(String(index)); await invoke('wordCount.setIndexManual', URI.file(absolute('紧凑/' + name)));
      }
      api.input.push('中间'); await invoke('wordCount.insertFileAbove', URI.file(absolute('紧凑/b.md')));
      const model = (await readOrderDocument(root, (await readTrackingDatabase(root)).snapshot)).model;
      expect(model.getIndex(absolute('紧凑/a.md'))!).toBeLessThan(model.getIndex(absolute('紧凑/中间.md'))!);
      expect(model.getIndex(absolute('紧凑/中间.md'))!).toBeLessThan(model.getIndex(absolute('紧凑/b.md'))!);
      await writeProjectText(root, '紧凑/unindexed.md', 'external');
      api.input.push('未索引之后'); await invoke('wordCount.insertFileBelow', URI.file(absolute('紧凑/unindexed.md')));
      const next = (await readOrderDocument(root, (await readTrackingDatabase(root)).snapshot)).model;
      expect(next.getIndex(absolute('紧凑/unindexed.md'))!).toBeLessThan(next.getIndex(absolute('紧凑/未索引之后.md'))!);
      api.config['AndreaNovelHelper.wordCount.order.autoResequence'] = false;
      for (const [name, index] of [['a.md', 10], ['b.md', 11]] as const) {
        api.input.push(String(index)); await invoke('wordCount.setIndexManual', URI.file(absolute('紧凑/' + name)));
      }
      api.input.push('禁止重排'); await invoke('wordCount.insertFileAbove', URI.file(absolute('紧凑/b.md')));
      const fractional = (await readOrderDocument(root, (await readTrackingDatabase(root)).snapshot)).model;
      expect(fractional.getIndex(absolute('紧凑/a.md'))).toBe(10);
      expect(fractional.getIndex(absolute('紧凑/b.md'))).toBe(11);
      expect(fractional.getIndex(absolute('紧凑/禁止重排.md'))).toBe(10.5);
      expect(api.messages).toEqual([]);
    });
    it('refuses stale anchors, invalid names and overwrite without changing existing bytes', async () => {
      await setup(format);
      api.input.push('../越界'); await invoke('wordCount.createNewFile');
      api.input.push('第二章'); await invoke('wordCount.createNewFile');
      // Existing name differs in extension, so create one exact collision too.
      api.input.push('第二章'); await invoke('wordCount.createNewFile');
      expect(await readProjectText(root, '第二章.md')).toBe('');
      let answer!: (name: string) => void;
      api.prompt.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
      const pending = invoke('wordCount.insertFileAbove', URI.file(absolute('第二章.txt')));
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
      await fs.rename(absolute('第二章.txt'), absolute('外部改名.txt'));
      answer('不应创建'); await pending;
      expect(await readProjectText(root, '不应创建.md')).toBeNull();
      expect(await readProjectText(root, '外部改名.txt')).toBe('手机灵感 hello world');
      expect(api.messages.some(message => message.includes('参照项已改变'))).toBe(true);
    });
    it('compensates newly created resources and identities when original order publication fails', async () => {
      await setup(format); await invoke('wordCount.enableManualOrdering', URI.file(root.path!));
      const before = (await readTrackingDatabase(root)).snapshot, oldOrder = await readProjectText(root, WORD_COUNT_ORDER_PATH);
      const write = Fs.writeText;
      vi.spyOn(Fs, 'writeText').mockImplementation((directory, name, value) => name === 'wordcount-order.json' ? Promise.reject(new Error('creation order refused')) : write(directory, name, value));
      api.input.push('撤回章'); await invoke('wordCount.createNewFile');
      api.input.push('撤回卷'); await invoke('wordCount.createNewFolder');
      expect(await readProjectText(root, '撤回章.md')).toBeNull();
      await expect(fs.stat(absolute('撤回卷'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual(before.pathMappings);
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe(oldOrder);
      expect(api.open).toEqual([]);
      expect(api.messages.filter(message => message.includes('creation order refused'))).toHaveLength(2);
    });
    it('rejects new resource creation if its extension retires while waiting at the workspace gate', async () => {
      await setup(format);
      const workspaceEdits = await import('../src/services/codeWorkspaceEdits');
      const gesture = vi.spyOn(workspaceEdits, 'performCodeWorkspaceFileGesture');
      let release!: () => void;
      const blocking = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      api.input.push('排队新章'); const pending = invoke('wordCount.createNewFile');
      try { await vi.waitFor(() => expect(gesture).toHaveBeenCalled()); for (const subscription of context.subscriptions) subscription.dispose(); }
      finally { release(); await blocking; await pending; }
      expect(await readProjectText(root, '排队新章.md')).toBeNull(); expect(api.open).toEqual([]);
    });
    it('retains four physical count slots across three forced refreshes without publishing retired counts', async () => {
      await setup(format);
      await writeProjectText(root, '第四章.txt', '初稿'); await trackDocument(root, '第四章.txt');
      await feature.provider.ensureComputed();
      await (feature.tree as unknown as CodeTreeView<WordCountTreeNode>).refresh(); feature.tree.dispose();
      const before = (await readTrackingDatabase(root)).snapshot;
      const countFile = feature.host.countFile.bind(feature.host);
      let stage = 1, active = 0, peak = 0, release!: () => void;
      const blocker = new Promise<void>(resolve => { release = resolve; });
      const calls: { stage: number; file: string; signal: AbortSignal }[] = [];
      vi.spyOn(feature.host, 'countFile').mockImplementation(async (file, signal) => {
        const captured = stage; calls.push({ stage: captured, file, signal });
        peak = Math.max(peak, ++active);
        try {
          // The old transport deliberately ignores cancellation and returns its real old source result.
          const result = await countFile(file, new AbortController().signal);
          if (captured === 1) { await blocker; }
          return result;
        } finally { active--; }
      });
      const snapshots = vi.spyOn(feature.host as Required<Pick<PortableWordCountHost, 'writeSnapshot'>>, 'writeSnapshot');
      const persist = vi.spyOn(feature.host as Required<Pick<PortableWordCountHost, 'persistCounts'>>, 'persistCounts');
      const { window } = await import('vscode'), progress = vi.spyOn(window, 'withProgress');
      const computations: Promise<void>[] = [];
      feature.provider.refresh(undefined, true); computations.push(feature.provider.ensureComputed());
      try {
        await vi.waitFor(() => expect(active).toBe(4));
        stage = 2; await writeProjectText(root, '第四章.txt', '中间版本 hello');
        feature.provider.refresh(undefined, true); computations.push(feature.provider.ensureComputed());
        await vi.waitFor(() => expect(progress).toHaveBeenCalledTimes(2));
        stage = 3; await writeProjectText(root, '第四章.txt', '最终手机灵感 hello world');
        feature.provider.refresh(undefined, true); computations.push(feature.provider.ensureComputed());
        await vi.waitFor(() => expect(progress).toHaveBeenCalledTimes(3));
        expect(calls).toHaveLength(4); expect(peak).toBe(4);
        expect(calls.every(call => call.signal.aborted)).toBe(true);
        expect(persist).not.toHaveBeenCalled(); expect(snapshots).not.toHaveBeenCalled();
      } finally { release(); await Promise.all(computations); }
      expect(peak).toBe(4); expect(active).toBe(0);
      expect(calls.filter(call => call.stage === 2)).toHaveLength(0);
      expect(calls.filter(call => call.stage === 3)).toHaveLength(4);
      expect(persist).toHaveBeenCalledTimes(1); expect(snapshots).toHaveBeenCalledTimes(1);
      const after = (await readTrackingDatabase(root)).snapshot;
      expect(after.pathMappings).toEqual(before.pathMappings);
      expect((await counts())['第四章.txt']).toBe(`(${analyzeText('最终手机灵感 hello world').total})`);
      expect(api.messages).toEqual([]);
    });
    it('cancels a late counter and re-counts only the requested subtree', async () => {
      await setup(format);
      const count = vi.spyOn(feature.host, 'countFile');
      await fs.writeFile(absolute('第二章.txt'), '刚刚修改的正文');
      await invoke('wordCount.forceRecountHere', { resourceUri: URI.file(absolute('第二章.txt')) });
      expect(count.mock.calls.map(([file]) => file)).toEqual([absolute('第二章.txt')]);
      expect((await counts())['第二章.txt']).toBe(`(${analyzeText('刚刚修改的正文').total})`);
      let release!: (value: { stats: TextStats; mtime: number; size: number }) => void;
      let activeSignal: AbortSignal | undefined;
      count.mockImplementationOnce(
        (_path, signal) => {
          activeSignal = signal;
          return (
          new Promise((resolve) => {
            release = resolve;
          }));
        },
      );
      feature.provider.refresh(absolute('第二章.txt'));
      const snapshotBefore = await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH);
      const saveSnapshot = vi.spyOn(feature.host, 'writeSnapshot');
      const pending = feature.provider.ensureComputed();
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      feature.provider.dispose();
      expect(activeSignal?.aborted).toBe(true);
      release({ stats: analyzeText('late '.repeat(100)), mtime: 1, size: 1 });
      await pending;
      expect(saveSnapshot).not.toHaveBeenCalled();
      expect(await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH)).toBe(snapshotBefore);
      expect(await feature.provider.getChildren()).toEqual([]);
      expect(api.messages).toEqual([]);
    });
  },
);

describe('shared Code cache boundaries', () => {
  it('serializes physical large-file exact reads across refreshes and skips retired waiting reads', async () => {
    api.config['AndreaNovelHelper.wordCount.largeFileThreshold'] = 1;
    let stage = 1, active = 0, peak = 0, release!: () => void;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    const calls: { file: string; signal: AbortSignal }[] = [], reports: unknown[] = [];
    const fresh = analyzeText('最新精确正文 hello world');
    const persistCounts = vi.fn(), writeSnapshot = vi.fn();
    const host: PortableWordCountHost = {
      root: URI.file(root.path!), isCurrent: () => true,
      path: { join: path.join, resolve: path.resolve, dirname: path.dirname, extname: path.extname },
      prepare: async () => ({ supportedExtensions: ['txt'], orderManager: null, isIgnored: () => false, isResourceMarker: () => false }),
      readDirectory: async () => [{ name: `large-${stage}.txt`, isDirectory: () => false }],
      stat: async () => ({ mtimeMs: 1, size: 100 }),
      countFile: async (file, signal) => {
        calls.push({ file, signal }); peak = Math.max(peak, ++active);
        try { if (file.endsWith('large-1.txt')) { await blocker; } return { stats: fresh, mtime: 1, size: 100 }; }
        finally { active--; }
      },
      persistCounts, writeSnapshot, report: error => reports.push(error),
    };
    const provider = new PortableWordCountProvider(host, context.workspaceState);
    context.subscriptions.push(provider);
    const computations = [provider.ensureComputed()];
    try {
      await vi.waitFor(() => expect(active).toBe(1));
      stage = 2; provider.refresh(); computations.push(provider.ensureComputed());
      await vi.waitFor(async () => expect((await provider.getChildren())[0]?.description).toBe('(62)'));
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(calls).toHaveLength(1);
      stage = 3; provider.refresh(); computations.push(provider.ensureComputed());
      await vi.waitFor(async () => expect((await provider.getChildren())[0]?.description).toBe('(62)'));
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(calls).toHaveLength(1); expect(calls[0]!.signal.aborted).toBe(true);
      expect(persistCounts).not.toHaveBeenCalled(); expect(writeSnapshot).not.toHaveBeenCalled();
    } finally { release(); await Promise.all(computations); }
    expect(peak).toBe(1); expect(active).toBe(0);
    expect(calls.map(call => path.basename(call.file))).toEqual(['large-1.txt', 'large-3.txt']);
    expect(persistCounts).toHaveBeenCalledTimes(1); expect(writeSnapshot).toHaveBeenCalledTimes(1);
    expect(provider.getWorkspaceTotalStats()).toEqual(fresh); expect(reports).toEqual([]);
    expect((await provider.getChildren())[0]!.description).toBe(`(${fresh.total})`);
  });
  it('shows pending cut state even before a directory count has completed', () => {
    const uri = URI.file(absolute('资料'));
    const item = new WordCountItem(uri, '资料', analyzeText(''), 1, true, false, false, {
      cutClipboard: () => new Set([uri.fsPath]),
    });
    expect(item.description).toMatch(/^✂.*计算中/);
    expect((item.tooltip as vscode.MarkdownString).value).toContain('已剪切 (待粘贴)');
  });
  it('consumes an already moved cut after native order publication fails, without retrying its old source', async () => {
    await setup('json');
    await writeProjectText(root, '草稿/anchor.txt', 'anchor');
    const paste = vi.fn(async (source: vscode.Uri, target: vscode.Uri) => {
      await fs.rename(source.fsPath, target.fsPath);
      throw new WordCountPastePublicationError('文件粘贴已完成，但排序保存失败');
    });
    const setCut = vi.fn();
    registerPortableWordCountClipboard(context, {
      root: URI.file(root.path!), isCurrent: () => true, selection: () => [],
      paste, setCut, refresh() {},
    });
    await invoke('wordCount.cut', URI.file(absolute('第二章.txt')));
    await invoke('wordCount.paste', URI.file(absolute('草稿')));
    await invoke('wordCount.paste', URI.file(absolute('草稿')));
    expect(paste).toHaveBeenCalledTimes(1);
    expect(await readProjectText(root, '第二章.txt')).toBeNull();
    expect(await readProjectText(root, '草稿/第二章.txt')).toBe('手机灵感 hello world');
    expect(api.messages).toEqual([expect.stringContaining('排序保存失败')]);
    expect(setCut).toHaveBeenLastCalledWith(null);
    expect(api.status).toContain('粘贴完成: 1 项');
  });
  it.each([
    ['C:/Books/Novel', 'c:/books/novel/章节.txt', 'c:/books/novel-other/章节.txt'],
    ['//HOST/Share/Book', '//host/share/book/章节.txt', '//host/share/book-other/章节.txt'],
  ])('accepts Code URI case variants for %s and rejects sibling roots', (base, valid, sibling) => {
    const rootUri = URI.file(base);
    expect(wordCountRelativePath(rootUri, valid)).toBe('章节.txt');
    expect(() => wordCountRelativePath(rootUri, sibling)).toThrow('路径不属于');
  });
  it('keeps Windows URI drive casing compatible while preserving POSIX case boundaries', () => {
    expect(
      workspaceRelativePath(
        { kind: 'directory', name: 'book', path: 'C:\\Books\\Novel' },
        'c:\\Books\\Novel\\章节.txt',
      ),
    ).toBe('章节.txt');
    expect(
      workspaceRelativePath(
        { kind: 'directory', name: 'book', path: '//HOST/Share/Book' },
        '//host/share/book/Chapter.txt',
      ),
    ).toBe('Chapter.txt');
    expect(() =>
      workspaceRelativePath(
        { kind: 'directory', name: 'book', path: '/Books/Novel' },
        '/books/Novel/chapter.txt',
      ),
    ).toThrow();
    expect(() =>
      workspaceRelativePath(
        { kind: 'directory', name: 'book', path: 'C:/Book' },
        'c:/Book-other/chapter.txt',
      ),
    ).toThrow();
  });
  it('keeps a failed precise count visibly estimated instead of silently publishing zero', async () => {
    api.config['AndreaNovelHelper.wordCount.largeFileThreshold'] = 1;
    const failure = new Error('read failed'),
      reports: unknown[] = [];
    const fresh = analyzeText('重试后的精确正文 hello');
    const countFile = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue({ stats: fresh, mtime: 1, size: 100 });
    const provider = new PortableWordCountProvider(
      {
        root: URI.file(root.path!),
        isCurrent: () => true,
        path: {
          join: (first, ...parts) => URI.joinPath(URI.file(first), ...parts).fsPath,
          resolve: (value) => URI.file(value).fsPath,
          dirname: (value) => URI.joinPath(URI.file(value), '..').fsPath,
          extname: path.extname,
        },
        prepare: async () => ({
          supportedExtensions: ['txt'],
          orderManager: null,
          isIgnored: () => false,
          isResourceMarker: () => false,
        }),
        readDirectory: async () => [{ name: 'large.txt', isDirectory: () => false }],
        stat: async () => ({ mtimeMs: 1, size: 100 }),
        countFile,
        report: (error) => reports.push(error),
      },
      context.workspaceState,
    );
    context.subscriptions.push(provider);
    await provider.ensureComputed();
    const [node] = await provider.getChildren();
    expect(node!.description).toBe('(62)');
    expect((node!.tooltip as vscode.MarkdownString).value).toContain('估算值');
    expect((node!.iconPath as vscode.ThemeIcon).id).toBe('loading~spin');
    expect(reports).toHaveLength(1);
    expect(provider.getWorkspaceTotalStats()?.total).toBe(62);
    provider.refresh(); await provider.ensureComputed();
    expect(countFile).toHaveBeenCalledTimes(2);
    expect(provider.getWorkspaceTotalStats()).toEqual(fresh);
    const [retried] = await provider.getChildren();
    expect(retried!.description).toBe(`(${fresh.total})`);
    expect((retried!.tooltip as vscode.MarkdownString).value).not.toContain('估算值');
    expect((retried!.iconPath as vscode.ThemeIcon | undefined)?.id).not.toBe('loading~spin');
    expect(reports).toHaveLength(1);
  });
  it('forces a fresh count when Git is absent, and awaits asynchronous metadata persistence', async () => {
    const cached = analyzeText('old '.repeat(50)),
      fresh = analyzeText('中文 hello');
    const order: string[] = [],
      memory = new Map();
    const host: WordCountFileStatsHost = {
      path: {
        join: path.join,
        resolve: path.resolve,
        dirname: path.dirname,
        extname: path.extname,
      },
      statsCache: memory,
      forcedPaths: new Set(),
      largeApproxPending: new Set(),
      recountRegisteredFiles: [],
      allowPersistentCache: false,
      isCurrent: () => true,
      isPathForced: () => false,
      stat: async () => ({ mtimeMs: 1, size: 1 }),
      countFile: async () => ({ stats: fresh, mtime: 1, size: 1 }),
      tracker: {
        getDataManager: () => ({
          getFileByPath: () => ({ wordCountStats: cached, mtime: 1, size: 1 }),
          addOrUpdateFile: async () => {
            order.push('metadata');
          },
          updateWordCountStats: async () => {
            await Promise.resolve();
            order.push('stats');
          },
        }),
      },
      scheduleFileStat() {},
      scheduleLargeAccurate() {},
      markDirDirty() {},
      enqueueDirRecompute() {},
    };
    expect(await getOrCalculateWordCountFileStats(host, absolute('chapter.txt'))).toEqual(fresh);
    expect(order).toEqual(['metadata', 'stats']);
    expect(memory.get(absolute('chapter.txt')).stats).toEqual(fresh);
  });
  it('invalidates prepared policy and refuses publishing after an async directory read loses its session', async () => {
    let current = true,
      release!: (value: { name: string; isDirectory(): boolean }[]) => void;
    const provider = new PortableWordCountProvider(
      {
        root: URI.file(root.path!),
        isCurrent: () => current,
        path: {
          join: path.join,
          resolve: path.resolve,
          dirname: path.dirname,
          extname: path.extname,
        },
        prepare: async () => ({
          supportedExtensions: ['txt'],
          orderManager: null,
          isIgnored: () => false,
          isResourceMarker: () => false,
        }),
        readDirectory: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
        stat: async () => ({ mtimeMs: 1, size: 1 }),
        countFile: async () => ({ stats: analyzeText('content') }),
        report: (error) => {
          throw error;
        },
      },
      context.workspaceState,
    );
    context.subscriptions.push(provider);
    const pending = provider.getChildren();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    current = false;
    release([{ name: 'late.txt', isDirectory: () => false }]);
    expect(await pending).toEqual([]);
    expect(provider.getItemById(absolute('late.txt'))).toBeUndefined();
  });
});
