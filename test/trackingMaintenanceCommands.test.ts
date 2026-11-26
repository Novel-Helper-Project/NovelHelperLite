import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter, buildEmptyWritingProjectSummary } from '@anh/compat-core';
import type * as vscode from 'vscode';
const ui = vi.hoisted(() => ({
  handlers: new Map<string, () => Promise<unknown>>(),
  warning: vi.fn(), info: vi.fn(), error: vi.fn(),
  changes: undefined as undefined | { event: vscode.Event<vscode.WorkspaceFoldersChangeEvent> },
}));
vi.mock('src/services/codeApi', async () => {
  const { Disposable } = await import('@anh/compat-core');
  return {
  Disposable,
  ProgressLocation: { Notification: 15 },
  commands: { registerCommand: (id: string, callback: () => Promise<unknown>) => {
    ui.handlers.set(id, callback); return new Disposable(() => { ui.handlers.delete(id); });
  } },
  window: {
    showWarningMessage: ui.warning, showInformationMessage: ui.info, showErrorMessage: ui.error,
    withProgress: (_: unknown, task: (progress: { report(value: unknown): void }) => Promise<unknown>) => task({ report: vi.fn() }),
  },
  workspace: { onDidChangeWorkspaceFolders: (listener: (event: vscode.WorkspaceFoldersChangeEvent) => unknown) => ui.changes!.event(listener) },
  };
});
import { cleanPortableAbsoluteTrackingPaths, registerPortableTrackingMaintenance, type TrackingMaintenanceHost } from '@anh/compat-core/tracking-maintenance';
let changes: EventEmitter<vscode.WorkspaceFoldersChangeEvent>;
beforeEach(() => {
  ui.handlers.clear(); ui.warning.mockReset(); ui.info.mockReset(); ui.error.mockReset();
  changes = new EventEmitter(); ui.changes = changes;
});
function host() {
  return {
    isCurrent: () => true, isInside: value => value.startsWith('/book/'),
    repairPaths: vi.fn(() => Promise.resolve({ scanned: 2, repaired: 1, removed: 0, conflicts: 0, canonicalMappings: 2 })),
    repairSummary: vi.fn(() => Promise.resolve(buildEmptyWritingProjectSummary())),
    readMappings: vi.fn(() => Promise.resolve(new Map([['/book/inside.md', 'a'], ['/outside/old.md', 'b'], ['relative.md', 'c']]))),
    removeMappings: vi.fn((expected: ReadonlyMap<string, string>) => Promise.resolve(expected.size)),
  } satisfies TrackingMaintenanceHost;
}
describe('original maintenance command workflows', () => {
  it('repairs before cleanup, preserves outside mappings by default and counts both operations', async () => {
    const storage = host(), order: string[] = [];
    vi.mocked(storage.repairPaths).mockImplementation(() => { order.push('repair'); return Promise.resolve({ scanned: 2, repaired: 1, removed: 0, conflicts: 0, canonicalMappings: 2 }); });
    vi.mocked(storage.readMappings).mockImplementation(() => { order.push('read'); return Promise.resolve(new Map([['/book/inside.md', 'a'], ['/outside/old.md', 'b']])); });
    ui.warning.mockResolvedValue('仅删除工作区内');
    expect(await cleanPortableAbsoluteTrackingPaths(storage)).toBe(2);
    expect(order).toEqual(['repair', 'read']); expect(storage.removeMappings).toHaveBeenCalledWith(new Map([['/book/inside.md', 'a']]));
  });
  it('cancels cleanup after repair without deleting any additional mappings', async () => {
    const storage = host(); ui.warning.mockResolvedValue(undefined);
    expect(await cleanPortableAbsoluteTrackingPaths(storage)).toBe(1); expect(storage.removeMappings).not.toHaveBeenCalled();
  });
  it('does not run a pending confirmation after switching workspaces or unloading', async () => {
    for (const unload of [false, true]) {
      const subscriptions: vscode.Disposable[] = [], storage = host();
      let answer!: (value: string) => void;
      ui.warning.mockImplementationOnce(() => new Promise<string>(resolve => { answer = resolve; }));
      registerPortableTrackingMaintenance({ subscriptions } as vscode.ExtensionContext, () => storage);
      const pending = ui.handlers.get('AndreaNovelHelper.fileTracking.repairPathKeys')!();
      if (unload) subscriptions.forEach(item => item.dispose());
      else changes.fire({ added: [], removed: [] });
      answer('开始修复'); await pending;
      expect(storage.repairPaths).not.toHaveBeenCalled(); expect(ui.error).not.toHaveBeenCalled();
      subscriptions.forEach(item => item.dispose());
    }
  });
  it('runs the original summary command once while busy and disposes all registrations', async () => {
    const subscriptions: vscode.Disposable[] = [], storage = host(); let answer!: (value: string) => void;
    ui.warning.mockImplementationOnce(() => new Promise<string>(resolve => { answer = resolve; }));
    registerPortableTrackingMaintenance({ subscriptions } as vscode.ExtensionContext, () => storage);
    const pending = ui.handlers.get('AndreaNovelHelper.timeStats.repairSummary')!();
    await ui.handlers.get('AndreaNovelHelper.timeStats.repairSummary')!();
    expect(ui.warning).toHaveBeenCalledTimes(1); answer('开始修复'); await pending;
    expect(storage.repairSummary).toHaveBeenCalledTimes(1); expect(ui.info).toHaveBeenCalledWith(expect.stringContaining('写作统计汇总修复完成'));
    subscriptions.forEach(item => item.dispose()); expect(ui.handlers.size).toBe(0);
  });
});
