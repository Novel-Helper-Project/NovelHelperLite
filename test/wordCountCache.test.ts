/* Host mocks below are arrow functions without a receiver. */
/* eslint-disable @typescript-eslint/unbound-method */
import { describe, expect, it, vi } from 'vitest';
import { gitBaselineNeedsCount, readVerifiedWordCountCache, sameWordCountMtime, type WordCountCacheHost, type WordCountCacheMetadata } from '../../andrea-novel-helper/src/compat-core/wordCountCache';
import { analyzeText } from '../../andrea-novel-helper/src/compat-core/textStats';

function fixture() {
  const hash = 'a'.repeat(64), stats = analyzeText('跨平台 hello world');
  const metadata: WordCountCacheMetadata = {
    hash, wordCountStatsHash: hash, fileExtension: '.txt', wordCountStatsExtension: '.txt',
    wordCountStats: stats, mtime: 123, size: 42,
  };
  const observed = { mtimeMs: 123, size: 42 };
  const host: WordCountCacheHost = {
    extension: '.txt', check: vi.fn(),
    shouldCountByGitOnly: vi.fn(() => Promise.resolve(false)),
    readHash: vi.fn(() => Promise.resolve(hash)),
    stat: vi.fn(() => Promise.resolve({ ...observed })),
  };
  return { hash, stats, metadata, observed, host, read: () => readVerifiedWordCountCache(metadata, observed, host) };
}

describe('Code-owned persistent word-count provenance', () => {
  it('reuses a clean cache only after actual SHA256 and final stat, returning a copy', async () => {
    const f = fixture(), result = await f.read();
    expect(result).toEqual(f.stats); expect(result).not.toBe(f.stats);
    expect(f.host.shouldCountByGitOnly).toHaveBeenCalledOnce();
    expect(f.host.readHash).toHaveBeenCalledOnce(); expect(f.host.stat).toHaveBeenCalledOnce();
  });
  it.each(['hash', 'wordCountStatsHash', 'wordCountStatsExtension', 'fileExtension', 'wordCountStats'] as const)(
    'rejects legacy / missing %s before reading Git or bytes', async key => {
      const f = fixture(); delete f.metadata[key];
      expect(await f.read()).toBeUndefined(); expect(f.host.shouldCountByGitOnly).not.toHaveBeenCalled();
    },
  );
  it.each([NaN, Infinity, -1])('rejects malformed stored stats %s', async value => {
    const f = fixture(); f.stats.total = value; expect(await f.read()).toBeUndefined();
  });
  it('treats Git true as recount and never reads the cached file', async () => {
    const f = fixture(); f.host.shouldCountByGitOnly = vi.fn(() => Promise.resolve(true));
    expect(await f.read()).toBeUndefined(); expect(f.host.readHash).not.toHaveBeenCalled();
  });
  it('rejects changed bytes even with identical size and mtime', async () => {
    const f = fixture(); f.host.readHash = () => Promise.resolve('b'.repeat(64));
    expect(await f.read()).toBeUndefined();
  });
  it('rejects a rename that changes the count mode without changing bytes', async () => {
    const f = fixture(); f.host.extension = '.ojson5'; expect(await f.read()).toBeUndefined();
  });
  it.each(['mtime', 'size', 'hash', 'wordCountStatsHash', 'fileExtension', 'wordCountStatsExtension', 'statsObject', 'statsValue', 'diskMtime', 'diskSize'])(
    'rejects %s mutation during asynchronous reads', async key => {
      const f = fixture();
      f.host.readHash = () => {
        if (key === 'mtime') f.metadata.mtime++;
        if (key === 'size') f.metadata.size = 99;
        if (key === 'hash') f.metadata.hash = 'b'.repeat(64);
        if (key === 'wordCountStatsHash') f.metadata.wordCountStatsHash = 'b'.repeat(64);
        if (key === 'fileExtension') f.metadata.fileExtension = '.md';
        if (key === 'wordCountStatsExtension') f.metadata.wordCountStatsExtension = '.md';
        if (key === 'statsObject') f.metadata.wordCountStats = { ...f.stats };
        if (key === 'statsValue') f.stats.total++;
        return Promise.resolve(f.hash);
      };
      if (key === 'diskMtime') f.host.stat = () => Promise.resolve({ mtimeMs: 124, size: 42 });
      if (key === 'diskSize') f.host.stat = () => Promise.resolve({ mtimeMs: 123, size: 43 });
      expect(await f.read()).toBeUndefined();
    },
  );
  it.each(['shouldCountByGitOnly', 'readHash', 'stat'] as const)('recounts on failed %s', async key => {
    const f = fixture(); f.host[key] = (): Promise<never> => Promise.reject(new Error('unavailable'));
    expect(await f.read()).toBeUndefined();
  });
  it.each(['shouldCountByGitOnly', 'readHash', 'stat'] as const)('propagates retirement during %s', async key => {
    const f = fixture(); let retired = false;
    f.host.check = () => { if (retired) throw new Error('retired'); };
    if (key === 'shouldCountByGitOnly') f.host.shouldCountByGitOnly = () => { retired = true; return Promise.resolve(false); };
    if (key === 'readHash') f.host.readHash = () => { retired = true; return Promise.resolve(f.hash); };
    if (key === 'stat') f.host.stat = () => { retired = true; return Promise.resolve(f.observed); };
    await expect(f.read()).rejects.toThrow('retired');
  });
  it('matches Windows fractional mtimeMs with browser integer lastModified while rejecting distinct timestamps', async () => {
    expect(sameWordCountMtime(1732456789123.4568, 1732456789123)).toBe(true);
    expect(sameWordCountMtime(1732456789123, 1732456789123.9)).toBe(true);
    expect(sameWordCountMtime(1732456789123.4, 1732456789123.6)).toBe(false);
    expect(sameWordCountMtime(123, 124)).toBe(false);
    const f = fixture();
    f.metadata.mtime = 1732456789123.4568;
    f.observed.mtimeMs = 1732456789123;
    f.host.stat = vi.fn(() => Promise.resolve({ mtimeMs: 1732456789123, size: 42 }));
    expect(await f.read()).toEqual(f.stats);
  });
});

describe('original GitGuard baseline policy', () => {
  it.each(['HEAD', 'INDEX', 'WORKTREE'] as const)('uses change-list fallback for %s', async baseline => {
    for (const changed of [false, true]) {
      expect(await gitBaselineNeedsCount({ baseline, inChangeList: () => changed })).toBe(changed);
    }
  });
  it.each(['HEAD', 'INDEX'] as const)('respects actual %s diff and falls back for empty/failed diff', async baseline => {
    for (const diff of ['diff --git file', '', '  ', new Error('Git unavailable')]) {
      for (const changed of [false, true]) {
        const run = () => diff instanceof Error ? Promise.reject(diff) : Promise.resolve(diff);
        expect(await gitBaselineNeedsCount({ baseline, inChangeList: () => changed,
          ...(baseline === 'HEAD' ? { diffWithHEAD: run } : { diffIndexWith: run }),
        })).toBe(typeof diff === 'string' && !!diff.trim() || changed);
      }
    }
  });
  it('never calls diff APIs for WORKTREE', async () => {
    const diff = vi.fn(() => Promise.resolve('modified'));
    expect(await gitBaselineNeedsCount({ baseline: 'WORKTREE', inChangeList: () => false,
      diffWithHEAD: diff, diffIndexWith: diff })).toBe(false);
    expect(diff).not.toHaveBeenCalled();
  });
});
