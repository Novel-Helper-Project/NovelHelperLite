/* VS Code test transports keep asynchronous host contracts for constant responses. */
/* eslint-disable @typescript-eslint/require-await */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type * as vscode from 'vscode';
import { analyzeText, mergeStats, parseWordCountSnapshot, WORD_COUNT_SNAPSHOT_PATH, type TextStats, type FileMetadata, type IDatabaseBackend, type WordCountTaskQueue, type WordCountExactQueue, type WordCountDirectoryQueue, type WordCountVerifiedCacheQueue } from '@anh/compat-core';
import type { WordCountDirectoryAggregate } from '@anh/compat-core/word-count-tree';

type Result = { stats: TextStats; hash: string; mtime: number; size: number };
const state = vi.hoisted(() => ({
  root: '', format: 'json', threshold: 1024 * 1024,
  snapshotEnabled: false, gitNeedsCount: true,
  skipStartupStat: false,
  progress: [] as { message?: string; increment?: number }[],
  gitPause: undefined as Promise<void> | undefined, gitChecks: 0,
  ignored: new Set<string>(),
  manager: undefined as unknown,
  count: vi.fn<(file: string, force: boolean) => Promise<Result>>(),
  changeRoot: () => {}, save: (() => {}) as (file: string) => void,
  registered: new Set<unknown>(),
}));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const { MarkdownString, ThemeIcon } = await import('../src/services/codeRuntimePrimitives');
  const { TreeItem, TreeItemCollapsibleState } = await import('../src/services/codeTreeViews');
  const changed = new EventEmitter<void>(), saved = new EventEmitter<{ uri: { fsPath: string } }>();
  state.changeRoot = () => changed.fire(); state.save = file => saved.fire({ uri: { fsPath: file } });
  const subscribe = <T>(event: (listener: (value: T) => unknown) => vscode.Disposable, listener: (value: T) => unknown) => {
    const subscription = event(listener); state.registered.add(subscription);
    return new Disposable(() => { state.registered.delete(subscription); subscription.dispose(); });
  };
  return {
    Uri: URI, Disposable, EventEmitter, MarkdownString, ThemeIcon, TreeItem, TreeItemCollapsibleState,
    ProgressLocation: { Notification: 15 },
    workspace: {
      get workspaceFolders() { return [{ uri: URI.file(state.root), name: 'book', index: 0 }]; }, textDocuments: [],
      onDidSaveTextDocument: (listener: (doc: { uri: { fsPath: string } }) => unknown) => subscribe(saved.event, listener),
      onDidChangeWorkspaceFolders: (listener: () => unknown) => subscribe(changed.event, listener),
      getConfiguration: (section: string) => ({ get: (key: string, fallback: unknown) => {
        if (section === 'AndreaNovelHelper.database' && key === 'backend') return state.format;
        if (section === 'AndreaNovelHelper.startupSnapshot' && key === 'enabled') return state.snapshotEnabled;
        if (key === 'wordCount.largeFileThreshold') return state.threshold;
        if (key === 'wordCount.skipStartupStatCheck') return state.skipStartupStat;
        return fallback;
      } }),
    },
    window: {
      withProgress: async (_options: unknown, action: (progress: { report(value: { message?: string; increment?: number }): void }) => Promise<unknown>) => action({ report: value => state.progress.push(value) }),
      showInformationMessage: vi.fn(),
    },
  };
});
vi.mock('../../andrea-novel-helper/src/utils/utils', async () => ({
  getSupportedExtensions: () => ['txt', 'md', 'ojson5'],
  mergeStats: (await import('@anh/compat-core')).mergeStats,
  isExternalResourceMarkerFile: () => false,
}));
vi.mock('../../andrea-novel-helper/src/utils/WordCount/asyncWordCounter.js', () => ({
  countAndAnalyzeOffThread: (file: string, _hint: unknown, force: boolean) => state.count(file, force),
  getFileMetadataFromCache: async () => null,
}));
vi.mock('../../andrea-novel-helper/src/utils/tracker/fileTracker', () => ({
  getFileTracker: () => state.manager ? { getDataManager: () => state.manager } : undefined,
}));
vi.mock('../../andrea-novel-helper/src/utils/tracker/globalFileTracking', () => ({
  registerFileChangeCallback: () => {}, unregisterFileChangeCallback: () => {}, getFileUuid: () => undefined,
}));
vi.mock('../../andrea-novel-helper/src/utils/Git/gitGuard', () => ({
  GitGuard: class { async init() {} dispose() {} reset() {} async shouldCountByGitOnly() { state.gitChecks++; await state.gitPause; return state.gitNeedsCount; } },
}));
vi.mock('../../andrea-novel-helper/src/utils/Parser/gitignoreParser', () => ({ CombinedIgnoreParser: class {} }));
vi.mock('../../andrea-novel-helper/src/utils/ignoreUtils', () => ({ isFileIgnored: (file: string) => state.ignored.has(file.replace(/\\/g, '/').split('/').at(-1)!) }));
vi.mock('../../andrea-novel-helper/src/utils/md_plain', () => ({ mdToPlainText: () => ({ text: '' }) }));
vi.mock('../../andrea-novel-helper/src/utils/txt_plain', () => ({ txtToPlainText: () => ({ text: '' }) }));
vi.mock('../../andrea-novel-helper/src/utils/WordCount/wordCountCutHelper', () => ({ getCutClipboard: () => null }));
vi.mock('../../andrea-novel-helper/src/utils/Order/wordCountOrder', () => ({ WordCountOrderManager: class {} }));
vi.mock('../../andrea-novel-helper/src/mcp/scriptExtensions', () => ({}));
vi.mock('../../andrea-novel-helper/src/utils/obsidianInlineConfig', () => ({}));

const source = '../../andrea-novel-helper/src/';
interface Manager {
  backendInitPromise: Promise<void>; backend: IDatabaseBackend;
  addOrUpdateFile(file: string): Promise<string>;
  getFileByPathAsync(file: string): Promise<FileMetadata | undefined>;
  forceSave(): Promise<void>; dispose(): Promise<void>;
}
interface Provider {
  getOrCalculateFileStats(file: string, force?: boolean): Promise<TextStats>;
  fileTasks: WordCountTaskQueue<TextStats>; exactTasks: WordCountExactQueue;
  cacheTasks: WordCountVerifiedCacheQueue; backendTasks: WordCountTaskQueue<void>;
  memoryTasks: WordCountTaskQueue<{ mtimeMs: number; size: number }>;
  directoryTasks?: WordCountDirectoryQueue<WordCountDirectoryAggregate>;
  statsCache: Map<string, { stats: TextStats }>;
  dirAggCache: Map<string, { stats: TextStats; ts: number }>;
  previousDirAggCache: Map<string, { stats: TextStats; ts: number }>;
  largeApproxPending: Set<string>;
  forcedPaths: Set<string>;
  invalidateCache(file: string): void; refreshIgnoreParser(): void; dispose(): void;
  maybeShowInitialProgress(): Promise<void>; enqueueDirRecompute(directory: string): void; markDirty(): void;
  readDirectoryAggregate(directory: string, signal: AbortSignal): Promise<WordCountDirectoryAggregate>;
  restoreStartupSnapshot(content: unknown, root: string, files: readonly string[]): Promise<{ candidates: string[]; restored: number }>;
  scanStartupFiles(root: string, generation: number): Promise<{ files: string[]; directories: string[] }>;
  prefetchDirStatsBatchIfPossible(files: string[]): Promise<number>;
  initialProgressCompleted: boolean;
  scheduleBackendCompute(root: string, entries: [], files: string[]): Promise<void>;
  getChildren(): Promise<vscode.TreeItem[]>;
  verifyFileCache(file: string): Promise<void>;
}
const { FileTrackingDataManager } = await import(source + 'utils/tracker/fileTrackingData.ts') as { FileTrackingDataManager: new (root: string) => Manager };
const { WordCountProvider } = await import(source + 'Provider/view/wordCountProvider.ts') as {
  WordCountProvider: { new (memento: vscode.Memento): Provider; prototype: Provider };
};
const { countStableWritingFile } = await import(source + 'utils/WordCount/verifiedWordCountCache.ts') as {
  countStableWritingFile(this: void, file: string, count: () => Promise<TextStats>): Promise<Result>;
};
const releases: (() => void)[] = [];
const deferred = () => { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); releases.push(release); return { promise, release }; };
let directory: string, manager: Manager | undefined, provider: Provider | undefined;
let initialProgress: MockInstance<Provider['maybeShowInitialProgress']>;
let directoryScheduling: MockInstance<Provider['enqueueDirRecompute']>;
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-native-count-queue-'));
  state.root = directory; state.manager = undefined; state.threshold = 1024 * 1024;
  state.snapshotEnabled = false; state.gitNeedsCount = true;
  state.skipStartupStat = false; state.progress.length = 0;
  state.gitPause = undefined; state.gitChecks = 0;
  state.ignored.clear();
  await fs.mkdir(path.join(directory, '.git'));
  initialProgress = vi.spyOn(WordCountProvider.prototype, 'maybeShowInitialProgress').mockResolvedValue();
  directoryScheduling = vi.spyOn(WordCountProvider.prototype, 'enqueueDirRecompute').mockImplementation(() => {});
  vi.spyOn(WordCountProvider.prototype, 'markDirty').mockImplementation(() => {});
  state.count.mockReset().mockImplementation(file => countStableWritingFile(file, async () => analyzeText(await fs.readFile(file, 'utf8'))));
});
afterEach(async () => {
  for (const release of releases.splice(0)) release();
  provider?.dispose();
  await provider?.fileTasks.whenIdle(); await provider?.exactTasks.whenIdle();
  await provider?.directoryTasks?.whenIdle(); await provider?.cacheTasks.whenIdle(); await provider?.backendTasks.whenIdle(); await provider?.memoryTasks.whenIdle(); provider = undefined;
  await manager?.dispose(); manager = undefined; state.manager = undefined;
  vi.restoreAllMocks(); await fs.rm(directory, { recursive: true, force: true });
});
async function open(format: 'json' | 'sqlite') {
  state.format = format;
  manager = new FileTrackingDataManager(directory); await manager.backendInitPromise;
  state.manager = manager;
  provider = new WordCountProvider({ get: <T>(_key: string, fallback?: T) => fallback, update: async () => {} } as unknown as vscode.Memento);
  return provider;
}
async function create(name: string, text = '手机灵感 hello') {
  const file = path.join(directory, name); await fs.writeFile(file, text); return file;
}

describe.each(['json', 'sqlite'] as const)('native Code shared task queue (%s)', format => {
  it('renders real native TreeItems and drains one coalesced background scan into original metadata and totals', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format);
    await fs.mkdir(path.join(directory, 'part')); await create('direct.txt'); await create('part/child.txt');
    const root = (await import('vscode')).Uri.file(directory).fsPath;
    const first = provider.scheduleBackendCompute(root, [], []), duplicate = provider.scheduleBackendCompute(root, [], []);
    expect(duplicate).toBe(first); await first;
    expect(state.count.mock.calls.map(([file]) => path.basename(file)).sort()).toEqual(['child.txt', 'direct.txt']);
    expect([...provider.dirAggCache].find(([file]) => file.toLowerCase() === directory.toLowerCase())?.[1].stats.total).toBe(2 * analyzeText('手机灵感 hello').total);
    const nodes = await provider.getChildren();
    expect(nodes.map(node => node.label)).toContain('direct.txt');
    expect(nodes.find(node => node.label === 'direct.txt')?.description).toContain(String(analyzeText('手机灵感 hello').total));
    await provider.backendTasks.whenIdle(); await provider.cacheTasks.whenIdle();
  });
  it('forces each nested source through the backend once and preserves original identities', async () => {
    directoryScheduling.mockRestore(); const provider = await open(format);
    await fs.mkdir(path.join(directory, 'part')); const file = await create('part/forced.txt');
    const direct = await create('direct.txt'); await provider.getOrCalculateFileStats(direct);
    await provider.getOrCalculateFileStats(file); await provider.directoryTasks!.whenIdle();
    const before = await manager!.getFileByPathAsync(file); state.count.mockClear();
    provider.forcedPaths.add(directory);
    await provider.scheduleBackendCompute(path.join(directory, 'part'), [], []);
    expect(state.count.mock.calls.sort(([a], [b]) => a.localeCompare(b))).toEqual([[direct, true], [file, true]].sort(([a], [b]) => String(a).localeCompare(String(b))));
    expect((await manager!.getFileByPathAsync(file))?.uuid).toBe(before?.uuid);
  });
  it('shares four source-validation slots across independent overlapping prefetch calls', async () => {
    const provider = await open(format), files: string[] = [];
    for (let i = 0; i < 9; i++) { const file = await create(`${i}.txt`); files.push(file); await provider.getOrCalculateFileStats(file); }
    provider.statsCache.clear(); state.gitNeedsCount = false; state.gitChecks = 0;
    const blocker = deferred(); state.gitPause = blocker.promise;
    const calls = [files, [...files].reverse(), files.slice(2)].map(group => provider.prefetchDirStatsBatchIfPossible(group));
    try { await vi.waitFor(() => expect(state.gitChecks).toBe(4)); expect(provider.cacheTasks.activeCount).toBe(4); }
    finally { blocker.release(); }
    await Promise.all(calls); await provider.cacheTasks.whenIdle(); expect(provider.statsCache.size).toBe(9);
  });
  it('retains retired prefetch I/O slots until the source verifier finishes after leave-and-return', async () => {
    const provider = await open(format), files: string[] = [];
    for (let i = 0; i < 5; i++) { const file = await create(`${i}.txt`); files.push(file); await provider.getOrCalculateFileStats(file); }
    provider.statsCache.clear(); state.gitNeedsCount = false; state.gitChecks = 0;
    const blocker = deferred(); state.gitPause = blocker.promise;
    const old = provider.prefetchDirStatsBatchIfPossible(files).catch(error => error as Error);
    await vi.waitFor(() => expect(state.gitChecks).toBe(4));
    state.root = directory + '-other'; state.changeRoot(); state.root = directory; state.changeRoot();
    const next = provider.prefetchDirStatsBatchIfPossible(files);
    expect(provider.cacheTasks.activeCount).toBe(4);
    await Promise.resolve(); expect(state.gitChecks).toBe(4); expect(provider.statsCache.size).toBe(0);
    blocker.release(); expect(await old).toBeInstanceOf(Error); expect(await next).toBe(5); await provider.cacheTasks.whenIdle();
    expect(provider.statsCache.size).toBe(5);
  });
  it('runs activation verification through the bounded stable-count and persistence pipeline', async () => {
    const provider = await open(format), blocker = deferred(), files: string[] = [];
    for (let i = 0; i < 6; i++) { const file = await create(`${i}.txt`); files.push(file); await provider.getOrCalculateFileStats(file); }
    state.count.mockClear();
    const count = state.count.getMockImplementation()!;
    state.count.mockImplementation(async (file, force) => { await blocker.promise; return count(file, force); });
    const verification = files.map(file => provider.verifyFileCache(file));
    try { await vi.waitFor(() => expect(state.count).toHaveBeenCalledTimes(4)); }
    finally { blocker.release(); }
    await Promise.all(verification); await provider.fileTasks.whenIdle();
    expect(state.count.mock.calls.every(([, force]) => force)).toBe(true);
    for (const file of files) expect((await manager!.getFileByPathAsync(file))?.wordCountStatsHash).toMatch(/^[a-f\d]{64}$/);
  });
  it('does not turn unindexed, ignored or unsupported activated files into writing metadata', async () => {
    const provider = await open(format), unindexed = await create('unindexed.txt'), ignored = await create('ignored.txt'), image = await create('image.png');
    state.ignored.add('ignored.txt');
    await Promise.all([unindexed, ignored, image].map(file => provider.verifyFileCache(file)));
    expect(state.count).not.toHaveBeenCalled(); expect(provider.statsCache.size).toBe(0);
    for (const file of [unindexed, ignored, image]) expect(await manager!.getFileByPathAsync(file)).toBeFalsy();
  });
  it('retires a real backend preparation and lets its replacement reuse only verified current-session results', async () => {
    directoryScheduling.mockRestore(); const provider = await open(format), files: string[] = [];
    for (let i = 0; i < 5; i++) { const file = await create(`${i}.txt`); files.push(file); await provider.getOrCalculateFileStats(file); }
    await provider.directoryTasks!.whenIdle(); provider.statsCache.clear(); provider.dirAggCache.clear();
    state.gitNeedsCount = false; state.gitChecks = 0; state.count.mockClear();
    const blocker = deferred(); state.gitPause = blocker.promise;
    const old = provider.scheduleBackendCompute(directory, [], []).catch(error => error as Error);
    await vi.waitFor(() => expect(state.gitChecks).toBe(4));
    state.root = directory + '-other'; state.changeRoot(); state.root = directory; state.changeRoot();
    const next = provider.scheduleBackendCompute(directory, [], []);
    expect(provider.cacheTasks.activeCount).toBe(4); expect(provider.statsCache.size).toBe(0);
    blocker.release(); expect(await old).toBeInstanceOf(Error); await next;
    expect(provider.statsCache.size).toBe(5); expect(state.count).not.toHaveBeenCalled();
    expect([...provider.dirAggCache].find(([file]) => file.toLowerCase() === directory.toLowerCase())?.[1].stats.total).toBe(5 * analyzeText('手机灵感 hello').total);
  });
  it('runs real startup discovery, file scheduling and bottom-up aggregation without rendering TreeItems', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format);
    await fs.mkdir(path.join(directory, 'empty')); await fs.mkdir(path.join(directory, 'part'));
    await fs.mkdir(path.join(directory, 'node_modules'));
    await create('direct.TXT'); await create('part/child.txt'); await create('node_modules/ignored.txt');
    await create('参考.csv'); await create('忽略.txt'); state.ignored.add('忽略.txt');
    initialProgress.mockRestore();
    await provider.maybeShowInitialProgress();
    await provider.fileTasks.whenIdle(); await provider.directoryTasks?.whenIdle();
    expect(provider.initialProgressCompleted).toBe(true);
    expect(state.progress[0]?.message).toContain('扫描文件中');
    expect(state.progress.some(value => value.message?.includes('检查缓存中'))).toBe(true);
    expect(state.progress.at(-1)?.message).toContain('字数统计已准备就绪');
    expect(state.count.mock.calls.map(([file]) => path.basename(file)).sort()).toEqual(['child.txt', 'direct.TXT']);
    const key = (file: string) => path.resolve(file).toLowerCase();
    expect([...provider.dirAggCache].find(([file]) => key(file) === key(directory))?.[1].stats.total).toBe(2 * analyzeText('手机灵感 hello').total);
    expect([...provider.dirAggCache].find(([file]) => key(file) === key(path.join(directory, 'empty')))?.[1].stats.total).toBe(0);
  });
  it('does not publish a startup scan after a workspace leaves and returns', async () => {
    const provider = await open(format), blocker = deferred(), scanned = deferred();
    await create('late.txt');
    const scan = provider.scanStartupFiles.bind(provider);
    vi.spyOn(provider, 'scanStartupFiles').mockImplementationOnce(async (root, generation) => {
      const result = await scan(root, generation); scanned.release(); await blocker.promise; return result;
    });
    initialProgress.mockRestore(); const startup = provider.maybeShowInitialProgress(); await scanned.promise;
    state.root = directory + '-other'; state.changeRoot(); state.root = directory; state.changeRoot();
    blocker.release(); await startup;
    expect(provider.statsCache.size).toBe(0); expect(state.count).not.toHaveBeenCalled();
    expect(provider.initialProgressCompleted).toBe(false);
    expect(state.progress.some(value => value.message?.includes('准备就绪'))).toBe(false);
  });
  it('finishes an empty startup through shared progress without counting private files', async () => {
    const provider = await open(format); initialProgress.mockRestore();
    await provider.maybeShowInitialProgress();
    expect(provider.initialProgressCompleted).toBe(true); expect(state.count).not.toHaveBeenCalled();
    expect(state.progress.at(-1)?.message).toContain('准备就绪 (0 个文件)');
  });
  it.each([false, true])('preserves the original skipStartupStatCheck=%s policy for verified memory', async skip => {
    const provider = await open(format);
    // Native editor callers pass Uri.fsPath, including its Windows drive normalization.
    const file = (await import('vscode')).Uri.file(await create('warm.txt')).fsPath;
    const original = await provider.getOrCalculateFileStats(file);
    const identity = (await manager!.getFileByPathAsync(file))!;
    const updated = '源已经更新 updated source';
    await fs.writeFile(file, updated);
    state.skipStartupStat = skip; state.count.mockClear();
    initialProgress.mockRestore(); await provider.maybeShowInitialProgress();
    await provider.fileTasks.whenIdle();
    const expected = skip ? original : analyzeText(updated);
    if (skip) expect(state.count).not.toHaveBeenCalled(); else expect(state.count).toHaveBeenCalledWith(file, true);
    expect(provider.statsCache.get(file)?.stats).toEqual(expected);
    const persisted = (await manager!.getFileByPathAsync(file))!;
    expect(persisted.wordCountStats).toEqual(expected); expect(persisted.uuid).toBe(identity.uuid);
    expect(provider.initialProgressCompleted).toBe(true);
  });
  it('prewarms original metadata using at most four source/Git validations', async () => {
    const provider = await open(format), files: string[] = [];
    for (let i = 0; i < 9; i++) { const file = await create(`${i}.txt`); files.push(file); await provider.getOrCalculateFileStats(file); }
    provider.statsCache.clear(); state.gitNeedsCount = false; state.gitChecks = 0;
    const blocker = deferred(); state.gitPause = blocker.promise;
    const prefetch = provider.prefetchDirStatsBatchIfPossible(files);
    try { await vi.waitFor(() => expect(state.gitChecks).toBe(4)); expect(provider.statsCache.size).toBe(0); }
    finally { blocker.release(); }
    expect(await prefetch).toBe(9); expect(provider.statsCache.size).toBe(9);
  });
  it('rejects stale prefetch publication when the workspace leaves and returns during validation', async () => {
    const provider = await open(format), file = await create('prefetch.txt');
    await provider.getOrCalculateFileStats(file); provider.statsCache.clear(); state.gitNeedsCount = false; state.gitChecks = 0;
    const blocker = deferred(); state.gitPause = blocker.promise;
    const prefetch = provider.prefetchDirStatsBatchIfPossible([file]);
    await vi.waitFor(() => expect(state.gitChecks).toBe(1));
    state.root = directory + '-other'; state.changeRoot(); state.root = directory; state.changeRoot();
    blocker.release(); await expect(prefetch).rejects.toThrow('启动会话已失效'); expect(provider.statsCache.size).toBe(0);
  });
  it('skips forced metadata during prefetch and completes a cache-only startup', async () => {
    const provider = await open(format), file = await create('cached.txt');
    await provider.getOrCalculateFileStats(file); provider.statsCache.clear(); state.gitNeedsCount = false; state.count.mockClear();
    provider.forcedPaths.add(directory);
    expect(await provider.prefetchDirStatsBatchIfPossible([file])).toBe(0); expect(provider.statsCache.size).toBe(0);
    provider.forcedPaths.clear(); initialProgress.mockRestore(); await provider.maybeShowInitialProgress();
    expect(provider.initialProgressCompleted).toBe(true); expect(state.count).not.toHaveBeenCalled(); expect(provider.statsCache.size).toBe(1);
    expect(state.progress.at(-1)?.message).toContain('准备就绪 (1 个文件)');
  });
  it('writes all calculated files to the original v1 snapshot even when no TreeItems were rendered', async () => {
    const provider = await open(format), file = await create('未渲染.txt');
    await provider.getOrCalculateFileStats(file); state.snapshotEnabled = true; provider.dispose();
    const content = await fs.readFile(path.join(directory, ...WORD_COUNT_SNAPSHOT_PATH.split('/')), 'utf8');
    expect(parseWordCountSnapshot(content)).toEqual(['未渲染.txt']);
    expect(JSON.parse(content)).toMatchObject({ version: 1, files: [{ rel: '未渲染.txt', stats: analyzeText('手机灵感 hello') }] });
    const names = await fs.readdir(path.dirname(path.join(directory, ...WORD_COUNT_SNAPSHOT_PATH.split('/'))));
    expect(names).toEqual(['wordcount-files.json']);
  });
  it.each(['legacy', 'v1'] as const)('restores %s hints through real source and original metadata verification', async schema => {
    const provider = await open(format), file = await create('接续.txt');
    const original = await provider.getOrCalculateFileStats(file);
    provider.statsCache.clear(); state.gitNeedsCount = false; state.count.mockClear();
    const content = { version: 1, files: schema === 'legacy' ? ['接续.txt', '../outside.txt'] : [{ rel: '接续.txt', stats: { total: 99999 } }] };
    expect((await provider.restoreStartupSnapshot(content, directory, [file])).restored).toBe(1);
    expect(provider.statsCache.get(file)?.stats).toEqual(original); expect(state.count).not.toHaveBeenCalled();
    await fs.writeFile(file, '内容已经变化 changed'); provider.statsCache.clear();
    expect((await provider.restoreStartupSnapshot(content, directory, [file])).restored).toBe(0);
    expect(provider.statsCache.size).toBe(0);
  });
  it('trusts v1 snapshot and database stats directly without Git or count when skipStartupStatCheck is enabled', async () => {
    const provider = await open(format);
    const { Uri } = await import('vscode');
    const snapFile = Uri.file(await create('快照章节.txt', '磁盘已变更但宽容模式跳过校验')).fsPath;
    const dbFile = Uri.file(await create('库章节.txt', '数据库预热原文 hello')).fsPath;
    const dbOriginal = await provider.getOrCalculateFileStats(dbFile);
    await fs.writeFile(dbFile, '磁盘已变更的库章节内容 changed');
    provider.statsCache.clear();
    const trustedSnapshotStats = analyzeText('宽容快照字数');
    await fs.mkdir(path.dirname(path.join(directory, ...WORD_COUNT_SNAPSHOT_PATH.split('/'))), { recursive: true });
    await fs.writeFile(
      path.join(directory, ...WORD_COUNT_SNAPSHOT_PATH.split('/')),
      JSON.stringify({ version: 1, files: [{ rel: '快照章节.txt', mtime: 100, size: 18, stats: trustedSnapshotStats }] }),
      'utf8',
    );
    state.snapshotEnabled = true;
    state.skipStartupStat = true;
    state.gitNeedsCount = true;
    state.gitChecks = 0;
    state.count.mockClear();
    initialProgress.mockRestore();
    await provider.maybeShowInitialProgress();
    await provider.fileTasks.whenIdle();
    expect(state.gitChecks).toBe(0);
    expect(state.count).not.toHaveBeenCalled();
    expect(provider.statsCache.get(snapFile)?.stats).toEqual(trustedSnapshotStats);
    expect(provider.statsCache.get(dbFile)?.stats).toEqual(dbOriginal);
    expect(provider.initialProgressCompleted).toBe(true);
  });
  it('retires snapshot verification when the workspace leaves and returns during Git validation', async () => {
    const provider = await open(format), file = await create('退休快照.txt'), blocker = deferred();
    await provider.getOrCalculateFileStats(file); provider.statsCache.clear();
    state.gitNeedsCount = false; state.gitPause = blocker.promise; state.gitChecks = 0;
    const restore = provider.restoreStartupSnapshot({ files: ['退休快照.txt'] }, directory, [file]);
    await vi.waitFor(() => expect(state.gitChecks).toBeGreaterThan(0));
    state.root = path.join(directory, 'other'); state.changeRoot(); state.root = directory; state.changeRoot();
    blocker.release(); await expect(restore).rejects.toThrow('快照会话已失效');
    expect(provider.statsCache.size).toBe(0);
  });
  it('publishes real nested file counts through the shared directory queue up to the workspace root', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format);
    await fs.mkdir(path.join(directory, 'part'));
    const direct = await create('direct.txt', '直接正文 hello');
    const nested = await create('part/chapter.txt', '嵌套正文 world');
    const counts = await Promise.all([provider.getOrCalculateFileStats(direct), provider.getOrCalculateFileStats(nested)]);
    await provider.fileTasks.whenIdle(); await provider.directoryTasks!.whenIdle();
    expect(provider.dirAggCache.get(path.join(directory, 'part'))?.stats).toEqual(counts[1]);
    expect(provider.dirAggCache.get(directory)?.stats).toEqual(mergeStats(counts[0], counts[1]));
    expect(state.count).toHaveBeenCalledTimes(2);
    for (const file of [direct, nested]) expect((await manager!.getFileByPathAsync(file))?.wordCountStatsHash).toMatch(/^[a-f\d]{64}$/);
  });
  it('retires a captured directory aggregate when its workspace leaves and returns', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format), file = await create('late.txt'), blocker = deferred(), captured = deferred();
    const oldStats = analyzeText('old'), newStats = analyzeText('新的正文 hello');
    provider.statsCache.set(file, { stats: oldStats });
    const read = provider.readDirectoryAggregate.bind(provider);
    const aggregate = vi.spyOn(provider, 'readDirectoryAggregate').mockImplementationOnce(async (directory, signal) => {
      const result = await read(directory, signal); captured.release(); await blocker.promise;
      expect(signal.aborted).toBe(true); return result;
    });
    provider.enqueueDirRecompute(directory); const oldQueue = provider.directoryTasks!;
    await captured.promise;
    state.root = path.join(directory, 'other'); state.changeRoot(); state.root = directory; state.changeRoot();
    provider.statsCache.set(file, { stats: newStats }); provider.enqueueDirRecompute(directory);
    await provider.directoryTasks!.whenIdle(); blocker.release(); await oldQueue.whenIdle();
    expect(aggregate).toHaveBeenCalledTimes(2);
    expect(provider.dirAggCache.get(directory)?.stats).toEqual(newStats);
  });
  it('keeps force attached to queued file counts after the ancestor directory flag is cleared', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format), file = await create('forced.txt', '新的正文 hello');
    provider.statsCache.set(file, { stats: analyzeText('old') }); provider.forcedPaths.add(directory);
    provider.enqueueDirRecompute(directory); await provider.directoryTasks!.whenIdle();
    await provider.fileTasks.whenIdle(); await provider.directoryTasks!.whenIdle();
    expect(provider.forcedPaths.has(directory)).toBe(false);
    expect(state.count).toHaveBeenCalledExactlyOnceWith(file, true);
    expect(provider.dirAggCache.get(directory)?.stats).toEqual(analyzeText('新的正文 hello'));
    expect((await manager!.getFileByPathAsync(file))?.wordCountStats).toEqual(analyzeText('新的正文 hello'));
  });
  it('keeps previous aggregates when the actual filesystem refuses a directory read', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format), missing = path.join(directory, 'removed'), previous = analyzeText('previous');
    provider.dirAggCache.set(missing, { stats: previous, ts: 1 });
    provider.previousDirAggCache.set(missing, { stats: previous, ts: 1 });
    provider.enqueueDirRecompute(missing); await provider.directoryTasks!.whenIdle();
    expect(provider.dirAggCache.get(missing)?.stats).toEqual(previous);
    expect(provider.previousDirAggCache.get(missing)?.stats).toEqual(previous);
    expect(provider.dirAggCache.has(directory)).toBe(false); expect(state.count).not.toHaveBeenCalled();
  });
  it('does not read a same-prefix sibling directory through the native queue', async () => {
    directoryScheduling.mockRestore();
    const provider = await open(format), aggregate = vi.spyOn(provider, 'readDirectoryAggregate');
    provider.enqueueDirRecompute(directory + '-sibling'); await provider.directoryTasks!.whenIdle();
    expect(aggregate).not.toHaveBeenCalled(); expect(provider.dirAggCache.size).toBe(0);
  });
  it('bounds the original provider to four file calculations and coalesces duplicate paths', async () => {
    const provider = await open(format), blocker = deferred();
    let active = 0, peak = 0;
    const count = state.count.getMockImplementation()!;
    state.count.mockImplementation(async (file, force) => {
      peak = Math.max(peak, ++active);
      try { await blocker.promise; return await count(file, force); } finally { active--; }
    });
    const files = await Promise.all(Array.from({ length: 9 }, (_, index) => create(`${index}.txt`)));
    const requests = files.map(file => provider.getOrCalculateFileStats(file));
    const duplicate = provider.getOrCalculateFileStats(files[0]!);
    expect(duplicate).toBe(requests[0]);
    try { await vi.waitFor(() => expect(state.count).toHaveBeenCalledTimes(4)); }
    finally { blocker.release(); }
    await Promise.all(requests); await provider.fileTasks.whenIdle();
    expect(peak).toBe(4); expect(state.count).toHaveBeenCalledTimes(9);
    for (const file of files) expect((await manager!.getFileByPathAsync(file))?.wordCountStatsHash).toMatch(/^[a-f\d]{64}$/);
  });
  it('rejects a sibling workspace path before counting or touching the database', async () => {
    const provider = await open(format);
    const outside = path.join(directory + '-sibling', 'chapter.txt');
    await expect(provider.getOrCalculateFileStats(outside)).rejects.toThrow('越界');
    expect(state.count).not.toHaveBeenCalled(); expect(provider.statsCache.size).toBe(0);
  });
  it('routes serial large-file exact results through the real manager and original backend', async () => {
    const provider = await open(format); state.threshold = 1;
    let active = 0, peak = 0;
    const count = state.count.getMockImplementation()!;
    state.count.mockImplementation(async (file, force) => {
      peak = Math.max(peak, ++active);
      try { return await count(file, force); } finally { active--; }
    });
    const files = await Promise.all([create('长文.txt', '正文 hello '.repeat(100)), create('另一篇.txt', '另文 world '.repeat(100))]);
    await Promise.all(files.map(file => provider.getOrCalculateFileStats(file)));
    await provider.exactTasks.whenIdle(); await provider.fileTasks.whenIdle(); await manager!.forceSave();
    expect(state.count).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
    for (const file of files) {
      expect(state.count.mock.calls.find(([target]) => target === file)?.[1]).toBe(true);
      const metadata = (await manager!.getFileByPathAsync(file))!;
      expect(metadata.wordCountStats).toEqual(analyzeText(await fs.readFile(file, 'utf8')));
      expect(metadata.wordCountStatsHash).toBe(metadata.hash); expect(metadata.wordCountStatsExtension).toBe('.txt');
      expect(await manager!.backend.loadFileMetadata(metadata.uuid)).toMatchObject({ wordCountStatsHash: metadata.hash, wordCountStatsExtension: '.txt' });
      expect(provider.largeApproxPending.has(file)).toBe(false);
    }
  });
  it('keeps physical large-file counts serial after retiring a live native generation', async () => {
    const provider = await open(format); state.threshold = 1;
    const oldFile = await create('旧长文.txt'), nextFile = await create('新长文.txt', '新正文 hello world');
    const blocker = deferred(), started = deferred(), count = state.count.getMockImplementation()!;
    let active = 0, peak = 0;
    state.count.mockImplementation(async (file, force) => {
      peak = Math.max(peak, ++active);
      try {
        const result = await count(file, force);
        if (file === oldFile) { started.release(); await blocker.promise; }
        return result;
      } finally { active--; }
    });
    await provider.getOrCalculateFileStats(oldFile); await started.promise;
    provider.refreshIgnoreParser();
    await provider.getOrCalculateFileStats(nextFile);
    try {
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(state.count.mock.calls.map(([file]) => file)).toEqual([oldFile]);
      expect(active).toBe(1); expect(provider.largeApproxPending.has(nextFile)).toBe(true);
    } finally { blocker.release(); await provider.exactTasks.whenIdle(); await provider.fileTasks.whenIdle(); }
    expect(peak).toBe(1); expect(active).toBe(0);
    expect(state.count.mock.calls.map(([file]) => file)).toEqual([oldFile, nextFile]);
    expect(await manager!.getFileByPathAsync(oldFile)).toBeUndefined();
    expect((await manager!.getFileByPathAsync(nextFile))?.wordCountStats).toEqual(analyzeText('新正文 hello world'));
    expect(provider.largeApproxPending.has(nextFile)).toBe(false);
  });
  it('keeps a failed large-file estimate pending and never persists a false zero', async () => {
    const provider = await open(format); state.threshold = 1;
    const file = await create('失败.txt');
    state.count.mockRejectedValue(new Error('source unavailable'));
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const estimate = await provider.getOrCalculateFileStats(file);
    await provider.exactTasks.whenIdle(); await provider.fileTasks.whenIdle();
    expect(estimate.total).toBeGreaterThan(0); expect(provider.largeApproxPending.has(file)).toBe(true);
    expect((await manager!.getFileByPathAsync(file))?.wordCountStats).toBeUndefined();
    expect(report).toHaveBeenCalled();
  });
  it('retains identity/history and clears the estimate marker after retrying a failed large count', async () => {
    const provider = await open(format); state.threshold = 1;
    const file = await create('重试.txt'), count = state.count.getMockImplementation()!;
    const uuid = await manager!.addOrUpdateFile(file);
    const original = (await manager!.getFileByPathAsync(file))!;
    original.writingStats = { totalMillis: 1000, charsAdded: 2, charsDeleted: 0,
      lastActiveTime: 1000, sessionsCount: 1, averageCPM: 120, achievedMilestones: [1] };
    state.count.mockRejectedValueOnce(new Error('temporary read failure'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await provider.getOrCalculateFileStats(file); await provider.exactTasks.whenIdle();
    expect(provider.largeApproxPending.has(file)).toBe(true);
    state.count.mockImplementation(count);
    expect(await provider.getOrCalculateFileStats(file)).toEqual(analyzeText('手机灵感 hello'));
    expect(provider.largeApproxPending.has(file)).toBe(false);
    const after = (await manager!.getFileByPathAsync(file))!;
    expect(after.uuid).toBe(uuid); expect(after.writingStats).toEqual(original.writingStats);
    expect(after.wordCountStatsHash).toBe(after.hash);
  });
  it('retires old source work before an updated request can publish or persist', async () => {
    const provider = await open(format), file = await create('修改.txt'), blocker = deferred();
    const count = state.count.getMockImplementation()!;
    state.count.mockImplementationOnce(async (file, force) => {
      const result = await count(file, force); await blocker.promise; return result;
    });
    const old = provider.getOrCalculateFileStats(file);
    await vi.waitFor(() => expect(state.count).toHaveBeenCalledOnce());
    provider.invalidateCache(file);
    const fresh = provider.getOrCalculateFileStats(file);
    await expect(old).rejects.toThrow('retired');
    await fs.writeFile(file, '回家继续写作 new words'); blocker.release();
    expect(await fresh).toEqual(analyzeText('回家继续写作 new words'));
    const metadata = (await manager!.getFileByPathAsync(file))!;
    expect(metadata.wordCountStats).toEqual(analyzeText('回家继续写作 new words'));
  });
  it('cancels a workspace that leaves and returns, then removes save/folder listeners on disposal', async () => {
    const provider = await open(format), file = await create('切换.txt'), blocker = deferred();
    const count = state.count.getMockImplementation()!;
    state.count.mockImplementationOnce(async (file, force) => {
      const result = await count(file, force); await blocker.promise; return result;
    });
    const previous = state.registered.size, old = provider.getOrCalculateFileStats(file);
    await vi.waitFor(() => expect(state.count).toHaveBeenCalledOnce());
    state.root = path.join(directory, 'other'); state.changeRoot(); state.root = directory; state.changeRoot();
    await expect(old).rejects.toThrow('retired'); blocker.release(); await provider.fileTasks.whenIdle();
    expect(provider.statsCache.has(file)).toBe(false);
    expect((await manager!.getFileByPathAsync(file))?.wordCountStats).toBeUndefined();
    provider.dispose();
    expect(state.registered.size).toBe(previous - 2);
    const reads = state.count.mock.calls.length; state.save(file); state.changeRoot();
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(state.count).toHaveBeenCalledTimes(reads);
    expect(initialProgress).not.toHaveBeenCalled();
  });
});
