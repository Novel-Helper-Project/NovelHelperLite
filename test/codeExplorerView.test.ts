// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref, type App } from 'vue';
import { NScrollbar, NTree } from 'naive-ui';
import type { TreeOption } from 'naive-ui';
import type { FsEntry } from '../src/services/filesystem';
import { createCodeExplorerRevealer, type CodeExplorerNode } from '../src/services/codeExplorer';

// The DOM view owns no filesystem I/O. Real transport/FS integration is in codeWorkspace.test.ts.
vi.mock('src/stores/workspace', () => ({ useWorkspaceStore: () => ({ state: {} }) }));
vi.mock('src/services/filesystem', () => ({ default: {} }));
vi.mock('src/services/codeWorkspace', async () => ({ FileSystemError: (await import('../src/services/codeFileSystems')).FileSystemError }));
vi.mock('monaco-editor', () => ({}));

let app: App | undefined, container: HTMLElement | undefined;
type TestNode = CodeExplorerNode & { children?: TestNode[] };
afterEach(() => { app?.unmount(); app = undefined; container?.remove(); container = undefined; vi.restoreAllMocks(); });

function setup() {
  const root: FsEntry = { kind: 'directory', name: 'Book', path: 'C:\\Book' };
  const target = { key: 'C:\\Book/章节/场景%2F #".md', label: '场景%2F #".md' };
  const folder = { key: 'C:\\Book/章节', label: '章节', children: [target] };
  const tree = ref<TestNode[]>([{ key: root.path!, label: root.name, children: [folder] }]);
  const expanded = ref<string[]>([]), selected = ref<string[]>([]), visible = ref(false), panel = ref(false);
  const open = vi.fn();
  container = document.createElement('div'); document.body.append(container);
  const scroll = vi.fn();
  const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  HTMLElement.prototype.scrollIntoView = scroll;
  const onSidebar = (event: Event) => {
    if ((event as CustomEvent).detail === 'explorer') visible.value = true;
  };
  window.addEventListener('open-sidebar-tab', onSidebar);
  app = createApp({
    render: () => h('div', { style: { display: visible.value ? '' : 'none' } }, [
      panel.value ? h(NScrollbar, {}, { default: () => h(NTree, {
        data: tree.value, blockLine: true, selectable: true,
        expandedKeys: expanded.value, selectedKeys: selected.value,
        nodeProps: ({ option }: { option: TreeOption }) => ({ 'data-explorer-key': option.key, tabindex: -1 }),
        'onUpdate:selectedKeys': open,
      }) }) : null,
    ]),
    unmounted() {
      window.removeEventListener('open-sidebar-tab', onSidebar);
      if (originalScroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScroll);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    },
  });
  app.mount(container);
  let current = true;
  const request = { root, entry: { kind: 'file' as const, name: target.label }, parts: ['章节', target.label], isCurrent: () => current };
  const refresh = vi.fn<(isCurrent: () => boolean) => Promise<void>>().mockResolvedValue();
  const reveal = createCodeExplorerRevealer({
    root: () => root,
    nodes: () => tree.value,
    refresh,
    select(path) {
      panel.value = true;
      expanded.value = [...new Set([...expanded.value, ...path.slice(0, -1).map(node => node.key)])];
      selected.value = [path[path.length - 1]!.key];
    },
    row: key => Array.from(container!.querySelectorAll<HTMLElement>('[data-explorer-key]')).find(row => row.dataset.explorerKey === key),
  });
  return { root, target, folder, tree, expanded, selected, visible, open, scroll, refresh, request, reveal, retire: () => { current = false; } };
}

describe('standard Explorer reveal with the actual Naive UI tree', () => {
  it('opens a hidden panel, expands ancestors and focuses / scrolls a literal percent-named row without opening a file', async () => {
    const view = setup();
    await view.reveal(view.request);
    expect(view.visible.value).toBe(true);
    expect(view.expanded.value).toEqual([view.root.path, view.folder.key]);
    expect(view.selected.value).toEqual([view.target.key]);
    const row = document.activeElement as HTMLElement;
    expect(row.dataset.explorerKey).toBe(view.target.key);
    expect(row.classList.contains('n-tree-node--selected')).toBe(true);
    expect(view.scroll).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    expect(view.open).not.toHaveBeenCalled();
    expect(view.refresh).not.toHaveBeenCalled();
  });

  it('refreshes a new FS resource missing from the loaded tree, preserving unrelated expanded branches', async () => {
    const view = setup();
    view.expanded.value = ['unrelated'];
    view.tree.value[0]!.children = [];
    view.refresh.mockImplementationOnce(() => {
      view.tree.value[0]!.children = [view.folder];
      return Promise.resolve();
    });
    await view.reveal(view.request);
    expect(view.refresh).toHaveBeenCalledTimes(1);
    expect(view.expanded.value).toContain('unrelated');
    expect(document.activeElement?.getAttribute('data-explorer-key')).toBe(view.target.key);
    expect(view.open).not.toHaveBeenCalled();
  });

  it('reveals the workspace root without opening an editor', async () => {
    const view = setup();
    await view.reveal({ ...view.request, entry: view.root, parts: [] });
    expect(view.selected.value).toEqual([view.root.path]);
    expect(document.activeElement?.getAttribute('data-explorer-key')).toBe(view.root.path);
    expect(view.open).not.toHaveBeenCalled();
  });

  it('rejects missing targets and renderer failures without claiming success', async () => {
    const view = setup();
    view.tree.value = [];
    await expect(view.reveal(view.request)).rejects.toMatchObject({ code: 'FileNotFound' });
    expect(view.visible.value).toBe(false);
    expect(view.selected.value).toEqual([]);
    view.tree.value = [{ key: view.root.path!, label: 'Book', children: [view.folder] }];
    const invisible = createCodeExplorerRevealer({ root: () => view.root, nodes: () => view.tree.value,
      refresh: view.refresh, select() {}, row: () => undefined });
    await expect(invisible(view.request)).rejects.toMatchObject({ code: 'Unavailable' });
  });

  it('discards a retired refresh before changing panel / selection / focus', async () => {
    const view = setup();
    view.tree.value[0]!.children = [];
    let release!: () => void;
    view.refresh.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const result = view.reveal(view.request).catch(error => error as Error);
    view.retire(); release();
    expect(await result).toMatchObject({ code: 'Unavailable' });
    expect(view.visible.value).toBe(false);
    expect(view.selected.value).toEqual([]);
    expect(view.scroll).not.toHaveBeenCalled();
  });

  it('checks ownership again after the DOM tick before moving focus', async () => {
    const view = setup();
    const result = view.reveal(view.request).catch(error => error as Error);
    view.retire(); await nextTick();
    expect(await result).toMatchObject({ code: 'Unavailable' });
    expect(view.scroll).not.toHaveBeenCalled();
  });
});
