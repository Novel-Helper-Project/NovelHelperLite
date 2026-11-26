import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import {
  registerPortableExtension,
  deactivatePortableExtension,
  extensions,
  type PortableExtensionDescriptor,
} from '../src/services/codeExtensions';
import { CodeMemento } from '../src/services/codeExtensionContext';
import { CodeConfigurationService } from '../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../src/services/codeConfigurationRegistry';
import { codeSnippetRegistry } from '../src/services/codeSnippetRegistry';
import { codeKeybindingSources } from '../src/services/codeKeybindings';

const registrations: { dispose(): unknown }[] = [];
let serial = 0;
function descriptor(
  overrides: Partial<PortableExtensionDescriptor> = {},
): PortableExtensionDescriptor {
  return {
    id: `test.extension${++serial}`,
    packageJSON: {},
    extensionUri: { fsPath: '/extension' } as vscode.Uri,
    createContext: () =>
      Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext),
    load: () => Promise.resolve({ activate: () => ({ apiVersion: 1 }) }),
    ...overrides,
  };
}
afterEach(async () => {
  for (const extension of extensions.all) await deactivatePortableExtension(extension.id);
  for (const registration of registrations.splice(0)) registration.dispose();
  await Promise.resolve();
  await Promise.resolve();
});
describe('portable extension lifecycle', () => {
  it('awaits partial module shutdown before releasing adapters, and permits a clean retry', async () => {
    const order: string[] = [];
    let release!: () => void, attempts = 0;
    const shutdown = vi.fn(async () => {
      order.push('shutdown');
      if (attempts === 1) await new Promise<void>(resolve => { release = resolve; });
      order.push('flushed');
    });
    const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    const item = descriptor({
      createContext: () => Promise.resolve(context),
      load: () => Promise.resolve({ activate: context => {
        context.subscriptions.push({ dispose: () => { order.push('adapter'); } });
        if (++attempts === 1) throw new Error('partial activation failed');
        return 'ready';
      }, deactivate: shutdown }),
      mountContributions: () => ({ dispose: async () => { await Promise.resolve(); order.push('menu'); } }),
    });
    registrations.push(registerPortableExtension(item));
    const extension = extensions.getExtension(item.id)!;
    const failed = expect(extension.activate()).rejects.toThrow('partial activation failed');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    expect(order).toEqual(['shutdown']);
    release(); await failed;
    expect(order).toEqual(['shutdown', 'flushed', 'adapter', 'menu']);
    expect(context.subscriptions).toEqual([]);
    await deactivatePortableExtension(item.id);
    expect(shutdown).toHaveBeenCalledOnce();
    expect(await extension.activate()).toBe('ready');
    await deactivatePortableExtension(item.id);
    expect(shutdown).toHaveBeenCalledTimes(2);
    expect(order.slice(-4)).toEqual(['shutdown', 'flushed', 'adapter', 'menu']);
  });
  it('preserves the activation failure and releases every subscription if shutdown also fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const clean = vi.fn();
    const item = descriptor({ load: () => Promise.resolve({
      activate: context => {
        context.subscriptions.push({ dispose: clean }); throw new Error('original failure');
      },
      deactivate: () => Promise.reject(new Error('shutdown failure')),
    }) });
    registrations.push(registerPortableExtension(item));
    try {
      await expect(extensions.getExtension(item.id)!.activate()).rejects.toThrow('original failure');
      expect(clean).toHaveBeenCalledOnce();
      expect(logged).toHaveBeenCalledWith('Extension deactivation failed', expect.any(Error));
      await deactivatePortableExtension(item.id);
      expect(clean).toHaveBeenCalledOnce();
    } finally { logged.mockRestore(); }
  });
  it('retains declarative shortcuts through activation and deactivation, and removes them on unregister', async () => {
    const item = descriptor({ packageJSON: { contributes: { keybindings: [{ key: 'ctrl+alt+i', command: 'test.quick', when: 'editorTextFocus' }] } } });
    const registration = registerPortableExtension(item); registrations.push(registration);
    const source = () => codeKeybindingSources().find(source => source.id === item.id);
    expect(source()?.bindings[0]?.command).toBe('test.quick');
    await extensions.getExtension(item.id)!.activate(); await deactivatePortableExtension(item.id);
    expect(source()?.bindings[0]?.when).toBe('editorTextFocus');
    registration.dispose(); expect(source()).toBeUndefined();
  });
  it('makes manifest snippets available before activation and after deactivation, then removes them on unregister', async () => {
    const readResource = vi.fn(() => Promise.resolve('{"原片段":{"prefix":"anh","body":"${1:灵感}"}}'));
    const item = descriptor({ packageJSON: { contributes: { snippets: [{ language: 'markdown', path: './snippets/writing.json' }] } }, readResource });
    const registration = registerPortableExtension(item); registrations.push(registration);
    expect(extensions.getExtension(item.id)!.isActive).toBe(false);
    const loaded = await codeSnippetRegistry.list('markdown'); expect(loaded.map(snippet => snippet.name)).toContain('原片段');
    expect(readResource).toHaveBeenCalledWith('snippets/writing.json');
    await extensions.getExtension(item.id)!.activate(); await deactivatePortableExtension(item.id);
    expect((await codeSnippetRegistry.list('markdown')).map(snippet => snippet.name)).toContain('原片段');
    registration.dispose(); expect(await codeSnippetRegistry.list('markdown')).toEqual([]); expect(codeSnippetRegistry.has(loaded[0]!)).toBe(false);
  });
  it('installs manifest configuration before activation, retains it on failure/deactivation, and removes it only on unregister', async () => {
    const service = new CodeConfigurationService(),
      item = descriptor({
        packageJSON: {
          contributes: {
            configuration: { properties: { 'lifecycle.setting': { type: 'number', default: 17 } } },
            configurationDefaults: { '[markdown]': { 'editor.tabSize': 2 } },
          },
        },
        load: () =>
          Promise.resolve({
            activate: () => {
              throw new Error('activation fails');
            },
          }),
      });
    const registration = registerPortableExtension(item);
    registrations.push(registration);
    try {
      expect(extensions.getExtension(item.id)!.isActive).toBe(false);
      expect(service.getConfiguration().get('lifecycle.setting')).toBe(17);
      await expect(extensions.getExtension(item.id)!.activate()).rejects.toThrow(
        'activation fails',
      );
      expect(service.getConfiguration().get('lifecycle.setting')).toBe(17);
      await deactivatePortableExtension(item.id);
      expect(service.getConfiguration('editor', { languageId: 'markdown' }).get('tabSize')).toBe(2);
      registration.dispose();
      expect(codeConfigurationRegistry.properties['lifecycle.setting']).toBeUndefined();
      expect(service.getConfiguration().has('lifecycle.setting')).toBe(false);
      expect(service.getConfiguration('editor', { languageId: 'markdown' }).get('tabSize')).toBe(4);
    } finally {
      service.dispose();
    }
  });
  it('deduplicates activation, publishes exports and cleans subscriptions in reverse order', async () => {
    const order: string[] = [],
      activate = vi.fn((context: vscode.ExtensionContext) => {
        context.subscriptions.push(
          {
            dispose: () => {
              order.push('a');
            },
          },
          {
            dispose: () => {
              order.push('b');
            },
          },
        );
        return { available: true };
      }),
      deactivate = vi.fn();
    const item = descriptor({
      load: () => Promise.resolve({ activate, deactivate }),
      mountContributions: () => ({
        dispose: () => {
          order.push('menus');
        },
      }),
    });
    registrations.push(registerPortableExtension(item));
    const extension = extensions.getExtension(item.id.toUpperCase())!;
    const [a, b] = await Promise.all([extension.activate(), extension.activate()]);
    expect(a).toBe(b);
    expect(activate).toHaveBeenCalledOnce();
    expect(extension.exports).toBe(a);
    expect(extension.isActive).toBe(true);
    await Promise.all([
      deactivatePortableExtension(item.id.toUpperCase()),
      deactivatePortableExtension(item.id),
    ]);
    expect(deactivate).toHaveBeenCalledOnce();
    expect(order).toEqual(['b', 'a', 'menus']);
    expect(extension.isActive).toBe(false);
    await extension.activate();
    expect(activate).toHaveBeenCalledTimes(2);
  });
  it('cleans failed activation and permits retry', async () => {
    const disposed = vi.fn();
    let attempts = 0;
    const item = descriptor({
      load: () =>
        Promise.resolve({
          activate: (context) => {
            context.subscriptions.push({ dispose: disposed });
            if (++attempts === 1) throw new Error('fail');
            return 'ready';
          },
        }),
    });
    registrations.push(registerPortableExtension(item));
    const extension = extensions.getExtension(item.id)!;
    await expect(extension.activate()).rejects.toThrow('fail');
    expect(disposed).toHaveBeenCalledOnce();
    expect(extension.isActive).toBe(false);
    expect(await extension.activate()).toBe('ready');
  });
  it('unregisters while activating without leaving subscriptions or allowing reactivation', async () => {
    let release!: () => void;
    const disposed = vi.fn();
    const item = descriptor({
      load: () =>
        Promise.resolve({
          activate: async (context) => {
            context.subscriptions.push({ dispose: disposed });
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          },
        }),
    });
    const registration = registerPortableExtension(item),
      extension = extensions.getExtension(item.id)!;
    const activation = extension.activate();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    registration.dispose();
    expect(extensions.getExtension(item.id)).toBeUndefined();
    release();
    await activation;
    await deactivatePortableExtension(item.id);
    expect(disposed).toHaveBeenCalledOnce();
    await expect(extension.activate()).rejects.toThrow('unregistered');
  });
});
describe('extension Memento', () => {
  it('serializes concurrent writes, persists deletions, isolates workspaces and recovers from failed storage', async () => {
    const values = new Map<string, unknown>();
    let fail = false;
    const persistence = {
      get: <T>(key: string) => Promise.resolve(values.get(key) as T | null),
      set: (key: string, value: unknown) => {
        if (fail) return Promise.reject(new Error('storage'));
        values.set(key, structuredClone(value));
        return Promise.resolve();
      },
    };
    const a = await new CodeMemento('workspace-a', persistence).load(),
      b = await new CodeMemento('workspace-b', persistence).load();
    await Promise.all([a.update('a', 1), a.update('b', 2)]);
    expect(a.keys()).toEqual(['a', 'b']);
    expect(b.get('a')).toBeUndefined();
    fail = true;
    await expect(a.update('a', 3)).rejects.toThrow('storage');
    expect(a.get('a')).toBe(1);
    fail = false;
    await a.update('a', undefined);
    const restored = await new CodeMemento('workspace-a', persistence).load();
    expect(restored.keys()).toEqual(['b']);
    expect(restored.get('a', 7)).toBe(7);
    await restored.update('__proto__', { safe: true });
    expect(restored.get('__proto__')).toEqual({ safe: true });
  });
});
