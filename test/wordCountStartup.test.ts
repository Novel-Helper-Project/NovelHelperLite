import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import ignore from 'ignore';
import { readFile } from 'node:fs/promises';
import { analyzeText, isFileIgnoredWithPath } from '@anh/compat-core';
import { scanWordCountStartup, forEachWordCountStartupFile, prepareWordCountStartup, countWordCountStartupRequests, createWordCountStartupProgress, readWordCountStartupCacheSettings, checkWordCountStartupMemoryCache, type WordCountStartupScanHost, type WordCountStartupProgress } from '../../andrea-novel-helper/src/compat-core/wordCountStartup';
import type { WordCountResourceEntry } from '../../andrea-novel-helper/src/compat-core/wordCountResources';
import { addIgnoreContent, isIgnoredRelative } from '../../andrea-novel-helper/src/utils/Parser/portableIgnore';

function entry(name: string, directory = false, link = false): WordCountResourceEntry {
  return { name, isDirectory: () => directory, isFile: () => !directory, isSymbolicLink: () => link };
}
function fixture(tree: Record<string, WordCountResourceEntry[]>) {
  return {
    root: '/book', join: (directory, name) => path.posix.join(directory, name), extensions: ['txt', 'ojson5'], check: vi.fn(),
    isIgnored: vi.fn<(path: string) => boolean>(() => false),
    readDirectory: vi.fn((directory: string) => Promise.resolve(tree[directory] ?? [])),
    report: vi.fn(),
  } satisfies WordCountStartupScanHost;
}
function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe('Code-owned startup discovery', () => {
  it('discovers writing files and empty directories, excluding links, references and private data', async () => {
    const host = fixture({
      '/book': [entry('章.TXT'), entry('人物.ojson5'), entry('参考.csv'), entry('.wcignore'), entry('.gitignore'), entry('part', true), entry('empty', true),
        entry('.git', true), entry('node_modules', true), entry('novel-helper', true), entry('linked.txt', false, true), entry('alias', true, true),
        entry('../escape.txt'), entry('bad/name.txt'), entry('bad\\name.txt'), { name: 'socket.txt', isDirectory: () => false, isFile: () => false }],
      '/book/part': [entry('子章.txt')],
      '/book/novel-helper': [entry('.anh-fsdb', true), entry('file-tracking.json'), entry('wordcount-order.json'), entry('便签', true)],
      '/book/novel-helper/便签': [entry('手机灵感.txt')],
    });
    const result = await scanWordCountStartup(host);
    expect(result.files.sort()).toEqual(['/book/part/子章.txt', '/book/novel-helper/便签/手机灵感.txt', '/book/人物.ojson5', '/book/章.TXT'].sort());
    expect(result.directories).toContain('/book/empty');
    expect(host.readDirectory.mock.calls.map(([directory]) => directory).sort()).toEqual([...result.directories].sort());
    for (const directory of result.directories.slice(1)) expect(result.directories.indexOf(path.posix.dirname(directory))).toBeLessThan(result.directories.indexOf(directory));
  });
  it('uses original Git negation and quoted wcignore cleaning through the normal ignore policy', async () => {
    const git = ignore().add('*.txt\n!keep.txt\n!手机灵感.txt'), wc = ignore();
    addIgnoreContent(wc, '.wcignore', '"手机灵感.txt" # 便签说明');
    const host = fixture({ '/book': [entry('keep.txt'), entry('drop.txt'), entry('手机灵感.txt'), entry('角色.ojson5')] });
    host.isIgnored.mockImplementation(file => isFileIgnoredWithPath(file, {
      workspaceRoot: '/book', respectGitignore: true, respectWcignore: true, allowedLanguages: ['txt', 'ojson5'],
      ignoreParser: {
        shouldIgnore: file => isIgnoredRelative(git, path.posix.relative('/book', file)) || isIgnoredRelative(wc, path.posix.relative('/book', file)),
        shouldIgnoreByGit: () => false, shouldIgnoreByWordCount: () => false, shouldIgnoreByFileTracking: () => false,
      },
    }, path.posix));
    expect((await scanWordCountStartup(host)).files).toEqual(['/book/keep.txt', '/book/角色.ojson5']);
  });
  it('isolates unreadable directories without declaring them successful empty aggregates', async () => {
    const host = fixture({ '/book': [entry('blocked', true), entry('good.txt')] });
    host.readDirectory.mockImplementation(directory => directory.endsWith('blocked') ? Promise.reject(new Error('denied')) : Promise.resolve([entry('blocked', true), entry('good.txt')]));
    const scan = await scanWordCountStartup(host);
    expect(scan.directories).toEqual(['/book']); expect(scan.files).toEqual(['/book/good.txt']);
    expect(host.report).toHaveBeenCalledWith('/book/blocked', expect.any(Error));
  });
  it.each([true, false])('retires a pending directory read (success=%s) before returning candidates', async succeeds => {
    const blocker = gate(), host = fixture({}); let retired = false;
    host.check.mockImplementation(() => { if (retired) throw new Error('retired'); });
    host.readDirectory.mockImplementation(async () => { await blocker.promise; if (!succeeds) throw new Error('denied'); return [entry('late.txt')]; });
    const scan = scanWordCountStartup(host); retired = true; blocker.release();
    await expect(scan).rejects.toThrow('retired'); expect(host.report).not.toHaveBeenCalled();
  });
  it('traverses deep projects iteratively and lets timers run during cached scans', async () => {
    const host = fixture({}); let timerRan = false;
    const timer = setTimeout(() => { timerRan = true; }, 0);
    host.readDirectory.mockImplementation(directory => Promise.resolve(directory.split('/').length < 400 ? [entry('part', true)] : [entry('deep.txt')]));
    try { expect((await scanWordCountStartup(host)).files[0]).toMatch(/deep\.txt$/); expect(timerRan).toBe(true); }
    finally { clearTimeout(timer); }
  });
});

describe('bounded startup file I/O', () => {
  it.each([1, 4])('limits live operations to %i and isolates individual failures', async concurrency => {
    const blocker = gate(), visited: string[] = [], reported: string[] = []; let active = 0, peak = 0;
    const files = Array.from({ length: 97 }, (_, i) => `${i}.txt`);
    const run = forEachWordCountStartupFile(files, {
      concurrency, check() {},
      async visit(file) {
        peak = Math.max(peak, ++active);
        try { await blocker.promise; visited.push(file); if (file === '3.txt') throw new Error('denied'); }
        finally { active--; }
      },
      report(file) { reported.push(file); },
    });
    expect(active).toBe(concurrency); blocker.release(); await run;
    expect(peak).toBe(concurrency); expect([...visited].sort()).toEqual([...files].sort()); expect(reported).toEqual(['3.txt']);
  });
  it('waits for all live I/O on retirement and launches no remaining candidates', async () => {
    const slow = gate(), first = gate(); let retired = false, settled = false;
    const visit = vi.fn(async (file: string) => { await (file === 'first' ? first.promise : slow.promise); });
    const run = forEachWordCountStartupFile(['first', 'slow', 'never'], {
      concurrency: 2, check() { if (retired) throw new Error('retired'); }, visit,
    });
    const observed = run.then(() => { settled = true; }, error => { settled = true; throw error; });
    retired = true; first.release(); await Promise.resolve(); await Promise.resolve();
    expect(settled).toBe(false); expect(visit.mock.calls.map(([file]) => file)).toEqual(['first', 'slow']);
    slow.release(); await expect(observed).rejects.toThrow('retired');
  });
  it('lets timers run while processing a large memory-only cache', async () => {
    let timerRan = false;
    const timer = setTimeout(() => { timerRan = true; }, 0);
    try {
      await forEachWordCountStartupFile(Array.from({ length: 100 }, String), { check() {}, visit: () => Promise.resolve() });
      expect(timerRan).toBe(true);
    } finally { clearTimeout(timer); }
  });
  it.each([0, -1, 1.5, NaN])('rejects invalid concurrency %s', async concurrency => {
    await expect(forEachWordCountStartupFile([], { concurrency, check() {}, visit: () => Promise.resolve() })).rejects.toThrow('positive integer');
  });
});

describe('shared startup preparation controller', () => {
  it('keeps four-way persistent prefetch when memory stat checks are configured serially', async () => {
    const host = fixture({ '/book': Array.from({ length: 9 }, (_, i) => entry(`${i}.txt`)) });
    const cacheGate = gate(), memoryGate = gate(), record = { stats: analyzeText('正文'), mtime: 1, size: 2 };
    const cached = new Set<string>(); let cacheActive = 0, cachePeak = 0, memoryActive = 0, memoryPeak = 0;
    const run = prepareWordCountStartup({
      ...host, memoryConcurrency: 1, hasCached: file => cached.has(file), isForced: () => false,
      readCache: async () => {
        cachePeak = Math.max(cachePeak, ++cacheActive);
        try { await cacheGate.promise; return record; } finally { cacheActive--; }
      },
      publish: file => { cached.add(file); },
      checkCached: async () => {
        memoryPeak = Math.max(memoryPeak, ++memoryActive);
        try { await memoryGate.promise; return true; } finally { memoryActive--; }
      },
    });
    try {
      await vi.waitFor(() => expect(cacheActive).toBe(4)); expect(memoryActive).toBe(0);
      cacheGate.release(); await vi.waitFor(() => expect(memoryActive).toBe(1)); expect(cacheActive).toBe(0);
    } finally { cacheGate.release(); memoryGate.release(); }
    expect((await run).missing).toEqual([]); expect(cachePeak).toBe(4); expect(memoryPeak).toBe(1);
  });
  it.each([1, 4])('checks existing memory with %i bounded slots and retires force changes before accepting it', async concurrency => {
    const host = fixture({ '/book': Array.from({ length: 9 }, (_, i) => entry(`${i}.txt`)) });
    const blocker = gate(); let active = 0, peak = 0, forced = false;
    const phases: WordCountStartupProgress[] = [];
    const run = prepareWordCountStartup({
      ...host, cacheConcurrency: concurrency, hasCached: () => true,
      isForced: file => forced && file.endsWith('0.txt'), progress: event => phases.push(event),
      checkCached: async () => { peak = Math.max(peak, ++active); try { await blocker.promise; return true; } finally { active--; } },
      readCache: () => Promise.resolve(undefined), publish() {},
    });
    await vi.waitFor(() => expect(active).toBe(concurrency)); forced = true; blocker.release();
    const result = await run;
    expect(peak).toBe(concurrency); expect(active).toBe(0);
    expect(result.missing).toEqual([{ path: '/book/0.txt', force: true }]);
    expect(phases.map(event => event.phase)).toEqual(['scan', 'discovered', 'restore', 'cache', 'cache']);
    expect(phases.at(-1)).toEqual({ phase: 'cache', done: 9, total: 9 });
  });
  it('counts failed memory stat checks as misses and never publishes them as verified cache', async () => {
    const host = fixture({ '/book': [entry('missing.txt')] }), publish = vi.fn();
    const result = await prepareWordCountStartup({
      ...host, hasCached: () => true, isForced: () => false,
      checkCached: () => Promise.reject(new Error('source disappeared')),
      readCache: () => Promise.resolve(undefined), publish,
    });
    expect(result.missing).toEqual([{ path: '/book/missing.txt', force: false }]);
    expect(publish).not.toHaveBeenCalled(); expect(host.report).toHaveBeenCalledTimes(1);
  });
  it('restores snapshot hints before prefetch, bypasses force, and returns misses without publishing false zeros', async () => {
    const host = fixture({ '/book': ['snapshot.txt', 'cached.txt', 'forced.txt', 'denied.txt'].map(name => entry(name)) });
    const cached = new Set<string>(), records = new Map(), record = { stats: analyzeText('正文'), mtime: 7, size: 20 };
    const readCache = vi.fn((file: string) => file.endsWith('denied.txt') ? Promise.reject(new Error('denied')) : Promise.resolve(record));
    const result = await prepareWordCountStartup({
      ...host, hasCached: file => cached.has(file), isForced: file => file.endsWith('forced.txt'), readCache,
      afterScan: () => { cached.add('/book/snapshot.txt'); return Promise.resolve(); },
      publish: (file, value) => records.set(file, value),
    });
    expect(readCache.mock.calls.map(([file]) => file)).toEqual(['/book/cached.txt', '/book/denied.txt']);
    expect(records.get('/book/cached.txt')).toEqual(record); expect(records.size).toBe(1);
    expect(result.missing).toEqual([{ path: '/book/forced.txt', force: true }, { path: '/book/denied.txt', force: false }]);
  });
  it('never enters snapshot or cache preparation when the root listing fails', async () => {
    const host = fixture({}); host.readDirectory.mockRejectedValue(new Error('denied'));
    const afterScan = vi.fn(), readCache = vi.fn();
    const result = await prepareWordCountStartup({ ...host, hasCached: () => false, isForced: () => false, afterScan, readCache, publish() {} });
    expect(result).toEqual({ files: [], directories: [], missing: [] }); expect(afterScan).not.toHaveBeenCalled(); expect(readCache).not.toHaveBeenCalled();
  });
  it('does not publish a verified record if force was set while it was being read', async () => {
    const host = fixture({ '/book': [entry('forced.txt')] }); let force = false;
    const publish = vi.fn();
    const result = await prepareWordCountStartup({
      ...host, hasCached: () => false, isForced: () => force, publish,
      readCache: () => { force = true; return Promise.resolve({ stats: analyzeText('old'), mtime: 7 }); },
    });
    expect(publish).not.toHaveBeenCalled(); expect(result.missing).toEqual([{ path: '/book/forced.txt', force: true }]);
  });
  it('skips redundant readCache calls for paths already checked during snapshot restoration', async () => {
    const host = fixture({ '/book': [entry('checked-miss.txt'), entry('unchecked.txt')] });
    const readCache = vi.fn<(file: string) => Promise<undefined>>(() => Promise.resolve(undefined));
    const result = await prepareWordCountStartup({
      ...host, hasCached: () => false, isForced: () => false,
      wasCacheChecked: file => file.endsWith('checked-miss.txt'),
      readCache, publish() {},
    });
    expect(readCache.mock.calls.map(([file]) => file)).toEqual(['/book/unchecked.txt']);
    expect(result.missing.map(item => item.path).sort()).toEqual(['/book/checked-miss.txt', '/book/unchecked.txt']);
  });
});

describe('shared startup memory cache policy', () => {
  it('uses the defaults declared by the Code extension manifest', async () => {
    const manifest = JSON.parse(await readFile(new URL('../../andrea-novel-helper/package.json', import.meta.url), 'utf8')) as {
      contributes: { configuration: { properties: Record<string, { default: boolean }> } };
    };
    const settings = readWordCountStartupCacheSettings({ get: (_key, fallback) => fallback });
    expect(settings.skipStatCheck).toBe(manifest.contributes.configuration.properties['AndreaNovelHelper.wordCount.skipStartupStatCheck']!.default);
    expect(settings.parallelStatCheck).toBe(manifest.contributes.configuration.properties['AndreaNovelHelper.wordCount.parallelStatCheck']!.default);
  });
  it.each([false, true])('only skips memory-source observation with explicit skipStatCheck=%s', async skipStatCheck => {
    const stat = vi.fn(() => Promise.resolve({ mtimeMs: 2, size: 3 })), stale = vi.fn();
    expect(await checkWordCountStartupMemoryCache('/book/warm.txt', {
      check() {}, skipStatCheck, cached: () => ({ mtime: 1, size: 1 }), stat, stale,
    })).toBe(true);
    expect(stat).toHaveBeenCalledTimes(skipStatCheck ? 0 : 1);
    expect(stale).toHaveBeenCalledTimes(skipStatCheck ? 0 : 1);
  });
  it('refuses stale callbacks after a delayed source observation loses its session', async () => {
    const blocker = gate(); let retired = false;
    const stale = vi.fn();
    const run = checkWordCountStartupMemoryCache('/book/warm.txt', {
      check() { if (retired) throw new Error('retired'); }, skipStatCheck: false,
      cached: () => ({ mtime: 1, size: 1 }), stat: async () => { await blocker.promise; return { mtimeMs: 2, size: 3 }; }, stale,
    });
    retired = true; blocker.release(); await expect(run).rejects.toThrow('retired'); expect(stale).not.toHaveBeenCalled();
  });
});

describe('shared startup count orchestration and presentation', () => {
  it('bounds actual dispatch, drains follow-ups and reports failed attempts without stopping other files', async () => {
    const requests = new Map<string, boolean>(Array.from({ length: 11 }, (_, i) => [`${i}.txt`, i === 1] as const));
    const blocker = gate(), progress: WordCountStartupProgress[] = [];
    const counted: [string, boolean][] = [], errors: string[] = []; let active = 0, peak = 0;
    const run = countWordCountStartupRequests(requests, {
      check() {}, progress: event => progress.push(event),
      count: async (file, force) => {
        peak = Math.max(peak, ++active); counted.push([file, force]);
        try { await blocker.promise; if (file === '0.txt') requests.set('follow-up.txt', true); if (file === '2.txt') throw new Error('failed source'); }
        finally { active--; }
      },
      report: file => errors.push(file),
    });
    expect(active).toBe(4); blocker.release(); await run;
    expect(peak).toBe(4); expect(active).toBe(0); expect(requests.size).toBe(0);
    expect(counted).toHaveLength(12); expect(counted).toContainEqual(['1.txt', true]); expect(counted).toContainEqual(['follow-up.txt', true]);
    expect(errors).toEqual(['2.txt']); expect(progress.at(-1)).toEqual({ phase: 'count', done: 12, total: 12 });
  });
  it('waits for retired live count callbacks and reports no later progress or pending candidates', async () => {
    const first = gate(), slow = gate(); let retired = false, settled = false;
    const progress = vi.fn(), calls: string[] = [];
    const run = countWordCountStartupRequests(new Map(['first', 'slow', 'third', 'fourth', 'never'].map(file => [file, false])), {
      check() { if (retired) throw new Error('retired startup'); }, progress,
      count: async file => { calls.push(file); await (file === 'first' ? first.promise : slow.promise); },
    });
    const observed = run.finally(() => { settled = true; });
    retired = true; first.release(); await Promise.resolve(); await Promise.resolve();
    expect(settled).toBe(false); expect(calls).toEqual(['first', 'slow', 'third', 'fourth']); expect(progress).toHaveBeenCalledTimes(1);
    slow.release(); await expect(observed).rejects.toThrow('retired startup'); expect(progress).toHaveBeenCalledTimes(1);
  });
  it('uses a sliding pool so one slow file never blocks remaining slots', async () => {
    const slow = gate();
    const done: string[] = [];
    const run = countWordCountStartupRequests(new Map(['slow.txt', 'fast1.txt', 'fast2.txt', 'fast3.txt', 'fast4.txt', 'fast5.txt'].map(f => [f, false])), {
      concurrency: 3, check() {},
      count: async file => {
        if (file === 'slow.txt') await slow.promise;
        done.push(file);
      },
    });
    await vi.waitFor(() => expect(done).toHaveLength(5));
    expect(done).not.toContain('slow.txt');
    slow.release();
    await run;
    expect(done).toContain('slow.txt');
  });
  it('keeps percentage increments within 100 for a large project and blocks stale UI updates', () => {
    const values: { message: string; increment?: number }[] = []; let time = 1000, retired = false;
    const report = createWordCountStartupProgress(value => values.push(value), () => { if (retired) throw new Error('retired'); }, () => time);
    report({ phase: 'scan' }); time = 3500;
    report({ phase: 'discovered', total: 3000 }); report({ phase: 'restore' }); report({ phase: 'cache', done: 0, total: 3000 });
    for (let done = 1; done <= 3000; done++) report({ phase: 'count', done, total: 3000 });
    report({ phase: 'exact', done: 1, total: 2 }); report({ phase: 'ready', total: 3000 });
    expect(values[0]!.message).toBe('扫描文件中… 0.0s'); expect(values[1]!.message).toContain('3000 个文件 2.5s');
    expect(values.reduce((sum, value) => sum + (value.increment ?? 0), 0)).toBeCloseTo(100);
    const before = values.length; retired = true; expect(() => report({ phase: 'ready', total: 3000 })).toThrow('retired'); expect(values).toHaveLength(before);
  });
});
