import {
  sameWordCountMtime,
  type TextStats,
  type TrackingSnapshot,
  type WordCountSnapshot,
} from '@anh/compat-core';
import { storage } from 'src/services/storage';

export interface FastWordCountRecord {
  mtime: number;
  size: number;
  ext: string;
  stats: TextStats;
}

interface StoredFastWordCountCache {
  version: 1;
  updatedAt: number;
  files: Record<string, FastWordCountRecord>;
}

const CACHE_KEY_PREFIX = 'anh-wc-fast-cache:v1:';

function normalizeRelPath(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || /[\0\r\n:]/.test(value)) return undefined;
  const normalized = value.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    normalized.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    return undefined;
  }
  return normalized;
}

function extOfRelPath(rel: string): string {
  const name = rel.split('/').at(-1) ?? '';
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function isValidStats(stats: unknown): stats is TextStats {
  if (!stats || typeof stats !== 'object') return false;
  const candidate = stats as Record<string, unknown>;
  return (
    typeof candidate.cjkChars === 'number' &&
    Number.isFinite(candidate.cjkChars) &&
    candidate.cjkChars >= 0 &&
    typeof candidate.asciiChars === 'number' &&
    Number.isFinite(candidate.asciiChars) &&
    candidate.asciiChars >= 0 &&
    typeof candidate.words === 'number' &&
    Number.isFinite(candidate.words) &&
    candidate.words >= 0 &&
    typeof candidate.nonWSChars === 'number' &&
    Number.isFinite(candidate.nonWSChars) &&
    candidate.nonWSChars >= 0 &&
    typeof candidate.nonWSNoPunct === 'number' &&
    Number.isFinite(candidate.nonWSNoPunct) &&
    candidate.nonWSNoPunct >= 0 &&
    typeof candidate.total === 'number' &&
    Number.isFinite(candidate.total) &&
    candidate.total >= 0
  );
}

function isValidRecord(record: unknown): record is FastWordCountRecord {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  return (
    typeof r.mtime === 'number' &&
    Number.isFinite(r.mtime) &&
    r.mtime >= 0 &&
    typeof r.size === 'number' &&
    Number.isFinite(r.size) &&
    r.size >= 0 &&
    typeof r.ext === 'string' &&
    isValidStats(r.stats)
  );
}

export function buildWordCountCacheKey(workspaceId: string, fallbackName: string): string {
  return `${CACHE_KEY_PREFIX}${encodeURIComponent(workspaceId || fallbackName)}`;
}

/** Parse Code/Lite startup snapshot (`wordcount-files.json`) preserving valid mtime + size + stats. */
export function parseFastSnapshotRecords(input: unknown): Map<string, FastWordCountRecord> {
  const result = new Map<string, FastWordCountRecord>();
  let data: unknown = input;
  try {
    if (typeof data === 'string') data = JSON.parse(data);
  } catch {
    return result;
  }
  if (!data || typeof data !== 'object') return result;
  const snapshot = data as { version?: unknown; files?: unknown };
  if ((snapshot.version !== undefined && snapshot.version !== 1) || !Array.isArray(snapshot.files)) {
    return result;
  }
  for (const raw of snapshot.files) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as { rel?: unknown; mtime?: unknown; size?: unknown; stats?: unknown };
    const rel = normalizeRelPath(rec.rel);
    if (!rel) continue;
    if (
      typeof rec.mtime !== 'number' ||
      !Number.isFinite(rec.mtime) ||
      rec.mtime < 0 ||
      typeof rec.size !== 'number' ||
      !Number.isFinite(rec.size) ||
      rec.size < 0 ||
      !isValidStats(rec.stats)
    ) {
      continue;
    }
    result.set(rel, {
      mtime: rec.mtime,
      size: rec.size,
      ext: extOfRelPath(rel),
      stats: { ...rec.stats },
    });
  }
  return result;
}

/** Extract previously computed word count stats from Code/Lite tracking database metadata. */
export function extractTrackingWordCountRecords(
  snapshot: TrackingSnapshot | undefined,
): Map<string, FastWordCountRecord> {
  const result = new Map<string, FastWordCountRecord>();
  if (!snapshot) return result;
  for (const [rawRel, uuid] of Object.entries(snapshot.pathMappings)) {
    const rel = normalizeRelPath(rawRel);
    if (!rel) continue;
    const meta = snapshot.files[uuid];
    if (!meta || meta.isDirectory) continue;
    if (
      typeof meta.mtime !== 'number' ||
      !Number.isFinite(meta.mtime) ||
      meta.mtime < 0 ||
      typeof meta.size !== 'number' ||
      !Number.isFinite(meta.size) ||
      meta.size < 0 ||
      !isValidStats(meta.wordCountStats)
    ) {
      continue;
    }
    const ext =
      typeof meta.fileExtension === 'string' && meta.fileExtension
        ? meta.fileExtension.toLowerCase()
        : extOfRelPath(rel);
    if (meta.wordCountStatsExtension && meta.wordCountStatsExtension.toLowerCase() !== ext) {
      continue;
    }
    result.set(rel, {
      mtime: meta.mtime,
      size: meta.size,
      ext,
      stats: { ...meta.wordCountStats },
    });
  }
  return result;
}

/** Merge multiple cache sources (later sources win on equal or newer mtime). */
export function mergeFastWordCountCaches(
  ...sources: ReadonlyArray<ReadonlyMap<string, FastWordCountRecord>>
): Map<string, FastWordCountRecord> {
  const merged = new Map<string, FastWordCountRecord>();
  for (const source of sources) {
    for (const [rel, record] of source) {
      const existing = merged.get(rel);
      if (!existing || record.mtime >= existing.mtime) {
        merged.set(rel, { ...record, stats: { ...record.stats } });
      }
    }
  }
  return merged;
}

export function matchFastWordCountRecord(
  record: FastWordCountRecord | undefined,
  observed: { mtimeMs: number; size: number },
  extension: string,
): TextStats | undefined {
  if (!record) return undefined;
  if (record.ext !== extension.toLowerCase()) return undefined;
  if (!sameWordCountMtime(record.mtime, observed.mtimeMs)) return undefined;
  if (record.size !== observed.size) return undefined;
  return { ...record.stats };
}

export function snapshotToFastCacheMap(snapshot: WordCountSnapshot): Map<string, FastWordCountRecord> {
  return parseFastSnapshotRecords(snapshot);
}

export async function loadLocalWordCountCache(
  cacheKey: string,
): Promise<Map<string, FastWordCountRecord>> {
  const result = new Map<string, FastWordCountRecord>();
  try {
    const stored = await storage.get<StoredFastWordCountCache>(cacheKey);
    if (!stored || stored.version !== 1 || !stored.files || typeof stored.files !== 'object') {
      return result;
    }
    for (const [rawRel, rec] of Object.entries(stored.files)) {
      const rel = normalizeRelPath(rawRel);
      if (!rel || !isValidRecord(rec)) continue;
      result.set(rel, {
        mtime: rec.mtime,
        size: rec.size,
        ext: rec.ext.toLowerCase(),
        stats: { ...rec.stats },
      });
    }
  } catch {
    // Ignore storage read errors and fall back to fresh counting.
  }
  return result;
}

export async function saveLocalWordCountCache(
  cacheKey: string,
  records: ReadonlyMap<string, FastWordCountRecord>,
): Promise<void> {
  if (!records.size) return;
  const files: Record<string, FastWordCountRecord> = {};
  for (const [rel, rec] of records) {
    files[rel] = {
      mtime: rec.mtime,
      size: rec.size,
      ext: rec.ext,
      stats: { ...rec.stats },
    };
  }
  const payload: StoredFastWordCountCache = {
    version: 1,
    updatedAt: Date.now(),
    files,
  };
  try {
    await storage.set(cacheKey, payload);
  } catch {
    // Non-fatal: cache write failure must not block word count display.
  }
}
