import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const state = vi.hoisted(() => ({
  root: 'original-code-workspace', live: true, subs: [] as vscode.Disposable[],
  handlers: new Map<string, () => unknown>(), updates: [] as unknown[][],
  pick: vi.fn(), input: vi.fn(), message: vi.fn(), execute: vi.fn(),
}));
vi.mock('../src/services/codeApi', () => ({
  Disposable: class { constructor(public dispose: () => void) {} },
  ConfigurationTarget: { Workspace: 2 },
  workspace: {
    get workspaceFolders() { return [{ uri: { toString: () => state.root } }]; },
    getConfiguration: (section?: string) => ({
      get: (_key: string, fallback: unknown) => fallback,
      update: (...args: unknown[]) => { state.updates.push([section, ...args]); return Promise.resolve(); },
    }),
  },
  window: { showQuickPick: state.pick, showInputBox: state.input, showInformationMessage: state.message, showErrorMessage: vi.fn(), showWarningMessage: state.message },
  commands: {
    registerCommand: (id: string, handler: () => unknown) => { state.handlers.set(id, handler); return { dispose() { state.handlers.delete(id); } }; },
    executeCommand: state.execute,
  },
}));
import { registerPortableTypoQuickSettings } from '@anh/compat-core/client-llm';
const run = (id: string) => state.handlers.get(`andrea.typo.${id}`)!();
let cleanup: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks(); state.root = 'original-code-workspace'; state.live = true; state.updates = []; state.subs = [];
  cleanup = vi.fn().mockResolvedValue(undefined);
  registerPortableTypoQuickSettings({ subscriptions: state.subs } as vscode.ExtensionContext, cleanup, () => state.live);
});
afterEach(() => { state.subs.reverse().forEach(item => item.dispose()); expect(state.handlers.size).toBe(0); });
describe('shared original Code typo settings command sessions', () => {
  it('executes a nested menu toggle with original workspace key and target', async () => {
    state.pick.mockResolvedValueOnce({ cmd: 'andrea.typo.toggle' }); await run('quickSettings');
    expect(state.updates).toEqual([[undefined, 'AndreaNovelHelper.typo.enabled', true, 2]]);
    expect(state.execute).not.toHaveBeenCalled();
  });
  it('opens nested mode selection and writes original mode without a shadowed lifecycle guard', async () => {
    state.pick.mockResolvedValueOnce({ cmd: 'andrea.typo.changeMode' }).mockResolvedValueOnce({ value: 'llm' }); await run('quickSettings');
    expect(state.updates).toEqual([[undefined, 'AndreaNovelHelper.typo.mode', 'llm', 2]]);
  });
  it('forwards scanner commands and completes the actual command before releasing the session', async () => {
    state.pick.mockResolvedValueOnce({ cmd: 'andrea.typo.scanDocument' }); await run('quickSettings');
    expect(state.execute).toHaveBeenCalledWith('andrea.typo.scanDocument');
  });
  it.each(['workspace', 'retire', 'dispose'] as const)('discards pending picker answers after %s', async kind => {
    let resolve!: (value: unknown) => void;
    state.pick.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const operation = run('changeMode');
    if (kind === 'workspace') state.root = 'other-workspace';
    else if (kind === 'retire') state.live = false;
    else state.subs.forEach(item => item.dispose());
    resolve({ value: 'llm' }); await operation; expect(state.updates).toEqual([]);
  });
  it('blocks external reentry while a picker is open, then releases the session', async () => {
    let resolve!: (value: unknown) => void;
    state.pick.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const operation = run('changeMode'); await run('toggle'); expect(state.updates).toEqual([]);
    resolve(undefined); await operation; await run('toggle'); expect(state.updates).toHaveLength(1);
  });
  it('does not clear another workspace scanner after an in-flight cleanup retires', async () => {
    let resolve!: () => void;
    const entered = Promise.withResolvers<void>();
    cleanup.mockImplementationOnce(() => { entered.resolve(); return new Promise<void>(done => { resolve = done; }); });
    state.pick.mockResolvedValueOnce({ action: 'cleanup' }); state.message.mockResolvedValueOnce('确定清理');
    const operation = run('configurePersistence'); await entered.promise;
    state.root = 'another-code-workspace'; resolve(); await operation;
    expect(state.execute).not.toHaveBeenCalled(); expect(state.message).toHaveBeenCalledOnce();
  });
});
