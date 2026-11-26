import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type * as vscode from 'vscode';
import type { FsEntry } from '../src/services/filesystem';
import type { IDatabaseBackend, DatabaseConfig, TrackedFile } from '@anh/compat-core';
const state = vi.hoisted(() => ({
  rootEntry: null as FsEntry | null,
  workspaceId: '',
  respect: false,
  openFiles: [] as { uid: number; path: string; workspaceRoot: FsEntry }[],
}));
vi.mock('src/services/codeConfiguration', () => ({
  codeConfiguration: { getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === 'respectWcignore' ? state.respect : fallback }) },
}));
vi.mock('src/stores/workspace', () => ({ useWorkspaceStore: () => ({ state }) }));
vi.mock('src/services/codeApi', () => ({
  workspace: {
    getWorkspaceFolder: (uri: vscode.Uri) =>
      state.rootEntry &&
      uri.fsPath.replace(/\\/g, '/').startsWith(state.rootEntry.path!.replace(/\\/g, '/') + '/')
        ? { uri: {} }
        : undefined,
    getConfiguration: () => ({ get: () => state.respect }),
  },
}));
import { createAnhWritingStatsHost } from '../src/anh/writingStats';
import { readTrackingDatabase } from '../src/services/trackingDatabase';
import { writeProjectText } from '../src/services/projectCompatibility';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import { recordWritingEdit, pendingWritingEdits, acknowledgeWritingEdits, discardWritingEdits } from '../src/services/fileTracking';
import Fs from '../src/services/filesystem';
const source = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = (await import(source + 'JSONShardedBackend.ts')) as {
  JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend;
};
const { SQLiteBackend } = (await import(source + 'SQLiteBackend.ts')) as {
  SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend;
};
let root: FsEntry;
const uuid = 'cd123456-0000-4000-8000-123456789012';
beforeEach(async () => {
  root = {
    kind: 'directory',
    name: 'Book',
    path: await mkdtemp(join(tmpdir(), 'anh-writing-host-')),
  };
  state.rootEntry = root;
  state.workspaceId = root.path!;
  state.respect = false;
  state.openFiles = [{ uid: 93001, path: join(root.path!, 'chapter.md'), workspaceRoot: root }];
});
afterEach(async () => {
  acknowledgeWritingEdits(93001, pendingWritingEdits(93001).length);
  discardWritingEdits(93001);
  vi.restoreAllMocks();
  state.rootEntry = null;
  await rm(root.path!, { force: true, recursive: true });
});
const document = () =>
  ({
    fileName: join(root.path!, 'chapter.md'),
    uri: { scheme: 'file', fsPath: join(root.path!, 'chapter.md') },
    isClosed: false,
    languageId: 'markdown',
  }) as vscode.TextDocument;
const backend = (format: 'json' | 'sqlite') => {
  const config = { backend: format, workspaceRoot: root.path!, sqlite: { enableWAL: false } };
  return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
};
describe.each(['json', 'sqlite'] as const)('original Code milestone persistence (%s)', (format) => {
  it('commits stable counts and distinct sessions once, filters background input and drains into the captured old root', async () => {
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await writeProjectText(root, 'chapter.md', '一二三');
    const host = createAnhWritingStatsHost(), doc = document();
    host.setActivityContext!(doc, true);
    const committed = vi.fn();
    const subscription = host.onDidChangeStats!(committed);
    recordWritingEdit(93001, '', '一', 1000, root, undefined, doc.fileName);
    recordWritingEdit(93001, '一', '一二', 2000, root, undefined, doc.fileName);
    expect(pendingWritingEdits(93001).map(edit => edit.start)).toEqual([1000, 2000]);
    const interval = { start: 1000, end: 4000 };
    const read = vi.spyOn(Fs, 'getBlob').mockRejectedValueOnce(new Error('disk unavailable'));
    await expect(host.flushActivity!(doc, interval)).rejects.toThrow('disk unavailable');
    expect(committed).not.toHaveBeenCalled();
    expect(pendingWritingEdits(93001).filter(edit => edit.completedSession)).toHaveLength(1);
    read.mockRestore();
    await host.flushActivity!(doc, interval);
    await host.flushActivity!(doc, interval);
    expect(committed).toHaveBeenCalledOnce();
    expect(await host.readStats(doc)).toMatchObject({ totalMillis: 3000, charsAdded: 2, sessions: [interval] });
    host.setActivityContext!(doc, false);
    recordWritingEdit(93001, '一二', '一二后台变化', 4500, root, undefined, doc.fileName);
    expect(pendingWritingEdits(93001)).toEqual([]);
    host.setActivityContext!(doc, true);
    recordWritingEdit(93001, '一二后台变化', '一二后台变化三', 5000, root, undefined, doc.fileName);
    expect(pendingWritingEdits(93001).reduce((sum, edit) => sum + edit.added, 0)).toBe(1);
    // Closing removes store records before the controller receives its final event.
    discardWritingEdits(93001);
    state.openFiles = [];
    const oldRoot = root;
    state.rootEntry = { kind: 'directory', name: 'Other', path: root.path! + '-other' };
    state.workspaceId = 'other';
    await host.flushActivity!(doc, { start: 4000, end: 6000 });
    expect(pendingWritingEdits(93001)).toEqual([]);
    const native = backend(format);
    await native.initialize();
    try {
      const nativeId = (await native.getUuidByPath('chapter.md'))!;
      const metadata = await native.loadFileMetadata(nativeId);
      expect(metadata?.writingStats).toMatchObject({
        totalMillis: 5000, charsAdded: 3, sessionsCount: 2,
        sessions: [interval, { start: 4000, end: 6000 }],
      });
      expect(Object.values((await readTrackingDatabase(oldRoot)).snapshot.files)).toHaveLength(1);
    } finally { await native.close(); subscription.dispose(); host.dispose(); }
  });
  it('preserves original UUID, stats and unknown fields and suppresses repeated crossings across hosts', async () => {
    await writeProjectText(
      root,
      '.vscode/settings.json',
      JSON.stringify({ 'AndreaNovelHelper.database.backend': format }),
    );
    await writeProjectText(root, 'chapter.md', '一二');
    const native = backend(format);
    await native.initialize();
    const metadata = {
      uuid,
      filePath: document().fileName,
      fileName: 'chapter.md',
      fileExtension: '.md',
      size: 6,
      mtime: 0,
      hash: '',
      createdAt: 0,
      updatedAt: 0,
      lastTrackedAt: 0,
      future: { keep: true },
      writingStats: {
        totalMillis: 60000,
        charsAdded: 40,
        charsDeleted: 3,
        lastActiveTime: 1000,
        sessionsCount: 1,
        averageCPM: 40,
        achievedMilestones: [2],
        future: 'keep',
        buckets: [{ start: 0, end: 60000, charsAdded: 40 }],
        sessions: [{ start: 0, end: 60000 }],
      },
    };
    await native.saveFileMetadata(uuid, metadata);
    await native.savePathMapping(document().fileName, uuid);
    await native.saveIndex({ version: '1.0.0+idx1' });
    await native.close();
    const first = createAnhWritingStatsHost(),
      second = createAnhWritingStatsHost();
    expect(await first.readStats(document())).toMatchObject({
      totalMillis: 60000,
      charsAdded: 40,
      sessions: metadata.writingStats.sessions,
    });
    expect(await first.recordMilestones(document(), 1, 6, [2, 5], () => true)).toEqual([5]);
    expect(await second.recordMilestones(document(), 1, 6, [2, 5], () => true)).toEqual([]);
    await native.initialize();
    try {
      const after = (await native.loadFileMetadata(uuid)) as TrackedFile;
      expect(after.future).toEqual({ keep: true });
      expect(after.writingStats).toMatchObject({
        ...metadata.writingStats,
        achievedMilestones: [2, 5],
      });
      expect(await native.getUuidByPath(document().fileName)).toBe(uuid);
    } finally {
      await native.close();
      first.dispose();
      second.dispose();
    }
  });
});
it('uses Code gitignore and wcignore semantics and creates no identity for ignored or canceled crossings', async () => {
  await writeProjectText(root, 'chapter.md', '一二');
  await writeProjectText(root, '.wcignore', '"chapter.md" # 注释\n');
  state.respect = true;
  const host = createAnhWritingStatsHost();
  expect((await host.readStats(document())).ignored).toBe(true);
  expect(await host.recordMilestones(document(), 1, 6, [2, 5], () => true)).toEqual([]);
  expect(Object.keys((await readTrackingDatabase(root)).snapshot.files)).toEqual([]);
  state.respect = false;
  expect(await host.recordMilestones(document(), 1, 6, [2, 5], () => false)).toEqual([]);
  await writeProjectText(root, '.wcignore', '');
  await writeProjectText(root, '.gitignore', '*.md\n!chapter.md\n');
  state.respect = true;
  expect((await host.readStats(document())).ignored).toBeUndefined();
  await writeProjectText(root, '.gitignore', '*.md');
  expect((await host.readStats(document())).ignored).toBe(true);
  host.dispose();
});
it('rejects queued work after switching roots and late reads after unload', async () => {
  await writeProjectText(root, 'chapter.md', '一二');
  const host = createAnhWritingStatsHost();
  let release!: () => void;
  const gate = withWorkspaceMutation(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  await vi.waitFor(() => expect(release).toBeDefined());
  const request = host.recordMilestones(document(), 1, 6, [2, 5], () => true);
  const rejected = expect(request).rejects.toThrow('工作区已失效');
  state.workspaceId = 'other';
  release();
  await gate;
  await rejected;
  expect(Object.keys((await readTrackingDatabase(root)).snapshot.files)).toEqual([]);
  host.dispose();
  await expect(host.readStats(document())).rejects.toThrow('工作区已失效');
});
