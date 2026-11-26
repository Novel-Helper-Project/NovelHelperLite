import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const io = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('src/services/filesystem', () => ({ default: { readText: io.read } }));
vi.mock('src/services/roleHighlight', () => ({ invalidateRoleHighlights: vi.fn() }));
vi.mock('src/services/storage', () => ({
  storage: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
}));
vi.mock('src/services/workspaceState', () => ({
  readWorkspaceState: vi.fn(),
  saveWorkspaceState: vi.fn(),
}));

import { useWorkspaceStore } from '../src/stores/workspace';
import { saveFile } from '../src/services/fileSaver';
const workspace = useWorkspaceStore();
const entry = { kind: 'file' as const, name: 'a.md', path: 'a.md' };
beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  workspace.state.openFiles = [];
  workspace.state.currentFile = null;
  workspace.state.workspaceId = '';
  io.read.mockReset();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('editor save and reload safety', () => {
  it('marks the saved file, retaining later edits and leaving a newly selected tab untouched', async () => {
    let finish!: () => void;
    workspace.upsertAndFocus({
      path: 'a.md',
      name: 'a.md',
      content: 'save this',
      savedContent: 'old',
      onSave: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const a = workspace.state.currentFile!;
    const saving = saveFile(a);
    workspace.updateCurrentContent('typed while saving');
    workspace.upsertAndFocus({
      path: 'b.md',
      name: 'b.md',
      content: 'b unsaved',
      savedContent: 'b old',
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish();
    await saving;
    expect(a.content).toBe('typed while saving');
    expect(a.savedContent).toBe('save this');
    expect(workspace.state.currentFile?.content).toBe('b unsaved');
    expect(workspace.state.currentFile?.savedContent).toBe('b old');
  });

  it('preserves unsaved text when the same file is opened again', () => {
    workspace.upsertAndFocus({
      path: 'a.md',
      name: 'a.md',
      content: 'unsaved',
      savedContent: 'disk',
    });
    workspace.upsertAndFocus({
      path: 'a.md',
      name: 'a.md',
      content: 'new disk',
      savedContent: 'new disk',
    });
    expect(workspace.state.currentFile?.content).toBe('unsaved');
    expect(workspace.state.currentFile?.savedContent).toBe('disk');
  });

  it('skips dirty files and preserves edits typed while a disk reload is pending', async () => {
    workspace.upsertAndFocus({
      path: 'a.md',
      name: 'a.md',
      content: 'unsaved',
      savedContent: 'disk',
      fsEntry: entry,
    });
    await workspace.reloadWorkspaceFilesFromDisk();
    expect(io.read).not.toHaveBeenCalled();
    workspace.markFileSaved(workspace.state.currentFile!, 'unsaved');
    let finish!: (text: string) => void;
    io.read.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const reload = workspace.reloadWorkspaceFilesFromDisk();
    workspace.updateCurrentContent('new typing');
    finish('disk changed');
    await reload;
    expect(workspace.state.currentFile?.content).toBe('new typing');
    expect(workspace.state.currentFile?.savedContent).toBe('unsaved');
  });
});
