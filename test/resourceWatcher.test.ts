import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const control = vi.hoisted(() => ({
  watchers: [] as { pattern: vscode.GlobPattern; created: vscode.EventEmitter<vscode.Uri>; changed: vscode.EventEmitter<vscode.Uri>; deleted: vscode.EventEmitter<vscode.Uri>; dispose: ReturnType<typeof vi.fn> }[],
  config: undefined as vscode.EventEmitter<vscode.ConfigurationChangeEvent> | undefined,
}));
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable } = await import('@anh/compat-core');
  return { EventEmitter, Disposable, workspace: {
    createFileSystemWatcher: (pattern: vscode.GlobPattern) => {
      const watcher = { pattern, created: new EventEmitter<vscode.Uri>(), changed: new EventEmitter<vscode.Uri>(), deleted: new EventEmitter<vscode.Uri>(), dispose: vi.fn() };
      control.watchers.push(watcher);
      return { onDidCreate: watcher.created.event, onDidChange: watcher.changed.event, onDidDelete: watcher.deleted.event, dispose: watcher.dispose };
    },
    onDidChangeConfiguration: (callback: (event: vscode.ConfigurationChangeEvent) => void) => {
      control.config ??= new EventEmitter<vscode.ConfigurationChangeEvent>(); return control.config.event(callback);
    },
  } };
});
import { watchResourceChanges } from '../../andrea-novel-helper/src/utils/watchResourceChanges';
const owned: vscode.Disposable[] = [];
beforeEach(() => { vi.useFakeTimers(); control.watchers = []; control.config = undefined; });
afterEach(() => { owned.splice(0).forEach(item => item.dispose()); control.config?.dispose(); vi.useRealTimers(); });
function fixture(overrides: Partial<Parameters<typeof watchResourceChanges>[0]> = {}) {
  const refresh = vi.fn().mockResolvedValue(undefined), report = vi.fn();
  const item = watchResourceChanges({ pattern: () => '**/*.js', refresh, report, ...overrides }); owned.push(item);
  return { item, refresh, report };
}
const uri = {} as vscode.Uri;
describe('Code-owned watched resource refresh policy', () => {
  it('coalesces create/change/delete bursts and serializes refreshes arriving during disk reads', async () => {
    let release: (() => void) | undefined;
    const { refresh } = fixture();
    refresh.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const watcher = control.watchers[0]!;
    watcher.created.fire(uri); watcher.changed.fire(uri); watcher.deleted.fire(uri);
    await vi.advanceTimersByTimeAsync(200); expect(refresh).toHaveBeenCalledOnce();
    watcher.changed.fire(uri); watcher.changed.fire(uri); await vi.advanceTimersByTimeAsync(200);
    expect(refresh).toHaveBeenCalledOnce(); release!(); await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
  it('rebinds configured roots, rejects stale watcher callbacks, and cancels pending work on dispose', async () => {
    let root = 'old';
    const { item, refresh } = fixture({ pattern: () => root + '/*.js', configuration: ['anh.scripts.root'] });
    const old = control.watchers[0]!;
    root = 'new'; control.config!.fire({ affectsConfiguration: key => key === 'anh.scripts.root' });
    expect(old.dispose).toHaveBeenCalledOnce(); expect(control.watchers[1]!.pattern).toBe('new/*.js');
    await vi.advanceTimersByTimeAsync(200); expect(refresh).toHaveBeenCalledOnce(); refresh.mockClear();
    old.changed.fire(uri); await vi.advanceTimersByTimeAsync(200); expect(refresh).not.toHaveBeenCalled();
    control.watchers[1]!.created.fire(uri); item.dispose(); await vi.advanceTimersByTimeAsync(200); expect(refresh).not.toHaveBeenCalled();
  });
  it('reports a failed refresh and recovers on the next disk event', async () => {
    const { refresh, report } = fixture(); refresh.mockRejectedValueOnce(new Error('read failed'));
    control.watchers[0]!.changed.fire(uri); await vi.advanceTimersByTimeAsync(200); expect(report).toHaveBeenCalledOnce();
    control.watchers[0]!.changed.fire(uri); await vi.advanceTimersByTimeAsync(200); expect(refresh).toHaveBeenCalledTimes(2);
  });
  it('ignores events and errors after its owning extension session expires', async () => {
    let current = true, reject: ((error: Error) => void) | undefined;
    const { refresh, report } = fixture({ current: () => current });
    refresh.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    control.watchers[0]!.changed.fire(uri); await vi.advanceTimersByTimeAsync(200);
    current = false; reject!(new Error('late read')); control.watchers[0]!.created.fire(uri);
    await vi.advanceTimersByTimeAsync(200); expect(report).not.toHaveBeenCalled(); expect(refresh).toHaveBeenCalledOnce();
  });
});
