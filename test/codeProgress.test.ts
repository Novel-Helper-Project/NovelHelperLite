/* eslint-disable @typescript-eslint/require-await -- Test tasks implement Code's asynchronous contract. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const ui = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
vi.mock('quasar', () => ({ Notify: { create: ui.create } }));
import { withCodeProgress, ProgressLocation } from '../src/services/codeProgress';
import { statusBarItems } from '../src/services/codeStatusBar';
beforeEach(() => { ui.create.mockReset().mockReturnValue(ui.update); ui.update.mockReset(); });
afterEach(() => { expect(statusBarItems.value).toEqual([]); });

describe('generic Code progress UI and lifecycle', () => {
  it('renders cumulative progress, cancellation, and resolves only when the task settles', async () => {
    let settle!: (value: number) => void, token!: vscode.CancellationToken, progress!: vscode.Progress<{ message?: string; increment?: number }>;
    let finished = false;
    const cancelled = vi.fn();
    const operation = withCodeProgress({ location: ProgressLocation.Notification, title: '角色查询键', cancellable: true }, (p, t) => {
      progress = p; token = t; t.onCancellationRequested(cancelled); return new Promise<number>(resolve => { settle = resolve; });
    }).then(value => { finished = true; return value; });
    expect(ui.create.mock.calls[0]![0]).toMatchObject({ group: false, timeout: 0, spinner: true, message: '角色查询键', closeBtn: false });
    progress.report({ message: '1/4', increment: 25 }); progress.report({ increment: 25 });
    expect(ui.update).toHaveBeenLastCalledWith({ caption: '1/4 · 50%' });
    const options = ui.create.mock.calls[0]![0] as { actions: { handler(): void; noDismiss: boolean }[] };
    expect(options.actions[0]!.noDismiss).toBe(true); options.actions[0]!.handler(); options.actions[0]!.handler();
    expect(cancelled).toHaveBeenCalledOnce(); expect(token.isCancellationRequested).toBe(true);
    expect(finished).toBe(false); progress.report({ message: 'late' });
    expect(ui.update).toHaveBeenLastCalledWith({ caption: '正在取消…', actions: [] });
    settle(42); expect(await operation).toBe(42); expect(ui.update).toHaveBeenLastCalledWith();
    const count = ui.update.mock.calls.length; progress.report({ message: 'after finish' }); expect(ui.update).toHaveBeenCalledTimes(count);
  });
  it('uses a real status item for Window and cleans up on task rejection', async () => {
    await expect(withCodeProgress({ location: ProgressLocation.Window, title: '索引' }, async progress => {
      expect(statusBarItems.value[0]?.visible).toBe(true); progress.report({ message: '更新' });
      expect(statusBarItems.value[0]?.text).toContain('索引 · 更新'); throw new Error('provider failed');
    })).rejects.toThrow('provider failed');
    expect(ui.create).not.toHaveBeenCalled();
  });
  it('cleans up synchronous failures and uses visible notifications for view locations', async () => {
    await expect(withCodeProgress({ location: { viewId: 'extension.view' }, title: '生成' }, () => { throw new Error('bad'); })).rejects.toThrow('bad');
    expect(ui.update).toHaveBeenLastCalledWith();
    const options = ui.create.mock.calls[0]![0] as { actions: unknown[] }; expect(options.actions).toEqual([]);
  });
});
