import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import type { PersistedWorkspaceState } from '../src/services/workspaceState';
const io = vi.hoisted(() => ({
  read: vi.fn(),
  platform: vi.fn(),
  blob: vi.fn(),
  saved: vi.fn(),
  load: vi.fn(),
  values: new Map<string, unknown>(),
  record: vi.fn(),
  discard: vi.fn(),
}));
vi.mock('src/services/filesystem', () => ({
  default: { readText: io.read, getPlatform: io.platform, getBlob: io.blob },
}));
vi.mock('src/services/storage', () => ({
  storage: {
    get: (key: string) => Promise.resolve(io.values.get(key)),
    set: (key: string, value: unknown) => {
      io.values.set(key, value); return Promise.resolve();
    },
    remove: vi.fn(),
  },
}));
vi.mock('src/services/workspaceState', () => ({
  readWorkspaceState: io.load,
  saveWorkspaceState: io.saved,
}));
vi.mock('monaco-editor', () => ({
  languages: { getLanguages: () => [{ id: 'markdown' }, { id: 'plaintext' }], register: vi.fn() },
  Uri: { parse: (value: string) => value },
  editor: {
    createModel: vi.fn((initial: string) => {
      let text = initial,
        disposed = false;
      return {
        getValue: () => text,
        getFullModelRange: () => ({}),
        pushStackElement: () => {},
        pushEditOperations: (_selection: unknown, edits: { text: string }[]) => { text = edits[0]!.text; },
        setValue: vi.fn((value: string) => {
          text = value;
        }),
        dispose: vi.fn(() => {
          disposed = true;
        }),
        isDisposed: () => disposed,
      };
    }),
  },
}));
import { workspaceDocumentContentChanging, workspaceDocumentClosed } from '../src/services/codeDocumentSignals';
import { useWorkspaceStore } from '../src/stores/workspace';
import { useSettingsStore } from '../src/stores/settings';
import {
  groupIds,
  layoutGeometry,
  minimumLayoutSize,
  removeLayoutGroup,
  setLayoutRatio,
  splitLayout,
  type EditorLayoutNode,
} from '../src/services/editorGroupLayout';
import { getMonacoDocument } from '../src/services/monacoDocuments';
import {
  invokeEditorCommand,
  registerEditorCommands,
  unregisterEditorCommands,
} from '../src/services/editorCommands';
const store = useWorkspaceStore();
let signalSubscriptions: { dispose(): void }[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  setActivePinia(createPinia());
  store.state.workspaceId = '';
  store.state.openFiles = [];
  store.state.currentFile = null;
  store.setRootHandle(null);
  store.setRootEntry(null);
  store.restoreEditorGroups();
  io.values.clear();
  io.load.mockReset();
  io.saved.mockReset();
  io.record.mockReset();
  signalSubscriptions = [workspaceDocumentContentChanging.event(io.record), workspaceDocumentClosed.event(event => io.discard(event.file.uid))];
  io.discard.mockReset();
  io.platform.mockReturnValue('node');
  io.read.mockResolvedValue('disk');
});
afterEach(async () => {
  for (const subscription of signalSubscriptions) subscription.dispose();
  store.state.openFiles = [];
  store.state.workspaceId = '';
  await nextTick();
  vi.clearAllTimers();
  vi.useRealTimers();
});
function open(path = 'a.md') {
  store.upsertAndFocus({ path, name: path, content: 'disk', savedContent: 'disk' });
  return store.state.currentFile!;
}
const currentGroup = () => store.state.editorGroups.activeGroupId;

describe('recursive editor layout', () => {
  it('supports mixed nested splits beyond four panes without overlapping or losing area', () => {
    let root: EditorLayoutNode = { kind: 'group', id: 'a' };
    for (let i = 0; i < 7; i++)
      root = splitLayout(root, i ? `g${i - 1}` : 'a', `g${i}`, `s${i}`, i % 2 ? 'down' : 'right');
    setLayoutRatio(root, 's0', 0.3);
    const { groups, dividers } = layoutGeometry(root);
    expect(groups).toHaveLength(8);
    expect(dividers).toHaveLength(7);
    expect(
      groups.reduce((sum, group) => sum + group.rect.width * group.rect.height, 0),
    ).toBeCloseTo(1);
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i]!.rect,
          b = groups[j]!.rect;
        const intersection =
          Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        expect(intersection).toBeCloseTo(0);
      }
    const minimum = minimumLayoutSize(root);
    for (const { rect } of groups) {
      expect(rect.width * minimum.width).toBeGreaterThanOrEqual(239.99);
      expect(rect.height * minimum.height).toBeGreaterThanOrEqual(179.99);
    }
  });
  it('collapses removed branches and constrains divider values', () => {
    const root = splitLayout({ kind: 'group', id: 'a' }, 'a', 'b', 's', 'up');
    setLayoutRatio(root, 's', 0);
    expect(root.kind === 'split' && root.ratio).toBe(0.08);
    setLayoutRatio(root, 's', NaN);
    expect(root.kind === 'split' && root.ratio).toBe(0.08);
    expect(groupIds(root)).toEqual(['b', 'a']);
    expect(removeLayoutGroup(root, 'a')).toEqual({ kind: 'group', id: 'b' });
  });
});
describe('tab groups and document ownership', () => {
  it('ignores stale close requests for tabs that do not belong to the group', () => {
    const file = open(),
      first = currentGroup();
    const empty = store.splitEditorGroup(first, 'down', false)!;
    store.closeEditorTab(empty, file.uid);
    expect(store.state.openFiles).toHaveLength(1);
    expect(store.getGroupFiles(first)[0]!.uid).toBe(file.uid);
  });
  it('restores an active empty group without selecting a document from another group', () => {
    const file = open(),
      first = currentGroup();
    const empty = store.splitEditorGroup(first, 'right', false)!;
    const persisted = store.serializeEditorGroups();
    store.state.currentFile = file;
    store.restoreEditorGroups(persisted);
    expect(currentGroup()).toBe(empty);
    expect(store.state.currentFile).toBeNull();
    expect(store.state.editorGroups.groups[empty]!.activeFileUid).toBeNull();
    expect(store.getGroupFiles(first)).toHaveLength(1);
  });
  it('shares a document but keeps view identity, cursor and editor mode per tab', () => {
    const document = open(),
      first = currentGroup();
    const a = store.getGroupFiles(first)[0]!;
    a.viewState = { cursor: 10 };
    a.editorMode = 'monaco';
    const second = store.splitEditorGroup(first, 'right')!,
      b = store.getGroupFiles(second)[0]!;
    expect(b.uid).toBe(a.uid);
    expect(b.editorInstanceId).not.toBe(a.editorInstanceId);
    expect(b.viewState).toEqual({ cursor: 10 });
    b.viewState = { cursor: 40 };
    b.editorMode = 'milkdown';
    store.updateFileContent(b.uid, 'shared draft');
    store.updateFileContent(a.uid, 'shared draft');
    expect(a.content).toBe('shared draft');
    expect(document.content).toBe('shared draft');
    expect(a.viewState).toEqual({ cursor: 10 });
    expect(a.editorMode).toBe('monaco');
    expect(b.editorMode).toBe('milkdown');
    expect(io.record).toHaveBeenCalledTimes(1);
    store.markFileSaved(b, 'shared draft');
    expect(a.savedContent).toBe('shared draft');
  });
  it('preserves a dirty document when one of its tabs closes and collapses the empty group', () => {
    const document = open(),
      first = currentGroup();
    const second = store.splitEditorGroup(first, 'down')!;
    store.updateFileContent(document.uid, 'draft');
    store.closeEditorTab(first, document.uid);
    expect(groupIds(store.state.editorGroups.root)).toEqual([second]);
    expect(store.state.currentFile?.content).toBe('draft');
    expect(io.discard).not.toHaveBeenCalled();
    store.closeEditorTab(second, document.uid);
    expect(store.state.openFiles).toEqual([]);
    expect(io.discard).toHaveBeenCalledWith(document.uid);
  });
  it('moves, copies, deduplicates and reorders tabs, merging groups without losing drafts', () => {
    const a = open('a.md'),
      first = currentGroup(),
      b = open('b.md'),
      c = open('c.md');
    const second = store.splitEditorGroup(first, 'right', false)!;
    store.moveEditorTab(a.uid, first, second, true);
    store.moveEditorTab(a.uid, first, second, true);
    expect(store.getGroupFiles(second)).toHaveLength(1);
    expect(store.getGroupFiles(first)).toHaveLength(3);
    store.moveEditorTab(c.uid, first, first, false, 0);
    expect(store.getGroupFiles(first).map((file) => file.path)).toEqual(['c.md', 'a.md', 'b.md']);
    store.updateFileContent(b.uid, 'draft');
    store.joinEditorGroup(first, second);
    expect(groupIds(store.state.editorGroups.root)).toEqual([second]);
    expect(store.getGroupFiles(second).map((file) => file.path)).toEqual(['a.md', 'c.md', 'b.md']);
    expect(store.getGroupFiles(second)[2]!.content).toBe('draft');
  });
  it('routes clipboard commands to each tab and leaves its sibling registered after closing', async () => {
    const first = vi.fn(),
      second = vi.fn();
    registerEditorCommands('same.md', { copy: first }, 100);
    registerEditorCommands('same.md', { copy: second }, 101);
    await invokeEditorCommand('same.md', 'copy', 100);
    unregisterEditorCommands('same.md', 100);
    expect((await invokeEditorCommand('same.md', 'copy', 101)).ok).toBe(true);
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    unregisterEditorCommands('same.md', 101);
  });
  it('restores layout and per-tab state by path, supports legacy sessions and rejects invalid layouts', () => {
    const a = open(),
      first = currentGroup();
    store.getGroupFiles(first)[0]!.viewState = { cursor: 4 };
    const second = store.splitEditorGroup(first, 'down')!;
    store.getGroupFiles(second)[0]!.viewState = { cursor: 40 };
    const saved = store.serializeEditorGroups(),
      oldInstance = store.getGroupFiles(first)[0]!.editorInstanceId;
    store.state.openFiles = [{ ...a, uid: 999 }];
    store.restoreEditorGroups(saved);
    expect(store.getGroupFiles(first)[0]!.uid).toBe(999);
    expect(store.getGroupFiles(first)[0]!.editorInstanceId).not.toBe(oldInstance);
    expect(store.getGroupFiles(second)[0]!.viewState).toEqual({ cursor: 40 });
    expect(currentGroup()).toBe(second);
    if (saved.root.kind === 'split') {
      store.resizeEditorSplit(saved.root.id, 0.3);
      expect(saved.root.ratio).toBe(0.5);
    }
    store.restoreEditorGroups({
      ...saved,
      root: {
        kind: 'split',
        id: 'bad',
        axis: 'horizontal',
        ratio: NaN,
        first: saved.root,
        second: saved.root,
      },
    });
    expect(groupIds(store.state.editorGroups.root)).toHaveLength(1);
    expect(store.getGroupFiles(currentGroup())[0]!.uid).toBe(999);
    store.restoreEditorGroups();
    expect(store.getGroupFiles(currentGroup())).toHaveLength(1);
  });
  it('protects visible documents in every group from tab garbage collection', () => {
    const a = open(),
      first = currentGroup(),
      second = store.splitEditorGroup(first, 'right', false)!;
    const b = open('b.md');
    a.lastAccessTime = 0;
    b.lastAccessTime = 0;
    const hidden = open('hidden.md');
    hidden.lastAccessTime = 0;
    store.setActiveFile(b.path, second);
    const settings = useSettingsStore();
    settings.tabs.enableGC = true;
    settings.tabs.maxCachedTabs = 1;
    store.performGC();
    expect(a.isUnloaded).toBe(false);
    expect(b.isUnloaded).toBe(false);
    expect(hidden.isUnloaded).toBe(true);
    expect(store.getGroupFiles(second)).toHaveLength(2);
  });
});
describe('document model lifetime', () => {
  it('reuses the same Monaco model without resetting undo across views, and disposes only on the last close', async () => {
    open();
    const first = currentGroup(),
      a = store.getGroupFiles(first)[0]!;
    const model = getMonacoDocument(a, 'markdown'),
      second = store.splitEditorGroup(first, 'right')!;
    const sibling = getMonacoDocument(store.getGroupFiles(second)[0]!, 'markdown');
    expect(sibling).toBe(model);
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Inspect the Monaco mock spy without invoking it.
    expect(model.setValue).not.toHaveBeenCalled();
    store.closeEditorTab(first, a.uid);
    await nextTick();
    expect(model.isDisposed()).toBe(false);
    store.closeEditorTab(second, a.uid);
    await nextTick();
    expect(model.isDisposed()).toBe(true);
  });
  it('updates a retained model after external edits while no view is mounted', () => {
    const file = open(),
      model = getMonacoDocument(file, 'markdown');
    store.updateFileContent(file.uid, 'changed in rich text');
    expect(getMonacoDocument(file, 'markdown')).toBe(model);
    expect(model.getValue()).toBe('changed in rich text');
  });
});
describe('persisted draft restoration', () => {
  it.each(['node', 'capacitor', 'web'])(
    'preserves a draft and empty save baseline on %s, resets groups on workspace switch',
    async (platform) => {
      io.platform.mockReturnValue(platform);
      io.blob.mockResolvedValue(new Blob(['disk changed'], { type: 'text/plain' }));
      store.state.workspaceId = 'workspace';
      const root = {
        kind: 'directory' as const,
        name: 'root',
        getDirectoryHandle: vi.fn(),
        getFileHandle: vi.fn().mockResolvedValue({
          kind: 'file',
          getFile: () => Promise.resolve(new Blob(['disk changed'], { type: 'text/plain' })),
        }),
      };
      if (platform === 'web') store.setRootHandle(root as unknown as FileSystemDirectoryHandle);
      const file = open();
      file.savedContent = '';
      store.updateFileContent(file.uid, 'my draft');
      const first = currentGroup();
      store.splitEditorGroup(first, 'right');
      await vi.advanceTimersByTimeAsync(160);
      const persisted = io.saved.mock.calls.at(-1)?.[1] as PersistedWorkspaceState;
      expect(persisted.openFiles[0]!.savedContentKey).toBeDefined();
      io.load.mockImplementation((id: string) => (id === 'workspace' ? persisted : null));
      await store.switchWorkspace('other');
      expect(store.state.openFiles).toHaveLength(0);
      expect(groupIds(store.state.editorGroups.root)).toHaveLength(1);
      await store.switchWorkspace('workspace');
      expect(store.state.currentFile?.content).toBe('my draft');
      expect(store.state.currentFile?.savedContent).toBe('');
      expect(groupIds(store.state.editorGroups.root)).toHaveLength(2);
    },
  );
});
