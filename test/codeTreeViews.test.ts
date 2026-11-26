import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { EventEmitter } from '@anh/compat-core';
import {
  codeTreeViews,
  createCodeTreeView,
  registerCodeTreeDataProvider,
  requestedTreeView,
  setCodeTreeViewCommandRegistrar,
  type CodeTreeView,
} from '../src/services/codeTreeViews';
type Item = { id: string; children?: Item[]; parent?: Item; expanded?: boolean };
const cast = <T>(view: vscode.TreeView<T>) => view as unknown as CodeTreeView<T>;
function provider(roots: Item[]) {
  const changed = new EventEmitter<Item | undefined>();
  const children = vi.fn((node?: Item) => (node ? (node.children ?? []) : roots));
  const source: vscode.TreeDataProvider<Item> = {
    getChildren: children,
    getParent: (node) => node.parent,
    getTreeItem: (node) => ({
      id: node.id,
      label: node.id,
      collapsibleState: node.children ? (node.expanded ? 2 : 1) : 0,
      checkboxState: 0,
    }),
    onDidChangeTreeData: changed.event,
  };
  return { source, changed, children };
}
afterEach(() => {
  for (const view of codeTreeViews.value) view.dispose();
  requestedTreeView.value = undefined;
  setCodeTreeViewCommandRegistrar(undefined);
});
describe('Lite Editor TreeView API', () => {
  it('registers the standard view focus command, supports empty/loading trees and retires it on disposal', async () => {
    const registered = new Map<string, () => unknown>();
    setCodeTreeViewCommandRegistrar((id, action) => { registered.set(id, action); return { dispose() { registered.delete(id); } }; });
    let release!: (items: Item[]) => void; const pending = new Promise<Item[]>(resolve => { release = resolve; });
    const view = cast(createCodeTreeView('phoneTree', { treeDataProvider: { getChildren: () => pending, getTreeItem: item => ({ id: item.id, label: item.id }) } }));
    const focus = registered.get('phoneTree.focus')!; focus();
    expect(requestedTreeView.value).toEqual({ id: 'phoneTree', key: '', focus: true });
    view.dispose(); focus(); expect(registered.size).toBe(0); expect(requestedTreeView.value).toBeUndefined();
    release([]); await pending; expect(codeTreeViews.value).toEqual([]);
  });
  it('rejects conflicting focus registrations before reading or publishing a new tree', () => {
    const data = provider([]), external = vi.fn();
    setCodeTreeViewCommandRegistrar(() => { external(); throw new Error('focus already registered'); });
    expect(() => createCodeTreeView('collision', { treeDataProvider: data.source })).toThrow('focus already registered');
    expect(data.children).not.toHaveBeenCalled(); expect(codeTreeViews.value).toEqual([]); expect(external).toHaveBeenCalledOnce();
  });
  it('releases its focus command if provider event subscription fails during construction', () => {
    const dispose = vi.fn(); setCodeTreeViewCommandRegistrar(() => ({ dispose }));
    expect(() => createCodeTreeView('broken', { treeDataProvider: { getChildren: () => [], getTreeItem: () => ({}), onDidChangeTreeData: () => { throw new Error('broken source'); } } })).toThrow('broken source');
    expect(dispose).toHaveBeenCalledOnce(); expect(codeTreeViews.value).toEqual([]);
  });
  it('reveals unloaded descendants with stable IDs when the provider recreates its elements and parents', async () => {
    const source: vscode.TreeDataProvider<Item> = {
      getChildren: item => !item ? [{ id: 'root' }] : item.id === 'root' ? [{ id: 'child' }] : item.id === 'child' ? [{ id: 'grandchild' }] : [],
      getParent: item => item.id === 'grandchild' ? { id: 'child' } : item.id === 'child' ? { id: 'root' } : undefined,
      getTreeItem: item => Promise.resolve({ id: item.id, label: item.id, collapsibleState: item.id === 'grandchild' ? 0 : 1 }),
    };
    const view = cast(createCodeTreeView('tree', { treeDataProvider: source }));
    const external = { id: 'grandchild' };
    await view.reveal(external, { focus: true });
    const loaded = view.roots[0]!.children![0]!.children![0]!.element;
    expect(view.selection).toEqual([loaded]);
    expect(view.selection[0]).toBe(loaded);
    expect(view.selection[0]).not.toBe(external);
    expect(requestedTreeView.value).toMatchObject({ id: 'tree', key: 'id:grandchild', focus: true });
    await view.refresh();
    await view.reveal(external);
    expect(view.selection[0]).toBe(view.roots[0]!.children![0]!.children![0]!.element);
  });
  it('drops stable-ID resolution if a refresh replaces the tree while getTreeItem is pending', async () => {
    const root = { id: 'root' }, data = provider([root]);
    const view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await view.refresh();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const external = { id: 'root' };
    const getItem = data.source.getTreeItem.bind(data.source);
    data.source.getTreeItem = async item => { if (item === external) await gate; return getItem(item); };
    const pending = view.reveal(external, { focus: true });
    await Promise.resolve(); await Promise.resolve();
    await view.refresh(); release(); await pending;
    expect(view.selection).toEqual([]);
    expect(requestedTreeView.value).toBeUndefined();
  });
  it('loads lazily and emits original elements for selection, expansion and visibility', async () => {
    const child: Item = { id: 'child' },
      root: Item = { id: 'root', children: [child] };
    const data = provider([root]),
      view = cast(
        createCodeTreeView('tree', { treeDataProvider: data.source, canSelectMany: true }),
      );
    const expanded = vi.fn(),
      selected = vi.fn(),
      visible = vi.fn();
    view.onDidExpandElement(expanded);
    view.onDidChangeSelection(selected);
    view.onDidChangeVisibility(visible);
    await vi.waitFor(() => expect(view.roots).toHaveLength(1));
    expect(data.children).toHaveBeenCalledTimes(1);
    const node = view.roots[0]!;
    await view.toggle(node);
    expect(expanded.mock.calls[0]![0].element).toBe(root);
    view.select(node);
    view.select(node.children![0]!, true);
    expect(selected.mock.calls.at(-1)![0].selection).toEqual([root, child]);
    view.setVisible(true);
    view.setVisible(true);
    view.setVisible(false);
    expect(visible.mock.calls.map((call) => call[0].visible)).toEqual([true, false]);
  });
  it('keeps stable IDs, collapsed states and new selection objects across refresh', async () => {
    const root: Item = { id: 'root', expanded: true, children: [{ id: 'a' }] };
    const roots = [root],
      data = provider(roots),
      view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await vi.waitFor(() => expect(view.roots[0]?.children).toHaveLength(1));
    view.select(view.roots[0]!);
    await view.toggle(view.roots[0]!, false);
    const selected = vi.fn();
    view.onDidChangeSelection(selected);
    const replacement = { ...root };
    roots[0] = replacement;
    await view.refresh();
    expect(view.roots[0]!.expanded).toBe(false);
    expect(view.selection[0]).toBe(replacement);
    expect(selected.mock.calls[0]![0].selection[0]).toBe(replacement);
    roots.length = 0;
    await view.refresh();
    expect(view.selection).toEqual([]);
    expect(selected).toHaveBeenLastCalledWith({ selection: [] });
  });
  it('rejects stale root and child responses after refresh or disposal', async () => {
    let old!: (value: Item[]) => void;
    const source: vscode.TreeDataProvider<Item> = {
      getTreeItem: (item) => ({ label: item.id, id: item.id }),
      getChildren: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<Item[]>((resolve) => {
              old = resolve;
            }),
        )
        .mockResolvedValue([{ id: 'new' }]),
    };
    const view = cast(createCodeTreeView('tree', { treeDataProvider: source }));
    await view.refresh();
    old([{ id: 'old' }]);
    await Promise.resolve();
    expect(view.roots.map((node) => node.item.label)).toEqual(['new']);
    let provide!: (value: Item[]) => void;
    source.getChildren = () =>
      new Promise((resolve) => {
        provide = resolve;
      });
    const refresh = view.refresh();
    view.dispose();
    provide([{ id: 'late' }]);
    await refresh;
    expect(view.roots).toEqual([]);
    expect(codeTreeViews.value).toEqual([]);
  });
  it('reveals an unloaded descendant through getParent and uses original elements', async () => {
    const grandchild: Item = { id: 'grandchild' },
      child: Item = { id: 'child', children: [grandchild] },
      root: Item = { id: 'root', children: [child] };
    child.parent = root;
    grandchild.parent = child;
    const data = provider([root]),
      view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await view.reveal(grandchild, { focus: true });
    expect(view.selection[0]).toBe(grandchild);
    expect(requestedTreeView.value).toEqual({ id: 'tree', key: 'id:grandchild', focus: true });
    expect(view.roots[0]!.expanded).toBe(true);
    expect(view.roots[0]!.children![0]!.expanded).toBe(true);
  });
  it('reports duplicate IDs and child failures and permits a subsequent retry', async () => {
    const data = provider([{ id: 'duplicate' }, { id: 'duplicate' }]),
      view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await vi.waitFor(() => expect(view.error).toContain('重复节点'));
    const root = { id: 'root', children: [] };
    data.source.getChildren = (node) => {
      if (node) throw new Error('disk error');
      return [root];
    };
    await view.refresh();
    await view.toggle(view.roots[0]!);
    expect(view.roots[0]!.error).toContain('disk error');
    data.source.getChildren = (node) => (node ? [{ id: 'recovered' }] : [root]);
    await view.toggle(view.roots[0]!, true);
    expect(view.roots[0]!.children![0]!.element.id).toBe('recovered');
    expect(view.roots[0]!.error).toBe('');
  });
  it('reveals already loaded nodes through collapsed parents without a getParent callback', async () => {
    const root: Item = { id: 'root', children: [{ id: 'child' }] },
      data = provider([root]);
    delete data.source.getParent;
    const view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await vi.waitFor(() => expect(view.roots).toHaveLength(1));
    await view.toggle(view.roots[0]!, true);
    const child = view.roots[0]!.children![0]!.element;
    await view.toggle(view.roots[0]!, false);
    await view.reveal(child);
    expect(view.roots[0]!.expanded).toBe(true);
    expect(view.selection).toEqual([child]);
  });
  it('checks newly fetched descendants and leaves their state to the provider in manual mode', async () => {
    const root: Item = { id: 'root', children: [{ id: 'child' }] },
      data = provider([root]);
    const view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await vi.waitFor(() => expect(view.roots).toHaveLength(1));
    view.setCheckbox(view.roots[0]!, 1);
    await view.toggle(view.roots[0]!, true);
    expect(view.roots[0]!.children![0]!.item.checkboxState).toBe(1);
    view.dispose();
    const manual = cast(
      createCodeTreeView('manual', {
        treeDataProvider: data.source,
        manageCheckboxStateManually: true,
      }),
    );
    await vi.waitFor(() => expect(manual.roots).toHaveLength(1));
    manual.setCheckbox(manual.roots[0]!, 1);
    await manual.toggle(manual.roots[0]!, true);
    expect(manual.roots[0]!.children![0]!.item.checkboxState).toBe(0);
  });
  it('clears selection and stops pending reveal when a view is refreshed or disposed', async () => {
    const root: Item = { id: 'root' },
      data = provider([root]);
    const view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await view.reveal(root);
    expect(requestedTreeView.value?.id).toBe('tree');
    data.source.getChildren = () => {
      throw new Error('refresh failed');
    };
    const changed = vi.fn();
    view.onDidChangeSelection(changed);
    await view.refresh();
    expect(view.selection).toEqual([]);
    expect(changed).toHaveBeenLastCalledWith({ selection: [] });
    view.dispose();
    expect(requestedTreeView.value).toBeUndefined();
  });
  it('isolates same labels without IDs and refuses duplicate view registration', async () => {
    const a = { id: 'same' },
      b = { id: 'same' },
      data = provider([a, b]);
    data.source.getTreeItem = () => ({ label: 'same' });
    const view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await vi.waitFor(() => expect(view.roots).toHaveLength(2));
    expect(view.roots[0]!.key).not.toBe(view.roots[1]!.key);
    expect(() => createCodeTreeView('tree', { treeDataProvider: data.source })).toThrow('已注册');
    view.dispose();
    const registration = registerCodeTreeDataProvider('tree', data.source);
    registration.dispose();
    expect(codeTreeViews.value).toHaveLength(0);
  });
  it('keeps checkbox events typed and honors manual state management', async () => {
    const child = { id: 'child' },
      root = { id: 'root', children: [child], expanded: true },
      data = provider([root]);
    const view = cast(createCodeTreeView('tree', { treeDataProvider: data.source })),
      changed = vi.fn();
    view.onDidChangeCheckboxState(changed);
    await vi.waitFor(() => expect(view.roots[0]?.children).toHaveLength(1));
    view.setCheckbox(view.roots[0]!, 1);
    expect(changed).toHaveBeenLastCalledWith({
      items: [
        [root, 1],
        [child, 1],
      ],
    });
    view.dispose();
    const manual = cast(
      createCodeTreeView('manual', {
        treeDataProvider: data.source,
        manageCheckboxStateManually: true,
      }),
    );
    await vi.waitFor(() => expect(manual.roots[0]?.children).toHaveLength(1));
    manual.setCheckbox(manual.roots[0]!, 1);
    expect(manual.roots[0]!.children![0]!.item.checkboxState).toBe(0);
  });
  it('does not recurse indefinitely through cyclic children or parents', async () => {
    const root: Item = { id: 'root', children: [], expanded: true };
    root.children = [root];
    root.parent = root;
    const data = provider([root]),
      view = cast(createCodeTreeView('tree', { treeDataProvider: data.source }));
    await vi.waitFor(() => expect(view.roots[0]?.error).toContain('循环'));
    await expect(view.reveal({ id: 'unknown', parent: root })).rejects.toThrow('循环');
  });
});
