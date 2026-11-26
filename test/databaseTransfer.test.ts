import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { buildEmptyWritingProjectSummary, buildWritingFileSummary, createTrackedMetadata, compareDatabaseTransfers, databaseDifferenceIssues,
  emptyTrackingSnapshot, snapshotDatabaseTransfer, type DatabaseConfig, type IDatabaseBackend, type DatabaseTransfer } from '@anh/compat-core';
vi.mock('../src/services/codeApi', () => ({}));
import { inspectTrackingDatabase, migrateTrackingDatabase, readTrackingDatabase, updateTrackingDatabase, TRACKING_DB, TRACKING_DIR } from '../src/services/trackingDatabase';
import { writeProjectText, readProjectText } from '../src/services/projectCompatibility';
import Fs, { type FsEntry } from '../src/services/filesystem';
const codeSource = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = await import(codeSource + 'JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(codeSource + 'SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { DatabaseMigration } = await import(codeSource + 'DatabaseMigration.ts') as { DatabaseMigration: new (source: IDatabaseBackend, target: IDatabaseBackend) => { migrate(options: { validateAfter: boolean }): Promise<{ success: boolean; errors?: string[] }> } };
let root: FsEntry;
const uuid = 'ab-migration-identity', orphan = 'cd-unmapped-history';
beforeEach(async () => { root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-transfer-')) }; });
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root.path!, { recursive: true, force: true }); });
function backend(format: 'json' | 'sqlite') {
  const config = { backend: format, workspaceRoot: root.path!, sqlite: { enableWAL: false } };
  return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
}
async function seed(format: 'json' | 'sqlite', count = 1) {
  await writeProjectText(root, '.vscode/settings.json', `{ // 原设置保留\n "AndreaNovelHelper.database.backend": "${format}", "editor.wordWrap": "on", }\n`);
  const code = backend(format); await code.initialize();
  const stats = { totalMillis: 60000, charsAdded: 80, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 80,
    achievedMilestones: [500], buckets: [{ start: 1000, end: 61000, charsAdded: 80 }], sessions: [{ start: 1000, end: 61000 }] };
  try {
    for (let i = 0; i < count; i++) {
      const id = i === 0 ? uuid : `ab-extra-${i}`, filename = `chapters/start${i}.md`;
      await writeProjectText(root, filename, '# 中文🌙\r\n原文');
      const metadata = createTrackedMetadata({ uuid: id, filePath: filename, size: 25, mtime: 1000, hash: 'original', isDirectory: false });
      await code.saveFileMetadata(id, { ...metadata, writingStats: stats, futureField: { nested: [true, '🌙'] } });
      await code.savePathMapping(filename, id);
      await code.saveWritingFileSummary(buildWritingFileSummary(id, filename, stats));
    }
    await code.saveIndex({ version: '1.0.0+idx1', futureIndex: { keep: true } });
    const project = buildEmptyWritingProjectSummary(); project.totalMillisAll = 60000; await code.saveWritingProjectSummary(project);
  } finally { await code.close(); }
}

describe.each(['json', 'sqlite'] as const)('complete Code database migration from %s', format => {
  const targetFormat = format === 'json' ? 'sqlite' : 'json';
  it('migrates every record, writing history, summaries and index; original Code reopens it', async () => {
    await seed(format, 16);
    const original = backend(format); await original.initialize();
    const destination = backend(targetFormat); await destination.initialize();
    try {
      const before = await original.exportAll();
      const result = await new DatabaseMigration(original, destination).migrate({ validateAfter: true });
      expect(result).toMatchObject({ success: true });
      expect(databaseDifferenceIssues(compareDatabaseTransfers(before, await destination.exportAll()))).toEqual([]);
      expect((await destination.loadFileMetadata(uuid))?.writingStats?.achievedMilestones).toEqual([500]);
      expect((await destination.loadWritingFileSummary(uuid))?.charsAdded).toBe(80);
      expect((await destination.loadWritingProjectSummary())?.totalMillisAll).toBe(60000);
    } finally { await original.close(); await destination.close(); }
  });

  it('copies through Lite before switching JSONC settings and keeps the source intact', async () => {
    await seed(format);
    const source = await inspectTrackingDatabase(root), target = await inspectTrackingDatabase(root, targetFormat);
    expect(target.exists).toBe(false);
    const originalIndex = source.snapshot.index;
    await migrateTrackingDatabase(root, source, target, true);
    const settings = (await readProjectText(root, '.vscode/settings.json'))!;
    expect(settings).toContain('// 原设置保留'); expect(settings).toContain('"editor.wordWrap": "on"'); expect(settings).toContain(`"${targetFormat}"`);
    const selected = await readTrackingDatabase(root); expect(selected.format).toBe(targetFormat);
    expect(databaseDifferenceIssues(compareDatabaseTransfers(snapshotDatabaseTransfer(source.snapshot), snapshotDatabaseTransfer(selected.snapshot)))).toEqual([]);
    expect((await inspectTrackingDatabase(root, format)).snapshot.index).toEqual(originalIndex);
    const code = backend(targetFormat); await code.initialize();
    try {
      expect(await code.getUuidByPath(path.join(root.path!, 'chapters/start0.md'))).toBe(uuid);
      expect((await code.loadFileMetadata(uuid))?.futureField).toEqual({ nested: [true, '🌙'] });
      expect((await code.loadWritingProjectSummary())?.totalMillisAll).toBe(60000);
      expect((await code.loadWritingFileSummary(uuid))?.charsDeleted).toBe(2);
    } finally { await code.close(); }
  });

  it('rejects a stale source, stale target, changed settings and retired workspaces', async () => {
    await seed(format);
    const source = await inspectTrackingDatabase(root), target = await inspectTrackingDatabase(root, targetFormat), settings = await readProjectText(root, '.vscode/settings.json');
    await updateTrackingDatabase(root, snapshot => { snapshot.files[uuid]!.futureField = 'external'; });
    await expect(migrateTrackingDatabase(root, source, target, true)).rejects.toThrow('其他程序修改');
    const fresh = await inspectTrackingDatabase(root);
    await expect(migrateTrackingDatabase(root, fresh, target, true, () => { throw new Error('已切换'); })).rejects.toThrow('已切换');
    await writeProjectText(root, '.vscode/settings.json', settings! + ' ');
    await expect(migrateTrackingDatabase(root, fresh, target, true)).rejects.toThrow('设置已被其他程序修改');
    await writeProjectText(root, '.vscode/settings.json', settings!);
    const changedTarget = backend(targetFormat); await changedTarget.initialize();
    try { await changedTarget.saveIndex({ futureTarget: 'other device' }); } finally { await changedTarget.close(); }
    await expect(migrateTrackingDatabase(root, fresh, target, true)).rejects.toThrow('其他程序修改');
    expect(await readProjectText(root, '.vscode/settings.json')).toBe(settings);
  });

  it('refuses to overwrite divergent target identities and leaves the setting unchanged', async () => {
    await seed(format);
    const source = await inspectTrackingDatabase(root), code = backend(targetFormat); await code.initialize();
    try { await code.saveIndex({ differentWorkspace: true }); } finally { await code.close(); }
    const target = await inspectTrackingDatabase(root, targetFormat);
    await expect(migrateTrackingDatabase(root, source, target, true)).rejects.toThrow('目标数据库已有不同数据');
    expect(await readProjectText(root, '.vscode/settings.json')).toBe(source.settings);
    expect((await inspectTrackingDatabase(root, targetFormat)).snapshot.index).toMatchObject({ differentWorkspace: true });
  });

  it('clears stale summaries on complete import; legacy import callers keep existing summaries', async () => {
    await seed(format); const code = backend(format); await code.initialize();
    try {
      const payload = await code.exportAll();
      await code.importAll({ files: payload.files, pathMappings: payload.pathMappings, index: payload.index });
      expect((await code.loadWritingFileSummary(uuid))?.charsAdded).toBe(80);
      await code.importAll({ ...payload, projectSummary: null, fileSummaries: new Map() });
      expect(await code.loadWritingProjectSummary()).toBeNull(); expect((await code.loadAllWritingFileSummaries()).size).toBe(0);
    } finally { await code.close(); }
  });

  it('persists explicit project-summary removal through the Lite storage pipeline', async () => {
    await seed(format); await updateTrackingDatabase(root, snapshot => { snapshot.projectSummary = null; });
    expect((await readTrackingDatabase(root)).snapshot.projectSummary).toBeNull();
  });
});

it('compares complete content beyond ten records, UUID conflicts, summaries and index extensions', () => {
  const snapshot = emptyTrackingSnapshot();
  for (let i = 0; i < 16; i++) snapshot.files[`ab-${i}`] = { ...createTrackedMetadata({ uuid: `ab-${i}`, filePath: `${i}.md`, size: i, mtime: 1, hash: 'same', isDirectory: false }) };
  snapshot.pathMappings = { 'chapter.md': 'ab-0' };
  const a = snapshotDatabaseTransfer(snapshot), b = snapshotDatabaseTransfer(JSON.parse(JSON.stringify(snapshot)));
  b.files.get('ab-15')!.hash = 'changed after sample boundary'; b.pathMappings.set('chapter.md', 'ab-1');
  b.index = { futureIndex: true }; b.projectSummary = buildEmptyWritingProjectSummary();
  const difference = compareDatabaseTransfers(a, b);
  expect(difference).toMatchObject({ differentFiles: ['ab-15'], differentPaths: ['chapter.md'], indexDifferent: true, projectSummaryDifferent: true });
  b.files = a.files; b.pathMappings = a.pathMappings; b.projectSummary = a.projectSummary ?? null;
  a.index = { x: 1, nested: { a: 1, b: 2 } }; b.index = { nested: { b: 2, a: 1 }, x: 1 };
  expect(databaseDifferenceIssues(compareDatabaseTransfers(a, b))).toEqual([]);
});

it('exports unmapped history shards and rejects damaged shards without switching settings', async () => {
  await seed('json');
  await writeProjectText(root, `${TRACKING_DIR}/cd/${orphan}.json`, JSON.stringify(createTrackedMetadata({ uuid: orphan, filePath: 'deleted.md', size: 1, mtime: 1, hash: 'history', isDirectory: false })));
  const source = await inspectTrackingDatabase(root), target = await inspectTrackingDatabase(root, 'sqlite');
  expect(source.snapshot.files[orphan]?.hash).toBe('history');
  await writeProjectText(root, `${TRACKING_DIR}/cd/${orphan}.json`, '{broken');
  await expect(migrateTrackingDatabase(root, source, target, true)).rejects.toThrow();
  expect(await readProjectText(root, '.vscode/settings.json')).toBe(source.settings);
  const code = backend('json'); await code.initialize();
  try { await expect(code.exportAll()).rejects.toThrow(); } finally { await code.close(); }
});

it('keeps unknown SQLite columns/tables and unrelated JSON files on native import', async () => {
  await seed('sqlite');
  const file = path.join(root.path!, TRACKING_DB), db = new DatabaseSync(file);
  db.exec("ALTER TABLE file_metadata ADD COLUMN future_column TEXT DEFAULT 'keep'; CREATE TABLE future_data(value TEXT); INSERT INTO future_data VALUES ('extension');"); db.close();
  const code = backend('sqlite'); await code.initialize();
  try { const payload = await code.exportAll(); payload.files.get(uuid).hash = 'new'; await code.importAll(payload); } finally { await code.close(); }
  const verify = new DatabaseSync(file);
  try { expect(verify.prepare('SELECT future_column FROM file_metadata').get()?.future_column).toBe('keep'); expect(verify.prepare('SELECT value FROM future_data').get()?.value).toBe('extension'); } finally { verify.close(); }
  const json = backend('json'); await json.initialize();
  await writeProjectText(root, `${TRACKING_DIR}/ab/keep.txt`, 'other extension');
  try { const original = backend('sqlite'); await original.initialize(); let payload: DatabaseTransfer; try { payload = await original.exportAll(); } finally { await original.close(); } await json.importAll(payload); } finally { await json.close(); }
  expect(await readProjectText(root, `${TRACKING_DIR}/ab/keep.txt`)).toBe('other extension');
});

it('preserves distinct aliases when the native JSON backend reopens a migrated workspace', async () => {
  await seed('sqlite'); const source = backend('sqlite'); await source.initialize();
  let payload: DatabaseTransfer;
  try { payload = await source.exportAll(); payload.pathMappings.set('chapters/alias.md', uuid); } finally { await source.close(); }
  const json = backend('json'); await json.initialize(); await json.importAll(payload); await json.close();
  const reopened = backend('json'); await reopened.initialize();
  try { expect((await reopened.getAllPathMappings()).size).toBe(2); expect(await reopened.getUuidByPath(path.join(root.path!, 'chapters/alias.md'))).toBe(uuid); } finally { await reopened.close(); }
});

it('pins the inferred backend when copying a workspace with no explicit database setting', async () => {
  await seed('json'); await writeProjectText(root, '.vscode/settings.json', '{ // old default\n"future":true}');
  const source = await inspectTrackingDatabase(root), target = await inspectTrackingDatabase(root, 'sqlite');
  await migrateTrackingDatabase(root, source, target, false);
  expect((await readTrackingDatabase(root)).format).toBe('json');
  expect(await readProjectText(root, '.vscode/settings.json')).toContain('"AndreaNovelHelper.database.backend": "json"');
  expect(await readProjectText(root, '.vscode/settings.json')).toContain('// old default');
});

it('keeps source selection on a failed target write or failed final settings publication', async () => {
  await seed('json'); const source = await inspectTrackingDatabase(root), target = await inspectTrackingDatabase(root, 'sqlite');
  vi.spyOn(Fs, 'writeBinary').mockRejectedValueOnce(new Error('disk full'));
  await expect(migrateTrackingDatabase(root, source, target, true)).rejects.toThrow('disk full');
  expect(await readProjectText(root, '.vscode/settings.json')).toBe(source.settings); vi.restoreAllMocks();
  const original = Fs.writeText.bind(Fs); let failed = false;
  vi.spyOn(Fs, 'writeText').mockImplementation(async (dir, name, text) => {
    if (name === 'settings.json' && !failed) { failed = true; throw new Error('settings write failed'); }
    return original(dir, name, text);
  });
  await expect(migrateTrackingDatabase(root, source, target, true)).rejects.toThrow('settings write failed');
  expect(await readProjectText(root, '.vscode/settings.json')).toBe(source.settings);
  expect((await readTrackingDatabase(root)).format).toBe('json');
  expect((await inspectTrackingDatabase(root, 'sqlite')).snapshot.files[uuid]?.futureField).toEqual({ nested: [true, '🌙'] });
});

it('keeps source index-entry extension fields across Lite JSON to SQLite migration', async () => {
  await seed('json');
  const index = JSON.parse((await readProjectText(root, `${TRACKING_DIR}/index.json`))!);
  index.entries[0].futureEntry = { keep: [1, 2] }; await writeProjectText(root, `${TRACKING_DIR}/index.json`, JSON.stringify(index));
  const source = await inspectTrackingDatabase(root), target = await inspectTrackingDatabase(root, 'sqlite');
  await migrateTrackingDatabase(root, source, target, true);
  expect((await readTrackingDatabase(root)).snapshot.index).toMatchObject({ entries: [{ futureEntry: { keep: [1, 2] } }] });
});
