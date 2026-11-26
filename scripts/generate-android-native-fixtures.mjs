import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import core from '@anh/compat-core';

// Generate inputs and expected rows from Code's implementation, never a second schema.
const output = resolve(process.argv[2] || 'src-capacitor/android/app/build/generated/anhNativeTestAssets');
await mkdir(output, { recursive: true });
const uuid = 'android-code-roundtrip-uuid';
const now = 1795132800000;
const before = core.emptyTrackingSnapshot();
const first = core.emptyTrackingSnapshot();
first.files[uuid] = {
  uuid, filePath: 'chapters/手机灵感.md', fileName: '手机灵感.md', fileExtension: '.md',
  size: 30, mtime: now, hash: 'desktop-hash', createdAt: now - 60000,
  lastTrackedAt: now, updatedAt: now, futureField: { preserve: ['桌面', '📖'] },
  writingStats: { totalMillis: 60000, charsAdded: 50, charsDeleted: 3, sessionsCount: 1,
    averageCPM: 50, lastActiveTime: now, sessions: [{ start: now - 60000, end: now }],
    buckets: [{ start: now - 60000, end: now, charsAdded: 50 }], achievedMilestones: [10] },
};
first.pathMappings['chapters/手机灵感.md'] = uuid;
first.index = { version: '1.0', futureIndex: { preserve: true } };
const summaries = core.rebuildTrackingWritingSummaries([[uuid, first.files[uuid]]], { now });
first.projectSummary = { ...summaries.project, futureSummary: { preserve: true } };
first.fileSummaries = Object.fromEntries(summaries.files);
const second = structuredClone(first);
second.files[uuid].filePath = 'Chapters/接续写作.md';
second.files[uuid].fileName = '接续写作.md';
second.files[uuid].hash = 'android-hash';
second.files[uuid].updatedAt = now + 1000;
delete second.pathMappings['chapters/手机灵感.md'];
second.pathMappings['Chapters/接续写作.md'] = uuid;
second.fileSummaries[uuid].path = 'Chapters/接续写作.md';
const initialStatements = core.trackingSqlChanges(before, first, now);
const updateStatements = core.trackingSqlChanges(first, second, now + 1000);
const db = new DatabaseSync(':memory:');
try {
  db.exec(core.TRACKING_SQL_SCHEMA);
  const rows = () => core.TRACKING_READ_STATEMENTS.map(({ sql }) => db.prepare(sql).all());
  const emptyRows = rows();
  for (const { sql, params = [] } of initialStatements) db.prepare(sql).run(...params);
  const firstRows = rows();
  for (const { sql, params = [] } of updateStatements) db.prepare(sql).run(...params);
  await writeFile(resolve(output, 'code-tracking.json'), JSON.stringify({ uuid, now,
    schema: core.TRACKING_SQL_SCHEMA, queries: core.TRACKING_READ_STATEMENTS,
    initialStatements, updateStatements, emptyRows, firstRows, secondRows: rows(), first, second,
  }, null, 2));
} finally { db.close(); }
// Also seed an actual database through Code's original desktop backend. Android will
// replace its freshly created fixture with this file before applying the mobile edit.
const requireCode = createRequire(new URL('../../andrea-novel-helper/package.json', import.meta.url));
const { SQLiteBackend } = requireCode('./out/database/SQLiteBackend.js');
const workspaceRoot = await mkdtemp(resolve(tmpdir(), 'anh-android-code-fixture-'));
const backend = new SQLiteBackend({ workspaceRoot, type: 'sqlite', debug: false });
try {
  await backend.initialize();
  await backend.saveFileMetadata(uuid, first.files[uuid]);
  await backend.savePathMapping(first.files[uuid].filePath, uuid);
  await backend.saveIndex(first.index);
  await backend.saveWritingProjectSummary(first.projectSummary);
  await backend.saveWritingFileSummary(first.fileSummaries[uuid]);
  await backend.close();
  const desktop = new DatabaseSync(resolve(workspaceRoot, 'novel-helper/.anh-fsdb/tracking.db'), { readOnly: true });
  try {
    assert.deepEqual(core.trackingSnapshotFromRows(core.TRACKING_READ_STATEMENTS.map(({ sql }) => desktop.prepare(sql).all())), first);
  } finally { desktop.close(); }
  await copyFile(resolve(workspaceRoot, 'novel-helper/.anh-fsdb/tracking.db'), resolve(output, 'desktop-tracking.db'));
} finally {
  await backend.close();
  await rm(workspaceRoot, { recursive: true, force: true });
}
console.log(`Generated Code-owned Android SQLite fixture: ${output}`);
