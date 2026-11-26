import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeText,
  emptyTrackingSnapshot,
  type WordCountSnapshot,
} from '@anh/compat-core';
import {
  PortableWordCountProvider,
  type PortableWordCountHost,
} from '@anh/compat-core/word-count-provider';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import type * as vscode from 'vscode';

const memStorage = new Map<string, unknown>();
vi.mock('src/services/storage', () => ({
  storage: {
    get: (key: string) => Promise.resolve(memStorage.get(key) ?? null),
    set: (key: string, value: unknown) => {
      memStorage.set(key, value);
      return Promise.resolve();
    },
    remove: (key: string) => {
      memStorage.delete(key);
      return Promise.resolve();
    },
  },
}));

vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  return {
    Uri: URI,
    Disposable,
    EventEmitter,
    TreeItem: class {
      constructor(public label: string) {}
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ProgressLocation: { Notification: 15 },
    workspace: {
      getConfiguration: () => ({
        get: (_key: string, fallback: unknown) => fallback,
      }),
    },
    window: {
      withProgress: async (_opts: unknown, task: (p: { report: () => void }) => Promise<unknown>) =>
        task({ report: () => undefined }),
    },
  };
});

import {
  buildWordCountCacheKey,
  extractTrackingWordCountRecords,
  loadLocalWordCountCache,
  matchFastWordCountRecord,
  mergeFastWordCountCaches,
  parseFastSnapshotRecords,
  saveLocalWordCountCache,
  snapshotToFastCacheMap,
} from '../src/anh/wordCountLocalCache';

beforeEach(() => {
  memStorage.clear();
});

describe('wordCountLocalCache', () => {
  it('parses valid v1 startup snapshot records and rejects unsafe or incomplete entries', () => {
    const stats = analyzeText('博丽灵梦在神社喝茶 hello');
    const parsed = parseFastSnapshotRecords(
      JSON.stringify({
        version: 1,
        files: [
          { rel: 'doc3/test.md', mtime: 1732456789123.4, size: 128, stats },
          { rel: '../escape.md', mtime: 100, size: 10, stats },
          { rel: 'missing-size.md', mtime: 100, stats },
          'legacy-string-only.md',
        ],
      }),
    );

    expect(parsed.size).toBe(1);
    expect(parsed.get('doc3/test.md')).toEqual({
      mtime: 1732456789123.4,
      size: 128,
      ext: '.md',
      stats,
    });
  });

  it('extracts legacy and modern wordCountStats from tracking database snapshots', () => {
    const stats = analyzeText('第一章 开端');
    const db = emptyTrackingSnapshot();
    db.pathMappings['chapters/ch1.md'] = 'uuid-1';
    db.files['uuid-1'] = {
      uuid: 'uuid-1',
      filePath: 'chapters/ch1.md',
      fileName: 'ch1.md',
      fileExtension: '.md',
      size: 64,
      hash: 'a'.repeat(64),
      mtime: 1700000000000,
      createdAt: 1,
      updatedAt: 1,
      lastTrackedAt: 1,
      wordCountStats: stats,
    };

    const records = extractTrackingWordCountRecords(db);
    expect(records.get('chapters/ch1.md')).toEqual({
      mtime: 1700000000000,
      size: 64,
      ext: '.md',
      stats,
    });
  });

  it('matches fractional Windows mtime with integer browser lastModified and rejects size/ext changes', () => {
    const stats = analyzeText('测试章节内容');
    const record = { mtime: 1732456789123.45, size: 42, ext: '.md', stats };

    const hit = matchFastWordCountRecord(record, { mtimeMs: 1732456789123, size: 42 }, '.md');
    expect(hit).toEqual(stats);
    expect(hit).not.toBe(stats);

    expect(
      matchFastWordCountRecord(record, { mtimeMs: 1732456789124, size: 42 }, '.md'),
    ).toBeUndefined();
    expect(
      matchFastWordCountRecord(record, { mtimeMs: 1732456789123, size: 43 }, '.md'),
    ).toBeUndefined();
    expect(
      matchFastWordCountRecord(record, { mtimeMs: 1732456789123, size: 42 }, '.ojson5'),
    ).toBeUndefined();
  });

  it('merges tracking, snapshot, and IndexedDB caches preferring newer mtime and round-trips storage', async () => {
    const oldStats = analyzeText('旧版本');
    const newStats = analyzeText('新版本内容更长');
    const snap: WordCountSnapshot = {
      version: 1,
      files: [
        { rel: 'a.md', mtime: 1000, size: 10, stats: oldStats },
        { rel: 'b.md', mtime: 2000, size: 20, stats: newStats },
      ],
    };
    const key = buildWordCountCacheKey('ws-1', 'Book');
    await saveLocalWordCountCache(key, snapshotToFastCacheMap(snap));

    const loaded = await loadLocalWordCountCache(key);
    expect(loaded.size).toBe(2);

    const newerDisk = new Map([
      ['a.md', { mtime: 3000, size: 30, ext: '.md', stats: newStats }],
    ]);
    const merged = mergeFastWordCountCaches(loaded, newerDisk);
    expect(merged.get('a.md')?.stats).toEqual(newStats);
    expect(merged.get('b.md')?.stats).toEqual(newStats);
  });

  it('skips recounting unchanged files across simulated browser refreshes and only recounts modified files', async () => {
    const rootUri = URI.file('/book');
    const norm = (p: string) => p.replace(/\\/g, '/');
    const relOf = (p: string) => norm(p).replace(/^\/book\//, '');
    const files = new Map<string, { text: string; mtimeMs: number }>([
      ['ch1.md', { text: '第一章 博丽神社的早晨', mtimeMs: 1732456789000 }],
      ['ch2.md', { text: '第二章 雾之湖的午后 hello', mtimeMs: 1732456789500 }],
    ]);
    const cacheKey = buildWordCountCacheKey('ws-reload', 'book');
    let diskSnapshot: WordCountSnapshot | null = null;

    const createProvider = () => {
      const countSpy = vi.fn((filePath: string) => {
        const rel = relOf(filePath);
        const entry = files.get(rel)!;
        return Promise.resolve({
          stats: analyzeText(entry.text),
          mtime: entry.mtimeMs,
          size: Buffer.byteLength(entry.text),
          hash: 'a'.repeat(64),
        });
      });

      const host: PortableWordCountHost = {
        root: rootUri as unknown as vscode.Uri,
        isCurrent: () => true,
        report: () => undefined,
        path: {
          join: (first, ...parts) => URI.joinPath(URI.file(first), ...parts).fsPath,
          resolve: (p) => URI.file(p).fsPath,
          dirname: (p) => URI.joinPath(URI.file(p), '..').fsPath,
          extname: (p) => /\.[^.]+$/.exec(norm(p).split('/').at(-1) ?? '')?.[0] ?? '',
        },
        readSnapshot: () => Promise.resolve(diskSnapshot),
        async writeSnapshot(snapshot) {
          diskSnapshot = snapshot;
          await saveLocalWordCountCache(cacheKey, snapshotToFastCacheMap(snapshot));
        },
        async prepare() {
          const local = await loadLocalWordCountCache(cacheKey);
          const fast = mergeFastWordCountCaches(parseFastSnapshotRecords(diskSnapshot), local);
          return {
            supportedExtensions: ['md'],
            isIgnored: () => false,
            isResourceMarker: () => false,
            orderManager: {
              isManual: () => false,
              getIndex: () => undefined,
              formatIndex: (i) => String(i),
            },
            ...(fast.size > 0
              ? {
                  readPersistentCache(filePath: string, observed: { mtimeMs: number; size: number }) {
                    const rel = relOf(filePath);
                    const ext = host.path.extname(filePath).toLowerCase();
                    return Promise.resolve(matchFastWordCountRecord(fast.get(rel), observed, ext));
                  },
                }
              : {}),
          };
        },
        readDirectory(dirPath) {
          if (norm(dirPath) !== '/book') return Promise.resolve([]);
          return Promise.resolve(
            [...files.keys()].map((name) => ({
              name,
              isDirectory: () => false,
              isSymbolicLink: () => false,
            })),
          );
        },
        stat(filePath) {
          const rel = relOf(filePath);
          const entry = files.get(rel)!;
          return Promise.resolve({ mtimeMs: entry.mtimeMs, size: Buffer.byteLength(entry.text) });
        },
        countFile: (filePath) => countSpy(filePath),
      };

      const memento = {
        get: <T>(_k: string, fb?: T) => fb as T,
        update: () => Promise.resolve(),
        keys: () => [],
      } as unknown as vscode.Memento;

      return { provider: new PortableWordCountProvider(host, memento), countSpy };
    };

    // 1. First load: counts both files and persists to IndexedDB + snapshot
    const run1 = createProvider();
    await run1.provider.ensureComputed();
    expect(run1.countSpy).toHaveBeenCalledTimes(2);
    const initialTotal = run1.provider.getWorkspaceTotalStats()?.total;
    expect(initialTotal).toBe(
      analyzeText(files.get('ch1.md')!.text).total + analyzeText(files.get('ch2.md')!.text).total,
    );
    run1.provider.dispose();

    // 2. Simulated browser refresh (F5): 0 files recounted!
    const run2 = createProvider();
    await run2.provider.ensureComputed();
    expect(run2.countSpy).not.toHaveBeenCalled();
    expect(run2.provider.getWorkspaceTotalStats()?.total).toBe(initialTotal);
    run2.provider.dispose();

    // 3. Edit 1 file on disk and refresh: only that 1 file is recounted!
    files.set('ch2.md', { text: '第二章 雾之湖的午后 更新了更多文字内容', mtimeMs: 1732456799999 });
    const run3 = createProvider();
    await run3.provider.ensureComputed();
    expect(run3.countSpy).toHaveBeenCalledTimes(1);
    expect(norm(run3.countSpy.mock.calls[0]![0])).toBe('/book/ch2.md');

    // 4. Explicit force recount bypasses cache and recounts all files
    run3.countSpy.mockClear();
    run3.provider.refresh(undefined, true);
    await run3.provider.ensureComputed();
    expect(run3.countSpy).toHaveBeenCalledTimes(2);
    run3.provider.dispose();
  });
});
