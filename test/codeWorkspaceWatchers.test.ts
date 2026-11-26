import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reactive } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FsEntry } from '../src/services/filesystem';
import type * as vscode from 'vscode';
const control = vi.hoisted(() => ({
  store: {} as { state: { rootEntry: FsEntry | null; workspaceId: string } },
  hint: undefined as ((path?: string) => void) | undefined, dispose: vi.fn(), stat: vi.fn(),
  started: vi.fn(), release: undefined as (() => void) | undefined, delayed: false, native: true,
}));
vi.mock('monaco-editor', async () => ({ Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI }));
vi.mock('src/stores/workspace', () => ({ useWorkspaceStore: () => control.store }));
vi.mock('src/services/filesystem', async () => {
  const disk = await import('../src/services/filesystem/adapters/node');
  return { default: { list: disk.list, stat: async (entry: FsEntry) => { const value = await disk.stat(entry); control.stat(entry); return value; } } };
});
vi.mock('src/services/workspaceWatchSignals', () => ({ openWorkspaceWatchSignal: async (_root: FsEntry, hint: (path?: string) => void) => {
  control.started(); control.hint = hint;
  if (control.delayed) await new Promise<void>(resolve => { control.release = resolve; });
  return { native: control.native, dispose: control.dispose };
} }));
import { createWorkspaceFileWatcher } from '../src/services/codeWorkspaceWatchers';
let directory: string;
const subscriptions: vscode.Disposable[] = [];
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'anh-code-watch-'));
  control.store = reactive({ state: { rootEntry: { kind: 'directory', path: directory, name: 'Book' } as FsEntry | null, workspaceId: 'book' } });
  control.stat.mockReset(); control.dispose.mockReset(); control.started.mockReset(); control.delayed = false; control.release = undefined; control.native = true;
});
afterEach(async () => { subscriptions.splice(0).forEach(item => item.dispose()); await rm(directory, { recursive: true, force: true }); });
function watcher(ignoreCreate = false, ignoreChange = false, ignoreDelete = false) {
  const watcher = createWorkspaceFileWatcher(control.store.state.rootEntry, [], '**/*.md', ignoreCreate, ignoreChange, ignoreDelete);
  subscriptions.push(watcher);
  const created = vi.fn(), changed = vi.fn(), deleted = vi.fn();
  subscriptions.push(watcher.onDidCreate(created), watcher.onDidChange(changed), watcher.onDidDelete(deleted));
  return { watcher, created, changed, deleted };
}
describe('Code workspace watcher ownership and native/polling reconciliation', () => {
  it('shares one OS subscription, emits standard URIs and honors each ignore flag without touching dirty buffers', async () => {
    await writeFile(join(directory, 'seed.md'), 'seed');
    const first = watcher(true), second = watcher(false, true, true);
    await vi.waitFor(() => expect(control.stat).toHaveBeenCalledTimes(2));
    await writeFile(join(directory, 'external.md'), 'created'); control.hint!('external.md');
    await vi.waitFor(() => expect(second.created).toHaveBeenCalledOnce());
    expect(first.created).not.toHaveBeenCalled(); expect(control.started).toHaveBeenCalledOnce();
    const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
    expect((second.created.mock.calls[0]![0] as vscode.Uri).toString()).toBe(URI.file(join(directory, 'external.md')).toString());
    await writeFile(join(directory, 'external.md'), 'modified'); control.hint!('external.md');
    await vi.waitFor(() => expect(first.changed).toHaveBeenCalledOnce()); expect(second.changed).not.toHaveBeenCalled();
    await rm(join(directory, 'external.md')); control.hint!('external.md');
    await vi.waitFor(() => expect(first.deleted).toHaveBeenCalledOnce()); expect(second.deleted).not.toHaveBeenCalled();
    first.watcher.dispose(); expect(control.dispose).not.toHaveBeenCalled(); second.watcher.dispose();
    await vi.waitFor(() => expect(control.dispose).toHaveBeenCalledOnce());
  });
  it('reconciles actual Web/fallback disk writes without any native callback', async () => {
    control.native = false;
    await writeFile(join(directory, 'seed.md'), 'seed');
    const host = watcher(); await vi.waitFor(() => expect(control.stat).toHaveBeenCalled());
    await writeFile(join(directory, 'missed.md'), 'missed');
    await vi.waitFor(() => expect(host.created).toHaveBeenCalledOnce(), { timeout: 3000 });
  });
  it.each(['root', 'workspaceId'])('permanently retires listeners after leaving and returning to the same %s', async key => {
    await writeFile(join(directory, 'seed.md'), 'seed');
    const host = watcher(); await vi.waitFor(() => expect(control.stat).toHaveBeenCalled());
    const previousRoot = control.store.state.rootEntry, previousId = control.store.state.workspaceId;
    if (key === 'root') { control.store.state.rootEntry = { ...previousRoot! }; control.store.state.rootEntry = previousRoot; }
    else { control.store.state.workspaceId = 'other'; control.store.state.workspaceId = previousId; }
    await writeFile(join(directory, 'late.md'), 'late'); control.hint!('late.md');
    await vi.waitFor(() => expect(control.dispose).toHaveBeenCalledOnce());
    expect(host.created).not.toHaveBeenCalled(); expect(host.changed).not.toHaveBeenCalled();
  });
  it('closes an OS subscription that starts after its owner was already disposed', async () => {
    control.delayed = true;
    const host = watcher(); await vi.waitFor(() => expect(control.release).toBeTypeOf('function'));
    host.watcher.dispose(); control.release!();
    await vi.waitFor(() => expect(control.dispose).toHaveBeenCalledOnce());
  });
});
