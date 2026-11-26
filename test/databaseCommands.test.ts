import { beforeEach, expect, it, vi } from 'vitest';
import { EventEmitter, emptyTrackingSnapshot, createTrackedMetadata } from '@anh/compat-core';
import type * as vscode from 'vscode';
const ui = vi.hoisted(() => ({ handlers: new Map<string, () => Promise<unknown>>(), warning: vi.fn(), info: vi.fn(), error: vi.fn(), pick: vi.fn(),
  output: vi.fn(), changes: undefined as undefined | { event: vscode.Event<vscode.WorkspaceFoldersChangeEvent> } }));
vi.mock('src/services/codeApi', async () => {
  const { Disposable } = await import('@anh/compat-core');
  return { Disposable, ProgressLocation: { Notification: 15 },
    commands: { registerCommand: (id: string, fn: () => Promise<unknown>) => { ui.handlers.set(id, fn); return new Disposable(() => { ui.handlers.delete(id); }); } },
    window: { showWarningMessage: ui.warning, showInformationMessage: ui.info, showErrorMessage: ui.error, showQuickPick: ui.pick,
      createOutputChannel: () => ({ appendLine: ui.output, show: vi.fn(), dispose: vi.fn() }),
      withProgress: (_: unknown, task: (progress: { report(value: unknown): void }) => Promise<unknown>) => task({ report: vi.fn() }) },
    workspace: { onDidChangeWorkspaceFolders: (listener: (event: vscode.WorkspaceFoldersChangeEvent) => unknown) => ui.changes!.event(listener) },
  };
});
import { registerPortableDatabaseCommands, type DatabaseManagementHost, type DatabaseInspection } from '@anh/compat-core/database-commands';
let changes: EventEmitter<vscode.WorkspaceFoldersChangeEvent>;
beforeEach(() => { vi.clearAllMocks(); ui.handlers.clear(); changes = new EventEmitter(); ui.changes = changes; });
function fixture() {
  const subscriptions: vscode.Disposable[] = [], source: DatabaseInspection = { format: 'json', exists: true, settings: '{}', snapshot: emptyTrackingSnapshot() };
  source.snapshot.files.ab = { ...createTrackedMetadata({ uuid: 'ab', filePath: 'chapter.md', size: 2, mtime: 1, hash: 'original' }) }; source.snapshot.pathMappings['chapter.md'] = 'ab';
  const target: DatabaseInspection = { format: 'sqlite', exists: false, settings: '{}', snapshot: emptyTrackingSnapshot() };
  const host = { isCurrent: () => true, inspect: vi.fn((format?: 'json' | 'sqlite') => Promise.resolve(format === 'sqlite' ? target : source)), migrate: vi.fn(() => Promise.resolve()), optimize: vi.fn(() => Promise.resolve()) } satisfies DatabaseManagementHost;
  registerPortableDatabaseCommands({ subscriptions } as vscode.ExtensionContext, () => host);
  return { subscriptions, source, target, host, dispose: () => subscriptions.forEach(item => item.dispose()) };
}
const execute = (name: string) => ui.handlers.get(`AndreaNovelHelper.database.${name}`)!();
it('registers the six original commands and switches only after a single migration confirmation', async () => {
  const f = fixture(); expect(ui.handlers.size).toBe(6);
  ui.pick.mockResolvedValue({ value: 'sqlite' }); ui.warning.mockResolvedValue('开始迁移');
  await execute('switchBackend'); expect(f.host.migrate).toHaveBeenCalledExactlyOnceWith(f.source, f.target, true); expect(ui.error).not.toHaveBeenCalled();
  f.dispose(); expect(ui.handlers.size).toBe(0);
});

it('optimizes SQLite only after confirmation and skips JSON or nonexistent databases', async () => {
  const f = fixture(); await execute('optimize'); expect(f.host.optimize).not.toHaveBeenCalled();
  f.source.format = 'sqlite'; f.source.exists = false; await execute('optimize'); expect(f.host.optimize).not.toHaveBeenCalled();
  f.source.exists = true; ui.warning.mockResolvedValueOnce(undefined); await execute('optimize'); expect(f.host.optimize).not.toHaveBeenCalled();
  ui.warning.mockResolvedValueOnce('开始优化'); await execute('optimize'); expect(f.host.optimize).toHaveBeenCalledExactlyOnceWith(f.source); f.dispose();
});

it('invalidates an optimization confirmation after unload without running maintenance', async () => {
  const f = fixture(); f.source.format = 'sqlite'; let answer!: (value: string) => void;
  ui.warning.mockImplementationOnce(() => new Promise<string>(resolve => { answer = resolve; }));
  const pending = execute('optimize'); await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
  f.dispose(); answer('开始优化'); await pending; expect(f.host.optimize).not.toHaveBeenCalled();
});
it('cancels without writing or initializing a target', async () => {
  const f = fixture(); ui.pick.mockResolvedValue({ value: 'sqlite' }); ui.warning.mockResolvedValue(undefined);
  await execute('switchBackend'); expect(f.host.migrate).not.toHaveBeenCalled(); f.dispose();
});
it('invalidates an outstanding confirmation after unload or a workspace switch', async () => {
  for (const unload of [false, true]) {
    const f = fixture(); let answer!: (value: string) => void;
    ui.warning.mockImplementationOnce(() => new Promise<string>(resolve => { answer = resolve; }));
    const pending = execute('migrate'); await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    if (unload) f.dispose(); else changes.fire({ added: [], removed: [] });
    answer('开始迁移'); await pending; expect(f.host.migrate).not.toHaveBeenCalled(); expect(ui.error).not.toHaveBeenCalled(); f.dispose();
  }
});
it('prevents overlapping commands while a migration is awaiting input', async () => {
  const f = fixture(); let answer!: (value: string) => void;
  ui.warning.mockImplementationOnce(() => new Promise<string>(resolve => { answer = resolve; }));
  const pending = execute('migrate'); await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
  await execute('showStatus'); expect(f.host.inspect).toHaveBeenCalledTimes(2);
  answer('开始迁移'); await pending; expect(f.host.migrate).toHaveBeenCalledExactlyOnceWith(f.source, f.target, false); f.dispose();
});
it('reports mapping UUID conflicts in the original comparison command', async () => {
  const f = fixture(); f.target.exists = true; f.target.snapshot = structuredClone(f.source.snapshot); f.target.snapshot.pathMappings['chapter.md'] = 'cd';
  await execute('compare'); expect(ui.output).toHaveBeenCalledWith(expect.stringContaining('路径 UUID 不一致: chapter.md'));
  await execute('migrate'); expect(f.host.migrate).not.toHaveBeenCalled(); expect(ui.error).toHaveBeenCalledWith(expect.stringContaining('目标数据库已有不同数据')); f.dispose();
});
