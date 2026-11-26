import { describe, expect, it, vi } from 'vitest';
import { analyzeText, WordCountVerifiedCacheQueue } from '@anh/compat-core';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
function fixture() {
  const source = {
    check: vi.fn(), stat: vi.fn(() => Promise.resolve({ mtimeMs: 7, size: 20 })),
    readVerified: vi.fn(() => Promise.resolve(analyzeText('中文 hello'))),
  };
  const queue = new WordCountVerifiedCacheQueue({ key: path => path.toLowerCase(), capture: () => source });
  return { source, queue };
}

describe('shared verified-cache pool', () => {
  it('coalesces snapshot, prefetch and file lookups by canonical key and caps actual I/O at four', async () => {
    const { source, queue } = fixture(), blocker = gate(); let active = 0, peak = 0;
    source.readVerified.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      try { await blocker.promise; return analyzeText('中文 hello'); } finally { active--; }
    });
    const files = Array.from({ length: 9 }, (_, i) => `Chapter${i}.txt`);
    const reads = files.flatMap(path => [queue.read(path), queue.read(path.toUpperCase()), queue.read(path, { mtimeMs: 7, size: 20 })]);
    try { await vi.waitFor(() => expect(active).toBe(4)); expect(source.stat).toHaveBeenCalledTimes(4); }
    finally { blocker.release(); }
    expect((await Promise.all(reads)).every(record => record?.stats.total === analyzeText('中文 hello').total)).toBe(true);
    expect(peak).toBe(4); expect(source.readVerified).toHaveBeenCalledTimes(9); await queue.whenIdle(); queue.dispose();
  });
  it('retains four physical slots across reset and refuses all retired records', async () => {
    const { source, queue } = fixture(), blocker = gate(); let active = 0, peak = 0;
    source.readVerified.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      try { await blocker.promise; return analyzeText('late'); } finally { active--; }
    });
    const old = Array.from({ length: 5 }, (_, i) => queue.read(`old${i}`).catch(error => error as Error));
    await vi.waitFor(() => expect(active).toBe(4)); queue.reset();
    const next = Array.from({ length: 5 }, (_, i) => queue.read(`new${i}`));
    await Promise.resolve(); expect(source.stat).toHaveBeenCalledTimes(4); expect(queue.activeCount).toBe(4);
    blocker.release(); expect((await Promise.all(old)).every(value => value instanceof Error)).toBe(true);
    await Promise.all(next); await queue.whenIdle(); expect(peak).toBe(4); queue.dispose();
  });
  it('rejects a retired generation even if the source transport ignores cancellation', async () => {
    const { source, queue } = fixture(), blocker = gate(); let retired = false;
    source.check.mockImplementation(() => { if (retired) throw new Error('retired generation'); });
    source.readVerified.mockImplementation(async () => { await blocker.promise; return analyzeText('old'); });
    const read = queue.read('chapter'); await vi.waitFor(() => expect(source.readVerified).toHaveBeenCalledOnce());
    retired = true; blocker.release(); await expect(read).rejects.toThrow('retired generation'); queue.dispose(); await queue.whenIdle();
  });
  it('filters callers whose pre-queue stat differs from the verified observation', async () => {
    const { queue } = fixture();
    expect(await queue.read('chapter', { mtimeMs: 6, size: 20 })).toBeUndefined();
    expect(await queue.read('chapter', { mtimeMs: 7, size: 19 })).toBeUndefined();
    expect((await queue.read('chapter', { mtimeMs: 7, size: 20 }))?.mtime).toBe(7); queue.dispose();
  });
  it('isolates source failures and permits a later retry', async () => {
    const { source, queue } = fixture(); source.readVerified.mockRejectedValueOnce(new Error('read denied'));
    await expect(queue.read('chapter')).rejects.toThrow('read denied');
    expect((await queue.read('chapter'))?.stats.total).toBeGreaterThan(0); queue.dispose();
  });
  it('skips disabled or forced sources without stat or verification I/O', async () => {
    const capture = vi.fn(() => undefined), queue = new WordCountVerifiedCacheQueue({ key: path => path, capture });
    expect(await queue.read('chapter')).toBeUndefined(); expect(capture).toHaveBeenCalledOnce(); queue.dispose();
    await expect(queue.read('after-dispose')).rejects.toThrow('disposed');
  });
});
