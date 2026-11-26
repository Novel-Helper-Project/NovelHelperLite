import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FsEntry } from '../src/services/filesystem';
const control = vi.hoisted(() => ({
  platform: 'node', path: '', start: vi.fn(), stop: vi.fn(), remove: vi.fn(), getUri: vi.fn(),
  listener: undefined as ((event: { id: string; path?: string }) => void) | undefined,
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' }, registerPlugin: () => ({
  start: control.start, stop: control.stop, addListener: (_event: string, callback: typeof control.listener) => { control.listener = callback; return Promise.resolve({ remove: control.remove }); },
}) }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Documents: 'DOCUMENTS' }, Filesystem: { getUri: control.getUri } }));
vi.mock('src/services/filesystem', () => ({ default: { getPlatform: () => control.platform } }));
import { openWorkspaceWatchSignal, type WorkspaceWatchSignal } from '../src/services/workspaceWatchSignals';
let directory: string;
const signals: WorkspaceWatchSignal[] = [];
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'anh-os-watch-')); control.platform = 'node';
  control.start.mockReset().mockResolvedValue(undefined); control.stop.mockReset().mockResolvedValue(undefined); control.remove.mockReset().mockResolvedValue(undefined); control.getUri.mockReset().mockResolvedValue({ uri: `file://${directory.replace(/\\/g, '/')}` });
});
afterEach(async () => { signals.splice(0).forEach(signal => signal.dispose()); await rm(directory, { recursive: true, force: true }); });
const root = (): FsEntry => ({ kind: 'directory', name: 'Book', path: directory });
describe('native watcher signal transports', () => {
  it('receives actual Node OS notifications for new nested directories and file writes', async () => {
    const hint = vi.fn(), signal = await openWorkspaceWatchSignal(root(), hint); signals.push(signal); expect(signal.native).toBe(true);
    await mkdir(join(directory, 'nested')); await writeFile(join(directory, 'nested/正文.md'), '手机写作');
    await vi.waitFor(() => expect(hint.mock.calls.some(([path]) => path === 'nested/正文.md')).toBe(true));
    signal.dispose(); hint.mockClear(); await writeFile(join(directory, 'nested/正文.md'), '回家继续');
    expect(hint).not.toHaveBeenCalled();
  });
  it('passes a real Capacitor physical path and filters Android subscriptions by id', async () => {
    control.platform = 'capacitor'; const hint = vi.fn(), signal = await openWorkspaceWatchSignal(root(), hint); signals.push(signal);
    const options = control.start.mock.calls[0]![0] as { path: string; id: string };
    expect(options.path.replace(/^\/([A-Z]:)/, '$1')).toBe(directory.replace(/\\/g, '/'));
    control.listener!({ id: 'old', path: 'bad.md' }); control.listener!({ id: options.id, path: '正文.md' });
    expect(hint).toHaveBeenCalledExactlyOnceWith('正文.md');
    signal.dispose(); expect(control.remove).toHaveBeenCalledOnce(); expect(control.stop).toHaveBeenCalledWith({ id: options.id });
  });
  it('removes Android event listeners when native startup fails', async () => {
    control.platform = 'capacitor'; control.start.mockRejectedValue(new Error('unavailable'));
    await expect(openWorkspaceWatchSignal(root(), vi.fn())).rejects.toThrow('unavailable'); expect(control.remove).toHaveBeenCalledOnce();
  });
  it('keeps SAF and Web on the scanning backend without pretending they have physical observers', async () => {
    control.platform = 'capacitor';
    await expect(openWorkspaceWatchSignal({ ...root(), path: 'content://documents/book' }, vi.fn())).rejects.toThrow('SAF');
    expect(control.start).not.toHaveBeenCalled();
    control.platform = 'web'; const signal = await openWorkspaceWatchSignal(root(), vi.fn()); signals.push(signal); expect(signal.native).toBe(false);
  });
});
