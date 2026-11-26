import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPinia, setActivePinia } from 'pinia';
import type * as vscode from 'vscode';
import { useWorkspaceStore } from '../src/stores/workspace';
import { registerAnhWritingActivity, pendingWritingEdits, acknowledgeWritingEdits, discardWritingEdits } from '../src/anh/writingActivityRecorder';
import { claimWritingActivity } from '../src/anh/writingActivityOwnership';
import { createAnhWritingStatsHost } from '../src/anh/writingStats';
import { codeConfiguration } from '../src/services/codeConfiguration';
import { readTrackingDatabase } from '../src/services/trackingDatabase';
import { writeProjectText } from '../src/services/projectCompatibility';
import type { FsEntry } from '../src/services/filesystem';
import { workspaceDocumentContentChanging } from '../src/services/codeDocumentSignals';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { codeConfigurationRegistry } from '../src/services/codeConfigurationRegistry';

vi.mock('src/services/storage', () => ({ storage: {
  get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve(),
} }));
vi.mock('src/services/workspaceState', () => ({ readWorkspaceState: () => Promise.resolve(null), saveWorkspaceState: () => Promise.resolve() }));
vi.mock('src/services/codeApi', () => ({ workspace: { getWorkspaceFolder: () => ({ uri: {} }) } }));

const store = useWorkspaceStore();
let root: FsEntry;
let subscriptions: { dispose(): void }[];
const documents = new Set<number>();
beforeEach(async () => {
  setActivePinia(createPinia());
  root = { kind: 'directory', name: 'Book', path: await mkdtemp(join(tmpdir(), 'anh-store-activity-')) };
  store.state.openFiles = []; store.state.currentFile = null; store.state.workspaceId = root.path!;
  store.setRootEntry(root); store.restoreEditorGroups(); subscriptions = [];
  await codeConfiguration.load(root);
});
afterEach(async () => {
  for (const subscription of subscriptions.reverse()) subscription.dispose();
  for (const uid of documents) { acknowledgeWritingEdits(uid, pendingWritingEdits(uid).length); discardWritingEdits(uid); }
  documents.clear();
  for (const file of [...store.state.openFiles]) store.closeFile(file.path);
  store.setRootEntry(null); vi.useRealTimers();
  await rm(root.path!, { recursive: true, force: true });
});
function open(name = '正文.md', content = '') {
  store.upsertAndFocus({ name, path: join(root.path!, name), content, savedContent: content });
  const file = store.state.currentFile!; documents.add(file.uid); return file;
}
const totalAdded = (uid: number) => pendingWritingEdits(uid).reduce((sum, edit) => sum + edit.added, 0);

it('emits a neutral canonical change while standalone editing does not create ANH queues or composition timers', () => {
  vi.useFakeTimers();
  const file = open(); const changed = vi.fn(); subscriptions.push(workspaceDocumentContentChanging.event(changed));
  store.updateFileContent(file.uid, '你好', [{ text: '你好', rangeLength: 0 }]);
  expect(changed).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledWith(expect.objectContaining({ file, before: '', after: '你好', root: store.state.rootEntry,
    changes: [{ text: '你好', rangeLength: 0 }] }));
  vi.advanceTimersByTime(1000);
  expect(pendingWritingEdits(file.uid)).toEqual([]);
});

it('shares one recorder across repeated mounts and split views, retains IME rules and closes only the final tab', () => {
  vi.useFakeTimers();
  const file = open(), firstGroup = store.state.editorGroups.activeGroupId;
  const first = registerAnhWritingActivity(), second = registerAnhWritingActivity(); subscriptions.push(first, second);
  const secondGroup = store.splitEditorGroup(firstGroup, 'right')!;
  store.updateFileContent(file.uid, 'n'); vi.advanceTimersByTime(50);
  store.updateFileContent(file.uid, 'ni'); vi.advanceTimersByTime(50);
  store.updateFileContent(file.uid, '你'); vi.advanceTimersByTime(350);
  expect(totalAdded(file.uid)).toBe(1);
  first.dispose(); first.dispose();
  store.closeEditorTab(firstGroup, file.uid);
  store.updateFileContent(file.uid, '你好');
  expect(totalAdded(file.uid)).toBe(2);
  store.closeEditorTab(secondGroup, file.uid); vi.advanceTimersByTime(1000);
  expect(pendingWritingEdits(file.uid)).toEqual([]);
});

it('retires old scopes on unload, skips input during the gap and uses the current buffer as the new baseline', () => {
  vi.useFakeTimers(); const file = open();
  const first = registerAnhWritingActivity(); subscriptions.push(first);
  store.updateFileContent(file.uid, '你'); expect(totalAdded(file.uid)).toBe(1);
  first.dispose(); store.updateFileContent(file.uid, '你好'); vi.advanceTimersByTime(1000);
  expect(pendingWritingEdits(file.uid)).toEqual([]);
  subscriptions.push(registerAnhWritingActivity());
  store.updateFileContent(file.uid, '你好我'); expect(totalAdded(file.uid)).toBe(1);
});

it('retains Code manifest legacy paste defaults when a newline and Chinese typing share one debounce batch', async () => {
  vi.useFakeTimers();
  subscriptions.push(codeConfigurationRegistry.registerManifest('activity-defaults-test', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
  subscriptions.push(registerAnhWritingActivity());
  const initial = '# 手机灵感\n\n回家继续写作。\n', file = open('正文.md', initial);
  let text = initial;
  for (const character of '\n安娜走进书店。') {
    store.updateFileContent(file.uid, text + character, [{ text: character, rangeLength: 0 }]);
    text += character;
  }
  // Code's legacy default false subtracts the newline's paste delta from six words.
  expect(totalAdded(file.uid)).toBe(5);
  acknowledgeWritingEdits(file.uid, pendingWritingEdits(file.uid).length);
  await codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats', { root }).update('includePaste', true);
  for (const character of '\n安娜走进书店。') {
    store.updateFileContent(file.uid, text + character, [{ text: character, rangeLength: 0 }]);
    text += character;
  }
  expect(totalAdded(file.uid)).toBe(6);
});

it('routes by captured workspace root and excludes settings, images, webviews and provider resources', () => {
  const old = registerAnhWritingActivity(); subscriptions.push(old);
  const other: FsEntry = { kind: 'directory', name: 'Other', path: root.path! + '/other' };
  store.setRootEntry(other);
  store.upsertAndFocus({ name: '另一个.md', path: other.path! + '/另一个.md', content: '', savedContent: '' });
  const file = store.state.currentFile!; documents.add(file.uid);
  store.updateFileContent(file.uid, '甲'); expect(pendingWritingEdits(file.uid)).toEqual([]);
  subscriptions.push(registerAnhWritingActivity());
  store.updateFileContent(file.uid, '甲乙'); expect(totalAdded(file.uid)).toBe(1);
  old.dispose();
  for (const flags of [{ isSettings: true }, { isImage: true }, { webviewId: 'panel' }, { resourceUri: 'custom:/document' }]) {
    store.upsertAndFocus({ name: '特殊', path: `${other.path}/特殊-${documents.size}`, content: '', savedContent: '', ...flags });
    const special = store.state.currentFile!; documents.add(special.uid);
    store.updateFileContent(special.uid, '忽略此视图'); expect(pendingWritingEdits(special.uid)).toEqual([]);
  }
});

describe.each(['json', 'sqlite'] as const)('Code %s captured session', format => {
  it('drains the final composed edit after the last tab closes, without replaying a completed interval', async () => {
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await codeConfiguration.load(root, true); await writeProjectText(root, '正文.md', '你');
    const file = open(); subscriptions.push(registerAnhWritingActivity());
    const host = createAnhWritingStatsHost(); subscriptions.push(host);
    const doc = { fileName: file.path, uri: { scheme: 'file', fsPath: file.path }, isClosed: false, languageId: 'markdown' } as vscode.TextDocument;
    host.setActivityContext!(doc, true);
    store.updateFileContent(file.uid, 'n'); store.updateFileContent(file.uid, 'ni'); store.updateFileContent(file.uid, '你');
    store.closeFile(file.path);
    expect(totalAdded(file.uid)).toBe(1);
    const interval = { start: 1000, end: 4000 };
    await host.flushActivity!(doc, interval); await host.flushActivity!(doc, interval);
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.files[snapshot.pathMappings['正文.md']!]!.writingStats).toMatchObject({ charsAdded: 1, sessionsCount: 1, totalMillis: 3000 });
    expect(pendingWritingEdits(file.uid)).toEqual([]);
  });
});

it('retains pending managed activity when its recorder unloads so the captured session can still drain it', () => {
  vi.useFakeTimers(); const file = open();
  subscriptions.push(claimWritingActivity(root, () => true));
  const recorder = registerAnhWritingActivity(); subscriptions.push(recorder);
  store.updateFileContent(file.uid, '你'); recorder.dispose();
  store.updateFileContent(file.uid, '你好'); vi.advanceTimersByTime(1000);
  expect(totalAdded(file.uid)).toBe(1);
});
