import { describe, expect, it, vi } from 'vitest';
import { analyzeText } from '@anh/compat-core';
import {
  createWordCountSnapshot, parseWordCountSnapshot, restoreWordCountSnapshot, WORD_COUNT_SNAPSHOT_PATH,
  type WordCountSnapshotRestoreHost,
} from '../../andrea-novel-helper/src/compat-core/wordCountSnapshot';

const count = () => ({ stats: analyzeText('手机灵感 hello'), mtime: 100, size: 22 });
function host() {
  return {
    resolve: (relative: string) => '/book/' + relative,
    key: (path: string) => path.toLowerCase(),
    accepts: (path: string): boolean => path.startsWith('/book/'),
    check: vi.fn<() => void>(),
    readVerified: vi.fn<(path: string) => Promise<ReturnType<typeof count> | undefined>>(() => Promise.resolve(count())),
    publish: vi.fn<WordCountSnapshotRestoreHost['publish']>(),
    report: vi.fn<NonNullable<WordCountSnapshotRestoreHost['report']>>(),
  } satisfies WordCountSnapshotRestoreHost;
}

describe('original Code startup snapshot format', () => {
  it('uses the original path and handles both legacy strings and v1 records', () => {
    expect(WORD_COUNT_SNAPSHOT_PATH).toBe('novel-helper/.anh-fsdb/snapshots/wordcount-files.json');
    expect(parseWordCountSnapshot({ files: ['part\\chapter.txt', 'part/chapter.txt', ' 中文.txt'] })).toEqual(['part/chapter.txt', ' 中文.txt']);
    expect(parseWordCountSnapshot(JSON.stringify({ version: 1, files: [{ rel: 'part/人物.ojson5', stats: { total: 99999 } }, 'chapter.txt'] })))
      .toEqual(['part/人物.ojson5', 'chapter.txt']);
  });
  it.each(['../outside.txt', '/outside.txt', 'C:/outside.txt', 'C:\\outside.txt', '//host/share/file.txt', '\\host\\share\\file.txt',
    'part/../outside.txt', './chapter.txt', 'part//chapter.txt', 'part/./chapter.txt', 'file:///outside.txt', 'bad\0name.txt', 'bad\nname.txt', ''])
  ('rejects an unsafe relative hint %j before resolving or reading files', async relative => {
    const adapter = host();
    await restoreWordCountSnapshot({ version: 1, files: [relative, { rel: relative }] }, adapter);
    expect(adapter.readVerified).not.toHaveBeenCalled(); expect(adapter.publish).not.toHaveBeenCalled();
  });
  it.each([null, [], {}, '{bad json', { version: 2, files: ['chapter.txt'] }, { files: null }, { files: [null, 1, {}] }])
  ('ignores invalid or future snapshot documents %j', input => {
    expect(parseWordCountSnapshot(input)).toEqual([]);
  });
  it('serializes stable v1 records without sharing mutable statistics or adding a Lite schema', () => {
    const original = count();
    const snapshot = createWordCountSnapshot([
      { rel: 'z.txt', ...original }, { rel: 'part\\a.txt', ...count() },
      { rel: '../outside', ...count() }, { rel: 'invalid.txt', ...count(), mtime: NaN },
      { rel: 'bad-count.txt', ...count(), stats: { ...count().stats, total: Infinity } },
    ]);
    expect(snapshot.version).toBe(1); expect(snapshot.files.map(record => record.rel)).toEqual(['part/a.txt', 'z.txt']);
    original.stats.total = 999;
    expect(snapshot.files[1]?.stats.total).toBe(count().stats.total);
    expect(parseWordCountSnapshot(JSON.stringify(snapshot))).toEqual(['part/a.txt', 'z.txt']);
    expect(Object.keys(snapshot).sort()).toEqual(['files', 'version']);
  });
  it('restores verified metadata counts rather than snapshot statistics and deduplicates platform keys', async () => {
    const adapter = host();
    adapter.accepts = path => !path.endsWith('.csv');
    const result = await restoreWordCountSnapshot({ version: 1, files: [
      { rel: 'chapter.txt', ...count(), stats: { ...count().stats, total: 99999 } }, 'CHAPTER.txt', 'reference.csv',
    ] }, adapter);
    expect(result).toEqual({ candidates: ['/book/chapter.txt'], restored: 1 });
    expect(adapter.readVerified).toHaveBeenCalledOnce();
    expect(adapter.publish).toHaveBeenCalledExactlyOnceWith('/book/chapter.txt', count());
  });
  it('keeps unverified paths as hints, isolates missing sources and continues later records', async () => {
    const adapter = host(), failure = new Error('missing source');
    adapter.readVerified.mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined);
    expect(await restoreWordCountSnapshot({ files: ['missing.txt', 'unbound.txt', 'valid.txt'] }, adapter))
      .toEqual({ candidates: ['/book/missing.txt', '/book/unbound.txt', '/book/valid.txt'], restored: 1 });
    expect(adapter.report).toHaveBeenCalledExactlyOnceWith('/book/missing.txt', failure);
    expect(adapter.publish).toHaveBeenCalledExactlyOnceWith('/book/valid.txt', count());
  });
  it('rejects retired verification without publishing or proceeding to further reads', async () => {
    const adapter = host(); let current = true;
    adapter.check.mockImplementation(() => { if (!current) throw new Error('retired'); });
    adapter.readVerified.mockImplementation(() => { current = false; return Promise.resolve(count()); });
    await expect(restoreWordCountSnapshot({ files: ['late.txt', 'next.txt'] }, adapter)).rejects.toThrow('retired');
    expect(adapter.readVerified).toHaveBeenCalledOnce(); expect(adapter.publish).not.toHaveBeenCalled();
    expect(adapter.report).not.toHaveBeenCalled();
  });
  it('supports bounded concurrent snapshot verification when concurrency > 1', async () => {
    const adapter = host();
    let active = 0, peak = 0, release!: () => void;
    const blocker = new Promise<void>(resolve => { release = resolve; });
    adapter.readVerified.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      try { await blocker; return count(); } finally { active--; }
    });
    const run = restoreWordCountSnapshot(
      { files: Array.from({ length: 7 }, (_, i) => `c${i}.txt`) },
      { ...adapter, concurrency: 3 },
    );
    await vi.waitFor(() => expect(active).toBe(3));
    release();
    const result = await run;
    expect(peak).toBe(3);
    expect(result.restored).toBe(7);
  });
  it('trusts valid v1 snapshot records directly without readVerified when trustSnapshot is enabled', async () => {
    const adapter = host();
    const embedded = { stats: analyzeText('宽容模式直接信任快照'), mtime: 12345, size: 30 };
    const fallback = { stats: analyzeText('旧版路径列表回退'), mtime: 67890, size: 24 };
    const readLenient = vi.fn<(path: string) => Promise<ReturnType<typeof count> | undefined>>(path =>
      Promise.resolve(path.endsWith('legacy.txt') ? fallback : undefined),
    );
    const result = await restoreWordCountSnapshot(
      {
        version: 1,
        files: [
          { rel: 'fast.txt', ...embedded },
          { rel: '../escape.txt', ...embedded },
          { rel: 'malformed.txt', mtime: -1, stats: embedded.stats },
          'legacy.txt',
        ],
      },
      { ...adapter, trustSnapshot: true, readLenient },
    );
    expect(result).toEqual({ candidates: ['/book/fast.txt', '/book/malformed.txt', '/book/legacy.txt'], restored: 2 });
    expect(adapter.readVerified).not.toHaveBeenCalled();
    expect(readLenient.mock.calls.map(([p]) => p)).toEqual(['/book/malformed.txt', '/book/legacy.txt']);
    expect(adapter.publish).toHaveBeenCalledWith('/book/fast.txt', embedded);
    expect(adapter.publish).toHaveBeenCalledWith('/book/legacy.txt', fallback);
  });
});
