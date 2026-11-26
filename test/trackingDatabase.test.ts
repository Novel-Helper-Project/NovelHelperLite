import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { buildEmptyWritingProjectSummary, buildWritingFileSummary, type TrackedFile, PortableMdCommentStorage, type IDatabaseBackend, type DatabaseConfig } from '@anh/compat-core';
import Fs, { type FsEntry } from '../src/services/filesystem';
import { readTrackingDatabase, updateTrackingDatabase, detectTrackingFormat, hasPendingSqliteWal, mergeSqliteWal, TRACKING_DB, TRACKING_DIR } from '../src/services/trackingDatabase';
import { trackDocument, moveTrackedEntry, recordWritingEdit, pendingWritingEdits, acknowledgeWritingEdits, discardWritingEdits } from '../src/services/fileTracking';
import { writeProjectText, resolveProjectEntry } from '../src/services/projectCompatibility';
import { addDocumentComment, changeDocumentComment, loadDocumentComments } from '../src/services/commentsCompatibility';
import { enableTrackingGitSync } from '../src/services/trackingGitPolicy';

let root: FsEntry;
// Code owns its compiler configuration; exercise its real backends at runtime,
// while type-checking them separately in Code's build.
const codeSource = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = await import(codeSource + 'JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(codeSource + 'SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const uuid = 'ab123456-0000-4000-8000-123456789012';
beforeEach(async () => { root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-db-test-')) }; });
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root.path!, { recursive: true, force: true }); });
function backend(format: 'json' | 'sqlite') {
  const config = { backend: format, workspaceRoot: root.path!, sqlite: { enableWAL: false } };
  return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
}
async function seedCode(format: 'json' | 'sqlite', storedPath?: string) {
  const entry = await writeProjectText(root, 'Chapters/Start.md', '原文，一段对白。');
  await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
  const stats = { totalMillis: 60000, charsAdded: 80, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 80, achievedMilestones: [500], buckets: [{ start: 1000, end: 61000, charsAdded: 80 }], sessions: [{ start: 1000, end: 61000 }] };
  const meta: TrackedFile = { uuid, filePath: storedPath ?? entry.path!, fileName: 'Start.md', fileExtension: '.md', size: 24, mtime: 1000, hash: 'old', createdAt: 1000, lastTrackedAt: 1000, updatedAt: 1000, writingStats: stats, futureProperty: { keep: [1, 2, 3] } };
  const code = backend(format);
  await code.initialize();
  await code.saveFileMetadata(uuid, meta);
  await code.savePathMapping(storedPath ?? entry.path!, uuid);
  await code.saveIndex({ version: '1.0.0+idx1', futureIndex: true });
  await code.saveWritingFileSummary(buildWritingFileSummary(uuid, storedPath ?? entry.path!, stats));
  await code.saveWritingProjectSummary(buildEmptyWritingProjectSummary());
  await code.close();
  return entry;
}

describe.each(['json', 'sqlite'] as const)('Code → Lite → Code (%s)', format => {
  it('moves a foreign-root directory through the legacy tracker before any save', async () => {
    await seedCode(format, 'C:/OldDesktop/Book/Chapters/Start.md');
    const original = (await readTrackingDatabase(root)).snapshot.files[uuid]!;
    const entry = (await resolveProjectEntry(root, 'Chapters'))!;
    await moveTrackedEntry(root, entry, root, { newName: 'Moved', sourceParent: root });
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings).toEqual({ 'Moved/Start.md': uuid });
    expect(snapshot.files[uuid]).toMatchObject({ filePath: 'Moved/Start.md', writingStats: original.writingStats, futureProperty: original.futureProperty });
    const code = backend(format); await code.initialize();
    try { expect(await code.getUuidByPath(path.join(root.path!, 'Moved/Start.md'))).toBe(uuid); }
    finally { await code.close(); }
  });

  it('reopens an original foreign-root database in Code with unchanged history after a Lite save', async () => {
    await seedCode(format, 'C:\\OldDesktop\\Book\\Chapters\\Start.md');
    const original = (await readTrackingDatabase(root)).snapshot.files[uuid]!;
    expect(await trackDocument(root, 'Chapters/Start.md')).toBe(uuid);
    expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual({ 'Chapters/Start.md': uuid });
    const code = backend(format); await code.initialize();
    try {
      expect(await code.getUuidByPath(path.join(root.path!, 'Chapters/Start.md'))).toBe(uuid);
      const metadata = await code.loadFileMetadata(uuid) as TrackedFile;
      expect(metadata.writingStats).toEqual(original.writingStats);
      expect(metadata.futureProperty).toEqual(original.futureProperty);
      expect((await code.loadWritingFileSummary(uuid))?.path).toBe(path.join(root.path!, 'Chapters/Start.md'));
    } finally { await code.close(); }
  });

  it('writes stable words and independent paste speed into the original history without replacing its fields', async () => {
    await seedCode(format);
    const uid = 720001;
    let text = '原文，一段对白。', timestamp = Date.now();
    const append = (addition: string) => {
      recordWritingEdit(uid, text, text + addition, timestamp);
      text += addition;
      timestamp += 40;
    };
    const save = async () => {
      await writeProjectText(root, 'Chapters/Start.md', text);
      const edits = pendingWritingEdits(uid);
      await trackDocument(root, 'Chapters/Start.md', edits);
      acknowledgeWritingEdits(uid, edits.length);
    };
    try {
      for (const character of ' hello') append(character);
      await save();
      append('\n' + '新'.repeat(40));
      await save();
      append('好');
      await save();
      const code = backend(format);
      await code.initialize();
      try {
        const metadata = await code.loadFileMetadata(uuid) as TrackedFile;
        expect(metadata.futureProperty).toEqual({ keep: [1, 2, 3] });
        expect(metadata.writingStats).toMatchObject({ charsAdded: 122, charsDeleted: 2, achievedMilestones: [500] });
        // The original 80 remains; typed hello and 好 add 2 to speed, pasted 新 adds 0.
        expect(metadata.writingStats?.buckets?.reduce((sum, bucket) => sum + bucket.charsAdded, 0)).toBe(82);
        expect((await code.loadWritingFileSummary(uuid))?.charsAdded).toBe(122);
        expect(await code.getUuidByPath(path.join(root.path!, 'Chapters/Start.md'))).toBe(uuid);
      } finally { await code.close(); }
    } finally { discardWritingEdits(uid); }
  });
  it('preserves UUID, metadata and writing history across edits and a directory move', async () => {
    await seedCode(format);
    const first = await readTrackingDatabase(root);
    expect(first.format).toBe(format);
    expect(first.snapshot.files[uuid]?.futureProperty).toEqual({ keep: [1, 2, 3] });
    const now = Date.now();
    await writeProjectText(root, 'Chapters/Start.md', '原文，一段对白。后来');
    expect(await trackDocument(root, 'Chapters/Start.md', [{ at: now, start: now - 1000, added: 2, deleted: 0 }])).toBe(uuid);
    const source = (await resolveProjectEntry(root, 'Chapters'))!;
    await moveTrackedEntry(root, source, root, { newName: 'VolumeOne', sourceParent: root });
    const next = await readTrackingDatabase(root);
    expect(Object.keys(next.snapshot.files)).toEqual([uuid]);
    expect(next.snapshot.fileSummaries[uuid]?.charsAdded).toBe(82);
    expect(next.snapshot.files[uuid]?.writingStats?.achievedMilestones).toEqual([500]);
    expect(next.snapshot.files[uuid]?.writingStats?.sessions?.[0]).toEqual({ start: 1000, end: 61000 });
    const code = backend(format);
    await code.initialize();
    try {
      expect(await code.getUuidByPath(path.join(root.path!, 'VolumeOne/Start.md'))).toBe(uuid);
      const metadata = await code.loadFileMetadata(uuid) as TrackedFile;
      expect(metadata.futureProperty).toEqual({ keep: [1, 2, 3] });
      expect(metadata.writingStats?.charsAdded).toBe(82);
      expect((await code.loadWritingFileSummary(uuid))?.totalMillis).toBe(61000);
    } finally { await code.close(); }
  });

  it('uses the same document identity for Code-compatible comments and replies after renaming', async () => {
    const entry = await seedCode(format);
    const anchor = { ranges: [{ start: { line: 0, ch: 0 }, end: { line: 0, ch: 2 } }], selTexts: ['原文'], contexts: [{ before: '', after: '，一段对白。' }] };
    const id = await addDocumentComment(root, 'Chapters/Start.md', anchor, '手机上的灵感', '作者');
    await changeDocumentComment(root, uuid, id, { reply: '回家继续写', author: '作者' });
    const parent = (await resolveProjectEntry(root, 'Chapters'))!;
    await moveTrackedEntry(root, entry, parent, { newName: 'Revised.md', sourceParent: parent });
    const comments = await loadDocumentComments(root, 'Chapters/Revised.md');
    expect(comments.docUuid).toBe(uuid);
    expect(comments.threads[0]?.anchor).toEqual(anchor);
    expect(comments.threads[0]?.messages.map(m => m.body)).toEqual(['手机上的灵感', '回家继续写']);
    const markdown = await fs.readFile(path.join(root.path!, `novel-helper/comments/content/${uuid}.md`), 'utf8');
    expect(PortableMdCommentStorage.parseMdContent(markdown).threads[0]?.messages.map(m => m.content)).toEqual(['手机上的灵感', '回家继续写']);
    await changeDocumentComment(root, uuid, id, { status: 'resolved' });
    expect((await loadDocumentComments(root, 'Chapters/Revised.md')).threads[0]?.status).toBe('resolved');
    await changeDocumentComment(root, uuid, id, { deleted: true });
    expect((await loadDocumentComments(root, 'Chapters/Revised.md')).threads).toEqual([]);
  });

  it('rejects expired comment mutations and rolls back an interrupted original-format reply', async () => {
    await seedCode(format);
    const anchor={ranges:[{start:{line:0,ch:0},end:{line:0,ch:2}}],selTexts:['原文'],contexts:[{before:'',after:'，一段对白。'}],para:[{startIndex:0,endIndex:0}]};
    const id=await addDocumentComment(root,'Chapters/Start.md',anchor,'手机灵感','作者');
    const meta=path.join(root.path!,`novel-helper/comments/data/${id}.json`), md=path.join(root.path!,`novel-helper/comments/content/${uuid}.md`);
    const beforeMeta=await fs.readFile(meta,'utf8'),beforeMd=await fs.readFile(md,'utf8');
    const expired=()=>{throw new Error('工作区已切换');};
    await expect(addDocumentComment(root,'Chapters/Start.md',anchor,'过期新增','作者',expired)).rejects.toThrow('工作区已切换');
    await expect(changeDocumentComment(root,uuid,id,{status:'resolved'},expired)).rejects.toThrow('工作区已切换');
    let checks=0;
    await expect(changeDocumentComment(root,uuid,id,{reply:'中途失效'},()=>{if(++checks===4) throw new Error('已关闭');})).rejects.toThrow('已关闭');
    expect(await fs.readFile(meta,'utf8')).toBe(beforeMeta);expect(await fs.readFile(md,'utf8')).toBe(beforeMd);
    const code=backend(format);await code.initialize();
    try { expect(await code.getUuidByPath(path.join(root.path!,'Chapters/Start.md'))).toBe(uuid);expect((await code.loadFileMetadata(uuid))?.futureProperty).toEqual({keep:[1,2,3]}); }
    finally {await code.close();}
  });

  it('rejects concurrent external database changes without overwriting them', async () => {
    await seedCode(format);
    await expect(updateTrackingDatabase(root, async snapshot => {
      snapshot.files[uuid]!.futureProperty = 'Lite';
      if (format === 'json') {
        const shard = path.join(root.path!, `${TRACKING_DIR}/ab/${uuid}.json`);
        const data = JSON.parse(await fs.readFile(shard, 'utf8')) as Record<string, unknown>;
        await fs.writeFile(shard, JSON.stringify({ ...data, futureProperty: 'Code concurrent' }));
      } else {
        const db = new DatabaseSync(path.join(root.path!, TRACKING_DB));
        db.exec('CREATE TABLE external_table (value TEXT)'); db.close();
      }
    })).rejects.toThrow(/其他程序/);
    const current = await readTrackingDatabase(root);
    expect(current.snapshot.files[uuid]?.futureProperty).not.toBe('Lite');
  });
});

it('preserves unknown SQLite tables and added columns', async () => {
  await seedCode('sqlite');
  const target = path.join(root.path!, TRACKING_DB);
  const db = new DatabaseSync(target);
  db.exec("CREATE TABLE future_data(value BLOB); INSERT INTO future_data VALUES (X'00ff10'); ALTER TABLE writing_file_summary ADD COLUMN future_column TEXT DEFAULT 'kept';");
  db.close();
  await trackDocument(root, 'Chapters/Start.md', [{ at: Date.now(), start: Date.now() - 100, added: 3, deleted: 1 }]);
  const verify = new DatabaseSync(target);
  try {
    expect(verify.prepare('SELECT hex(value) AS value FROM future_data').get()?.value).toBe('00FF10');
    expect(verify.prepare('SELECT future_column FROM writing_file_summary').get()?.future_column).toBe('kept');
  } finally { verify.close(); }
});

it('opens Code default WAL databases after Code checkpoints and closes them', async () => {
  await seedCode('sqlite');
  const target = path.join(root.path!, TRACKING_DB);
  const db = new DatabaseSync(target);
  db.exec("PRAGMA journal_mode=WAL; UPDATE file_metadata SET updated_at=999;");
  db.close();
  expect((await readTrackingDatabase(root)).snapshot.files[uuid]?.uuid).toBe(uuid);
  await trackDocument(root, 'Chapters/Start.md');
  const verify = new DatabaseSync(target);
  expect(verify.prepare('SELECT uuid FROM file_metadata').get()?.uuid).toBe(uuid);
  verify.close();
});

it('reads live uncheckpointed WAL frames via wa-sqlite while refusing unsafe overwrites', async () => {
  await seedCode('sqlite');
  const file = path.join(root.path!, TRACKING_DB);
  const live = new DatabaseSync(file);
  try {
    live.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;');
    live.exec("INSERT INTO path_mappings(path, uuid, updated_at) VALUES ('Chapters/FromLiveWal.md', '" + uuid + "', 20261125);");
    const walStat = await fs.stat(file + '-wal');
    expect(walStat.size).toBeGreaterThan(32);

    const beforeDb = await fs.readFile(file);
    const beforeWal = await fs.readFile(file + '-wal');

    // wa-sqlite natively replays committed WAL frames on read without mutating disk files.
    const read = await readTrackingDatabase(root);
    expect(read.format).toBe('sqlite');
    expect(read.snapshot.pathMappings['Chapters/FromLiveWal.md']).toBe(uuid);
    expect(await fs.readFile(file)).toEqual(beforeDb);
    expect(await fs.readFile(file + '-wal')).toEqual(beforeWal);

    // Mutations must still refuse to overwrite while an external live WAL is present.
    await expect(
      updateTrackingDatabase(root, (snapshot) => {
        if (snapshot.files[uuid]) snapshot.files[uuid].hash = 'lite-write';
      }),
    ).rejects.toThrow(/WAL/);
    expect(await fs.readFile(file)).toEqual(beforeDb);
    expect(await fs.readFile(file + '-wal')).toEqual(beforeWal);
  } finally {
    live.close();
  }
});

it('refuses SQLite with a live WAL, preserving both files', async () => {
  await seedCode('sqlite');
  const file = path.join(root.path!, TRACKING_DB);
  const before = await fs.readFile(file);
  await fs.writeFile(file + '-wal', 'uncheckpointed');
  await expect(readTrackingDatabase(root)).rejects.toThrow(/WAL/);
  expect(await fs.readFile(file)).toEqual(before);
  expect(await fs.readFile(file + '-wal', 'utf8')).toBe('uncheckpointed');
});

it('requires a setting when both formats are present', async () => {
  await writeProjectText(root, `${TRACKING_DIR}/index.json`, '{"entries":[]}');
  await writeProjectText(root, TRACKING_DB, 'database');
  await expect(detectTrackingFormat(root)).rejects.toThrow(/同时包含/);
  await writeProjectText(root, '.vscode/settings.json', '{ // Code setting\n "AndreaNovelHelper.database.backend": "json", }');
  expect(await detectTrackingFormat(root)).toBe('json');
});

it('preserves index extensions and rolls back a moved file on write failure', async () => {
  const entry = await seedCode('json');
  const indexPath = path.join(root.path!, `${TRACKING_DIR}/index.json`);
  const index = JSON.parse(await fs.readFile(indexPath, 'utf8')) as { entries: Record<string, unknown>[]; future?: boolean };
  index.future = true; index.entries[0]!.customEntry = 'keep';
  await fs.writeFile(indexPath, JSON.stringify(index));
  const parent = (await resolveProjectEntry(root, 'Chapters'))!;
  const realWrite = Fs.writeText;
  const spy = vi.spyOn(Fs, 'writeText').mockImplementation(async (dir, name, text) => {
    if (name === 'index.json') throw new Error('disk full');
    return realWrite(dir, name, text);
  });
  await expect(moveTrackedEntry(root, entry, parent, { newName: 'Failed.md', sourceParent: parent })).rejects.toThrow(/disk full/);
  spy.mockRestore();
  expect(await resolveProjectEntry(root, 'Chapters/Start.md')).not.toBeNull();
  expect(await resolveProjectEntry(root, 'Chapters/Failed.md')).toBeNull();
  expect((await readTrackingDatabase(root)).snapshot.files[uuid]?.fileName).toBe('Start.md');
  await trackDocument(root, 'Chapters/Start.md');
  expect(JSON.parse(await fs.readFile(indexPath, 'utf8'))).toMatchObject({ future: true, entries: [{ customEntry: 'keep' }] });
});

it('does not create files merely by reading an empty database and counts only active edit intervals', async () => {
  expect((await readTrackingDatabase(root)).snapshot.files).toEqual({});
  expect(await fs.readdir(root.path!)).toEqual([]);
  recordWritingEdit(999, '', 'a', 1000);
  recordWritingEdit(999, 'a', 'ab', 2000);
  recordWritingEdit(999, 'ab', 'abc', 100000);
  const edits = pendingWritingEdits(999);
  expect(edits.reduce((sum, edit) => sum + edit.at - edit.start, 0)).toBe(1000);
  acknowledgeWritingEdits(999, 3);
  expect(pendingWritingEdits(999)).toEqual([]);
  discardWritingEdits(999);
});

it('retains raw unrelated Markdown sections, custom metadata and soft-deleted threads', async () => {
  await seedCode('json');
  const anchor = { ranges: [], selTexts: [], contexts: [] };
  const id = await addDocumentComment(root, 'Chapters/Start.md', anchor, '原批注');
  const aggregate = path.join(root.path!, `novel-helper/comments/content/${uuid}.md`);
  const suffix = '\n\n## 自定义说明\n\n原始  **排版**\n\n保留空行\n';
  await fs.appendFile(aggregate, suffix);
  const metadata = path.join(root.path!, `novel-helper/comments/data/${id}.json`);
  const original = JSON.parse(await fs.readFile(metadata, 'utf8')) as Record<string, unknown>;
  await fs.writeFile(metadata, JSON.stringify({ ...original, future: { preserved: true } }));
  await changeDocumentComment(root, uuid, id, { reply: '新增回复' });
  expect((await fs.readFile(aggregate, 'utf8')).endsWith(suffix)).toBe(true);
  expect(JSON.parse(await fs.readFile(metadata, 'utf8'))).toMatchObject({ future: { preserved: true } });
  const current = JSON.parse(await fs.readFile(metadata, 'utf8')) as Record<string, unknown>;
  await fs.writeFile(metadata, JSON.stringify({ ...current, deleted: true }));
  expect((await loadDocumentComments(root, 'Chapters/Start.md')).threads).toEqual([]);
});

it('appends scoped Git rules once while retaining original ignore contents', async () => {
  const original = '# 原始规则\r\nsecret/\r\nnovel-helper/.anh-fsdb/\r\n';
  await writeProjectText(root, '.gitignore', original);
  await enableTrackingGitSync(root);
  const first = await fs.readFile(path.join(root.path!, '.gitignore'), 'utf8');
  await enableTrackingGitSync(root);
  expect(await fs.readFile(path.join(root.path!, '.gitignore'), 'utf8')).toBe(first);
  expect(first.startsWith(original)).toBe(true);
  expect(first).toContain('!/novel-helper/.anh-fsdb/**');
  expect(first).toContain('/novel-helper/.anh-fsdb/tracking.db-wal');
});

it('checkpoints WAL cleanly on Code SQLiteBackend.close() so Lite can immediately write', async () => {
  const entry = await writeProjectText(root, 'Chapters/WalClose.md', 'WAL 退出合并测试');
  await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': 'sqlite' }));
  const walCode = new SQLiteBackend({ backend: 'sqlite', workspaceRoot: root.path!, sqlite: { enableWAL: true } });
  await walCode.initialize();
  await walCode.saveFileMetadata(uuid, {
    uuid, filePath: entry.path!, fileName: 'WalClose.md', fileExtension: '.md',
    size: 20, mtime: 1000, hash: 'h1', createdAt: 1000, lastTrackedAt: 1000, updatedAt: 1000,
  });
  await walCode.savePathMapping(entry.path!, uuid);
  await walCode.close();

  expect(await hasPendingSqliteWal(root)).toBe(false);
  expect(await trackDocument(root, 'Chapters/WalClose.md')).toBe(uuid);
});

it('merges a residual SQLite WAL after explicit manual confirmation and restores write access', async () => {
  await seedCode('sqlite');
  const dbPath = path.join(root.path!, TRACKING_DB);
  const walUuid = 'cd999999-0000-4000-8000-123456789012';
  // Simulate an external process leaving committed data in an uncheckpointed `-wal` file.
  const rawDb = new DatabaseSync(dbPath);
  rawDb.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
  rawDb.prepare('INSERT INTO path_mappings (path, uuid, updated_at) VALUES (?, ?, ?)').run('Chapters/FromWal.md', walUuid, 2000);
  rawDb.prepare('INSERT INTO file_metadata (uuid, data, updated_at, created_at) VALUES (?, ?, ?, ?)').run(
    walUuid,
    JSON.stringify({ uuid: walUuid, filePath: 'Chapters/FromWal.md', fileName: 'FromWal.md', fileExtension: '.md', size: 10, mtime: 2000, hash: 'w1', createdAt: 2000, lastTrackedAt: 2000, updatedAt: 2000 }),
    2000,
    2000,
  );
  // Copy db + wal snapshot while wal is uncheckpointed, then close rawDb and restore the uncheckpointed snapshot.
  const snapDb = await fs.readFile(dbPath);
  const snapWal = await fs.readFile(dbPath + '-wal');
  rawDb.close();
  await fs.writeFile(dbPath, snapDb);
  await fs.writeFile(dbPath + '-wal', snapWal);

  expect(await hasPendingSqliteWal(root)).toBe(true);
  // Read works with WAL replay, but direct write is blocked until user confirms merge.
  const beforeMerge = await readTrackingDatabase(root);
  expect(beforeMerge.snapshot.pathMappings['Chapters/FromWal.md']).toBe(walUuid);
  await expect(
    updateTrackingDatabase(root, (s) => { s.pathMappings['Chapters/Blocked.md'] = uuid; }),
  ).rejects.toThrow(/未合并的 WAL/);

  // Manual merge checkpoints WAL into tracking.db, removes -wal, and restores writes.
  const merged = await mergeSqliteWal(root);
  expect(merged.merged).toBe(true);
  expect(merged.snapshot.pathMappings['Chapters/FromWal.md']).toBe(walUuid);
  expect(await hasPendingSqliteWal(root)).toBe(false);

  await updateTrackingDatabase(root, (s) => { s.pathMappings['Chapters/AfterMerge.md'] = uuid; });
  const afterWrite = await readTrackingDatabase(root);
  expect(afterWrite.snapshot.pathMappings['Chapters/FromWal.md']).toBe(walUuid);
  expect(afterWrite.snapshot.pathMappings['Chapters/AfterMerge.md']).toBe(uuid);
});
