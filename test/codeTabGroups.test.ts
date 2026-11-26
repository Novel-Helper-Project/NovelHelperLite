import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import type * as vscode from 'vscode';
const io = vi.hoisted(() => ({ prompt: vi.fn(), save: vi.fn() }));
vi.mock('src/services/storage', () => ({
  storage: { get: () => Promise.resolve(null), set: async () => {}, remove: async () => {} },
}));
vi.mock('src/services/workspaceState', () => ({
  readWorkspaceState: () => Promise.resolve(null),
  saveWorkspaceState: async () => {},
}));
vi.mock('src/services/fileTracking', () => ({
  recordWritingEdit: () => {},
  discardWritingEdits: () => {},
}));
vi.mock('src/services/codeWindowUi', () => ({ messageApi: { showWarningMessage: io.prompt } }));
vi.mock('src/services/fileSaver', () => ({ saveFile: io.save }));
vi.mock('monaco-editor', () => ({
  Uri: {
    file: (path: string) => ({ scheme: 'file', fsPath: path, toString: () => `file://${path}` }),
  },
}));
import { useWorkspaceStore, type OpenFile } from '../src/stores/workspace';
import {
  createCodeTabGroups,
  TabInputText,
  TabInputCustom,
  TabInputWebview,
} from '../src/services/codeTabGroups';
const store = useWorkspaceStore();
let instance: ReturnType<typeof createCodeTabGroups>;
beforeEach(() => {
  vi.useFakeTimers();
  setActivePinia(createPinia());
  store.state.openFiles = [];
  store.state.currentFile = null;
  store.state.workspaceId = 'tabs';
  store.restoreEditorGroups();
  io.prompt.mockReset();
  io.save.mockReset();
  instance = createCodeTabGroups();
});
afterEach(() => {
  instance.dispose();
  vi.clearAllTimers();
  vi.useRealTimers();
});
function open(path = '/book/a.md') {
  store.upsertAndFocus({
    path,
    name: path.split('/').at(-1)!,
    content: 'disk',
    savedContent: 'disk',
  });
  return store.state.currentFile!;
}
describe('standard Code tab groups', () => {
  it('asks only for the last dirty split and treats unsaved content as dirty', async () => {
    const file = open();
    delete file.savedContent;
    store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right');
    await nextTick();
    expect(instance.api.all.every((group) => group.activeTab!.isDirty)).toBe(true);
    io.prompt.mockResolvedValueOnce('不保存');
    expect(await instance.api.close([...instance.api.all])).toBe(true);
    expect(io.prompt).toHaveBeenCalledOnce();
    await nextTick();
    expect(store.state.openFiles).toHaveLength(0);
  });
  it('describes each actual split tab with stable identity and its own active/input state', async () => {
    const api = instance.api,
      events: vscode.TabChangeEvent[] = [],
      groupEvents: vscode.TabGroupChangeEvent[] = [];
    api.onDidChangeTabs((event) => events.push(event));
    api.onDidChangeTabGroups((event) => groupEvents.push(event));
    const file = open();
    await nextTick();
    const first = api.activeTabGroup,
      tab = first.activeTab!;
    expect(tab.input).toBeInstanceOf(TabInputText);
    const rightId = store.splitEditorGroup(store.state.editorGroups.activeGroupId, 'right')!;
    await nextTick();
    const right = api.activeTabGroup,
      second = right.activeTab!;
    expect(api.all).toHaveLength(2);
    expect(second).not.toBe(tab);
    expect(first.activeTab).toBe(tab);
    expect(tab.isActive).toBe(true);
    expect(second.isActive).toBe(true);
    expect(first.isActive).toBe(false);
    store.getGroupFiles(rightId)[0]!.editorMode = 'milkdown';
    file.content = 'changed';
    await nextTick();
    expect(right.activeTab).toBe(second);
    expect(second.input).toBeInstanceOf(TabInputCustom);
    expect((second.input as TabInputCustom).viewType).toBe('milkdown');
    expect(tab.input).toBeInstanceOf(TabInputText);
    expect(tab.isDirty && second.isDirty).toBe(true);
    expect(groupEvents.some((event) => event.opened.includes(right))).toBe(true);
    expect(events.some((event) => event.changed.includes(second))).toBe(true);
    expect(await api.close(second, true)).toBe(true);
    await nextTick();
    expect(io.prompt).not.toHaveBeenCalled();
    expect(file.content).toBe('changed');
    expect(api.all).toHaveLength(1);
    expect(await api.close(second)).toBe(false);
    expect(api.all[0]!.activeTab).toBe(tab);
  });
  it('reports source-free settings separately and exposes no invented pin or preview state', async () => {
    const file = open('settings');
    file.isSettings = true;
    await nextTick();
    const tab = instance.api.activeTabGroup.activeTab!;
    expect(tab.input).toBeInstanceOf(TabInputWebview);
    expect(tab.isPinned).toBe(false);
    expect(tab.isPreview).toBe(false);
    expect('uri' in (tab.input as object)).toBe(false);
  });
  it('uses save/discard/cancel for the final dirty view and rejects changed buffers while confirmation is pending', async () => {
    const file = open();
    file.content = 'draft';
    await nextTick();
    const tab = instance.api.activeTabGroup.activeTab!;
    io.prompt.mockResolvedValueOnce('取消');
    expect(await instance.api.close(tab)).toBe(false);
    let answer!: (value: string) => void;
    io.prompt.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        answer = resolve;
      }),
    );
    const pending = instance.api.close(tab);
    file.content = 'new draft';
    answer('不保存');
    expect(await pending).toBe(false);
    expect(store.state.openFiles).toContain(file);
    io.prompt.mockResolvedValueOnce('保存');
    io.save.mockImplementation((file: OpenFile, content: string) => {
      file.savedContent = content;
      return Promise.resolve();
    });
    expect(await instance.api.close(tab)).toBe(true);
    expect(io.save).toHaveBeenCalledWith(file, 'new draft');
    await nextTick();
    expect(store.state.openFiles).toHaveLength(0);
  });
  it('cannot close a different workspace or discard after a failed save, and closes all requested group tabs', async () => {
    const file = open();
    file.content = 'draft';
    await nextTick();
    let answer!: (value: string) => void;
    io.prompt.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        answer = resolve;
      }),
    );
    const pending = instance.api.close(instance.api.activeTabGroup);
    store.state.workspaceId = 'switched';
    answer('不保存');
    expect(await pending).toBe(false);
    expect(store.state.openFiles).toContain(file);
    io.prompt.mockResolvedValueOnce('保存');
    io.save.mockRejectedValueOnce(new Error('disk failed'));
    expect(await instance.api.close(instance.api.activeTabGroup)).toBe(false);
    open('/book/b.md');
    await nextTick();
    io.prompt.mockResolvedValueOnce('不保存');
    expect(await instance.api.close(instance.api.activeTabGroup)).toBe(true);
    await nextTick();
    expect(store.state.openFiles).toHaveLength(0);
  });
});
