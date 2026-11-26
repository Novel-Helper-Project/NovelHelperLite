import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { analyzeText, mergeStats, type TextStats } from '@anh/compat-core';
import { WordCountDirectoryQueue, type WordCountDirectoryQueueHost } from '../../andrea-novel-helper/src/compat-core/wordCountDirectoryQueue';
import {
  readWordCountDirectoryAggregate,
  type WordCountAggregateHost,
  type WordCountDirectoryEntry,
} from '@anh/compat-core/word-count-tree';

// These functions use no editor surface; retain the real TreeItem base without loading Monaco's DOM host.
vi.mock('vscode', async () => ({ TreeItem: (await import('../src/services/codeTreeViews')).TreeItem }));

function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
function queueHost(root = '/book') {
  return {
    root,
    key: (directory: string) => directory,
    dirname: (directory: string) => path.posix.dirname(directory),
    isCurrent: (): boolean => true,
    read: vi.fn<(directory: string, signal: AbortSignal) => Promise<string>>(directory => Promise.resolve(directory)),
    publish: vi.fn<(directory: string, result: string) => void>(),
    changed: vi.fn<(directories: readonly string[]) => void>(),
    report: vi.fn<(directory: string, error: unknown) => void>(),
  } satisfies WordCountDirectoryQueueHost<string>;
}

describe('shared Code directory event queue', () => {
  it('aggregates a seeded startup tree bottom-up exactly once per directory', async () => {
    const host = queueHost(), queue = new WordCountDirectoryQueue(host);
    const directories = ['/book', '/book/a', '/book/a/deep', '/book/b', '/book/b/deep'];
    for (const directory of [...directories].reverse()) queue.enqueue(directory);
    await queue.whenIdle();
    expect(host.read.mock.calls.map(([directory]) => directory)).toEqual([...directories].reverse());
    expect(host.publish).toHaveBeenCalledTimes(directories.length); queue.dispose();
  });
  it('coalesces pending changes and propagates through every ancestor once with a batched refresh', async () => {
    const host = queueHost(), queue = new WordCountDirectoryQueue(host);
    for (let index = 0; index < 100; index++) queue.enqueue('/book/part/chapter');
    await queue.whenIdle();
    expect(host.read.mock.calls.map(([directory]) => directory)).toEqual(['/book/part/chapter', '/book/part', '/book']);
    expect(host.publish).toHaveBeenCalledTimes(3);
    expect(host.changed).toHaveBeenCalledExactlyOnceWith(['/book/part/chapter', '/book/part', '/book']);
    expect(host.report).not.toHaveBeenCalled(); queue.dispose();
  });
  it('retires a read changed in flight, keeps its physical slot, then reads the latest revision', async () => {
    const blocker = gate(), host = queueHost();
    let active = 0, peak = 0, revision = 1;
    host.read.mockImplementation(async (directory, signal) => {
      const observed = revision; peak = Math.max(peak, ++active);
      try {
        if (observed === 1) { await blocker.promise; expect(signal.aborted).toBe(true); }
        return `${directory}:${observed}`;
      } finally { active--; }
    });
    const queue = new WordCountDirectoryQueue(host);
    queue.enqueue('/book/part'); await Promise.resolve();
    revision = 2; queue.enqueue('/book/part'); queue.enqueue('/book/part'); queue.enqueue('/book/other');
    await Promise.resolve(); expect(host.read).toHaveBeenCalledOnce();
    blocker.release(); await queue.whenIdle();
    expect(peak).toBe(1);
    expect(host.publish.mock.calls.every(([, result]) => result.endsWith(':2'))).toBe(true);
    expect(host.publish.mock.calls.map(([directory]) => directory)).toEqual(['/book/part', '/book/other', '/book']);
    expect(host.report).not.toHaveBeenCalled(); queue.dispose();
  });
  it('keeps failed reads out of publication and ancestor propagation, then permits later changes', async () => {
    const host = queueHost(), failure = new Error('directory unavailable');
    host.read.mockRejectedValueOnce(failure);
    const queue = new WordCountDirectoryQueue(host);
    queue.enqueue('/book/missing'); await queue.whenIdle();
    expect(host.publish).not.toHaveBeenCalled(); expect(host.changed).not.toHaveBeenCalled();
    expect(host.report).toHaveBeenCalledExactlyOnceWith('/book/missing', failure);
    queue.enqueue('/book/retry'); await queue.whenIdle();
    expect(host.publish.mock.calls.map(([directory]) => directory)).toEqual(['/book/retry', '/book']); queue.dispose();
  });
  it('lets an event-loop callback run before a large batch of already-cached listings finishes', async () => {
    const host = queueHost(), queue = new WordCountDirectoryQueue(host);
    let publishedAtYield = -1;
    const input = new Promise<void>(resolve => { setTimeout(() => { publishedAtYield = host.publish.mock.calls.length; resolve(); }, 0); });
    for (let index = 0; index < 96; index++) queue.enqueue(`/book/part-${index}`);
    await queue.whenIdle(); await input;
    expect(publishedAtYield).toBeGreaterThan(0);
    expect(publishedAtYield).toBeLessThan(host.publish.mock.calls.length); queue.dispose();
  });
  it.each([
    ['/book', '/book/chapter', '/book-sibling/chapter', false],
    ['C:/Book', 'c:/BOOK/chapter', 'C:/Book-sibling/chapter', true],
    ['//HOST/share/Book', '//host/SHARE/book/chapter', '//host/share/book2/chapter', true],
    ['/Book', '/Book/chapter', '/book/chapter', false],
    ['/', '/chapter', 'C:/outside', false],
  ] as const)('contains ancestors within %s and respects platform casing', async (root, accepted, rejected, fold) => {
    const host = queueHost(root); host.key = directory => fold ? directory.toLowerCase() : directory;
    const queue = new WordCountDirectoryQueue(host);
    queue.enqueue(rejected); queue.enqueue(accepted); await queue.whenIdle();
    expect(host.read.mock.calls[0]?.[0]).toBe(accepted);
    expect(host.read.mock.calls.at(-1)?.[0].toLowerCase()).toBe(root.toLowerCase());
    expect(host.read.mock.calls.some(([directory]) => directory === rejected)).toBe(false); queue.dispose();
  });
  it('waits for actual retired I/O after disposal and suppresses both publication and refresh', async () => {
    const host = queueHost(), blocker = gate();
    let signal!: AbortSignal;
    host.read.mockImplementation(async (_directory, received) => { signal = received; await blocker.promise; return 'late'; });
    const queue = new WordCountDirectoryQueue(host);
    queue.enqueue('/book/part'); await Promise.resolve();
    queue.enqueue('/book/other'); queue.dispose(); queue.enqueue('/book/new');
    expect(signal.aborted).toBe(true); expect(queue.size).toBe(1);
    let idle = false; const drained = queue.whenIdle().then(() => { idle = true; });
    await Promise.resolve(); expect(idle).toBe(false);
    blocker.release(); await drained;
    expect(host.read).toHaveBeenCalledOnce(); expect(host.publish).not.toHaveBeenCalled();
    expect(host.changed).not.toHaveBeenCalled(); expect(host.report).not.toHaveBeenCalled();
  });
  it('does not publish into a host that retires while directory I/O is pending', async () => {
    const host = queueHost(), blocker = gate(); let current = true;
    host.isCurrent = () => current;
    host.read.mockImplementation(async () => { await blocker.promise; return 'late'; });
    const queue = new WordCountDirectoryQueue(host);
    queue.enqueue('/book/part'); await Promise.resolve(); current = false; blocker.release(); await queue.whenIdle();
    expect(host.publish).not.toHaveBeenCalled(); expect(host.report).not.toHaveBeenCalled(); queue.dispose();
  });
});

type AggregateHost = Parameters<typeof readWordCountDirectoryAggregate>[0];
function aggregateHost(entries: WordCountDirectoryEntry[]): AggregateHost {
  return {
    path: {
      join: (base, ...parts) => path.posix.join(base, ...parts),
      extname: name => path.posix.extname(name),
      resolve: directory => path.posix.resolve(directory),
    },
    statsCache: new Map(), dirAggCache: new Map(),
    isCurrent: () => true, isIgnored: () => false, isPathForced: () => false,
    readDirectory: () => Promise.resolve(entries),
  } satisfies Pick<WordCountAggregateHost, keyof AggregateHost>;
}
function entry(name: string, directory = false) { return { name, isDirectory: () => directory }; }
function cache(host: AggregateHost, file: string, stats: TextStats) { host.statsCache.set(file, { stats, mtime: 1 }); }

describe('original Code nonrecursive directory aggregation', () => {
  it('merges complete stats for direct files and cached child directories without recounting or recursing', async () => {
    const host = aggregateHost([entry('chapter.TXT'), entry('child', true), entry('missing.txt'), entry('reference.pdf'), entry('.gitignore'), entry('ignored.txt')]);
    const direct = analyzeText('正文 hello!'), child = analyzeText('子目录 world');
    cache(host, '/book/chapter.TXT', direct); cache(host, '/book/ignored.txt', analyzeText('skip'));
    host.dirAggCache.set('/book/child', { stats: child, ts: 1 });
    host.isIgnored = directory => directory.endsWith('/ignored.txt');
    const result = await readWordCountDirectoryAggregate(host, '/book', ['txt']);
    expect(result.stats).toEqual(mergeStats(direct, child));
    expect(result.processedFiles).toEqual(new Set(['/book/chapter.TXT']));
    expect(result.filesToCount).toEqual([{ path: '/book/missing.txt', force: false }]);
    expect(host.dirAggCache.has('/book')).toBe(false);
  });
  it('captures forced descendants before the host may clear the ancestor marker', async () => {
    const host = aggregateHost([entry('cached.txt'), entry('missing.txt')]);
    cache(host, '/book/cached.txt', analyzeText('old'));
    host.isPathForced = directory => directory === '/book';
    const result = await readWordCountDirectoryAggregate(host, '/book', ['txt']);
    expect(result.forced).toBe(true);
    expect(result.filesToCount).toEqual([{ path: '/book/cached.txt', force: true }, { path: '/book/missing.txt', force: true }]);
  });
  it('preserves previous aggregates on failed reads instead of returning a false zero', async () => {
    const host = aggregateHost([]), previous = analyzeText('previous');
    host.dirAggCache.set('/book', { stats: previous, ts: 1 });
    host.readDirectory = () => Promise.reject(new Error('permission denied'));
    await expect(readWordCountDirectoryAggregate(host, '/book', ['txt'])).rejects.toThrow('permission denied');
    expect(host.dirAggCache.get('/book')?.stats).toEqual(previous);
  });
  it('rejects a directory read after its generation retires without changing cache maps', async () => {
    const host = aggregateHost([entry('late.txt')]); let current = true;
    host.isCurrent = () => current;
    host.readDirectory = () => { current = false; return Promise.resolve([entry('late.txt')]); };
    await expect(readWordCountDirectoryAggregate(host, '/book', ['txt'])).rejects.toThrow('retired');
    expect(host.dirAggCache.size).toBe(0); expect(host.statsCache.size).toBe(0);
  });
});
