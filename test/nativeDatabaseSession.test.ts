import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as syncFs from 'node:fs';
import type * as NativeFsApi from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parse } from 'jsonc-parser';
import { buildEmptyWritingProjectSummary, buildWritingFileSummary, createTrackedMetadata, compareDatabaseTransfers, databaseDifferenceIssues, snapshotDatabaseTransfer, type IDatabaseBackend, type DatabaseConfig, type FileMetadata } from '@anh/compat-core';
import type { DatabaseInspection, DatabaseManagementHost } from '@anh/compat-core/database-commands';

const state = vi.hoisted(() => ({ root: '', documents: [] as { uri: { scheme: string }; fileName: string; isDirty: boolean }[], listeners: [] as ((event: { affectsConfiguration: (key: string) => boolean }) => unknown)[],
  tracker: undefined as { getDataManager: () => unknown } | undefined,
  commands: new Map<string, () => Promise<unknown>>(), messages: [] as string[], confirm: undefined as string | undefined, selected: 'sqlite',
}));
vi.mock('../src/services/codeApi', () => ({
  Disposable: class { constructor(readonly dispose: () => void) {} },
  Uri: { file: (fsPath: string) => ({ fsPath }) }, ConfigurationTarget: { WorkspaceFolder: 3 }, ProgressLocation: { Notification: 15 },
  commands: {
    registerCommand: (name: string, action: () => Promise<unknown>) => { state.commands.set(name, action); return { dispose: () => state.commands.delete(name) }; },
    executeCommand: (name: string) => state.commands.get(name)?.(),
  },
  window: {
    showInformationMessage: (text: string) => { state.messages.push(text); }, showErrorMessage: (text: string) => { state.messages.push(text); },
    showWarningMessage: (text: string) => { state.messages.push(text); return Promise.resolve(state.confirm); },
    showQuickPick: (items: { value: string }[]) => Promise.resolve(items.find(item => item.value === state.selected)),
    withProgress: (_options: unknown, action: (progress: { report: () => void }) => Promise<unknown>) => action({ report: () => {} }),
  },
  workspace: {
    get workspaceFolders() { return [{ uri: { fsPath: state.root } }]; }, textDocuments: state.documents,
    onDidChangeWorkspaceFolders: () => ({ dispose: () => {} }),
    onDidChangeConfiguration: (listener: (event: { affectsConfiguration: (key: string) => boolean }) => unknown) => { state.listeners.push(listener); return { dispose: () => { state.listeners = state.listeners.filter(value => value !== listener); } }; },
    getConfiguration: () => ({ get: (key: string, fallback: unknown) => {
      if (key !== 'backend') return fallback;
      try { return (parse(syncFs.readFileSync(path.join(state.root, '.vscode/settings.json'), 'utf8')) as Record<string, unknown>)['AndreaNovelHelper.database.backend'] ?? fallback; } catch { return fallback; }
    }, update: async (_key: string, value: unknown) => {
      const file = path.join(state.root, '.vscode/settings.json'), settings = parse(syncFs.readFileSync(file, 'utf8')) as Record<string, unknown>;
      settings['AndreaNovelHelper.database.backend'] = value; await fs.writeFile(file, JSON.stringify(settings));
    } }),
  },
}));
vi.mock('../../andrea-novel-helper/src/utils/WordCount/asyncWordCounter.js', () => ({ getFileMetadataFromCache: () => Promise.resolve(null) }));
vi.mock('../../andrea-novel-helper/src/utils/tracker/fileTracker', () => ({ getFileTracker: () => state.tracker }));
vi.mock('node:fs', async importOriginal => {
  const original = await importOriginal<typeof NativeFsApi>();
  return { ...original, renameSync: vi.fn(original.renameSync), linkSync: vi.fn(original.linkSync) };
});
const source = '../../andrea-novel-helper/src/';
interface Manager {
  backend: IDatabaseBackend; backendInitPromise: Promise<void>;
  database: { files: Record<string, FileMetadata>; pathToUuid: Record<string, string> };
  forceSave(): Promise<void>; dispose(): Promise<void>; getActiveDatabaseFormat(): 'json' | 'sqlite';
  isDatabaseSessionActive(): boolean;
  toAbsolutePath(key: string): string;
  updateWritingStats(file: string, stats: FileMetadata['writingStats']): Promise<void>;
  addOrUpdateFile(file: string): Promise<unknown>;
  updateWordCountStats(file: string, stats: NonNullable<FileMetadata['wordCountStats']>, sourceHash?: string): Promise<void>;
  renameFile(old: string, next: string): Promise<void>;
  createTemporaryFile(file: string): string;
  saveDatabase(force?: boolean): void;
  getFileByPathAsync(file: string): Promise<FileMetadata | undefined>;
  withDatabaseMaintenance<T>(action: (session: { backend: IDatabaseBackend; format: 'json' | 'sqlite'; activate: (backend: IDatabaseBackend, format: 'json' | 'sqlite') => Promise<void> }) => Promise<T>): Promise<T>;
}
const { FileTrackingDataManager } = await import(source + 'utils/tracker/fileTrackingData.ts') as { FileTrackingDataManager: new (root: string) => Manager };
const { JSONShardedBackend } = await import(source + 'database/JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(source + 'database/SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { createNativeDatabaseManagementHost } = await import(source + 'commands/nativeDatabaseManagementHost.ts') as { createNativeDatabaseManagementHost: (alive: () => boolean, manager: Manager) => DatabaseManagementHost };
const { NativeDatabaseSession } = await import(source + 'database/NativeDatabaseSession.ts') as { NativeDatabaseSession: new () => { run<T>(action: () => Promise<T>): Promise<T>; runExclusive<T>(action: () => Promise<T>): Promise<T>; isInside: boolean } };
const { registerDatabaseCommands } = await import(source + 'commands/databaseCommands.ts') as { registerDatabaseCommands: (context: { subscriptions: { dispose: () => unknown }[] }) => void };
let root: string, manager: Manager | undefined;
const uuid = 'ab-live-original';
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; };
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-live-db-')); state.root = root; state.documents.length = 0; state.tracker = undefined; state.listeners = []; state.commands.clear(); state.messages.length = 0; state.confirm = undefined; });
afterEach(async () => { vi.restoreAllMocks(); await manager?.dispose(); manager = undefined; await fs.rm(root, { recursive: true, force: true }); });
function backend(format: 'json' | 'sqlite') { const config = { backend: format, workspaceRoot: root, sqlite: { enableWAL: false } }; return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config); }
function stats(charsAdded = 80) {
  const day = new Date().setHours(0, 0, 0, 0);
  return { totalMillis: 60000, charsAdded, charsDeleted: 2, lastActiveTime: day + 61000, sessionsCount: 1, averageCPM: charsAdded, achievedMilestones: [50], buckets: [{ start: day + 60000, end: day + 120000, charsAdded }], sessions: [{ start: day, end: day + 60000 }] };
}
async function seed(format: 'json' | 'sqlite', withAliases = false) {
  await fs.mkdir(path.join(root, '.vscode')); await fs.writeFile(path.join(root, '.vscode/settings.json'), `{ // keep original\n "AndreaNovelHelper.database.backend":"${format}", "future":true, }\n`);
  await fs.writeFile(path.join(root, 'chapter.md'), '# 中文🌙\r\n手机灵感');
  const db = backend(format); await db.initialize();
  try {
    const metadata = { ...createTrackedMetadata({ uuid, filePath: 'chapter.md', size: 25, mtime: 1, hash: 'original' }), writingStats: stats(), futureField: { keep: ['🌙', 1] } };
    await db.saveFileMetadata(uuid, metadata); await db.savePathMapping('chapter.md', uuid);
    if (withAliases) { await db.savePathMapping('alias.md', uuid); }
    await db.saveWritingFileSummary(buildWritingFileSummary(uuid, 'chapter.md', stats()));
    await db.saveWritingProjectSummary({ ...buildEmptyWritingProjectSummary(), totalMillisAll: 60000, filesWithWritingStats: 1 });
    await db.saveIndex({ version: '1.0.0+idx1', futureIndex: { keep: true }, entries: [{ u: uuid, p: 'chapter.md', vendor: 9 }] });
  } finally { await db.close(); }
  manager = new FileTrackingDataManager(root); await manager.backendInitPromise; await manager.forceSave();
  // Load metadata through the original manager, without replacing it or its caches.
  await manager.getFileByPathAsync(path.join(root, 'chapter.md'));
  return createNativeDatabaseManagementHost(() => true, manager);
}
const equal = (a: DatabaseInspection, b: DatabaseInspection) => expect(databaseDifferenceIssues(compareDatabaseTransfers(snapshotDatabaseTransfer(a.snapshot), snapshotDatabaseTransfer(b.snapshot)))).toEqual([]);

describe.each(['json', 'sqlite'] as const)('native Code live migration from %s', format => {
  const nextFormat = format === 'json' ? 'sqlite' : 'json';
  it('persists count provenance in the original metadata, binds equal stats and rejects stale results', async () => {
    await seed(format);
    const file = path.join(root, 'chapter.md');
    await manager!.addOrUpdateFile(file);
    const original = (await manager!.getFileByPathAsync(file))!;
    const count = { cjkChars: 4, asciiChars: 0, words: 4, nonWSChars: 4, nonWSNoPunct: 4, total: 4 };
    await manager!.updateWordCountStats(file, count);
    expect((await manager!.getFileByPathAsync(file))!.wordCountStatsHash).toBeUndefined();
    await manager!.updateWordCountStats(file, count, original.hash);
    await manager!.forceSave();
    expect(await manager!.backend.loadFileMetadata(uuid)).toMatchObject({
      wordCountStats: count, wordCountStatsHash: original.hash, wordCountStatsExtension: '.md',
      writingStats: stats(), futureField: { keep: ['🌙', 1] },
    });
    const oldHash = original.hash;
    await fs.writeFile(file, '新的正文'); await manager!.addOrUpdateFile(file);
    const changed = (await manager!.getFileByPathAsync(file))!;
    expect(changed.hash).not.toBe(oldHash);
    expect(changed.wordCountStats).toBeUndefined(); expect(changed.wordCountStatsHash).toBeUndefined();
    expect(changed.wordCountStatsExtension).toBeUndefined();
    await manager!.updateWordCountStats(file, count, oldHash);
    await manager!.forceSave();
    expect((await manager!.backend.loadFileMetadata(uuid))?.wordCountStats).toBeUndefined();
    expect(changed.uuid).toBe(uuid); expect(changed.writingStats).toEqual(stats());
  });
  it('keeps the manager, queues writing/rename/temporary identity, and reopens the complete target', async () => {
    const host = await seed(format), originalManager = manager!, current = await host.inspect(), target = await host.inspect(nextFormat);
    const entered = deferred(), release = deferred(), Target = nextFormat === 'json' ? JSONShardedBackend : SQLiteBackend;
    const originalImport = Target.prototype.importAll;
    vi.spyOn(Target.prototype, 'importAll').mockImplementationOnce(async function (this: IDatabaseBackend, data) { await originalImport.call(this, data); entered.resolve(); await release.promise; });
    const migration = host.migrate(current, target, true); void migration.catch(() => {});
    const pending: Promise<unknown>[] = [];
    try {
      await entered.promise;
      pending.push(manager!.updateWritingStats(path.join(root, 'chapter.md'), stats(120)));
      pending.push(manager!.renameFile(path.join(root, 'chapter.md'), path.join(root, 'renamed.md')));
      const temporary = manager!.createTemporaryFile('untitled:phone-idea'); expect(temporary).toBeTruthy();
      manager!.saveDatabase(true);
      release.resolve(); await migration; await Promise.all(pending); await manager!.forceSave();
      expect(manager).toBe(originalManager); expect(manager!.getActiveDatabaseFormat()).toBe(nextFormat);
      const selected = await host.inspect(); expect(selected.format).toBe(nextFormat);
      expect(selected.snapshot.pathMappings['renamed.md']).toBe(uuid); expect(selected.snapshot.pathMappings['chapter.md']).toBeUndefined();
      expect(selected.snapshot.files[uuid]).toMatchObject({ writingStats: { charsAdded: 120, achievedMilestones: [50] }, futureField: { keep: ['🌙', 1] } });
      expect(selected.snapshot.fileSummaries[uuid]).toMatchObject({ path: 'renamed.md', charsAdded: 120 });
      expect(selected.snapshot.index).toMatchObject({ futureIndex: { keep: true } });
      expect(selected.snapshot.files[temporary]).toBeDefined(); equal(current, await host.inspect(format));
      const settings = await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8'); expect(settings).toContain('// keep original'); expect(settings).toContain('"future":true');
      const reopened = backend(nextFormat); await reopened.initialize();
      try { expect(await reopened.getUuidByPath('renamed.md')).toBe(uuid); expect((await reopened.loadFileMetadata(uuid))?.writingStats.charsAdded).toBe(120); } finally { await reopened.close(); }
    } finally { release.resolve(); await Promise.allSettled([migration, ...pending]); }
  }, 60000);

  it('rejects failed staging and resumes queued writes on the original connection', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat), entered = deferred(), release = deferred();
    const Target = nextFormat === 'json' ? JSONShardedBackend : SQLiteBackend;
    vi.spyOn(Target.prototype, 'importAll').mockImplementationOnce(async () => { entered.resolve(); await release.promise; throw new Error('injected disk full'); });
    const migration = host.migrate(current, target, true); void migration.catch(() => {});
    let writing: Promise<void> | undefined;
    try {
      await entered.promise; writing = manager!.updateWritingStats(path.join(root, 'chapter.md'), stats(130));
      release.resolve(); await expect(migration).rejects.toThrow('injected disk full'); await writing; await manager!.forceSave();
      expect(manager!.getActiveDatabaseFormat()).toBe(format); expect((await host.inspect(nextFormat)).exists).toBe(false);
      expect((await host.inspect()).snapshot.files[uuid]?.writingStats?.charsAdded).toBe(130);
      expect((parse(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')) as Record<string, unknown>)['AndreaNovelHelper.database.backend']).toBe(format);
      expect((await fs.readdir(path.join(root, 'novel-helper/.anh-fsdb'))).some(name => name.startsWith('.migration-'))).toBe(false);
    } finally { release.resolve(); await Promise.allSettled([migration, writing]); }
  }, 60000);

  it('waits for an in-flight write and rejects the resulting stale preview', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat), entered = deferred(), release = deferred();
    const original = manager!.backend.saveFileMetadata.bind(manager!.backend);
    vi.spyOn(manager!.backend, 'saveFileMetadata').mockImplementationOnce(async (id, metadata) => { entered.resolve(); await release.promise; await original(id, metadata); });
    const writing = manager!.updateWritingStats(path.join(root, 'chapter.md'), stats(140)); void writing.catch(() => {});
    let migration: Promise<void> | undefined;
    try { await entered.promise; migration = host.migrate(current, target, true); void migration.catch(() => {}); release.resolve(); await writing; await expect(migration).rejects.toThrow('其他程序修改'); expect(manager!.getActiveDatabaseFormat()).toBe(format); }
    finally { release.resolve(); await Promise.allSettled([writing, migration]); }
  }, 60000);

  it('protects dirty buffers before flushing and rejects retired workspaces', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat), file = path.join(root, 'novel-helper/.anh-fsdb/index.json');
    const save = vi.spyOn(manager!, 'saveDatabase'); state.documents.push({ uri: { scheme: 'file' }, fileName: file, isDirty: true });
    await expect(host.migrate(current, target, true)).rejects.toThrow('未保存'); expect(save).not.toHaveBeenCalled(); state.documents.length = 0;
    state.root += '-retired'; await expect(host.migrate(current, target, true)).rejects.toThrow('已切换'); state.root = root;
    expect((await host.inspect(nextFormat)).exists).toBe(false);
  });

  it('copies without activation, then safely adopts the identical verified target', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat);
    await host.migrate(current, target, false);
    expect(manager!.getActiveDatabaseFormat()).toBe(format); equal(current, await host.inspect(nextFormat));
    const settings = await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8'); expect(settings).toBe(current.settings);
    await host.migrate(await host.inspect(), await host.inspect(nextFormat), true);
    expect(manager!.getActiveDatabaseFormat()).toBe(nextFormat); equal(current, await host.inspect());
  });

  it('preserves multiple identity aliases and index extensions through tracker startup, flush and cutover', async () => {
    const host = await seed(format, true), current = await host.inspect();
    expect(current.snapshot.pathMappings).toEqual({ 'chapter.md': uuid, 'alias.md': uuid });
    const entries = current.snapshot.index.entries as { p: string; vendor?: number }[];
    expect(entries.find(entry => entry.p === 'chapter.md')?.vendor).toBe(9);
    await host.migrate(current, await host.inspect(nextFormat), true); equal(current, await host.inspect());
    expect((await manager!.getFileByPathAsync(path.join(root, 'chapter.md')))?.filePath?.replace(/\\/g, '/').toLowerCase()).toBe(path.join(root, 'chapter.md').replace(/\\/g, '/').toLowerCase());
  });

  it('keeps the source active when settings publication fails and permits a verified retry', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat);
    vi.mocked(syncFs.renameSync).mockImplementationOnce(() => { throw new Error('injected settings publication failure'); });
    await expect(host.migrate(current, target, true)).rejects.toThrow('injected settings publication failure');
    expect(manager!.getActiveDatabaseFormat()).toBe(format); expect(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')).toBe(current.settings);
    equal(current, await host.inspect()); equal(current, await host.inspect(nextFormat));
    await host.migrate(await host.inspect(), await host.inspect(nextFormat), true); expect(manager!.getActiveDatabaseFormat()).toBe(nextFormat);
  });

  it('refuses a target created by another process during staging', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat), Target = nextFormat === 'json' ? JSONShardedBackend : SQLiteBackend;
    const original = Target.prototype.importAll;
    vi.spyOn(Target.prototype, 'importAll').mockImplementationOnce(async function (this: IDatabaseBackend, data) {
      await original.call(this, data);
      const external = backend(nextFormat); await external.initialize();
      try { await external.saveIndex({ otherDevice: true }); } finally { await external.close(); }
    });
    await expect(host.migrate(current, target, true)).rejects.toThrow('其他程序修改');
    expect(manager!.getActiveDatabaseFormat()).toBe(format); expect((await host.inspect(nextFormat)).snapshot.index).toMatchObject({ otherDevice: true });
    expect(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')).toBe(current.settings);
  });

  it('aborts on extension retirement and keeps the original connection writable', async () => {
    await seed(format); let alive = true;
    const host = createNativeDatabaseManagementHost(() => alive, manager!), current = await host.inspect(), target = await host.inspect(nextFormat);
    const Target = nextFormat === 'json' ? JSONShardedBackend : SQLiteBackend, original = Target.prototype.importAll;
    vi.spyOn(Target.prototype, 'importAll').mockImplementationOnce(async function (this: IDatabaseBackend, data) {
      await original.call(this, data); alive = false;
    });
    await expect(host.migrate(current, target, true)).rejects.toThrow('已卸载');
    await manager!.updateWritingStats(path.join(root, 'chapter.md'), stats(150)); await manager!.forceSave(); alive = true;
    expect(manager!.getActiveDatabaseFormat()).toBe(format); expect((await host.inspect()).snapshot.files[uuid]?.writingStats?.charsAdded).toBe(150);
    expect((await host.inspect(nextFormat)).exists).toBe(false);
  });

  it('drains accepted writing before disposal and aborts a staged cutover before settings publication', async () => {
    const host = await seed(format), current = await host.inspect(), target = await host.inspect(nextFormat), entered = deferred(), release = deferred();
    const Target = nextFormat === 'json' ? JSONShardedBackend : SQLiteBackend, original = Target.prototype.importAll;
    vi.spyOn(Target.prototype, 'importAll').mockImplementationOnce(async function (this: IDatabaseBackend, data) { await original.call(this, data); entered.resolve(); await release.promise; });
    const migration = host.migrate(current, target, true); void migration.catch(() => {});
    let writing: Promise<void> | undefined, closing: Promise<void> | undefined;
    try {
      await entered.promise; writing = manager!.updateWritingStats(path.join(root, 'chapter.md'), stats(160)); closing = manager!.dispose(); void closing.catch(() => {});
      release.resolve(); await expect(migration).rejects.toThrow('已卸载'); await writing; await closing; manager = undefined;
      expect(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')).toBe(current.settings);
      const reopened = backend(format); await reopened.initialize();
      try { expect((await reopened.loadFileMetadata(uuid))?.writingStats.charsAdded).toBe(160); } finally { await reopened.close(); }
      expect(syncFs.existsSync(path.join(root, 'novel-helper/.anh-fsdb', nextFormat === 'sqlite' ? 'tracking.db' : 'index.json'))).toBe(false);
    } finally { release.resolve(); await Promise.allSettled([migration, writing, closing]); }
  }, 60000);
});

it('refuses migration after a persistence failure and still closes the original connection', async () => {
  const host = await seed('sqlite'), current = await host.inspect(), target = await host.inspect('json');
  vi.spyOn(manager!.backend, 'saveFileMetadata').mockRejectedValueOnce(new Error('injected backend disk full'));
  await expect(manager!.updateWritingStats(path.join(root, 'chapter.md'), stats(170))).rejects.toThrow('injected backend disk full');
  await expect(host.migrate(current, target, true)).rejects.toThrow('先前数据库写入失败');
  await expect(manager!.dispose()).rejects.toThrow('先前数据库写入失败'); manager = undefined;
  expect(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')).toBe(current.settings);
  const reopened = backend('sqlite'); await reopened.initialize(); try { expect((await reopened.loadFileMetadata(uuid))?.writingStats.charsAdded).toBe(80); } finally { await reopened.close(); }
});

it('preserves external changes to a partially published JSON target when another target file collides', async () => {
  const host = await seed('sqlite'), current = await host.inspect(), target = await host.inspect('json');
  const originalFs = await vi.importActual<typeof NativeFsApi>('node:fs');
  const original = originalFs.linkSync.bind(originalFs);
  let published = '', collision = '';
  vi.mocked(syncFs.linkSync).mockImplementation((from, to) => {
    if (!published) { original(from, to); published = String(to); return; }
    const external = { ...(JSON.parse(syncFs.readFileSync(published, 'utf8')) as Record<string, unknown>), externalWriter: 'keep' };
    syncFs.writeFileSync(published, JSON.stringify(external)); collision = String(to); syncFs.writeFileSync(collision, '{"externalTarget":"keep"}');
    original(from, to);
  });
  try {
    await expect(host.migrate(current, target, true)).rejects.toThrow('EEXIST');
    expect(JSON.parse(await fs.readFile(published, 'utf8'))).toMatchObject({ externalWriter: 'keep' });
    expect(await fs.readFile(collision, 'utf8')).toBe('{"externalTarget":"keep"}'); expect(manager!.getActiveDatabaseFormat()).toBe('sqlite');
    equal(current, await host.inspect('sqlite')); expect(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')).toBe(current.settings);
  } finally { vi.mocked(syncFs.linkSync).mockImplementation(original); }
});

it('closes a target whose final initialization fails and keeps the original session usable', async () => {
  const host = await seed('json'), current = await host.inspect(), target = await host.inspect('sqlite');
  const initialize = SQLiteBackend.prototype.initialize; let calls = 0;
  vi.spyOn(SQLiteBackend.prototype, 'initialize').mockImplementation(async function (this: IDatabaseBackend) {
    await initialize.call(this);
    if (++calls === 2) { throw new Error('injected final initialization failure'); }
  });
  const close = vi.spyOn(SQLiteBackend.prototype, 'close');
  await expect(host.migrate(current, target, true)).rejects.toThrow('injected final initialization failure');
  expect(close).toHaveBeenCalledTimes(2); expect(manager!.getActiveDatabaseFormat()).toBe('json'); equal(current, await host.inspect());
  expect(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8')).toBe(current.settings);
  await host.migrate(await host.inspect(), await host.inspect('sqlite'), true); expect(manager!.getActiveDatabaseFormat()).toBe('sqlite');
});

it('drains nested fire-and-forget work, recovers after errors and revokes inherited leases', async () => {
  const session = new NativeDatabaseSession(), entered = deferred(), release = deferred(), order: string[] = [];
  const timerGate = deferred(); let inherited!: Promise<{ before: boolean; inside: boolean }>;
  const first = session.run(() => {
    void session.run(async () => { entered.resolve(); await release.promise; order.push('child'); });
    inherited = new Promise(resolve => setTimeout(() => {
      void (async () => { await timerGate.promise; const before = session.isInside; const inside = await session.run(() => Promise.resolve(session.isInside)); resolve({ before, inside }); })();
    }, 0));
    order.push('parent');
    return Promise.resolve();
  });
  await entered.promise; const next = session.runExclusive(() => { order.push('exclusive'); return Promise.resolve(); });
  release.resolve(); await Promise.all([first, next]); expect(order).toEqual(['parent', 'child', 'exclusive']);
  await expect(session.run(() => Promise.reject(new Error('failed')))).rejects.toThrow('failed');
  timerGate.resolve(); expect(await inherited).toEqual({ before: false, inside: true }); expect(session.isInside).toBe(false);
});

it('registers all six shared commands and does not prompt again after its own switch', async () => {
  await seed('json'); state.tracker = { getDataManager: () => manager! };
  const context = { subscriptions: [] as { dispose: () => unknown }[] }; registerDatabaseCommands(context);
  try {
    expect([...state.commands.keys()].sort()).toEqual(['compare', 'healthCheck', 'migrate', 'optimize', 'showStatus', 'switchBackend'].map(name => `AndreaNovelHelper.database.${name}`).sort());
    state.confirm = '开始迁移'; state.selected = 'sqlite';
    await state.commands.get('AndreaNovelHelper.database.switchBackend')!(); expect(manager!.getActiveDatabaseFormat()).toBe('sqlite');
    const count = state.messages.length;
    await Promise.all(state.listeners.map(listener => listener({ affectsConfiguration: () => true })));
    expect(state.messages.length).toBe(count); expect(state.messages.some(text => text.includes('迁移并切换完成'))).toBe(true);
  } finally { for (const subscription of context.subscriptions) subscription.dispose(); }
});

it('restores an unverified raw settings change and preserves unrelated settings', async () => {
  await seed('json'); state.tracker = { getDataManager: () => manager! };
  const context = { subscriptions: [] as { dispose: () => unknown }[] }; registerDatabaseCommands(context);
  try {
    state.documents.push({ uri: { scheme: 'file' }, fileName: path.join(root, 'novel-helper/.anh-fsdb/index.json'), isDirty: true });
    const save = vi.spyOn(manager!, 'saveDatabase');
    await fs.writeFile(path.join(root, '.vscode/settings.json'), '{"AndreaNovelHelper.database.backend":"sqlite","other-device":"keep"}');
    await Promise.all(state.listeners.map(listener => listener({ affectsConfiguration: () => true })));
    expect(manager!.getActiveDatabaseFormat()).toBe('json');
    expect(parse(await fs.readFile(path.join(root, '.vscode/settings.json'), 'utf8'))).toEqual({ 'AndreaNovelHelper.database.backend': 'json', 'other-device': 'keep' });
    expect(state.messages.filter(text => text.includes('已保留当前活动数据库'))).toHaveLength(1);
    expect(syncFs.existsSync(path.join(root, 'novel-helper/.anh-fsdb/tracking.db'))).toBe(false);
    expect(save).not.toHaveBeenCalled(); state.documents.length = 0;
  } finally { for (const subscription of context.subscriptions) subscription.dispose(); }
});


