import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createPinia, setActivePinia } from 'pinia';
vi.mock('src/services/roleHighlight', () => ({ invalidateRoleHighlights: vi.fn() }));
vi.mock('src/services/storage', () => ({ storage: { get: vi.fn(() => Promise.resolve(null)), set: vi.fn(() => Promise.resolve()), remove: vi.fn(() => Promise.resolve()) } }));
vi.mock('src/services/workspaceState', () => ({ readWorkspaceState: vi.fn(), saveWorkspaceState: vi.fn() }));
import { useWorkspaceStore } from '../src/stores/workspace';
import { saveFile } from '../src/services/fileSaver';
import { moveTrackedEntry, pendingWritingEdits } from '../src/services/fileTracking';
import { readTrackingDatabase } from '../src/services/trackingDatabase';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import { writeProjectText } from '../src/services/projectCompatibility';
import type { FsEntry } from '../src/services/filesystem';
import { codeConfiguration } from '../src/services/codeConfiguration';
import { codeDocumentSaved } from '../src/services/codeDocumentSignals';
import { writingStatsCommitted } from '../src/anh/writingActivityOwnership';
import { registerAnhWritingActivity } from '../src/anh/writingActivityRecorder';
import { registerAnhDocumentSave } from '../src/anh/documentSave';
import Fs from '../src/services/filesystem';
import type { DatabaseConfig, IDatabaseBackend } from '@anh/compat-core';

const workspace = useWorkspaceStore();
let root: FsEntry;
let saveRegistration: ReturnType<typeof registerAnhDocumentSave>;
let activityRegistration: ReturnType<typeof registerAnhWritingActivity>;
beforeEach(async () => {
  setActivePinia(createPinia());
  root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-tracking-save-')) };
  workspace.state.openFiles = []; workspace.state.currentFile = null; workspace.state.workspaceId = '';
  workspace.setRootEntry(root);
  saveRegistration = registerAnhDocumentSave();
  activityRegistration = registerAnhWritingActivity();
});

it('retires an explicitly guarded save while it is queued, preserving disk and unsaved text', async () => {
  const entry = await writeProjectText(root, '脚本保存.md', '磁盘原文');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '手机灵感', savedContent: '磁盘原文', fsEntry: entry });
  const file = workspace.state.currentFile!;
  let release!: () => void, valid = true;
  const hold = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  const saving = saveFile(file, undefined, () => { if (!valid) throw new Error('script retired'); });
  const rejected = expect(saving).rejects.toThrow('script retired');
  valid = false; release(); await hold; await rejected;
  expect(await fs.readFile(entry.path!, 'utf8')).toBe('磁盘原文'); expect(file.content).toBe('手机灵感');
  expect(await fs.readdir(root.path!)).toEqual(['脚本保存.md']);
});

it('emits the ANH commit event after saving the body and committing its tracking statistics', async () => {
  const entry = await writeProjectText(root, 'draft.md', '');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '', savedContent: '', fsEntry: entry });
  const file = workspace.state.currentFile!;
  const order: string[] = [];
  const body = codeDocumentSaved.event(uid => { if (uid === file.uid) order.push('body'); });
  const stats = writingStatsCommitted.event(event => { if (event.path === 'draft.md') order.push('stats'); });
  try {
    workspace.updateCurrentContent('你好');
    await saveFile(file);
    expect(order).toEqual(['body', 'stats']);
    expect(Object.values((await readTrackingDatabase(root)).snapshot.files)[0]?.writingStats?.charsAdded).toBe(2);
    await fs.writeFile(entry.path!, 'external change');
    workspace.updateCurrentContent('你好新内容');
    await expect(saveFile(file)).rejects.toThrow(/其他程序修改/);
    expect(order).toEqual(['body', 'stats']);
  } finally { body.dispose(); stats.dispose(); }
});

it('saves ordinary editor text without an ANH database when no extension save participant is installed', async () => {
  saveRegistration.dispose(); activityRegistration.dispose();
  const entry = await writeProjectText(root, '普通编辑器.md', '原文');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '新文', savedContent: '原文', fsEntry: entry });
  await saveFile(workspace.state.currentFile!);
  expect(await fs.readFile(entry.path!, 'utf8')).toBe('新文');
  expect(await fs.readdir(root.path!)).toEqual(['普通编辑器.md']);
});

it('retires a queued save participant across unload/reload without giving its snapshot to the new registration', async () => {
  const entry = await writeProjectText(root, '排队.md', '');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '', savedContent: '', fsEntry: entry });
  const file = workspace.state.currentFile!;
  let release!: () => void;
  const hold = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  workspace.updateCurrentContent('手机灵感');
  const saving = saveFile(file);
  saveRegistration.dispose(); saveRegistration = registerAnhDocumentSave();
  release(); await hold; await saving;
  expect(await fs.readFile(entry.path!, 'utf8')).toBe('手机灵感');
  expect(await fs.readdir(root.path!)).toEqual(['排队.md']);
  await saveFile(file);
  expect((await readTrackingDatabase(root)).snapshot.pathMappings['排队.md']).toBeTruthy();
});

it('cancels database publication on extension unload while preserving the already saved body', async () => {
  const entry = await writeProjectText(root, '卸载.md', '');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '', savedContent: '', fsEntry: entry });
  const file = workspace.state.currentFile!;
  await saveFile(file);
  const index = path.join(root.path!, 'novel-helper/.anh-fsdb/index.json'), before = await fs.readFile(index);
  const blob = Fs.getBlob.bind(Fs);
  vi.spyOn(Fs, 'getBlob').mockImplementation(async entry => {
    const result = await blob(entry);
    if (entry.name === '卸载.md') saveRegistration.dispose();
    return result;
  });
  workspace.updateCurrentContent('正文仍须保留');
  await expect(saveFile(file)).rejects.toThrow('保存参与扩展已卸载');
  expect(await fs.readFile(entry.path!, 'utf8')).toBe('正文仍须保留');
  expect(await fs.readFile(index)).toEqual(before);
  expect(pendingWritingEdits(file.uid)).toHaveLength(1);
  expect(file.trackingError).toContain('正文已保存');
  vi.restoreAllMocks();
});

describe.each(['json', 'sqlite'] as const)('Code %s automatic save policy', format => {
  it('tracks Code resource extensions, ignores Git/FT/reference resources and reads changed rules on the next save', async () => {
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format, 'AndreaNovelHelper.wordCount.referenceVisibleExtensions': ['tjson5'] }));
    await codeConfiguration.load(root, true);
    await writeProjectText(root, '.gitignore', 'Git草稿.md\n');
    await writeProjectText(root, '.ftignore', '私密.md # 不进入基础追踪\n');
    await writeProjectText(root, '.wcignore', '灵感.MD\n');
    for (const name of ['灵感.MD', '角色.json5', '角色.ojson5', 'Git草稿.md', '私密.md', '参考.tjson5', '普通.json', '旧.markdown']) {
      const entry = await writeProjectText(root, name, '');
      workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '', savedContent: '', fsEntry: entry });
      const file = workspace.state.currentFile!; workspace.updateCurrentContent('手机记录'); await saveFile(file);
      expect(await fs.readFile(entry.path!, 'utf8')).toBe('手机记录');
      expect(pendingWritingEdits(file.uid)).toHaveLength(0);
    }
    const before = (await readTrackingDatabase(root)).snapshot;
    expect(Object.keys(before.pathMappings).sort()).toEqual(['灵感.MD', '角色.json5', '角色.ojson5'].sort());
    expect(before.files[before.pathMappings['灵感.MD']!]!.fileExtension).toBe('.md');
    await writeProjectText(root, '.ftignore', '');
    const entry = await writeProjectText(root, '私密.md', '手机记录');
    workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '手机记录', savedContent: '手机记录', fsEntry: entry });
    workspace.updateCurrentContent('手机记录好'); await saveFile(workspace.state.currentFile!);
    const after = (await readTrackingDatabase(root)).snapshot;
    expect(after.files[after.pathMappings['私密.md']!]!.writingStats?.charsAdded).toBe(1);
    // The real native Code backends must reopen the same identities and resource extension.
    const source = '../../andrea-novel-helper/src/database/';
    const { JSONShardedBackend } = await import(source + 'JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
    const { SQLiteBackend } = await import(source + 'SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
    const config = { backend: format, workspaceRoot: root.path!, sqlite: { enableWAL: false } };
    const backend = format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
    await backend.initialize();
    try {
      const uuid = await backend.getUuidByPath(path.join(root.path!, '角色.json5'));
      expect(uuid).toBe(before.pathMappings['角色.json5']);
      expect((await backend.loadFileMetadata(uuid!))?.fileExtension).toBe('.json5');
    } finally { await backend.close(); }
  });
});
afterEach(async () => {
  saveRegistration.dispose();
  activityRegistration.dispose();
  vi.restoreAllMocks();
  for (const file of [...workspace.state.openFiles]) workspace.closeFile(file.path);
  workspace.setRootEntry(null);
  await fs.rm(root.path!, { recursive: true, force: true });
});

it('saves a renamed document using its new path even with a stale handle and note callback', async () => {
  const entry = await writeProjectText(root, 'before.md', 'old');
  const callback = vi.fn(() => { throw new Error('stale note callback'); });
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: 'old', savedContent: 'old', fsEntry: entry, onSave: callback });
  const file = workspace.state.currentFile!;
  await saveFile(file);
  const initial = await readTrackingDatabase(root);
  const uuid = Object.keys(initial.snapshot.files)[0]!;
  const moved = await moveTrackedEntry(root, entry, root, { newName: 'after.md', sourceParent: root });
  file.path = moved.path!; file.name = moved.name; // Deliberately retain the old FsEntry.
  workspace.updateCurrentContent('new');
  await saveFile(file);
  expect(callback).not.toHaveBeenCalled();
  expect(await fs.readFile(moved.path!, 'utf8')).toBe('new');
  await expect(fs.stat(entry.path!)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(Object.keys((await readTrackingDatabase(root)).snapshot.files)).toEqual([uuid]);
});

it('serializes queued saves without double-counting edits and retains the original workspace', async () => {
  const entry = await writeProjectText(root, 'draft.md', '');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '', savedContent: '', fsEntry: entry });
  const file = workspace.state.currentFile!;
  let release!: () => void;
  const hold = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  workspace.updateCurrentContent('a');
  const first = saveFile(file);
  workspace.updateCurrentContent('ab');
  const second = saveFile(file);
  workspace.setRootEntry({ kind: 'directory', name: 'different', path: root.path! + '/other' });
  release();
  await Promise.all([hold, first, second]);
  expect(await fs.readFile(entry.path!, 'utf8')).toBe('ab');
  const metadata = Object.values((await readTrackingDatabase(root)).snapshot.files)[0]!;
  // Continuing the same ASCII word changes its length, not Code's word total.
  expect(metadata.writingStats?.charsAdded).toBe(1);
});

it('rejects external edits without replacing either disk text or the editor buffer', async () => {
  const entry = await writeProjectText(root, 'draft.md', 'old');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: 'Lite edit', savedContent: 'old', fsEntry: entry });
  const file = workspace.state.currentFile!;
  await fs.writeFile(entry.path!, 'Code edit');
  await expect(saveFile(file)).rejects.toThrow(/其他程序修改/);
  expect(await fs.readFile(entry.path!, 'utf8')).toBe('Code edit');
  expect(file.content).toBe('Lite edit');
});

it('uses the original workspace paste and bucket settings without persisting excluded pastes or canceled composition', async () => {
  await writeProjectText(root, '.vscode/settings.json', JSON.stringify({
    'AndreaNovelHelper.timeStats.includePaste': false,
    'AndreaNovelHelper.timeStats.bucketSizeMs': 10000,
  }));
  await codeConfiguration.load(root, true);
  const entry = await writeProjectText(root, 'draft.md', '');
  workspace.upsertAndFocus({ path: entry.path!, name: entry.name, content: '', savedContent: '', fsEntry: entry });
  const file = workspace.state.currentFile!;
  workspace.updateCurrentContent('新'.repeat(40));
  await saveFile(file);
  let metadata = Object.values((await readTrackingDatabase(root)).snapshot.files)[0]!;
  expect(metadata.writingStats).toBeUndefined();
  workspace.updateCurrentContent(file.content + '好');
  await saveFile(file);
  metadata = Object.values((await readTrackingDatabase(root)).snapshot.files)[0]!;
  expect(metadata.writingStats).toMatchObject({ charsAdded: 1, charsDeleted: 0 });
  expect(metadata.writingStats?.buckets).toEqual([
    expect.objectContaining({ charsAdded: 1 }),
  ]);
  expect(metadata.writingStats!.buckets![0]!.end - metadata.writingStats!.buckets![0]!.start).toBe(10000);
  const composing = await writeProjectText(root, 'composition.md', '');
  workspace.upsertAndFocus({ path: composing.path!, name: composing.name, content: '', savedContent: '', fsEntry: composing });
  workspace.updateCurrentContent('n');
  workspace.updateCurrentContent('');
  await saveFile(workspace.state.currentFile!);
  const canceled = Object.values((await readTrackingDatabase(root)).snapshot.files).find(file => file.fileName === 'composition.md');
  expect(canceled).toBeDefined();
  expect(canceled?.writingStats).toBeUndefined();
});
