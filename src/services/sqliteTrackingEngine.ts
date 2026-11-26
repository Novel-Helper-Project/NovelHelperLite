import {
  assertSqliteIntegrity,
  snapshotDatabaseTransfer,
  SQLITE_OPTIMIZATION_SQL,
  stableDatabaseValue,
  TRACKING_READ_STATEMENTS,
  TRACKING_SQL_SCHEMA,
  trackingSnapshotFromRows,
  validateDatabaseTransfer,
  type JsonRecord,
  type TrackingSnapshot,
  type TrackingSqlStatement,
} from '@anh/compat-core';
import SQLiteESMFactory from 'wa-sqlite/dist/wa-sqlite.mjs';
import * as SQLite from 'wa-sqlite/src/sqlite-api.js';
import * as VFS from 'wa-sqlite/src/VFS.js';

const VFS_NAME = 'anh-memory-wal';
const DB_FILENAME = 'tracking.db';
const WAL_MAGIC_LE = 0x377f0682;
const WAL_MAGIC_BE = 0x377f0683;

interface MemoryFileRecord {
  name: string;
  flags: number;
  size: number;
  data: ArrayBuffer;
}

/**
 * In-memory synchronous SQLite VFS for wa-sqlite.
 * Supports seeding `tracking.db` alongside `-wal` / `-journal` files so SQLite's
 * native C recovery engine replays committed WAL frames under `locking_mode=EXCLUSIVE`.
 */
class SnapshotMemoryVFS extends VFS.Base {
  readonly name = VFS_NAME;
  private readonly files = new Map<string, MemoryFileRecord>();
  private readonly openHandles = new Map<number, MemoryFileRecord>();

  private normalize(name: string | null): string {
    if (!name) return `tmp-${Math.random().toString(36).slice(2)}`;
    return name.replace(/\\/g, '/').replace(/^\/+/, '');
  }

  seed(name: string, bytes: Uint8Array): void {
    const key = this.normalize(name);
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    this.files.set(key, {
      name: key,
      flags: VFS.SQLITE_OPEN_READWRITE | VFS.SQLITE_OPEN_CREATE,
      size: bytes.byteLength,
      data: buffer,
    });
  }

  exportBytes(name: string): Uint8Array {
    const file = this.files.get(this.normalize(name));
    if (!file) return new Uint8Array(0);
    return new Uint8Array(file.data.slice(0, file.size));
  }

  reset(): void {
    this.openHandles.clear();
    this.files.clear();
  }

  override xOpen(name: string | null, fileId: number, flags: number, pOutFlags: DataView): number {
    const key = this.normalize(name);
    let file = this.files.get(key);
    if (!file) {
      if (flags & VFS.SQLITE_OPEN_CREATE) {
        file = { name: key, flags, size: 0, data: new ArrayBuffer(0) };
        this.files.set(key, file);
      } else {
        return VFS.SQLITE_CANTOPEN;
      }
    }
    this.openHandles.set(fileId, file);
    pOutFlags.setInt32(0, flags, true);
    return VFS.SQLITE_OK;
  }

  override xClose(fileId: number): number {
    const file = this.openHandles.get(fileId);
    this.openHandles.delete(fileId);
    if (file && (file.flags & VFS.SQLITE_OPEN_DELETEONCLOSE)) {
      this.files.delete(file.name);
    }
    return VFS.SQLITE_OK;
  }

  override xRead(
    fileId: number,
    pData: Uint8Array | { size: number; value: Uint8Array },
    iOffset: number,
  ): number {
    const file = this.openHandles.get(fileId);
    if (!file) return VFS.SQLITE_IOERR;
    const buf = pData instanceof Uint8Array ? pData : pData.value;
    const start = Math.min(iOffset, file.size);
    const end = Math.min(iOffset + buf.byteLength, file.size);
    const count = Math.max(0, end - start);
    if (count > 0) {
      buf.set(new Uint8Array(file.data, start, count));
    }
    if (count < buf.byteLength) {
      buf.fill(0, count);
      return VFS.SQLITE_IOERR_SHORT_READ;
    }
    return VFS.SQLITE_OK;
  }

  override xWrite(
    fileId: number,
    pData: Uint8Array | { size: number; value: Uint8Array },
    iOffset: number,
  ): number {
    const file = this.openHandles.get(fileId);
    if (!file) return VFS.SQLITE_IOERR;
    const buf = pData instanceof Uint8Array ? pData : pData.value;
    const needed = iOffset + buf.byteLength;
    if (needed > file.data.byteLength) {
      const capacity = Math.max(needed, file.data.byteLength * 2, 4096);
      const next = new ArrayBuffer(capacity);
      new Uint8Array(next).set(new Uint8Array(file.data, 0, file.size));
      file.data = next;
    }
    new Uint8Array(file.data, iOffset, buf.byteLength).set(buf);
    file.size = Math.max(file.size, needed);
    return VFS.SQLITE_OK;
  }

  override xTruncate(fileId: number, iSize: number): number {
    const file = this.openHandles.get(fileId);
    if (!file) return VFS.SQLITE_IOERR;
    file.size = Math.min(file.size, iSize);
    return VFS.SQLITE_OK;
  }

  override xFileSize(fileId: number, pSize64: DataView): number {
    const file = this.openHandles.get(fileId);
    if (!file) return VFS.SQLITE_IOERR;
    pSize64.setBigInt64(0, BigInt(file.size), true);
    return VFS.SQLITE_OK;
  }

  override xDelete(name: string): number {
    this.files.delete(this.normalize(name));
    return VFS.SQLITE_OK;
  }

  override xAccess(name: string, _flags: number, pResOut: DataView): number {
    pResOut.setInt32(0, this.files.has(this.normalize(name)) ? 1 : 0, true);
    return VFS.SQLITE_OK;
  }
}

interface SqliteRuntime {
  sqlite3: SQLiteAPI;
  vfs: SnapshotMemoryVFS;
}

let runtimePromise: Promise<SqliteRuntime> | undefined;
let operationQueue: Promise<unknown> = Promise.resolve();

function withEngineLock<T>(task: (runtime: SqliteRuntime) => Promise<T>): Promise<T> {
  const run = operationQueue.catch(() => undefined).then(async () => {
    const runtime = await getSqliteRuntime();
    runtime.vfs.reset();
    try {
      return await task(runtime);
    } finally {
      runtime.vfs.reset();
    }
  });
  operationQueue = run;
  return run;
}

async function getSqliteRuntime(): Promise<SqliteRuntime> {
  runtimePromise ??= (async () => {
    const isNode = typeof process !== 'undefined' && !!process.versions?.node;
    let module: unknown;
    if (isNode) {
      const [{ readFile }, { createRequire }] = await Promise.all([
        import(/* @vite-ignore */ 'node:fs/promises'),
        import(/* @vite-ignore */ 'node:module'),
      ]);
      const req = createRequire(import.meta.url);
      const wasmPath = req.resolve('wa-sqlite/dist/wa-sqlite.wasm');
      const wasmBinary = new Uint8Array(await readFile(wasmPath));
      module = await SQLiteESMFactory({ wasmBinary });
    } else {
      const { default: wasmUrl } = await import('wa-sqlite/dist/wa-sqlite.wasm?url');
      module = await SQLiteESMFactory({ locateFile: () => wasmUrl });
    }
    const sqlite3 = SQLite.Factory(module);
    const vfs = new SnapshotMemoryVFS();
    sqlite3.vfs_register(vfs, false);
    return { sqlite3, vfs };
  })();
  return runtimePromise;
}

export function isValidSqliteWalHeader(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.byteLength < 32) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, false);
  return magic === WAL_MAGIC_LE || magic === WAL_MAGIC_BE;
}

async function execStatements(sqlite3: SQLiteAPI, db: number, sql: string): Promise<void> {
  await sqlite3.exec(db, sql);
}

async function runStatementWithParams(
  sqlite3: SQLiteAPI,
  db: number,
  sql: string,
  params?: readonly unknown[],
): Promise<JsonRecord[]> {
  const rows: JsonRecord[] = [];
  for await (const stmt of sqlite3.statements(db, sql)) {
    if (params?.length) {
      sqlite3.bind_collection(stmt, params as SQLiteCompatibleType[]);
    }
    const columns = sqlite3.column_names(stmt);
    while ((await sqlite3.step(stmt)) === SQLite.SQLITE_ROW) {
      const record: JsonRecord = {};
      for (let i = 0; i < columns.length; i++) {
        const value = sqlite3.column(stmt, i);
        record[columns[i]!] = value instanceof Uint8Array ? value.slice() : (value as JsonRecord[string]);
      }
      rows.push(record);
    }
  }
  return rows;
}

async function readRows(sqlite3: SQLiteAPI, db: number): Promise<JsonRecord[][]> {
  const allRows: JsonRecord[][] = [];
  for (const query of TRACKING_READ_STATEMENTS) {
    allRows.push(await runStatementWithParams(sqlite3, db, query.sql, query.params));
  }
  return allRows;
}

async function openSeededDatabase(
  runtime: SqliteRuntime,
  baseline: Uint8Array | null,
  wal?: Uint8Array | null,
  journal?: Uint8Array | null,
): Promise<number> {
  if (wal && wal.byteLength > 0 && !isValidSqliteWalHeader(wal)) {
    throw new Error(
      'SQLite 存在损坏或未合并的 WAL/事务日志，请先关闭 Code 工作区并完成数据库 checkpoint，再打开或同步；Lite 不会覆盖此数据库',
    );
  }
  if (baseline && baseline.byteLength > 0) {
    runtime.vfs.seed(DB_FILENAME, baseline);
  }
  if (wal && wal.byteLength > 0) {
    runtime.vfs.seed(`${DB_FILENAME}-wal`, wal);
  }
  if (journal && journal.byteLength > 0) {
    runtime.vfs.seed(`${DB_FILENAME}-journal`, journal);
  }

  const flags = SQLite.SQLITE_OPEN_READWRITE | SQLite.SQLITE_OPEN_CREATE;
  const db = await runtime.sqlite3.open_v2(DB_FILENAME, flags, VFS_NAME);
  try {
    // Exclusive locking lets SQLite's C WAL engine recover & query `-wal` without OS shared memory (-shm).
    await execStatements(runtime.sqlite3, db, 'PRAGMA locking_mode = EXCLUSIVE;');
    return db;
  } catch (error) {
    await runtime.sqlite3.close(db).catch(() => undefined);
    throw error;
  }
}

/** Pure wa-sqlite WASM operations hosted inside the Extension Host Worker on browsers. */
export function sqliteReadSnapshot(
  baseline: Uint8Array | null,
  wal: Uint8Array | null = null,
  journal: Uint8Array | null = null,
): Promise<{ snapshot: TrackingSnapshot; recoveredFromWal: boolean }> {
  return withEngineLock(async (runtime) => {
    const db = await openSeededDatabase(runtime, baseline, wal, journal);
    try {
      await execStatements(runtime.sqlite3, db, TRACKING_SQL_SCHEMA);
      const rows = await readRows(runtime.sqlite3, db);
      return {
        snapshot: trackingSnapshotFromRows(rows),
        recoveredFromWal: Boolean(wal && wal.byteLength > 0),
      };
    } finally {
      await runtime.sqlite3.close(db);
    }
  });
}

export function sqliteCommitStatements(
  baseline: Uint8Array | null,
  statements: TrackingSqlStatement[],
): Promise<{ bytes: Uint8Array }> {
  return withEngineLock(async (runtime) => {
    const db = await openSeededDatabase(runtime, baseline);
    try {
      await execStatements(runtime.sqlite3, db, TRACKING_SQL_SCHEMA);
      await execStatements(runtime.sqlite3, db, 'BEGIN IMMEDIATE;');
      try {
        for (const statement of statements) {
          await runStatementWithParams(runtime.sqlite3, db, statement.sql, statement.params);
        }
        await execStatements(runtime.sqlite3, db, 'COMMIT;');
      } catch (error) {
        await execStatements(runtime.sqlite3, db, 'ROLLBACK;').catch(() => undefined);
        throw error;
      }
      // Export a standalone, checkpointed database usable by native SQLite and Code.
      await execStatements(runtime.sqlite3, db, 'PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
    } finally {
      await runtime.sqlite3.close(db);
    }
    return { bytes: runtime.vfs.exportBytes(DB_FILENAME) };
  });
}

export function sqliteOptimizeDatabase(
  baseline: Uint8Array,
  expected: TrackingSnapshot,
): Promise<{ bytes: Uint8Array }> {
  return withEngineLock(async (runtime) => {
    const db = await openSeededDatabase(runtime, baseline);
    try {
      assertSqliteIntegrity(await runStatementWithParams(runtime.sqlite3, db, 'PRAGMA integrity_check;'));
      const rows = await readRows(runtime.sqlite3, db);
      const snapshot = trackingSnapshotFromRows(rows);
      if (stableDatabaseValue(expected) !== stableDatabaseValue(snapshot)) {
        throw new Error('SQLite 已被其他程序修改，请刷新后重试');
      }
      const issues = validateDatabaseTransfer(snapshotDatabaseTransfer(snapshot));
      if (issues.length) throw new Error(issues.join('\n'));
      for (const sql of SQLITE_OPTIMIZATION_SQL) {
        await execStatements(runtime.sqlite3, db, sql);
      }
      assertSqliteIntegrity(await runStatementWithParams(runtime.sqlite3, db, 'PRAGMA integrity_check;'));
      if (stableDatabaseValue(rows) !== stableDatabaseValue(await readRows(runtime.sqlite3, db))) {
        throw new Error('优化期间 SQLite 数据发生变化，请刷新后检查数据库');
      }
      await execStatements(runtime.sqlite3, db, 'PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
    } finally {
      await runtime.sqlite3.close(db);
    }
    return { bytes: runtime.vfs.exportBytes(DB_FILENAME) };
  });
}

/**
 * Replays valid SQLite WAL/journal frames into `tracking.db` in memory, verifies integrity,
 * checkpoints & switches to DELETE journal mode, and exports standalone database bytes.
 */
export function sqliteCheckpointWal(
  baseline: Uint8Array | null,
  wal: Uint8Array | null = null,
  journal: Uint8Array | null = null,
): Promise<{ bytes: Uint8Array; snapshot: TrackingSnapshot }> {
  return withEngineLock(async (runtime) => {
    const db = await openSeededDatabase(runtime, baseline, wal, journal);
    try {
      await execStatements(runtime.sqlite3, db, TRACKING_SQL_SCHEMA);
      assertSqliteIntegrity(await runStatementWithParams(runtime.sqlite3, db, 'PRAGMA integrity_check;'));
      const rows = await readRows(runtime.sqlite3, db);
      const snapshot = trackingSnapshotFromRows(rows);
      await execStatements(runtime.sqlite3, db, 'PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
      assertSqliteIntegrity(await runStatementWithParams(runtime.sqlite3, db, 'PRAGMA integrity_check;'));
      return { bytes: runtime.vfs.exportBytes(DB_FILENAME), snapshot };
    } finally {
      await runtime.sqlite3.close(db);
    }
  });
}
