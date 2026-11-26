import { afterEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import type * as vscode from 'vscode';
import { registerWorkspaceExtension } from '../src/services/codeWorkspaceExtensions';
import { extensions, type PortableExtensionDescriptor } from '../src/services/codeExtensions';
import { useWorkspaceStore } from 'src/stores/workspace';

vi.mock('src/stores/workspace', async () => {
  const { reactive } = await import('vue');
  const store = { state: reactive({ rootEntry: null as object | null, workspaceId: '' }) };
  return { useWorkspaceStore: () => store };
});

let serial = 0;
const controllers: ReturnType<typeof registerWorkspaceExtension>[] = [];
function register(overrides: Partial<PortableExtensionDescriptor> = {}) {
  const controller = registerWorkspaceExtension({
    id: `workspace.extension${++serial}`, packageJSON: {},
    extensionUri: { fsPath: '/extension' } as vscode.Uri,
    createContext: () => Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext),
    load: () => Promise.resolve({ activate: () => undefined }),
    ...overrides,
  });
  controllers.push(controller);
  return controller;
}
afterEach(async () => {
  for (const item of controllers.splice(0)) await item.dispose();
  useWorkspaceStore().state.rootEntry = null;
  useWorkspaceStore().state.workspaceId = '';
});

describe('workspace-scoped extension loading', () => {
  it('coalesces rapid switches and never overlaps activation with asynchronous shutdown', async () => {
    const store = useWorkspaceStore(), order: string[] = [];
    let active = '', release!: () => void;
    const controller = register({ load: () => Promise.resolve({
      activate: () => { active = store.state.workspaceId; order.push(`start:${active}`); },
      deactivate: async () => {
        order.push(`stop:${active}`);
        await new Promise<void>(resolve => { release = resolve; });
        order.push(`flushed:${active}`);
      },
    }) });
    store.state.workspaceId = 'first';
    await controller.reload();
    store.state.workspaceId = 'second';
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    store.state.workspaceId = 'third'; store.state.workspaceId = 'final';
    const final = controller.reload();
    expect(order).toEqual(['start:first', 'stop:first']);
    release(); await final;
    expect(order).toEqual(['start:first', 'stop:first', 'flushed:first', 'start:final']);
    const disposal = controller.dispose();
    await vi.waitFor(() => expect(order.at(-1)).toBe('stop:final'));
    release(); await disposal;
  });
  it('recovers from activation failure on the next workspace and reports only the current failure', async () => {
    const store = useWorkspaceStore(), activated: string[] = [], report = vi.fn();
    const controller = register({ load: () => Promise.resolve({ activate: () => {
      activated.push(store.state.workspaceId);
      if (store.state.workspaceId !== 'good') throw new Error('bad workspace');
    } }) });
    controller.onError = report;
    store.state.workspaceId = 'bad';
    await vi.waitFor(() => expect(report).toHaveBeenCalledOnce());
    store.state.workspaceId = 'good'; await controller.reload();
    expect(activated).toEqual(['bad', 'good']);
    expect(report).toHaveBeenCalledOnce();
  });
  it('unregisters during activation, awaits final cleanup once and rejects subsequent reloads', async () => {
    let release!: () => void;
    const clean = vi.fn(), shutdown = vi.fn();
    const controller = register({ load: () => Promise.resolve({ activate: async context => {
      context.subscriptions.push({ dispose: clean });
      await new Promise<void>(resolve => { release = resolve; });
    }, deactivate: shutdown }) });
    const activation = controller.reload();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const disposal = controller.dispose();
    expect(controller.dispose()).toBe(disposal);
    expect(extensions.all).toEqual([]);
    useWorkspaceStore().state.workspaceId = 'after-unregister';
    release(); await activation; await disposal;
    expect(clean).toHaveBeenCalledOnce(); expect(shutdown).toHaveBeenCalledOnce();
    await expect(controller.reload()).rejects.toThrow('unregistered');
  });
  it('treats replacement of the root object as a new scope even with an unchanged workspace id', async () => {
    const start = vi.fn(), stop = vi.fn(), store = useWorkspaceStore();
    store.state.rootEntry = reactive({ kind: 'directory' as const, name: 'same', path: '/same' });
    const controller = register({ load: () => Promise.resolve({ activate: start, deactivate: stop }) });
    await controller.reload();
    store.state.rootEntry = reactive({ kind: 'directory' as const, name: 'same', path: '/same' });
    await controller.reload();
    expect(start).toHaveBeenCalledTimes(2); expect(stop).toHaveBeenCalledOnce();
  });
});
