import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createTrackedMetadata, stableDatabaseValue, exportDatabaseTransfer, compareDatabaseTransfers, databaseDifferenceIssues, TRACKING_READ_STATEMENTS, type IDatabaseBackend, type DatabaseConfig } from '@anh/compat-core';
import type { DatabaseOptimizationHost } from '@anh/compat-core/database-commands';
import type * as CapacitorApi from '@capacitor/core';
const native = vi.hoisted(() => ({ root: '', format: 'sqlite', android: false, read: vi.fn(), optimize: vi.fn(), documents: [] as { uri: { scheme: string }; fileName: string; isDirty: boolean }[] }));
vi.mock('../src/services/nativeGit', () => ({ isNativeAndroidGit: () => native.android, resolveNativeWorkspacePath: (entry: { path: string }) => Promise.resolve(entry.path) }));
vi.mock('@capacitor/core', async importOriginal => {
  const original = await importOriginal<typeof CapacitorApi>();
  return { ...original, registerPlugin: (name: string) => name === 'NativeTracking' ? { read: native.read, optimize: native.optimize } : original.registerPlugin(name) };
});
vi.mock('../src/services/codeApi', () => ({ workspace: {
  get workspaceFolders() { return [{ uri: { fsPath: native.root } }]; }, textDocuments: native.documents,
  getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === 'backend' ? native.format : fallback }),
} }));
vi.mock('../src/services/filesystem/platform', () => ({ getPlatform: () => 'node' }));
import Fs, { type FsEntry } from '../src/services/filesystem';
import { inspectTrackingDatabase, optimizeTrackingDatabase, TRACKING_DB } from '../src/services/trackingDatabase';
import { writeProjectText, readProjectText } from '../src/services/projectCompatibility';
const codeSource = '../../andrea-novel-helper/src/';
const { SQLiteBackend } = await import(codeSource + 'database/SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { createNativeDatabaseOptimizationHost } = await import(codeSource + 'commands/nativeDatabaseOptimizationHost.ts') as { createNativeDatabaseOptimizationHost: (alive?: () => boolean) => DatabaseOptimizationHost | undefined };
let root: FsEntry;
beforeEach(async () => {
  root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-optimize-')) };
  native.root = root.path!; native.format = 'sqlite'; native.documents.length = 0; native.android = false; native.read.mockReset(); native.optimize.mockReset();
  await writeProjectText(root, '.vscode/settings.json', '{ // Code setting\n "AndreaNovelHelper.database.backend":"sqlite", "future":true }');
  const code = new SQLiteBackend({ workspaceRoot: root.path!, backend: 'sqlite', sqlite: { enableWAL: false } }); await code.initialize();
  try { await code.saveFileMetadata('ab-original', { ...createTrackedMetadata({ uuid: 'ab-original', filePath: 'chapter.md', size: 20, mtime: 1, hash: 'original' }), future: { keep: [1, 2, '🌙'] } }); await code.savePathMapping('chapter.md', 'ab-original'); await code.saveIndex({ futureIndex: true }); }
  finally { await code.close(); }
  const db = new DatabaseSync(path.join(root.path!, TRACKING_DB));
  try { db.exec("ALTER TABLE file_metadata ADD COLUMN future_column TEXT DEFAULT 'keep'; CREATE TABLE future_data(value BLOB); INSERT INTO future_data VALUES (X'00ff10'); CREATE TABLE free_space(value BLOB); INSERT INTO free_space VALUES (zeroblob(1048576)); DELETE FROM free_space;"); }
  finally { db.close(); }
});
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root.path!, { recursive: true, force: true }); });
const count = (db: DatabaseSync, sql: string) => Number(Object.values(db.prepare(sql).get()!)[0]);
function host(kind: 'Lite' | 'Code'): DatabaseOptimizationHost {
  if (kind === 'Code') return createNativeDatabaseOptimizationHost()!;
  return { isCurrent: () => true, inspect: format => inspectTrackingDatabase(root, format), optimize: expected => optimizeTrackingDatabase(root, expected) };
}
describe.each(['Lite', 'Code'] as const)('%s actual Code SQLite optimization', kind => {
  it('reclaims real free pages, builds query statistics, and preserves known and unknown data', async () => {
    const service = host(kind), expected = await service.inspect(), file = path.join(root.path!, TRACKING_DB), settings = await readProjectText(root, '.vscode/settings.json');
    const original = new DatabaseSync(file); expect(count(original, 'PRAGMA freelist_count')).toBeGreaterThan(0); original.close();
    const size = (await fs.stat(file)).size; await service.optimize(expected);
    const db = new DatabaseSync(file);
    try {
      expect(count(db, 'PRAGMA freelist_count')).toBe(0);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE name='sqlite_stat1'").get()).toBeDefined();
      expect(db.prepare('SELECT hex(value) AS value FROM future_data').get()?.value).toBe('00FF10');
      expect(db.prepare('SELECT future_column FROM file_metadata').get()?.future_column).toBe('keep');
      expect(Object.values(db.prepare('PRAGMA integrity_check').get()!)).toEqual(['ok']);
    } finally { db.close(); }
    expect((await fs.stat(file)).size).toBeLessThan(size);
    expect(stableDatabaseValue((await service.inspect()).snapshot)).toBe(stableDatabaseValue(expected.snapshot));
    expect(await readProjectText(root, '.vscode/settings.json')).toBe(settings);
    const code = new SQLiteBackend({ backend: 'sqlite', workspaceRoot: root.path!, sqlite: { enableWAL: false } }); await code.initialize();
    try { expect((await code.loadFileMetadata('ab-original'))?.future).toEqual({ keep: [1, 2, '🌙'] }); } finally { await code.close(); }
  });
  it('refuses stale metadata or settings without changing the file', async () => {
    const service = host(kind), expected = await service.inspect(), file = path.join(root.path!, TRACKING_DB);
    const db = new DatabaseSync(file); db.exec("UPDATE file_metadata SET data=json_set(data,'$.hash','external')"); db.close();
    const external = await fs.readFile(file); await expect(service.optimize(expected)).rejects.toThrow('其他程序修改'); expect(await fs.readFile(file)).toEqual(external);
    const fresh = await service.inspect(); await writeProjectText(root, '.vscode/settings.json', fresh.settings! + '\n');
    await expect(service.optimize(fresh)).rejects.toThrow('设置已被其他程序修改'); expect(await fs.readFile(file)).toEqual(external);
  });
});
it('rejects late external bytes during Web publication instead of overwriting them', async () => {
  const expected = await inspectTrackingDatabase(root), original = Fs.getBlob.bind(Fs); let reads = 0;
  vi.spyOn(Fs, 'getBlob').mockImplementation(async entry => {
    if (entry.name === 'tracking.db' && ++reads === 2) { const db = new DatabaseSync(path.join(root.path!, TRACKING_DB)); db.exec("INSERT INTO future_data VALUES (X'7777')"); db.close(); }
    return original(entry);
  });
  await expect(optimizeTrackingDatabase(root, expected)).rejects.toThrow('其他程序修改');
  const verify = new DatabaseSync(path.join(root.path!, TRACKING_DB));
  try { expect(count(verify, 'SELECT COUNT(*) FROM future_data')).toBe(2); expect(count(verify, 'PRAGMA freelist_count')).toBeGreaterThan(0); } finally { verify.close(); }
});
it('protects native unsaved buffers, workspace identity, and the missing-file case', async () => {
  const service = createNativeDatabaseOptimizationHost()!, expected = await service.inspect(), bytes = await fs.readFile(path.join(root.path!, TRACKING_DB));
  native.documents.push({ uri: { scheme: 'file' }, fileName: path.join(root.path!, '.vscode/settings.json'), isDirty: true });
  await expect(service.optimize(expected)).rejects.toThrow('未保存'); native.documents.length = 0;
  native.root += '-different'; await expect(service.optimize(expected)).rejects.toThrow('已切换'); native.root = root.path!;
  expect(await fs.readFile(path.join(root.path!, TRACKING_DB))).toEqual(bytes);
  await fs.unlink(path.join(root.path!, TRACKING_DB)); await expect(service.optimize(expected)).rejects.toThrow('移走'); await expect(fs.stat(path.join(root.path!, TRACKING_DB))).rejects.toThrow();
});
it('rejects invalid SQLite structure or logical references before optimization', async () => {
  const expected = await inspectTrackingDatabase(root), file = path.join(root.path!, TRACKING_DB);
  const db = new DatabaseSync(file); db.exec("INSERT INTO path_mappings(path,uuid,updated_at) VALUES ('dangling.md','missing',1)"); db.close();
  const current = await inspectTrackingDatabase(root), bytes = await fs.readFile(file);
  await expect(optimizeTrackingDatabase(root, current)).rejects.toThrow('路径缺少元数据'); expect(await fs.readFile(file)).toEqual(bytes);
  await fs.writeFile(file, 'broken database'); await expect(optimizeTrackingDatabase(root, expected)).rejects.toThrow(); expect(await fs.readFile(file, 'utf8')).toBe('broken database');
});
it('runs the original Code backend optimization through the same verifier', async () => {
  const code = new SQLiteBackend({ backend: 'sqlite', workspaceRoot: root.path!, sqlite: { enableWAL: false } }); await code.initialize();
  try { const before = await exportDatabaseTransfer(code); await code.optimize(); expect(databaseDifferenceIssues(compareDatabaseTransfers(before, await exportDatabaseTransfer(code)))).toEqual([]); } finally { await code.close(); }
});
it('routes Android to system SQLite and validates logical data before dispatch', async () => {
  const expected = await inspectTrackingDatabase(root), file = path.join(root.path!, TRACKING_DB);
  const db = new DatabaseSync(file);
  const rows = TRACKING_READ_STATEMENTS.map(query => db.prepare(query.sql).all()); db.close();
  const bytes = await fs.readFile(file); native.android = true;
  native.read.mockResolvedValue({ rows }); native.optimize.mockResolvedValue(undefined);
  await optimizeTrackingDatabase(root, expected);
  expect(native.optimize).toHaveBeenCalledExactlyOnceWith({ path: root.path + '/' + TRACKING_DB, queries: TRACKING_READ_STATEMENTS, expected: rows });
  expect(await fs.readFile(file)).toEqual(bytes);
  native.optimize.mockClear(); expected.snapshot.pathMappings['broken.md'] = 'missing';
  await expect(optimizeTrackingDatabase(root, expected)).rejects.toThrow('路径缺少元数据');
  expect(native.optimize).not.toHaveBeenCalled(); expect(await fs.readFile(file)).toEqual(bytes);
});
