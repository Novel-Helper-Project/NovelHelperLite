import JSON5 from 'json5';
import {
  emptyTrackingSnapshot, jsonRecord, trackingId, trackingSnapshotFromRows,
  trackingSqlChanges, TRACKING_READ_STATEMENTS, TRACKING_SQL_SCHEMA,
  snapshotDatabaseTransfer, compareDatabaseTransfers, databaseDifferenceIssues, stableDatabaseValue, validateDatabaseTransfer,
  type JsonRecord, type TrackedFile, type TrackingSnapshot,
} from '@anh/compat-core';
import { callExtHost } from 'src/host/mainThreadHost';
import Fs, { type FsEntry } from './filesystem';
import { readProjectText, resolveProjectEntry, ensureProjectDirectory } from './projectCompatibility';
import { ProjectTextTransaction } from './projectFileTransaction';
import { withWorkspaceMutation, type WorkspaceMutationToken } from './workspaceMutation';
import { isNativeAndroidGit, resolveNativeWorkspacePath } from './nativeGit';
import { registerPlugin } from '@capacitor/core';
import type { TrackingSqlStatement } from '@anh/compat-core';
import type { ParseError } from 'jsonc-parser';

export const TRACKING_DIR = 'novel-helper/.anh-fsdb';
export const TRACKING_DB = `${TRACKING_DIR}/tracking.db`;
export type TrackingFormat = 'json' | 'sqlite';

export const AMBIGUOUS_TRACKING_BACKEND_MESSAGE =
  '工作区同时包含 JSON 和 SQLite 数据库，请在 .vscode/settings.json 指定 AndreaNovelHelper.database.backend 为 json 或 sqlite';

export class AmbiguousTrackingBackendError extends Error {
  readonly code = 'AMBIGUOUS_TRACKING_BACKEND';
  constructor() {
    super(AMBIGUOUS_TRACKING_BACKEND_MESSAGE);
    this.name = 'AmbiguousTrackingBackendError';
  }
}

export function isAmbiguousTrackingBackendError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if (error instanceof AmbiguousTrackingBackendError) return true;
  if ((error as { code?: unknown }).code === 'AMBIGUOUS_TRACKING_BACKEND') return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.includes('同时包含 JSON 和 SQLite 数据库');
}

type AmbiguousBackendListener = (root: FsEntry) => void;
const ambiguousListeners = new Set<AmbiguousBackendListener>();

export function onAmbiguousTrackingBackend(listener: AmbiguousBackendListener): () => void {
  ambiguousListeners.add(listener);
  return () => {
    ambiguousListeners.delete(listener);
  };
}

function notifyAmbiguousTrackingBackend(root: FsEntry): void {
  for (const listener of ambiguousListeners) {
    try {
      listener(root);
    } catch {
      // UI listener errors must never mask the underlying detection result.
    }
  }
}

export interface TrackingBackendFileSummary {
  exists: boolean;
  path: string;
  size?: number;
  lastModified?: number;
}

export interface DualTrackingBackendSummary {
  sqlite: TrackingBackendFileSummary;
  json: TrackingBackendFileSummary;
}

async function readEntryStats(entry: FsEntry | null, fallbackPath: string): Promise<TrackingBackendFileSummary> {
  if (!entry) return { exists: false, path: fallbackPath };
  try {
    const file = entry.webHandle?.kind === 'file' ? await entry.webHandle.getFile() : null;
    if (file) {
      return { exists: true, path: fallbackPath, size: file.size, lastModified: file.lastModified };
    }
    const blob = await Fs.getBlob(entry);
    return { exists: true, path: fallbackPath, size: blob.size };
  } catch {
    return { exists: true, path: fallbackPath };
  }
}

export async function readTrackingBackendSummary(root: FsEntry): Promise<DualTrackingBackendSummary> {
  const sqliteEntry = await resolveProjectEntry(root, TRACKING_DB);
  const indexEntry = await resolveProjectEntry(root, `${TRACKING_DIR}/index.json`);
  const legacyEntry = indexEntry ? null : await resolveProjectEntry(root, 'novel-helper/file-tracking.json');
  const [sqlite, json] = await Promise.all([
    readEntryStats(sqliteEntry, TRACKING_DB),
    readEntryStats(indexEntry ?? legacyEntry, indexEntry ? `${TRACKING_DIR}/index.json` : 'novel-helper/file-tracking.json'),
  ]);
  return { sqlite, json };
}

/**
 * Safely writes `AndreaNovelHelper.database.backend` to `.vscode/settings.json`
 * while preserving existing JSONC comments and unrelated workspace settings.
 */
export function pinTrackingBackend(
  root: FsEntry,
  backend: TrackingFormat,
  check: () => void = () => {},
): Promise<void> {
  return withWorkspaceMutation(async () => {
    check();
    const settingsPath = '.vscode/settings.json';
    const tx = new ProjectTextTransaction(root, check);
    const current = await tx.read(settingsPath);
    const { modify, applyEdits, parse: parseJsonc } = await import('jsonc-parser');
    const text = current ?? '{}\n';
    const errors: ParseError[] = [];
    jsonRecord(parseJsonc(text, errors, { allowTrailingComma: true }), settingsPath);
    if (errors.length) {
      throw new Error('工作区 .vscode/settings.json 不是有效的 JSONC，请先手动修复');
    }
    const next = applyEdits(
      text,
      modify(text, ['AndreaNovelHelper.database.backend'], backend, {
        formattingOptions: { insertSpaces: true, tabSize: 2 },
      }),
    );
    await tx.check();
    check();
    await tx.commit(new Map([[settingsPath, next]]));
  });
}
interface TrackingSession {
  format: TrackingFormat;
  snapshot: TrackingSnapshot;
  commit(after: TrackingSnapshot): Promise<void>;
  verify(): Promise<void>;
  close(): void;
}
interface NativeTrackingPlugin {
  read(options: { path: string; schema: string; queries: TrackingSqlStatement[] }): Promise<{ rows: JsonRecord[][] }>;
  commit(options: { path: string; schema: string; queries: TrackingSqlStatement[]; expected: JsonRecord[][]; statements: TrackingSqlStatement[] }): Promise<void>;
  checkpoint(options: { path: string }): Promise<void>;
  optimize(options: { path: string; queries: TrackingSqlStatement[]; expected: JsonRecord[][] }): Promise<void>;
}
const NativeTracking = registerPlugin<NativeTrackingPlugin>('NativeTracking');
const parse = (text: string, path: string) => jsonRecord(JSON.parse(text), path);

export async function detectTrackingFormat(root: FsEntry): Promise<TrackingFormat> {
  const raw = await readProjectText(root, '.vscode/settings.json');
  const settings = raw === null ? {} : jsonRecord(JSON5.parse(raw), '.vscode/settings.json');
  const configured = settings['AndreaNovelHelper.database.backend'];
  if (configured === 'sqlite' || configured === 'json') return configured;
  if (configured !== undefined) throw new Error(`不支持的 Code 数据库类型：${JSON.stringify(configured)}`);
  const sqlite = await resolveProjectEntry(root, TRACKING_DB);
  const json = await resolveProjectEntry(root, `${TRACKING_DIR}/index.json`) || await resolveProjectEntry(root, 'novel-helper/file-tracking.json');
  if (sqlite && json) {
    notifyAmbiguousTrackingBackend(root);
    throw new AmbiguousTrackingBackendError();
  }
  return sqlite ? 'sqlite' : 'json';
}

async function openJson(root: FsEntry, assertCurrent: () => void = () => {}, repairMissingMetadata = false, exhaustive = false): Promise<TrackingSession> {
  const tx = new ProjectTextTransaction(root, assertCurrent);
  const snapshot = emptyTrackingSnapshot();
  const indexPath = `${TRACKING_DIR}/index.json`;
  const indexText = await tx.read(indexPath);
  const legacyPath = 'novel-helper/file-tracking.json';
  const legacyText = indexText === null ? await tx.read(legacyPath) : null;
  const legacy = legacyText === null ? null : parse(legacyText, legacyPath);
  const shard = (uuid: string) => `${TRACKING_DIR}/${trackingId(uuid).slice(0, 2)}/${uuid}.json`;
  if (legacy) {
    snapshot.index = legacy;
    snapshot.files = jsonRecord(legacy.files, legacyPath) as TrackingSnapshot['files'];
    snapshot.pathMappings = jsonRecord(legacy.pathToUuid, legacyPath) as Record<string, string>;
    for (const [uuid, meta] of Object.entries(snapshot.files)) {
      trackingId(uuid);
      if (meta.uuid !== uuid) throw new Error(`文件 UUID 不一致：${uuid}`);
    }
  } else {
    snapshot.index = indexText === null ? {} : parse(indexText, indexPath);
    const entries: unknown = snapshot.index.entries ?? snapshot.index.files ?? [];
    if (!Array.isArray(entries)) throw new Error('Code 数据库索引格式无效');
    for (const entry of entries) {
      if (typeof entry === 'string') continue; // Code's legacy placeholder entries.
      const item = jsonRecord(entry, indexPath);
      if (typeof item.u !== 'string' || typeof item.p !== 'string') throw new Error('Code 数据库路径映射无效');
      const uuid = trackingId(item.u);
      if (snapshot.pathMappings[item.p] && snapshot.pathMappings[item.p] !== uuid) throw new Error(`重复的数据库路径：${item.p}`);
      snapshot.pathMappings[item.p] = uuid;
      if (!snapshot.files[uuid]) {
        const text = await tx.read(shard(uuid));
        if (text === null) {
          if (repairMissingMetadata) continue;
          throw new Error(`数据库缺少元数据分片：${uuid}`);
        }
        const meta = parse(text, shard(uuid)) as TrackedFile;
        if (meta.uuid !== uuid) throw new Error(`文件 UUID 不一致：${uuid}`);
        snapshot.files[uuid] = meta;
      }
    }
  }
  const shardInventory = async () => {
    const directory = await resolveProjectEntry(root, TRACKING_DIR);
    const paths: string[] = [];
    if (directory) for (const dir of await Fs.list(directory)) {
      if (dir.kind !== 'directory' || !/^[a-zA-Z0-9_-]{1,2}$/.test(dir.name)) continue;
      for (const file of await Fs.list(dir)) {
        if (file.kind !== 'file' || !file.name.endsWith('.json')) continue;
        const uuid = trackingId(file.name.slice(0, -5));
        if (uuid.slice(0, 2) === dir.name) paths.push(`${TRACKING_DIR}/${dir.name}/${file.name}`);
      }
    }
    return paths.sort();
  };
  const inventory = exhaustive && !legacy ? await shardInventory() : [];
  for (const path of inventory) {
    const raw = await tx.read(path);
    if (raw === null) throw new Error(`数据库缺少元数据分片：${path}`);
    const metadata = parse(raw, path) as TrackedFile;
    if (path !== shard(metadata.uuid)) throw new Error(`文件 UUID 不一致：${path}`);
    snapshot.files[metadata.uuid] = metadata;
  }
  const projectPath = `${TRACKING_DIR}/writing-summary.json`;
  const summaryPath = `${TRACKING_DIR}/writing-file-index.json`;
  const project = await tx.read(projectPath);
  const summaries = await tx.read(summaryPath);
  const summaryIndex = summaries === null ? {} : parse(summaries, summaryPath);
  snapshot.projectSummary = project === null ? null : parse(project, projectPath) as TrackingSnapshot['projectSummary'];
  snapshot.fileSummaries = jsonRecord(summaryIndex.entries ?? {}) as TrackingSnapshot['fileSummaries'];
  const before = JSON.parse(JSON.stringify(snapshot)) as TrackingSnapshot;
  const verify = async () => {
    assertCurrent(); await tx.check();
    if (exhaustive && !legacy && stableDatabaseValue(inventory) !== stableDatabaseValue(await shardInventory())) throw new Error('JSON 分片已被其他程序修改，请刷新后重试');
    assertCurrent();
  };
  return { format: 'json', snapshot, close() {}, verify, async commit(after) {
    const changes = new Map<string, string | null>();
    const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    if (legacy) {
      const next = { ...legacy, lastUpdated: Date.now(), files: after.files, pathToUuid: after.pathMappings };
      if (changed(before, after)) changes.set(legacyPath, JSON.stringify(next, null, 2));
    } else {
      for (const [uuid, meta] of Object.entries(after.files)) {
        if (changed(before.files[uuid], meta)) changes.set(shard(uuid), JSON.stringify(meta));
      }
      // Explicit identity deletion follows Code's backend; unrelated orphan shards remain untouched.
      for (const uuid of Object.keys(before.files)) if (!after.files[uuid]) changes.set(shard(uuid), null);
      if (changed(before.pathMappings, after.pathMappings) || changed(before.index, after.index)) {
        const old = (Array.isArray(after.index.entries) ? after.index.entries : Array.isArray(after.index.files) ? after.index.files : []) as unknown[];
        const entries = Object.entries(after.pathMappings).map(([p, u]) => {
          const candidates = old.filter(value => typeof value === 'object' && value !== null && 'u' in value && value.u === u);
          const prior = candidates.find(value => 'p' in (value as JsonRecord) && (value as JsonRecord).p === p) ?? (candidates.length === 1 ? candidates[0] : undefined);
          return { ...(prior ? jsonRecord(prior) : {}), u, p, d: after.files[u] ? (after.files[u]?.isDirectory ? 1 : 0) : (prior ? jsonRecord(prior).d ?? 0 : 0) };
        });
        changes.set(indexPath, JSON.stringify({ ...after.index, version: after.index.version ?? '1.0.0+idx1', lastUpdated: Date.now(), entries: [...old.filter(value => typeof value === 'string'), ...entries] }, null, 2));
      }
    }
    if (changed(before.projectSummary, after.projectSummary)) changes.set(projectPath, after.projectSummary === null ? null : JSON.stringify(after.projectSummary));
    if (changed(before.fileSummaries, after.fileSummaries)) changes.set(summaryPath, JSON.stringify({ ...summaryIndex, version: summaryIndex.version ?? 1, updatedAt: Date.now(), entries: after.fileSummaries }));
    // Index is the publication point, written after the metadata and summaries.
    const index = changes.get(indexPath);
    if (index !== undefined) { changes.delete(indexPath); changes.set(indexPath, index); }
    await verify(); await tx.commit(changes);
  } };
}

async function databaseBytes(root: FsEntry): Promise<Uint8Array | null> {
  const entry = await resolveProjectEntry(root, TRACKING_DB);
  return entry ? new Uint8Array(await (await Fs.getBlob(entry)).arrayBuffer()) : null;
}
async function sidecarBytes(root: FsEntry, suffix: '-wal' | '-journal'): Promise<Uint8Array | null> {
  const entry = await resolveProjectEntry(root, TRACKING_DB + suffix);
  if (!entry) return null;
  const bytes = new Uint8Array(await (await Fs.getBlob(entry)).arrayBuffer());
  return bytes.byteLength > 0 ? bytes : null;
}
function sameBytes(a: Uint8Array | null, b: Uint8Array | null): boolean {
  return a === null || b === null ? a === b : a.length === b.length && a.every((v, i) => b[i] === v);
}
export async function hasPendingSqliteWal(root: FsEntry): Promise<boolean> {
  for (const suffix of ['-wal', '-journal']) {
    const entry = await resolveProjectEntry(root, TRACKING_DB + suffix);
    if (entry && ((await Fs.stat(entry)).size ?? 0) > 0) return true;
  }
  return false;
}
export async function assertNoSqliteJournal(root: FsEntry): Promise<void> {
  if (await hasPendingSqliteWal(root)) {
    throw new Error('SQLite 存在未合并的 WAL/事务日志，请先关闭 Code 工作区并完成数据库 checkpoint，再打开或同步；Lite 不会覆盖此数据库');
  }
}
async function openSqlite(root: FsEntry, assertCurrent: () => void): Promise<TrackingSession> {
  if (isNativeAndroidGit()) {
    const path = `${await resolveNativeWorkspacePath(root)}/${TRACKING_DB}`;
    const options = { path, schema: TRACKING_SQL_SCHEMA, queries: TRACKING_READ_STATEMENTS };
    const { rows } = await NativeTracking.read(options);
    const snapshot = trackingSnapshotFromRows(rows);
    return { format: 'sqlite', snapshot, close() {}, async verify() {
      assertCurrent();
      if (stableDatabaseValue((await NativeTracking.read(options)).rows) !== stableDatabaseValue(rows)) throw new Error('SQLite 已被其他程序修改，请刷新后重试');
      assertCurrent();
    }, async commit(after) {
      assertCurrent();
      await NativeTracking.commit({ ...options, expected: rows, statements: trackingSqlChanges(snapshot, after) });
    } };
  }
  const [baseline, wal, journal] = await Promise.all([
    databaseBytes(root),
    sidecarBytes(root, '-wal'),
    sidecarBytes(root, '-journal'),
  ]);
  // Run wa-sqlite WASM inside Lite Editor's Extension Host Worker, natively replaying any valid `-wal` on read.
  const { snapshot } = await callExtHost('sqlite.read', { baseline, wal, journal });
  const verify = async () => {
    assertCurrent();
    const [nextBase, nextWal, nextJournal] = await Promise.all([
      databaseBytes(root),
      sidecarBytes(root, '-wal'),
      sidecarBytes(root, '-journal'),
    ]);
    if (!sameBytes(baseline, nextBase) || !sameBytes(wal, nextWal) || !sameBytes(journal, nextJournal)) {
      throw new Error('SQLite 已被其他程序修改，请刷新后重试');
    }
    assertCurrent();
  };
  return { format: 'sqlite', snapshot, close() {}, verify, async commit(after) {
    const statements = trackingSqlChanges(snapshot, after);
    if (!statements.length) return;
    // Never overwrite `tracking.db` while an external process still has an uncheckpointed WAL/journal on disk.
    await assertNoSqliteJournal(root);
    const { bytes } = await callExtHost('sqlite.commit', { baseline, statements });
    await assertNoSqliteJournal(root);
    if (!sameBytes(baseline, await databaseBytes(root))) throw new Error('SQLite 已被其他程序修改，请刷新后重试');
    const dir = await ensureProjectDirectory(root, TRACKING_DIR.split('/'));
    assertCurrent();
    await Fs.writeBinary(dir, 'tracking.db', bytes);
  } };
}
async function openDatabase(root: FsEntry, assertCurrent: () => void = () => {}, repairMissingMetadata = false): Promise<TrackingSession> {
  const settings = await readProjectText(root, '.vscode/settings.json');
  const db = (await detectTrackingFormat(root)) === 'sqlite' ? await openSqlite(root, assertCurrent) : await openJson(root, assertCurrent, repairMissingMetadata);
  const commit = db.commit.bind(db);
  db.commit = async after => {
    if (await readProjectText(root, '.vscode/settings.json') !== settings) throw new Error('工作区数据库设置已被其他程序修改，请刷新后重试');
    assertCurrent();
    await commit(after);
  };
  return db;
}
export function readTrackingDatabase(root: FsEntry, token?: WorkspaceMutationToken): Promise<{ format: TrackingFormat; snapshot: TrackingSnapshot }> {
  return withWorkspaceMutation(async () => {
    const db = await openDatabase(root);
    try { return { format: db.format, snapshot: db.snapshot }; } finally { db.close(); }
  }, token);
}
export function updateTrackingDatabase<T>(root: FsEntry, mutate: (snapshot: TrackingSnapshot) => T | Promise<T>, token?: WorkspaceMutationToken, assertCurrent: () => void = () => {}, options: { repairMissingMetadata?: boolean } = {}): Promise<T> {
  return withWorkspaceMutation(async () => {
    assertCurrent();
    const db = await openDatabase(root, assertCurrent, options.repairMissingMetadata);
    try {
      const copy = JSON.parse(JSON.stringify(db.snapshot)) as TrackingSnapshot;
      const result = await mutate(copy);
      await db.commit(copy);
      return result;
    } finally { db.close(); }
  }, token);
}
export async function checkpointTrackingDatabase(root: FsEntry): Promise<void> {
  if (!(await resolveProjectEntry(root, TRACKING_DB))) return;
  if (isNativeAndroidGit()) await NativeTracking.checkpoint({ path: `${await resolveNativeWorkspacePath(root)}/${TRACKING_DB}` });
  else await assertNoSqliteJournal(root);
}

/**
 * Manually checkpoints & merges a residual SQLite `-wal` / `-journal` file into `tracking.db`
 * after explicit user confirmation that desktop VS Code has closed the workspace.
 * Verifies integrity in wa-sqlite and checks optimistic CAS equality before touching disk.
 */
export function mergeSqliteWal(
  root: FsEntry,
  assertCurrent: () => void = () => {},
  token?: WorkspaceMutationToken,
): Promise<{ merged: boolean; snapshot: TrackingSnapshot }> {
  return withWorkspaceMutation(async () => {
    assertCurrent();
    if (isNativeAndroidGit()) {
      const dbPath = `${await resolveNativeWorkspacePath(root)}/${TRACKING_DB}`;
      await NativeTracking.checkpoint({ path: dbPath });
      const { rows } = await NativeTracking.read({
        path: dbPath,
        schema: TRACKING_SQL_SCHEMA,
        queries: TRACKING_READ_STATEMENTS,
      });
      return { merged: true, snapshot: trackingSnapshotFromRows(rows) };
    }
    const [baseline, wal, journal] = await Promise.all([
      databaseBytes(root),
      sidecarBytes(root, '-wal'),
      sidecarBytes(root, '-journal'),
    ]);
    assertCurrent();
    if (!baseline) throw new Error('SQLite 数据库不存在');
    if (!wal && !journal) {
      const { snapshot } = await callExtHost('sqlite.read', { baseline, wal: null, journal: null });
      return { merged: false, snapshot };
    }
    const { bytes, snapshot } = await callExtHost('sqlite.checkpointWal', { baseline, wal, journal });
    assertCurrent();
    // Re-verify none of the SQLite files changed concurrently while we were merging.
    const [nextBase, nextWal, nextJournal] = await Promise.all([
      databaseBytes(root),
      sidecarBytes(root, '-wal'),
      sidecarBytes(root, '-journal'),
    ]);
    if (!sameBytes(baseline, nextBase) || !sameBytes(wal, nextWal) || !sameBytes(journal, nextJournal)) {
      throw new Error('合并期间检测到 SQLite 文件被其他程序修改，已取消写入；请先关闭 Code 工作区后重试');
    }
    const dir = await ensureProjectDirectory(root, TRACKING_DIR.split('/'));
    assertCurrent();
    await Fs.writeBinary(dir, 'tracking.db', bytes);
    for (const suffix of ['-wal', '-shm', '-journal']) {
      const sidecar = await resolveProjectEntry(root, TRACKING_DB + suffix);
      if (sidecar) {
        await Fs.remove(sidecar, dir).catch(() => undefined);
      }
    }
    return { merged: true, snapshot };
  }, token);
}

export function optimizeTrackingDatabase(root: FsEntry, expected: TrackingDatabaseInspection, check: () => void = () => {}): Promise<void> {
  return withWorkspaceMutation(async () => {
    if (expected.format !== 'sqlite' || !expected.exists) throw new Error('请先选择已有的 SQLite 数据库');
    const guard = async () => {
      check();
      if (await readProjectText(root, '.vscode/settings.json') !== expected.settings) throw new Error('工作区数据库设置已被其他程序修改，请刷新后重试');
      if (!await resolveProjectEntry(root, TRACKING_DB)) throw new Error('SQLite 数据库已被其他程序移走，请刷新后重试');
      check();
    };
    await guard();
    const issues = validateDatabaseTransfer(snapshotDatabaseTransfer(expected.snapshot));
    if (issues.length) throw new Error(issues.join('\n'));
    if (isNativeAndroidGit()) {
      const path = `${await resolveNativeWorkspacePath(root)}/${TRACKING_DB}`;
      const { rows } = await NativeTracking.read({ path, schema: TRACKING_SQL_SCHEMA, queries: TRACKING_READ_STATEMENTS });
      if (stableDatabaseValue(trackingSnapshotFromRows(rows)) !== stableDatabaseValue(expected.snapshot)) throw new Error('SQLite 已被其他程序修改，请刷新后重试');
      await guard();
      await NativeTracking.optimize({ path, queries: TRACKING_READ_STATEMENTS, expected: rows });
      return;
    }
    await assertNoSqliteJournal(root);
    const baseline = await databaseBytes(root);
    if (!baseline) throw new Error('SQLite 数据库不存在');
    const { bytes } = await callExtHost('sqlite.optimize', { baseline, expected: expected.snapshot });
    const directory = await ensureProjectDirectory(root, TRACKING_DIR.split('/'));
    await assertNoSqliteJournal(root); await guard();
    if (!sameBytes(baseline, await databaseBytes(root))) throw new Error('SQLite 已被其他程序修改，请刷新后重试');
    await guard(); check();
    await Fs.writeBinary(directory, 'tracking.db', bytes);
  });
}

export interface TrackingDatabaseInspection {
  format: TrackingFormat;
  exists: boolean;
  snapshot: TrackingSnapshot;
  settings: string | null;
}
async function formatExists(root: FsEntry, format: TrackingFormat): Promise<boolean> {
  return !!(format === 'sqlite' ? await resolveProjectEntry(root, TRACKING_DB)
    : await resolveProjectEntry(root, `${TRACKING_DIR}/index.json`) || await resolveProjectEntry(root, 'novel-helper/file-tracking.json') ||
      await resolveProjectEntry(root, `${TRACKING_DIR}/writing-summary.json`) || await resolveProjectEntry(root, `${TRACKING_DIR}/writing-file-index.json`) || await jsonShardExists(root));
}
async function jsonShardExists(root: FsEntry): Promise<boolean> {
  const dir = await resolveProjectEntry(root, TRACKING_DIR);
  if (!dir) return false;
  for (const child of await Fs.list(dir)) {
    if (child.kind === 'directory' && /^[a-zA-Z0-9_-]{1,2}$/.test(child.name) && (await Fs.list(child)).some(file => file.kind === 'file' && file.name.endsWith('.json'))) return true;
  }
  return false;
}
const openFormat = (root: FsEntry, format: TrackingFormat, check: () => void) => format === 'sqlite' ? openSqlite(root, check) : openJson(root, check, false, true);
export function inspectTrackingDatabase(root: FsEntry, format?: TrackingFormat, check: () => void = () => {}): Promise<TrackingDatabaseInspection> {
  return withWorkspaceMutation(async () => {
    check(); const settings = await readProjectText(root, '.vscode/settings.json');
    const selected = format ?? await detectTrackingFormat(root), exists = await formatExists(root, selected);
    const db = await openFormat(root, selected, check);
    try {
      await db.verify(); check();
      if (settings !== await readProjectText(root, '.vscode/settings.json')) throw new Error('工作区数据库设置已被其他程序修改，请刷新后重试');
      return { format: selected, exists, snapshot: db.snapshot, settings };
    } finally { db.close(); }
  });
}

/** Publish a verified copy before changing the setting. Existing divergent targets are refused. */
export function migrateTrackingDatabase(root: FsEntry, source: TrackingDatabaseInspection, target: TrackingDatabaseInspection,
  activate: boolean, check: () => void = () => {}): Promise<void> {
  return withWorkspaceMutation(async () => {
    if (source.format === target.format) throw new Error('迁移源和目标不能相同');
    check();
    const settings = new ProjectTextTransaction(root, check), settingsPath = '.vscode/settings.json';
    if (source.settings !== target.settings || await settings.read(settingsPath) !== source.settings) throw new Error('工作区数据库设置已被其他程序修改，请刷新后重试');
    if (!source.exists) throw new Error('源数据库不存在，取消迁移');
    const { modify, applyEdits, parse: parseJsonc } = await import('jsonc-parser');
    const text = source.settings ?? '{}\n', errors: ParseError[] = [];
    const config = jsonRecord(parseJsonc(text, errors, { allowTrailingComma: true }), settingsPath);
    if (errors.length) throw new Error('工作区设置不是有效的 Code JSONC，请先修复设置后迁移');
    const configured = config['AndreaNovelHelper.database.backend'];
    // A copy creates two formats. Pin an inferred backend so reopening remains unambiguous.
    const nextSettings = activate || configured === undefined
      ? applyEdits(text, modify(text, ['AndreaNovelHelper.database.backend'], activate ? target.format : source.format, { formattingOptions: { insertSpaces: true, tabSize: 2 } })) : source.settings;
    const from = await openFormat(root, source.format, check);
    try {
      const to = await openFormat(root, target.format, check);
      try {
        for (const [session, expected] of [[from, source], [to, target]] as const) {
          if (stableDatabaseValue(session.snapshot) !== stableDatabaseValue(expected.snapshot) || await formatExists(root, expected.format) !== expected.exists) throw new Error('数据库已被其他程序修改，请刷新后重试');
        }
        const payload = snapshotDatabaseTransfer(from.snapshot), invalid = validateDatabaseTransfer(payload);
        if (invalid.length) throw new Error(invalid.join('\n'));
        const difference = databaseDifferenceIssues(compareDatabaseTransfers(payload, snapshotDatabaseTransfer(to.snapshot)));
        if (target.exists && difference.length) throw new Error('目标数据库已有不同数据。请先比较差异并备份、移走目标数据库，再重试；当前后端未切换');
        await from.verify(); await to.verify(); await settings.check(); check();
        if (!target.exists) {
          await to.commit(JSON.parse(JSON.stringify(from.snapshot)) as TrackingSnapshot);
          const verified = await openFormat(root, target.format, check);
          try {
            const issues = databaseDifferenceIssues(compareDatabaseTransfers(payload, snapshotDatabaseTransfer(verified.snapshot)));
            if (issues.length) throw new Error(`迁移校验失败，当前后端未切换：\n${issues.join('\n')}`);
          } finally { verified.close(); }
        }
        await from.verify(); await settings.check(); check();
        // Retain Code's JSONC comments and unrelated settings.
        if (nextSettings !== source.settings) await settings.commit(new Map([[settingsPath, nextSettings]]));
      } finally { to.close(); }
    } finally { from.close(); }
  });
}
