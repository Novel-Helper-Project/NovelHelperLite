import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createPinia, setActivePinia } from 'pinia';
import { buildEmptyWritingProjectSummary, createTrackedMetadata, writingDayKey, type TrackedFile, type IDatabaseBackend, type DatabaseConfig } from '@anh/compat-core';
const documents = vi.hoisted(() => [] as { uri: { scheme: string }; fileName: string; isDirty: boolean }[]);
vi.mock('../src/services/codeApi', () => ({ workspace: { textDocuments: documents } }));
vi.mock('../src/services/filesystem/platform', () => ({ getPlatform: () => 'node' }));
vi.mock('../src/services/storage', () => ({ storage: { get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve() } }));
vi.mock('../src/services/workspaceState', () => ({ readWorkspaceState: () => Promise.resolve(null), saveWorkspaceState: () => Promise.resolve() }));
import Fs, { type FsEntry } from '../src/services/filesystem';
import { useWorkspaceStore } from '../src/stores/workspace';
import { codeConfiguration } from '../src/services/codeConfiguration';
import { readTrackingDatabase, updateTrackingDatabase, TRACKING_DB, TRACKING_DIR } from '../src/services/trackingDatabase';
import { writeProjectText, readProjectText } from '../src/services/projectCompatibility';
import { createAnhTrackingMaintenanceHost } from '../src/anh/trackingMaintenance';
const codeSource = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = await import(codeSource + 'JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(codeSource + 'SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
let root: FsEntry;
const uuid = 'ab-maintenance-original', oldPath = 'C:/Desktop/Novel/chapters/start.md';
beforeEach(async () => {
  documents.length = 0;
  setActivePinia(createPinia()); root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-maintenance-')) };
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  const store = useWorkspaceStore(); store.state.openFiles = []; store.state.workspaceId = root.path!; store.setRootEntry(root); root = store.state.rootEntry!;
});
afterEach(async () => { await codeConfiguration.setRoot(null); useWorkspaceStore().state.openFiles = []; vi.restoreAllMocks(); vi.unstubAllGlobals(); await fs.rm(root.path!, { recursive: true, force: true }); });
function backend(format: 'json' | 'sqlite') {
  const config = { backend: format, workspaceRoot: root.path!, sqlite: { enableWAL: false } };
  return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
}
async function seed(format: 'json' | 'sqlite') {
  await writeProjectText(root, 'Chapters/Start.md', '# 原标题🌙\r\n手机灵感');
  await writeProjectText(root, '.vscode/settings.json', `{ // retain\n"AndreaNovelHelper.database.backend":"${format}","future":true}`); await codeConfiguration.setRoot(root);
  const day = writingDayKey(), stats = { totalMillis: 60000, charsAdded: 50, charsDeleted: 2, lastActiveTime: day + 61000, sessionsCount: 1, averageCPM: 50, buckets: [{ start: day + 60000, end: day + 120000, charsAdded: 50 }], sessions: [{ start: day, end: day + 60000 }], achievedMilestones: [10], futureStats: 'keep' };
  const metadata: TrackedFile = { ...createTrackedMetadata({ uuid, filePath: oldPath, size: 9, mtime: 1, hash: 'original' }, 1), writingStats: stats, futureMetadata: { keep: true } };
  const code = backend(format); await code.initialize();
  try { await code.saveFileMetadata(uuid, metadata); await code.savePathMapping(oldPath, uuid); await code.saveIndex({ version: '1.0.0+idx1', futureIndex: { keep: true } }); await code.saveWritingProjectSummary({ ...buildEmptyWritingProjectSummary(), totalMillisAll: 900000 }); }
  finally { await code.close(); }
  // Code's backend normally folds/normalizes paths; simulate actual historical dirty raw keys.
  if (format === 'json') {
    const index = JSON.parse((await readProjectText(root, `${TRACKING_DIR}/index.json`))!) as Record<string, unknown>;
    await writeProjectText(root, `${TRACKING_DIR}/index.json`, JSON.stringify({ ...index, entries: [{ u: uuid, p: oldPath, d: 0, vendor: 9 }] }));
  } else {
    const db = new DatabaseSync(path.join(root.path!, TRACKING_DB));
    try { db.exec('DELETE FROM path_mappings'); db.prepare('INSERT INTO path_mappings(path,uuid,updated_at) VALUES (?,?,?)').run(oldPath, uuid, 1); db.exec('CREATE TABLE future_data(value TEXT)'); db.prepare('INSERT INTO future_data VALUES (?)').run('keep'); } finally { db.close(); }
  }
  return metadata;
}
describe.each(['json', 'sqlite'] as const)('original maintenance with actual %s storage', format => {
  it('recovers a desktop root and Windows case, retains identity/history, rebuilds summaries and reopens in Code', async () => {
    const original = await seed(format), host = createAnhTrackingMaintenanceHost()!;
    expect(await host.repairPaths()).toMatchObject({ scanned: 1, repaired: 1, conflicts: 0, canonicalMappings: 1 });
    const next = await readTrackingDatabase(root); expect(next.snapshot.pathMappings).toEqual({ 'Chapters/Start.md': uuid });
    expect(next.snapshot.files[uuid]).toMatchObject({ uuid, filePath: 'Chapters/Start.md', writingStats: original.writingStats, futureMetadata: { keep: true } });
    expect(await host.repairPaths()).toMatchObject({ repaired: 0, conflicts: 0 });
    expect(await host.repairSummary()).toMatchObject({ totalMillisAll: 60000, filesWithWritingStats: 1, today: { chars: 50, millis: 60000, avgCPM: 50, peakCPM: 50 } });
    expect(await readProjectText(root, '.vscode/settings.json')).toContain('// retain'); expect(await readProjectText(root, 'Chapters/Start.md')).toBe('# 原标题🌙\r\n手机灵感');
    const code = backend(format); await code.initialize();
    try { expect(await code.getUuidByPath(path.join(root.path!, 'Chapters/Start.md'))).toBe(uuid); expect((await code.loadFileMetadata(uuid))?.writingStats).toEqual(original.writingStats); expect(await code.loadWritingProjectSummary()).toMatchObject({ totalMillisAll: 60000 }); expect(await code.loadWritingFileSummary(uuid)).toMatchObject({ charsAdded: 50 }); } finally { await code.close(); }
    if (format === 'sqlite') { const db = new DatabaseSync(path.join(root.path!, TRACKING_DB)); try { expect(db.prepare('SELECT value FROM future_data').get()?.value).toBe('keep'); } finally { db.close(); } }
    else expect(JSON.parse((await readProjectText(root, `${TRACKING_DIR}/index.json`))!)).toMatchObject({ futureIndex: { keep: true }, entries: [{ u: uuid, vendor: 9 }] });
  });
  it('cleans only explicitly selected raw mappings and preserves source bodies and orphan history', async () => {
    await seed(format); const host = createAnhTrackingMaintenanceHost()!; await host.repairPaths();
    await updateTrackingDatabase(root, snapshot => { snapshot.pathMappings['/unrelated/outside.md'] = uuid; });
    expect(await host.removeMappings(new Map([['/unrelated/outside.md', uuid]]))).toBe(1);
    expect((await readTrackingDatabase(root)).snapshot.files[uuid]?.writingStats?.charsAdded).toBe(50);
    await expect(host.removeMappings(new Map([['Chapters/Start.md', 'different']]))).rejects.toThrow('映射已被修改');
    expect(await readProjectText(root, 'Chapters/Start.md')).toBe('# 原标题🌙\r\n手机灵感');
  });
  it('refuses dirty database buffers, retired requests, and workspace changes without changing disk', async () => {
    await seed(format); let alive = true;
    const host = createAnhTrackingMaintenanceHost(() => alive)!;
    const before = new Uint8Array(await fs.readFile(path.join(root.path!, format === 'json' ? `${TRACKING_DIR}/index.json` : TRACKING_DB)));
    const store = useWorkspaceStore();
    store.state.openFiles.push({ uid: 9901, name: 'index.json', path: path.join(root.path!, `${TRACKING_DIR}/index.json`), content: 'dirty', savedContent: 'saved', workspaceRoot: root } as typeof store.state.openFiles[number]);
    await expect(host.repairPaths()).rejects.toThrow('未保存'); store.state.openFiles = []; alive = false;
    await expect(host.repairPaths()).rejects.toThrow('已切换'); alive = true; store.state.workspaceId += '-other';
    await expect(host.repairSummary()).rejects.toThrow('已切换');
    expect(new Uint8Array(await fs.readFile(path.join(root.path!, format === 'json' ? `${TRACKING_DIR}/index.json` : TRACKING_DB)))).toEqual(before);
  });
  it('aborts a repair if its filesystem resolution crosses a workspace switch', async () => {
    await seed(format); const host = createAnhTrackingMaintenanceHost()!, original = Fs.list.bind(Fs);
    let changed = false;
    vi.spyOn(Fs, 'list').mockImplementation(async entry => { const children = await original(entry); if (!changed) { changed = true; useWorkspaceStore().state.workspaceId += '-other'; } return children; });
    await expect(host.repairPaths()).rejects.toThrow('已切换'); vi.restoreAllMocks();
    expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual({ [oldPath]: uuid });
  });
  it('rejects an unsaved Monaco buffer even when its store copy is still clean', async () => {
    await seed(format);
    const file = path.join(root.path!, format === 'json' ? `${TRACKING_DIR}/index.json` : TRACKING_DB);
    const before = await fs.readFile(file);
    documents.push({ uri: { scheme: 'file' }, fileName: file, isDirty: true });
    await expect(createAnhTrackingMaintenanceHost()!.repairPaths()).rejects.toThrow('未保存');
    await expect(createAnhTrackingMaintenanceHost()!.repairSummary()).rejects.toThrow('未保存');
    expect(await fs.readFile(file)).toEqual(before);
  });
  it('refuses an ambiguous case-folded desktop path before publishing any repair', async () => {
    await seed(format);
    const file = path.join(root.path!, format === 'json' ? `${TRACKING_DIR}/index.json` : TRACKING_DB);
    const before = await fs.readFile(file), original = Fs.list.bind(Fs);
    vi.spyOn(Fs, 'list').mockImplementation(async entry => {
      const children = await original(entry);
      const chapters = children.find(child => child.name === 'Chapters');
      return chapters ? [...children, { ...chapters, name: 'CHAPTERS' }] : children;
    });
    await expect(createAnhTrackingMaintenanceHost()!.repairPaths()).rejects.toThrow('大小写');
    expect(await fs.readFile(file)).toEqual(before);
  });
});

it('rechecks dirty database edits after asynchronous SQLite publication preparation', async () => {
  await seed('sqlite');
  const host = createAnhTrackingMaintenanceHost()!, file = path.join(root.path!, TRACKING_DB), before = await fs.readFile(file);
  const list = Fs.list.bind(Fs), blob = Fs.getBlob.bind(Fs);
  let databaseReads = 0, injected = false;
  vi.spyOn(Fs, 'getBlob').mockImplementation(entry => {
    if (entry.name === 'tracking.db') databaseReads++;
    return blob(entry);
  });
  vi.spyOn(Fs, 'list').mockImplementation(async entry => {
    const children = await list(entry);
    // The second database read is the optimistic baseline check. The remaining
    // directory lookup must not allow a new edit to slip into physical write.
    if (databaseReads >= 2 && !injected) {
      injected = true; documents.push({ uri: { scheme: 'file' }, fileName: file, isDirty: true });
    }
    return children;
  });
  await expect(host.repairPaths()).rejects.toThrow('未保存');
  expect(injected).toBe(true); expect(await fs.readFile(file)).toEqual(before);
});

it('reconstructs a missing JSON shard using the original UUID, body hash and original heading parser', async () => {
  await seed('json'); await fs.unlink(path.join(root.path!, `${TRACKING_DIR}/ab/${uuid}.json`));
  await expect(readTrackingDatabase(root)).rejects.toThrow('缺少元数据');
  await createAnhTrackingMaintenanceHost()!.repairPaths();
  expect((await readTrackingDatabase(root)).snapshot.files[uuid]).toMatchObject({ uuid, filePath: 'Chapters/Start.md', maxHeading: '原标题🌙', headingLevel: 1, hash: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown });
});
