/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/require-await -- Async host boundaries and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { serializeTimeStatsCsv } from '../../andrea-novel-helper/src/compat-core/timeStatsCsv';
import { registerPortableTimeStatsExport, type TimeStatsExportHost, type TimeStatsExportStorage } from '../../andrea-novel-helper/src/commands/portableTimeStatsExport';

const control = vi.hoisted(() => ({ commands: new Map<string, () => Promise<unknown>>(), folders: new Set<() => void>(), pick: vi.fn(), info: vi.fn() }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  return { Disposable, commands: { registerCommand(id: string, run: () => Promise<unknown>) { control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    window: { showQuickPick: control.pick, showInformationMessage: control.info },
    workspace: { onDidChangeWorkspaceFolders(run: () => void) { control.folders.add(run); return new Disposable(() => control.folders.delete(run)); } } };
});
const header = 'filepath,totalMillis,charsAdded,charsDeleted,lastActiveTime,sessionsCount,averageCPM';
const stats = { totalMillis: 60000, charsAdded: 80, charsDeleted: 2, lastActiveTime: 1000, sessionsCount: 1, averageCPM: 80 };
const owned: vscode.Disposable[] = [];
function setup() {
  const files = new Map<string, string>();
  const storage: TimeStatsExportStorage = { readStats: vi.fn(async () => stats), exists: vi.fn(async name => files.has(name)), create: vi.fn(async (name, text) => { if (files.has(name)) return; files.set(name, text); return URI.file('/book/novel-helper/' + name); }) };
  const host: TimeStatsExportHost = { filePath: 'C:\\book\\灵感.md', assertCurrent: vi.fn(), run: vi.fn(async action => action(storage)), reveal: vi.fn(async () => {}) };
  const capture = vi.fn(() => host), context = { subscriptions: owned } as unknown as vscode.ExtensionContext;
  const registration = registerPortableTimeStatsExport(context, capture);
  return { storage, files, host, capture, registration, run: () => control.commands.get('AndreaNovelHelper.exportTimeStatsCSV')!() };
}
beforeEach(() => { vi.clearAllMocks(); control.pick.mockResolvedValue('当前文件'); vi.spyOn(Date, 'now').mockReturnValue(1234); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); vi.restoreAllMocks(); });

describe('Code CSV format', () => {
  it('preserves literal backslashes, quotes, commas and line breaks with standard CSV quoting', () => {
    const path = 'C:\\book\\"灵感,一"\r\n续.md';
    expect(serializeTimeStatsCsv(path, stats)).toBe(header + '\n"C:\\book\\""灵感,一""\r\n续.md",60000,80,2,1000,1,80');
    expect(serializeTimeStatsCsv(path)).toBe(header);
  });
  it.each([NaN, Infinity, -Infinity])('rejects invalid numeric data %s', value => {
    expect(() => serializeTimeStatsCsv('a.md', { ...stats, averageCPM: value })).toThrow('averageCPM');
  });
});
describe('shared original CSV command', () => {
  it('cancels without reading or writing', async () => {
    const f = setup(); control.pick.mockResolvedValueOnce(undefined); await f.run();
    expect(f.host.run).not.toHaveBeenCalled(); expect(f.files.size).toBe(0); expect(f.host.reveal).not.toHaveBeenCalled();
  });
  it('captures the source before the prompt and suppresses simultaneous prompts', async () => {
    const f = setup(); let release!: (value: string) => void;
    control.pick.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = f.run(); f.capture.mockReturnValue({ ...f.host, filePath: '/other.md' });
    await f.run(); expect(control.pick).toHaveBeenCalledOnce(); release('当前文件'); await pending;
    expect([...f.files.values()]).toEqual([serializeTimeStatsCsv('C:\\book\\灵感.md', stats)]);
  });
  it.each(['workspace', 'unload'] as const)('retires a prompt on %s', async state => {
    const f = setup(); let release!: (value: string) => void;
    control.pick.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); const pending = f.run();
    if (state === 'workspace') { for (const listener of control.folders) { listener(); listener(); } } else f.registration.dispose();
    release('当前文件'); await expect(pending).rejects.toThrow('取消'); expect(f.host.run).not.toHaveBeenCalled();
  });
  it('retires an in-flight database read before creating files', async () => {
    const f = setup(); let release!: (value: typeof stats) => void;
    vi.mocked(f.storage.readStats).mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); const pending = f.run();
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); for (const listener of control.folders) listener();
    release(stats); await expect(pending).rejects.toThrow('取消'); expect(f.storage.create).not.toHaveBeenCalled();
  });
  it('preserves existing candidates and retries a concurrent exclusive-create collision', async () => {
    const f = setup(); f.files.set('time-stats-1234.csv', 'existing');
    vi.mocked(f.storage.create).mockImplementationOnce(async name => { f.files.set(name, 'concurrent'); return undefined; });
    const result = await f.run() as vscode.Uri;
    expect(result.path).toContain('time-stats-1234-3.csv'); expect(f.files.get('time-stats-1234.csv')).toBe('existing'); expect(f.files.get('time-stats-1234-2.csv')).toBe('concurrent');
  });
  it('allows retry after IO failure and tolerates unavailable reveal', async () => {
    const f = setup(); vi.mocked(f.storage.readStats).mockRejectedValueOnce(new Error('offline'));
    await expect(f.run()).rejects.toThrow('offline'); vi.mocked(f.host.reveal).mockRejectedValueOnce(new Error('unsupported'));
    expect(await f.run()).toBeDefined(); expect(f.files.size).toBe(1);
  });
  it('does not create a file when statistics are malformed', async () => {
    const f = setup(); vi.mocked(f.storage.readStats).mockResolvedValueOnce({ ...stats, totalMillis: NaN });
    await expect(f.run()).rejects.toThrow('totalMillis'); expect(f.storage.create).not.toHaveBeenCalled();
  });
});
