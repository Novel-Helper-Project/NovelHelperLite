import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyzeText, createTrackedMetadata, type DatabaseConfig, type FileMetadata, type IDatabaseBackend, type WritingProjectSummary } from '@anh/compat-core';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';

type Listener = (event: never) => unknown;
interface Document {
  uri: { scheme: string; fsPath: string; toString(): string };
  fileName: string; languageId: string; version: number; getText(): string;
}
const fixture = vi.hoisted(() => ({
  root: '', format: 'json', values: {} as Record<string, unknown>, doc: undefined as Document | undefined,
  listeners: new Map<string, Set<Listener>>(),
  watchers: [] as { pattern: string; create?: (uri: { fsPath: string }) => void; change?: (uri: { fsPath: string }) => void; delete?: (uri: { fsPath: string }) => void; dispose: () => void }[],
  subscriptions: [] as { dispose(): unknown }[],
  statusDisposals: 0,
  ignored: false,
  commands: new Map<string, () => unknown>(),
  serializers: new Map<string, vscode.WebviewPanelSerializer>(),
  panels: [] as { receive(value: unknown): void; sent: Record<string, unknown>[]; webview: { html: string }; dispose(): void }[],
  pick: vi.fn(), reveal: vi.fn(),
  interceptOpen: undefined as ((...args: Parameters<typeof fs.open>) => ReturnType<typeof fs.open>) | undefined,
}));
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, open: (...args: Parameters<typeof fs.open>) => fixture.interceptOpen ? fixture.interceptOpen(...args) : actual.open(...args) };
});
vi.mock('vscode', async () => {
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const event = (name: string) => (listener: Listener) => {
    const group = fixture.listeners.get(name) ?? new Set<Listener>(); group.add(listener); fixture.listeners.set(name, group);
    return { dispose: () => group.delete(listener) };
  };
  const uri = (fsPath: string) => URI.file(fsPath);
  return {
    Uri: URI, Disposable, ViewColumn: { Beside: -2 }, RelativePattern: class { constructor(readonly base: string, readonly pattern: string) {} },
    MarkdownString: class { constructor(readonly value: string) {} }, StatusBarAlignment: { Left: 1, Right: 2 },
    commands: { executeCommand: fixture.reveal, registerCommand: (id: string, run: () => unknown) => {
      fixture.commands.set(id, run); return new Disposable(() => fixture.commands.delete(id));
    } },
    window: {
      registerWebviewPanelSerializer(id: string, serializer: vscode.WebviewPanelSerializer) {
        fixture.serializers.set(id, serializer); return new Disposable(() => fixture.serializers.delete(id));
      },
      createWebviewPanel() {
        const messages = new EventEmitter<unknown>(), closed = new EventEmitter<void>(), view = new EventEmitter<unknown>();
        const sent: Record<string, unknown>[] = []; let disposed = false;
        const panel = { title: '', active: false, visible: true, sent, reveal() {},
          webview: { html: '', options: {}, cspSource: 'https:', asWebviewUri: (value: vscode.Uri) => URI.parse(`https://native.test${value.path}`),
            onDidReceiveMessage: messages.event, postMessage(value: Record<string, unknown>) { sent.push(value); return Promise.resolve(true); } },
          receive: (value: unknown) => messages.fire(value), onDidDispose: closed.event, onDidChangeViewState: view.event,
          dispose() { if (disposed) return; disposed = true; closed.fire(); messages.dispose(); closed.dispose(); view.dispose(); },
        };
        fixture.panels.push(panel); return panel;
      },
      get activeTextEditor() { return fixture.doc ? { document: fixture.doc } : undefined; },
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() { fixture.statusDisposals++; } }),
      showQuickPick: fixture.pick, showInformationMessage() {}, showWarningMessage() {}, showErrorMessage() {},
      onDidChangeActiveTextEditor: event('active'), onDidChangeWindowState: event('focus'),
    },
    workspace: {
      get workspaceFolders() { return [{ uri: uri(fixture.root) }]; },
      get textDocuments() { return fixture.doc ? [fixture.doc] : []; },
      getWorkspaceFolder: () => ({ uri: uri(fixture.root) }),
      getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === 'backend' ? fixture.format : fixture.values[key] ?? fallback }),
      onDidChangeTextDocument: event('text'), onDidCloseTextDocument: event('close'), onDidSaveTextDocument: event('save'),
      onDidRenameFiles: event('rename'), onDidChangeConfiguration: event('config'),
      onDidChangeWorkspaceFolders: event('folders'),
      createFileSystemWatcher: (pattern: { pattern: string }) => {
        const watcher = { pattern: pattern.pattern, dispose: vi.fn(),
          onDidCreate(listener: (uri: { fsPath: string }) => void) { Object.assign(this, { create: listener }); },
          onDidChange(listener: (uri: { fsPath: string }) => void) { Object.assign(this, { change: listener }); },
          onDidDelete(listener: (uri: { fsPath: string }) => void) { Object.assign(this, { delete: listener }); },
        };
        fixture.watchers.push(watcher); return watcher;
      },
    },
  };
});
vi.mock('../../andrea-novel-helper/src/utils/Parser/gitignoreParser', () => ({ CombinedIgnoreParser: class { shouldIgnore() { return fixture.ignored; } } }));
vi.mock('../../andrea-novel-helper/src/utils/ignoreUtils', () => ({ isFileIgnored: (file: string) => /[\\/]\.anh-fsdb[\\/]|[\\/]\.vscode[\\/]/.test(file) }));
vi.mock('../../andrea-novel-helper/src/utils/WordCount/asyncWordCounter.js', () => ({ getFileMetadataFromCache: () => Promise.resolve(null), countAndAnalyzeOffThread: vi.fn(() => { throw new Error('Open buffers must not be read from disk'); }) }));
vi.mock('../../andrea-novel-helper/src/utils/utils', async () => ({ analyzeText: (await import('@anh/compat-core')).analyzeText, isHugeFile: () => false }));
vi.mock('../../andrea-novel-helper/src/context/previewRedirect', () => ({ previewDocumentRedirect: { isActive: false }, setActivePreview() {} }));
vi.mock('../../andrea-novel-helper/src/context/commentRedirect', () => ({ isAnyCommentPanelActive: () => false }));
vi.mock('../../andrea-novel-helper/src/context/effectiveDocument', () => ({ getEffectiveSourceDocument: () => fixture.doc, onDidChangeSourceDocument: () => ({ dispose() {} }) }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon() {} }));
vi.mock('../../andrea-novel-helper/src/typeset/milestoneNotifications', () => ({ celebrateMilestones: vi.fn() }));

interface Manager {
  backend: IDatabaseBackend;
  forceSave(): Promise<void>; dispose(): Promise<void>;
  getFileByPathAsync(file: string): Promise<FileMetadata | undefined>;
  removeFile(file: string): Promise<void>; addOrUpdateFile(file: string): Promise<string>;
  getWritingProjectSummaryAsync(forceReload?: boolean): Promise<WritingProjectSummary | null>;
}
interface Tracker {
  dispose(): Promise<void>; start(): void; getDataManager(): Manager;
  addCallback(listener: (event: { type: string; filePath: string }) => void): void;
  handleFileCreated(file: string): Promise<void>;
}
const source = '../../andrea-novel-helper/src/';
const { initializeGlobalFileTracking, disposeGlobalFileTracking } = await import(source + 'utils/tracker/globalFileTracking.ts') as {
  initializeGlobalFileTracking: (context: { subscriptions: { dispose(): unknown }[] }) => void; disposeGlobalFileTracking: () => Promise<void>;
};
const { getFileTracker } = await import(source + 'utils/tracker/fileTracker.ts') as { getFileTracker: () => Tracker | null };
const { activateTimeStats, deactivateTimeStats } = await import(source + 'timeStats.ts') as {
  activateTimeStats: (context: { subscriptions: { dispose(): unknown }[] }) => void; deactivateTimeStats: () => Promise<void>;
};
const { shutdownNativeWriting } = await import(source + 'utils/tracker/nativeWritingShutdown.ts') as {
  shutdownNativeWriting: (cleanup?: () => void) => Promise<void>;
};
const { JSONShardedBackend } = await import(source + 'database/JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(source + 'database/SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; };
const emit = (name: string, event: unknown) => { for (const listener of fixture.listeners.get(name) ?? []) listener(event as never); };
let tracker: Tracker, manager: Manager, writingActive = false, text = '';
const uuid = 'original-desktop-uuid';
function backend() {
  const config = { backend: fixture.format as 'json' | 'sqlite', workspaceRoot: fixture.root, sqlite: { enableWAL: false } };
  return fixture.format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
}
async function seed(initial = '起始') {
  text = initial;
  const file = path.join(fixture.root, 'chapter.md');
  await fs.writeFile(file, text);
  const db = backend(); await db.initialize();
  try {
    const metadata = { ...createTrackedMetadata({ uuid, filePath: 'chapter.md', size: Buffer.byteLength(text), mtime: 1, hash: 'original' }),
      writingStats: { totalMillis: 60000, charsAdded: 80, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 80,
        buckets: [], sessions: [{ start: 1000, end: 61000 }], achievedMilestones: [1] }, futureField: { keep: true } };
    await db.saveFileMetadata(uuid, metadata); await db.savePathMapping('chapter.md', uuid);
    await db.saveIndex({ version: '1.0.0+idx1', futureIndex: true, entries: [{ u: uuid, p: 'chapter.md' }] });
  } finally { await db.close(); }
  initializeGlobalFileTracking({ subscriptions: fixture.subscriptions });
  tracker = getFileTracker()!; manager = tracker.getDataManager(); await manager.forceSave();
  fixture.doc = { uri: { scheme: 'file', fsPath: file, toString: () => 'file:///' + file.replace(/\\/g, '/') },
    fileName: file, languageId: 'markdown', version: 1, getText: () => text };
}
function startWriting() {
  writingActive = true;
  const extensionPath = path.resolve('../andrea-novel-helper');
  activateTimeStats(Object.assign({ subscriptions: fixture.subscriptions }, { extensionPath, extensionUri: URI.file(extensionPath) }));
}
function edit(added = '手机灵感') {
  text += added; fixture.doc!.version++;
  emit('text', { document: fixture.doc, contentChanges: [{ text: added, rangeLength: 0 }] });
}
async function readMetadata() {
  const db = backend(); await db.initialize();
  try { return await db.loadFileMetadata(uuid); } finally { await db.close(); }
}
beforeEach(async () => {
  fixture.root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-shutdown-'));
  fixture.values = { imeDebounceMs: 60000, idleThresholdMs: 120000, 'milestone.enabled': false };
  fixture.doc = undefined; fixture.listeners.clear(); fixture.watchers.length = 0; fixture.subscriptions.length = 0; fixture.statusDisposals = 0;
  fixture.ignored = false;
  fixture.commands.clear(); fixture.serializers.clear(); fixture.panels.length = 0;
  fixture.pick.mockReset().mockResolvedValue('当前文件'); fixture.reveal.mockReset().mockResolvedValue(undefined);
  fixture.interceptOpen = undefined;
});
afterEach(async () => {
  if (writingActive) { await deactivateTimeStats().catch(() => {}); writingActive = false; }
  await disposeGlobalFileTracking().catch(() => {});
  for (const subscription of fixture.subscriptions) await Promise.resolve().then(() => subscription.dispose()).catch(() => {});
  vi.restoreAllMocks(); await fs.rm(fixture.root, { recursive: true, force: true });
});

describe.each(['json', 'sqlite'])('native final writes in original %s workspace', format => {
  beforeEach(() => { fixture.format = format; });
  it('exports stored CSV through async metadata lookup and preserves same-time file and directory collisions', async () => {
    await seed(); vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting();
    const lookup = vi.spyOn(manager, 'getFileByPathAsync');
    const directory = path.join(fixture.root, 'novel-helper'); await fs.mkdir(path.join(directory, 'time-stats-100000.csv'));
    await fs.writeFile(path.join(directory, 'time-stats-100000-2.csv'), 'existing');
    const result = await fixture.commands.get('AndreaNovelHelper.exportTimeStatsCSV')!() as vscode.Uri;
    expect(result.fsPath).toBe(URI.file(path.join(directory, 'time-stats-100000-3.csv')).fsPath);
    expect(await fs.readFile(result.fsPath, 'utf8')).toBe('filepath,totalMillis,charsAdded,charsDeleted,lastActiveTime,sessionsCount,averageCPM\n"' + fixture.doc!.fileName.replace(/"/g, '""') + '",60000,80,2,1000,1,80');
    expect(lookup).toHaveBeenCalledWith(fixture.doc!.fileName); expect(fixture.reveal).toHaveBeenCalledWith('revealFileInOS', result);
    expect(await fs.readFile(path.join(directory, 'time-stats-100000-2.csv'), 'utf8')).toBe('existing');
    expect((await fixture.commands.get('AndreaNovelHelper.exportTimeStatsCSV')!() as vscode.Uri).fsPath).toBe(URI.file(path.join(directory, 'time-stats-100000-4.csv')).fsPath);
  });
  it('retires the actual native export while async metadata is pending', async () => {
    await seed(); startWriting(); const entered = deferred(), release = deferred(), read = manager.getFileByPathAsync.bind(manager);
    vi.spyOn(manager, 'getFileByPathAsync').mockImplementationOnce(async file => { entered.resolve(); await release.promise; return read(file); });
    const pending = fixture.commands.get('AndreaNovelHelper.exportTimeStatsCSV')!();
    try { await entered.promise; emit('folders', {}); release.resolve(); await expect(pending).rejects.toThrow('取消');
      expect((await fs.readdir(path.join(fixture.root, 'novel-helper'))).some(name => name.endsWith('.csv'))).toBe(false);
    } finally { release.resolve(); }
  });
  it.each([false, true])('recovers only an owned export after retirement; foreign bytes=%s', async foreign => {
    await seed(); vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting();
    const original = await vi.importActual<typeof fs>('node:fs/promises');
    fixture.interceptOpen = async (...args) => {
      const handle = await original.open(...args);
      if (!String(args[0]).endsWith('time-stats-100000.csv')) return handle;
      const write = handle.writeFile.bind(handle);
      vi.spyOn(handle, 'writeFile').mockImplementationOnce(async content => {
        if (typeof content !== 'string') throw new Error('expected CSV text');
        await write(foreign ? 'foreign edit' : content.slice(0, 7)); emit('folders', {});
      });
      return handle;
    };
    const pending = fixture.commands.get('AndreaNovelHelper.exportTimeStatsCSV')!();
    await expect(pending).rejects.toThrow(foreign ? '需要检查恢复' : '取消');
    const file = path.join(fixture.root, 'novel-helper/time-stats-100000.csv');
    if (foreign) expect(await fs.readFile(file, 'utf8')).toBe('foreign edit');
    else await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('opens the actual native statistics command with original HTML and the shared project projection', async () => {
    await seed(); fixture.values.exitIdleOn = 'editor-change';
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting(); clock.mockReturnValue(101000);
    await fixture.commands.get('AndreaNovelHelper.openTimeStats')!();
    expect(fixture.panels).toHaveLength(1); const panel = fixture.panels[0]!;
    expect(panel.webview.html).toContain('native.test'); expect(panel.webview.html).toContain('time-stats.js'); expect(fixture.serializers.has('timeStatsDashboard')).toBe(true);
    panel.receive({ type: 'get-stats-data', requestId: 1 });
    await vi.waitFor(() => expect(panel.sent.some(value => value.type === 'time-stats-data' && value.requestId === 1)).toBe(true));
    expect(panel.sent.find(value => value.requestId === 1)).toMatchObject({ supportsGlobal: true, totalMillisAll: 61000 });
    await fixture.commands.get('AndreaNovelHelper.openTimeStats')!(); expect(fixture.panels).toHaveLength(1);
  });
  it('does not add an already persisted session again when it ends during the dashboard summary read', async () => {
    await seed(); fixture.values.exitIdleOn = 'editor-change';
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting(); clock.mockReturnValue(101000);
    await fixture.commands.get('AndreaNovelHelper.openTimeStats')!(); const panel = fixture.panels[0]!;
    const entered = deferred(), release = deferred(), read = manager.getWritingProjectSummaryAsync.bind(manager);
    vi.spyOn(manager, 'getWritingProjectSummaryAsync').mockImplementationOnce(async (...args) => { entered.resolve(); await release.promise; return read(...args); });
    try {
      panel.receive({ type: 'get-stats-data', requestId: 1 }); await entered.promise;
      emit('focus', { focused: false });
      await vi.waitFor(async () => expect((await manager.getFileByPathAsync(fixture.doc!.fileName))?.writingStats?.totalMillis).toBe(61000));
      release.resolve();
      await vi.waitFor(() => expect(panel.sent.some(value => value.requestId === 1)).toBe(true));
      expect(panel.sent.find(value => value.requestId === 1)).toMatchObject({ type: 'time-stats-data', totalMillisAll: 61000 });
    } finally { release.resolve(); emit('focus', { focused: true }); }
  });
  it('drains pending create/delete timers, keeps original history and ignores late watcher notifications', async () => {
    await seed(); const watcher = fixture.watchers[0]!;
    const created = path.join(fixture.root, '手机.md'); await fs.writeFile(created, '灵感');
    watcher.create!({ fsPath: created });
    await fs.unlink(fixture.doc!.fileName); watcher.delete!({ fsPath: fixture.doc!.fileName });
    const events: string[] = []; tracker.addCallback(event => events.push(event.type));
    const closing = tracker.dispose(); watcher.create!({ fsPath: path.join(fixture.root, 'late.md') });
    expect(tracker.dispose()).toBe(closing); await closing;
    const db = backend(); await db.initialize();
    try {
      expect(await db.getUuidByPath('手机.md')).toBeTruthy();
      expect(await db.getUuidByPath('chapter.md')).toBeFalsy();
      expect(await db.getUuidByPath('late.md')).toBeFalsy();
    } finally { await db.close(); }
    expect(events).toEqual(['create', 'delete']);
  });

  it('awaits an in-flight file event before closing the connection exactly once', async () => {
    await seed(); const entered = deferred(), release = deferred(), db = manager.backend;
    const original = db.saveFileMetadata.bind(db);
    vi.spyOn(db, 'saveFileMetadata').mockImplementationOnce(async (id, metadata) => { entered.resolve(); await release.promise; await original(id, metadata); });
    const close = vi.spyOn(db, 'close'); const file = path.join(fixture.root, '排队.md'); await fs.writeFile(file, '排队灵感');
    fixture.watchers[0]!.create!({ fsPath: file });
    // A manual event shares the watcher processing queue, without relying on its debounce timing.
    const processing = tracker.handleFileCreated(file);
    try {
      await entered.promise; const closing = tracker.dispose(); expect(close).not.toHaveBeenCalled();
      release.resolve(); await Promise.all([processing, closing]); await manager.dispose();
      expect(close).toHaveBeenCalledTimes(1);
      const reopened = backend(); await reopened.initialize();
      try { expect(await reopened.getUuidByPath('排队.md')).toBeTruthy(); } finally { await reopened.close(); }
    } finally { release.resolve(); }
  });

  it('keeps a rename identity when raw create/delete timers are still pending', async () => {
    await seed(); const previous = fixture.doc!.fileName, next = path.join(fixture.root, 'renamed.md'); await fs.rename(previous, next);
    fixture.watchers[0]!.delete!({ fsPath: previous }); fixture.watchers[0]!.create!({ fsPath: next });
    emit('rename', { files: [{ oldUri: { fsPath: previous }, newUri: { fsPath: next } }] });
    await tracker.dispose(); const db = backend(); await db.initialize();
    try {
      expect(await db.getUuidByPath('renamed.md')).toBe(uuid);
      expect((await db.loadFileMetadata(uuid))?.writingStats?.charsAdded).toBe(80);
    } finally { await db.close(); }
  });

  it('flushes the final IME debounce before ending the session and closing the original database', async () => {
    await seed(); const clock = vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting(); edit(); clock.mockReturnValue(101000);
    const closing = deactivateTimeStats(); expect(deactivateTimeStats()).toBe(closing);
    await closing; await disposeGlobalFileTracking();
    const metadata = await readMetadata();
    expect(metadata).toMatchObject({ uuid, writingStats: { charsAdded: 84, charsDeleted: 2, achievedMilestones: [1] }, futureField: { keep: true } });
    expect(metadata!.writingStats!.sessions.length).toBe(2);
    expect(metadata!.writingStats!.totalMillis).toBe(61000);
    expect(fixture.statusDisposals).toBe(1);
    // Context cleanup after deactivate must not reopen/flush a second time.
    const bytesBefore = JSON.stringify(metadata);
    for (const subscription of fixture.subscriptions) await subscription.dispose();
    expect(JSON.stringify(await readMetadata())).toBe(bytesBefore);
  });

  it('awaits delayed writing persistence before resolving deactivation', async () => {
    await seed(); startWriting(); const entered = deferred(), release = deferred(), original = manager.backend.saveFileMetadata.bind(manager.backend);
    vi.spyOn(manager.backend, 'saveFileMetadata').mockImplementationOnce(async (id, metadata) => { entered.resolve(); await release.promise; await original(id, metadata); });
    edit(); let complete = false; const closing = deactivateTimeStats().then(() => { complete = true; });
    try { await entered.promise; expect(complete).toBe(false); release.resolve(); await closing; await disposeGlobalFileTracking(); expect((await readMetadata())?.writingStats?.charsAdded).toBe(84); }
    finally { release.resolve(); }
  });

  it('runs the production shutdown coordinator in statistics/cleanup/connection order', async () => {
    await seed(); startWriting(); edit(); const close = vi.spyOn(manager.backend, 'close');
    const cleanup = vi.fn(() => { expect(fixture.statusDisposals).toBe(1); expect(close).not.toHaveBeenCalled(); });
    await shutdownNativeWriting(cleanup);
    expect(cleanup).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
    expect((await readMetadata())?.writingStats?.charsAdded).toBe(84);
  });

  it('also flushes statistics if context cleanup initiates tracker shutdown first', async () => {
    await seed(); startWriting(); edit();
    const cleanup = fixture.subscriptions[1]!.dispose();
    await cleanup;
    expect(getFileTracker()).toBeNull();
    expect((await readMetadata())?.writingStats?.charsAdded).toBe(84);
    await deactivateTimeStats();
  });

  it('retains a final edit when the document closes before the scheduled zero-delay flush', async () => {
    await seed(); const clock = vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting(); edit(); clock.mockReturnValue(101000);
    emit('close', fixture.doc); fixture.doc = undefined;
    await deactivateTimeStats(); await disposeGlobalFileTracking();
    expect(await readMetadata()).toMatchObject({ writingStats: { charsAdded: 84, totalMillis: 61000, sessionsCount: 2 } });
  });

  it('uses the same captured-buffer analyzer as Lite for an unsaved large document', async () => {
    fixture.values['largeFile.thresholdBytes'] = 20;
    fixture.values['largeFile.accurateEveryChanges'] = 1;
    await seed('中'.repeat(30000)); startWriting(); edit();
    await deactivateTimeStats(); await disposeGlobalFileTracking();
    expect((await readMetadata())?.writingStats?.charsAdded).toBe(84);
    expect(analyzeText(text).total).toBe(30004);
    expect(await fs.readFile(fixture.doc!.fileName, 'utf8')).toHaveLength(30000);
  });

  it('counts an unsaved large buffer even when approximate mode is disabled', async () => {
    fixture.values['largeFile.approximate'] = false;
    await seed('中'.repeat(60000)); startWriting(); edit();
    await deactivateTimeStats(); await disposeGlobalFileTracking();
    expect((await readMetadata())?.writingStats?.charsAdded).toBe(84);
  });

  it('forces an exact final count for English and emoji before the next approximate calibration is due', async () => {
    fixture.values['largeFile.thresholdBytes'] = 20;
    fixture.values['largeFile.accurateEveryChanges'] = 999; fixture.values['largeFile.accurateEveryMs'] = 999999;
    await seed('中'.repeat(30000)); startWriting(); edit(' hello world🌙');
    await shutdownNativeWriting();
    expect((await readMetadata())?.writingStats?.charsAdded).toBe(82);
  });

  it('does not reuse cached history when a different identity is created at the same path', async () => {
    await seed(); const clock = vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting(); edit(); clock.mockReturnValue(101000);
    const file = fixture.doc!.fileName; emit('close', fixture.doc); fixture.doc = undefined;
    await vi.waitFor(async () => { expect((await manager.getFileByPathAsync(file))?.writingStats?.sessionsCount).toBe(2); }, { timeout: 10000 });
    await manager.removeFile(file); text = '新章'; await fs.writeFile(file, text);
    const replacement = await manager.addOrUpdateFile(file); expect(replacement).not.toBe(uuid);
    fixture.doc = { uri: { scheme: 'file', fsPath: file, toString: () => 'file:///' + file.replace(/\\/g, '/') },
      fileName: file, languageId: 'markdown', version: 1, getText: () => text };
    emit('active', { document: fixture.doc }); edit('灵感'); clock.mockReturnValue(102000);
    await shutdownNativeWriting();
    const db = backend(); await db.initialize();
    try { expect((await db.loadFileMetadata(replacement))?.writingStats?.charsAdded).toBe(2); }
    finally { await db.close(); }
  });

  it('retains new input arriving while a previous large-document write is in flight', async () => {
    fixture.values.imeDebounceMs = 0; fixture.values['largeFile.thresholdBytes'] = 20;
    fixture.values['largeFile.accurateEveryChanges'] = 999; fixture.values['largeFile.accurateEveryMs'] = 999999;
    await seed('中'.repeat(30000)); startWriting();
    const entered = deferred(), release = deferred(), original = manager.backend.saveFileMetadata.bind(manager.backend);
    vi.spyOn(manager.backend, 'saveFileMetadata').mockImplementationOnce(async (id, metadata) => { entered.resolve(); await release.promise; await original(id, metadata); });
    edit('手机');
    try {
      await entered.promise; edit('灵感'); const closing = deactivateTimeStats();
      release.resolve(); await closing; await disposeGlobalFileTracking();
      expect((await readMetadata())?.writingStats?.charsAdded).toBe(84);
    } finally { release.resolve(); }
  });

  it('flushes ignored-file counters and the final ignored session to the original log format', async () => {
    fixture.ignored = true; fixture.values.respectWcignore = true;
    await seed(); const clock = vi.spyOn(Date, 'now').mockReturnValue(100000); startWriting(); edit(); clock.mockReturnValue(101000);
    await deactivateTimeStats(); await disposeGlobalFileTracking();
    expect((await readMetadata())?.writingStats?.charsAdded).toBe(80);
    const directory = path.join(fixture.root, 'novel-helper/.anh-fsdb/ignored-writing');
    const logs = await fs.readdir(directory);
    const entries = (await Promise.all(logs.map(file => fs.readFile(path.join(directory, file), 'utf8')))).join('').trim().split('\n').map(line => JSON.parse(line) as { charsAdded: number; totalMillis: number });
    expect(entries.reduce((total, entry) => total + entry.charsAdded, 0)).toBe(4);
    expect(entries.reduce((total, entry) => total + entry.totalMillis, 0)).toBe(1000);
  });

  it('reports a final persistence failure and still closes the connection', async () => {
    await seed(); startWriting(); const close = vi.spyOn(manager.backend, 'close');
    vi.spyOn(manager.backend, 'saveFileMetadata').mockRejectedValueOnce(new Error('Injected final write failure'));
    edit(); const cleanup = vi.fn();
    await expect(shutdownNativeWriting(cleanup)).rejects.toThrow('先前数据库写入失败');
    expect(cleanup).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect((await readMetadata())?.writingStats?.charsAdded).toBeLessThanOrEqual(84);
  });
});
