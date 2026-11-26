import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import core from '@anh/compat-core';

// Run after pulling the instrumentation's synthetic DB into a standalone test workspace.
// Compile Code first (tsc -p ../andrea-novel-helper) so its original backend is current.
const workspaceRoot = resolve(process.argv[2] || '');
assert.ok(process.argv[2], 'Pass the workspace containing the pulled novel-helper/.anh-fsdb/tracking.db');
const fixture = JSON.parse(await readFile(new URL('../src-capacitor/android/app/build/generated/anhNativeTestAssets/code-tracking.json', import.meta.url), 'utf8'));
const database = resolve(workspaceRoot, 'novel-helper/.anh-fsdb/tracking.db');
const db = new DatabaseSync(database, { readOnly: true });
try {
  const rows = core.TRACKING_READ_STATEMENTS.map(({ sql }) => db.prepare(sql).all());
  assert.deepEqual(core.trackingSnapshotFromRows(rows), fixture.second);
  assert.equal(db.prepare('SELECT future_column FROM file_metadata').get().future_column, 'keep-future-column');
  assert.equal(db.prepare('SELECT value FROM future_table').get().value, '原数据📖');
} finally { db.close(); }
const requireCode = createRequire(new URL('../../andrea-novel-helper/package.json', import.meta.url));
const { SQLiteBackend } = requireCode('./out/database/SQLiteBackend.js');
const backend = new SQLiteBackend({ workspaceRoot, type: 'sqlite', debug: false });
await backend.initialize();
try {
  const metadata = await backend.loadFileMetadata(fixture.uuid);
  // The native Code host resolves relative workspace paths to local absolute paths.
  assert.equal(metadata.uuid, fixture.uuid);
  assert.equal(metadata.filePath, resolve(workspaceRoot, 'Chapters/接续写作.md'));
  assert.deepEqual(metadata.writingStats, fixture.second.files[fixture.uuid].writingStats);
  assert.deepEqual(metadata.futureField, fixture.second.files[fixture.uuid].futureField);
  assert.deepEqual(await backend.loadIndex(), fixture.second.index);
  assert.deepEqual(await backend.loadWritingProjectSummary(), fixture.second.projectSummary);
  const summary = await backend.loadWritingFileSummary(fixture.uuid);
  assert.equal(summary.path, resolve(workspaceRoot, 'Chapters/接续写作.md'));
  assert.equal(summary.totalMillis, fixture.second.fileSummaries[fixture.uuid].totalMillis);
  assert.equal(await backend.getUuidByPath(resolve(workspaceRoot, 'Chapters/接续写作.md')), fixture.uuid);
} finally { await backend.close(); }
console.log('Real Android SQLite → original Code SQLiteBackend: UUID, paths, histories, summaries and unknown data passed.');
