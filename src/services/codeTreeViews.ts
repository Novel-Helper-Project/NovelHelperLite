import { shallowRef } from 'vue';
import type * as vscode from 'vscode';
import { EventEmitter, Disposable, DataTransfer } from '@anh/compat-core';
import { CancellationTokenSource } from './codeRuntimePrimitives';
import {
  CodeTreeDrag,
  acceptsTreeDrop,
  browserTreeDrag,
  captureBrowserTreeDrop,
  performTreeDrop,
  treeDragMarker,
} from './codeTreeDragAndDrop';

export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 } as const;
export const TreeItemCheckboxState = { Unchecked: 0, Checked: 1 } as const;
export class TreeItem {
  label?: string | vscode.TreeItemLabel;
  id?: string;
  description?: string | boolean;
  tooltip?: string | vscode.MarkdownString;
  iconPath?: vscode.TreeItem['iconPath'];
  resourceUri?: vscode.Uri;
  command?: vscode.Command;
  contextValue?: string;
  accessibilityInformation?: vscode.AccessibilityInformation;
  checkboxState?: vscode.TreeItem['checkboxState'];
  collapsibleState: vscode.TreeItemCollapsibleState;
  constructor(
    label: string | vscode.TreeItemLabel | vscode.Uri,
    state: vscode.TreeItemCollapsibleState = 0,
  ) {
    if (typeof label === 'object' && 'scheme' in label) {
      this.resourceUri = label;
      this.label = label.path.split('/').at(-1) ?? label.path;
    } else this.label = label;
    this.collapsibleState = state;
  }
}
export type CodeTreeNode<T> = {
  key: string;
  element: T;
  item: vscode.TreeItem;
  parent: CodeTreeNode<T> | undefined;
  children: CodeTreeNode<T>[] | undefined;
  expanded: boolean;
  loading: boolean;
  error: string;
};
export const codeTreeRevision = shallowRef(0);
export const codeTreeViews = shallowRef<CodeTreeView<unknown>[]>([]);
export const requestedTreeView = shallowRef<{ id: string; key: string; focus: boolean }>();
let registerCommand: ((id: string, action: () => unknown) => vscode.Disposable) | undefined;
export function setCodeTreeViewCommandRegistrar(value: typeof registerCommand) { registerCommand = value; }
const changed = () => {
  codeTreeRevision.value++;
};

/** A real lazy TreeView host; it keeps extension elements intact across API events and commands. */
export class CodeTreeView<T> {
  roots: CodeTreeNode<T>[] = [];
  loading = false;
  error = '';
  disposed = false;
  private generation = 0;
  private nodes = new Map<string, CodeTreeNode<T>>();
  private identities = new Map<T, number>();
  private nextIdentity = 1;
  private expansion = new Map<string, boolean>();
  private loads = new WeakMap<CodeTreeNode<T>, Promise<void>>();
  private selectedKeys: string[] = [];
  private _visible = false;
  private _title: string | undefined;
  private _description: string | undefined;
  private _message: string | vscode.MarkdownString | undefined;
  private _badge: vscode.ViewBadge | undefined;
  private expanded = new EventEmitter<vscode.TreeViewExpansionEvent<T>>();
  private collapsed = new EventEmitter<vscode.TreeViewExpansionEvent<T>>();
  private selected = new EventEmitter<vscode.TreeViewSelectionChangeEvent<T>>();
  private visibility = new EventEmitter<vscode.TreeViewVisibilityChangeEvent>();
  private checked = new EventEmitter<vscode.TreeCheckboxChangeEvent<T>>();
  private subscription: vscode.Disposable | undefined;
  readonly onDidExpandElement = this.expanded.event;
  readonly onDidCollapseElement = this.collapsed.event;
  readonly onDidChangeSelection = this.selected.event;
  readonly onDidChangeVisibility = this.visibility.event;
  readonly onDidChangeCheckboxState = this.checked.event;
  private refreshPending: Promise<void> | undefined;
  private drags = new Set<CodeTreeDrag>();
  private drops = new Set<CancellationTokenSource>();
  constructor(
    readonly id: string,
    readonly provider: vscode.TreeDataProvider<T>,
    readonly options: vscode.TreeViewOptions<T>,
    private readonly focusCommand?: vscode.Disposable,
  ) {
    this.subscription = provider.onDidChangeTreeData?.(() => {
      void this.refresh();
    });
    void this.refresh();
  }
  get title() {
    return this._title;
  }
  requestFocus() {
    if (this.disposed) return;
    requestedTreeView.value = { id: this.id, key: '', focus: true };
    changed();
  }
  set title(value: string | undefined) {
    this._title = value;
    changed();
  }
  get description() {
    return this._description;
  }
  set description(value: string | undefined) {
    this._description = value;
    changed();
  }
  get message() {
    return this._message;
  }
  set message(value: string | vscode.MarkdownString | undefined) {
    this._message = value;
    changed();
  }
  get badge() {
    return this._badge;
  }
  set badge(value: vscode.ViewBadge | undefined) {
    this._badge = value;
    changed();
  }
  get visible() {
    return this._visible;
  }
  get selection(): readonly T[] {
    return this.selectedKeys.flatMap((key) => {
      const node = this.nodes.get(key);
      return node ? [node.element] : [];
    });
  }
  setVisible(value: boolean) {
    if (this.disposed || value === this._visible) return;
    this._visible = value;
    if (!value) this.cancelTransfers();
    this.visibility.fire({ visible: value });
    changed();
  }
  private key(element: T, item: vscode.TreeItem, parent?: CodeTreeNode<T>) {
    if (item.id !== undefined) return `id:${item.id}`;
    let identity = this.identities.get(element);
    if (!identity) {
      identity = this.nextIdentity++;
      this.identities.set(element, identity);
    }
    return `${parent?.key ?? 'root'}/element:${identity}`;
  }
  private async children(
    parent: CodeTreeNode<T> | undefined,
    version: number,
  ): Promise<CodeTreeNode<T>[]> {
    const elements = (await this.provider.getChildren(parent?.element)) ?? [];
    if (this.disposed || version !== this.generation) return [];
    const items = await Promise.all(
      elements.map(async (element) => ({
        element,
        item: await this.provider.getTreeItem(element),
      })),
    );
    if (this.disposed || version !== this.generation) return [];
    const siblings = new Set<string>();
    const nodes = items.map(({ element, item }) => {
      let ancestor = parent,
        depth = 0;
      while (ancestor) {
        if (ancestor.element === element || ++depth > 200)
          throw new Error('TreeView children 包含循环或层级过深');
        ancestor = ancestor.parent;
      }
      const key = this.key(element, item, parent);
      if (siblings.has(key) || this.nodes.has(key))
        throw new Error(`TreeView ${this.id} 包含重复节点 id: ${item.id ?? key}`);
      siblings.add(key);
      return {
        key,
        element,
        item,
        parent,
        children: undefined,
        expanded: this.expansion.get(key) ?? Number(item.collapsibleState) === 2,
        loading: false,
        error: '',
      } as CodeTreeNode<T>;
    });
    for (const node of nodes) this.nodes.set(node.key, node);
    if (!this.options.manageCheckboxStateManually && parent) {
      const state = parent.item.checkboxState;
      if (Number(typeof state === 'object' ? state.state : state) === 1) {
        const updates: [T, vscode.TreeItemCheckboxState][] = [];
        for (const node of nodes) {
          const previous = node.item.checkboxState;
          if (
            previous === undefined ||
            Number(typeof previous === 'object' ? previous.state : previous) === 1
          )
            continue;
          node.item.checkboxState = typeof previous === 'object' ? { ...previous, state: 1 } : 1;
          updates.push([node.element, 1]);
        }
        if (updates.length) this.checked.fire({ items: updates });
      }
    }
    if (this.disposed || version !== this.generation) return [];
    for (const node of nodes)
      if (node.expanded && Number(node.item.collapsibleState)) await this.load(node, version);
    return nodes;
  }
  private load(node: CodeTreeNode<T>, version = this.generation): Promise<void> {
    if (this.loads.has(node)) return this.loads.get(node)!;
    if (node.children || this.disposed) return Promise.resolve();
    node.loading = true;
    node.error = '';
    changed();
    const job = (async () => {
      try {
        const children = await this.children(node, version);
        if (version === this.generation && !this.disposed) node.children = children;
      } catch (error) {
        if (version === this.generation && !this.disposed) node.error = String(error);
      } finally {
        node.loading = false;
        this.loads.delete(node);
        if (!this.disposed && version === this.generation) changed();
      }
    })();
    this.loads.set(node, job);
    return job;
  }
  refresh(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.cancelTransfers();
    const version = ++this.generation;
    const previous = this.selection;
    this.loading = true;
    this.error = '';
    this.nodes = new Map();
    changed();
    const job = (async () => {
      try {
        const roots = await this.children(undefined, version);
        if (version !== this.generation || this.disposed) return;
        this.roots = roots;
        this.selectedKeys = this.selectedKeys.filter((key) => this.nodes.has(key));
        const next = this.selection;
        if (
          previous.length !== next.length ||
          previous.some((value, index) => value !== next[index])
        )
          this.selected.fire({ selection: next });
      } catch (error) {
        if (version === this.generation && !this.disposed) {
          this.roots = [];
          this.nodes.clear();
          this.selectedKeys = [];
          if (previous.length) this.selected.fire({ selection: [] });
          this.error = String(error);
        }
      } finally {
        if (version === this.generation && !this.disposed) {
          this.loading = false;
          changed();
        }
      }
    })();
    this.refreshPending = job;
    return job;
  }
  async toggle(node: CodeTreeNode<T>, expand = !node.expanded) {
    if (this.disposed || this.nodes.get(node.key) !== node || !Number(node.item.collapsibleState))
      return;
    if (node.expanded !== expand) {
      node.expanded = expand;
      this.expansion.set(node.key, expand);
      (expand ? this.expanded : this.collapsed).fire({ element: node.element });
      changed();
    }
    if (expand) await this.load(node);
  }
  select(node: CodeTreeNode<T>, extend = false) {
    if (this.disposed || this.nodes.get(node.key) !== node) return;
    const keys =
      extend && this.options.canSelectMany
        ? this.selectedKeys.includes(node.key)
          ? this.selectedKeys.filter((key) => key !== node.key)
          : [...this.selectedKeys, node.key]
        : [node.key];
    if (
      keys.length === this.selectedKeys.length &&
      keys.every((key, index) => this.selectedKeys[index] === key)
    )
      return;
    this.selectedKeys = keys;
    this.selected.fire({ selection: this.selection });
    changed();
  }
  private cancelTransfers() {
    for (const drag of this.drags) drag.cancel();
    for (const drop of this.drops) drop.cancel();
    this.drags.clear();
    this.drops.clear();
  }
  beginDrag(node: CodeTreeNode<T>): CodeTreeDrag | undefined {
    const controller = this.options.dragAndDropController;
    if (!controller || this.disposed || this.nodes.get(node.key) !== node) return;
    if (!this.selectedKeys.includes(node.key)) this.select(node);
    const version = this.generation;
    const selected = this.selectedKeys.flatMap((key) => {
      const candidate = this.nodes.get(key);
      return candidate ? [candidate] : [];
    });
    const drag = new CodeTreeDrag(
      this.id,
      controller as unknown as vscode.TreeDragAndDropController<unknown>,
      () => !this.disposed && version === this.generation,
      selected.map((candidate) => candidate.element),
      selected.flatMap((candidate) =>
        candidate.item.resourceUri ? [candidate.item.resourceUri.toString()] : [],
      ),
    );
    this.drags.add(drag);
    drag.cancellation.token.onCancellationRequested(() => this.drags.delete(drag));
    return drag;
  }
  acceptsDrop(types: readonly string[]) {
    const controller = this.options.dragAndDropController;
    return (
      !this.disposed &&
      !!controller?.handleDrop &&
      acceptsTreeDrop(controller as unknown as vscode.TreeDragAndDropController<unknown>, types)
    );
  }
  async drop(
    target: CodeTreeNode<T> | undefined,
    input: CodeTreeDrag | DataTransfer | globalThis.DataTransfer,
  ): Promise<boolean> {
    const controller = this.options.dragAndDropController;
    if (!controller || this.disposed || (target && this.nodes.get(target.key) !== target))
      return false;
    const version = this.generation,
      cancellation = new CancellationTokenSource();
    let active = true;
    const current = () =>
      active &&
      !this.disposed &&
      version === this.generation &&
      !cancellation.token.isCancellationRequested;
    this.drops.add(cancellation);
    try {
      let transfer: CodeTreeDrag | DataTransfer;
      if (input instanceof CodeTreeDrag || input instanceof DataTransfer) transfer = input;
      else if (Array.from(input.types).includes(treeDragMarker)) {
        const session = browserTreeDrag(input);
        if (!session) return false;
        transfer = session;
      } else transfer = captureBrowserTreeDrop(input, current);
      return await performTreeDrop({
        controller,
        target: target?.element,
        input: transfer,
        current,
        cancellation,
      });
    } finally {
      active = false;
      this.drops.delete(cancellation);
      cancellation.dispose();
    }
  }
  setCheckbox(node: CodeTreeNode<T>, state: vscode.TreeItemCheckboxState) {
    if (this.disposed || this.nodes.get(node.key) !== node) return;
    const items: [T, vscode.TreeItemCheckboxState][] = [];
    const update = (target: CodeTreeNode<T>, value: vscode.TreeItemCheckboxState) => {
      const previous = target.item.checkboxState;
      if (
        previous === undefined ||
        Number(typeof previous === 'object' ? previous.state : previous) === Number(value)
      )
        return;
      target.item.checkboxState =
        typeof previous === 'object' ? { ...previous, state: value } : value;
      items.push([target.element, value]);
    };
    const descend = (target: CodeTreeNode<T>) => {
      update(target, state);
      if (!this.options.manageCheckboxStateManually)
        for (const child of target.children ?? []) descend(child);
    };
    descend(node);
    if (!this.options.manageCheckboxStateManually) {
      let parent = node.parent;
      while (parent) {
        const checked = parent.children
          ?.filter((child) => child.item.checkboxState !== undefined)
          .every(
            (child) =>
              Number(
                typeof child.item.checkboxState === 'object'
                  ? child.item.checkboxState.state
                  : child.item.checkboxState,
              ) === 1,
          );
        update(parent, checked ? 1 : 0);
        parent = parent.parent;
      }
    }
    if (items.length) {
      this.checked.fire({ items });
      changed();
    }
  }
  async collapseAll() {
    for (const node of this.nodes.values()) if (node.expanded) await this.toggle(node, false);
  }
  async reveal(
    element: T,
    options: { select?: boolean; focus?: boolean; expand?: boolean | number } = {},
  ) {
    await this.refreshPending;
    if (this.disposed) return;
    const version = this.generation;
    const valid = () => !this.disposed && version === this.generation;
    const findNode = async (target: T) => {
      const existing = [...this.nodes.values()].find(node => node.element === target);
      if (existing) return existing;
      const item = await this.provider.getTreeItem(target);
      return valid() && item.id !== undefined ? this.nodes.get(`id:${item.id}`) : undefined;
    };
    let node = await findNode(element);
    if (!valid()) return;
    if (!node && this.provider.getParent) {
      const ancestors: T[] = [],
        seen = new Set<T>();
      let current: T | null | undefined = element;
      while (current !== undefined && current !== null) {
        if (seen.has(current) || ancestors.length > 200)
          throw new Error('TreeView parent 链包含循环或过深');
        seen.add(current);
        ancestors.unshift(current);
        current = await this.provider.getParent(current);
        if (!valid()) return;
      }
      for (const ancestor of ancestors) {
        node = await findNode(ancestor);
        if (!valid()) return;
        if (!node) throw new Error('无法在 TreeView 中定位节点');
        if (ancestor !== element) await this.toggle(node, true);
        if (!valid()) return;
      }
    }
    if (!node) throw new Error('reveal 需要已加载的节点或 provider.getParent');
    const parents: CodeTreeNode<T>[] = [];
    for (let parent = node.parent; parent; parent = parent.parent) parents.unshift(parent);
    for (const parent of parents) {
      await this.toggle(parent, true);
      if (!valid()) return;
    }
    if (options.select !== false) this.select(node);
    const expand =
      options.expand === true ? 1 : Math.max(0, Math.min(3, Number(options.expand) || 0));
    const walk = async (target: CodeTreeNode<T>, depth: number): Promise<void> => {
      if (!depth || !valid()) return;
      await this.toggle(target, true);
      for (const child of target.children ?? []) await walk(child, depth - 1);
    };
    await walk(node, expand);
    if (!valid()) return;
    requestedTreeView.value = { id: this.id, key: node.key, focus: options.focus ?? false };
    changed();
  }
  dispose() {
    if (this.disposed) return;
    this.cancelTransfers();
    this.setVisible(false);
    this.disposed = true;
    this.generation++;
    this.focusCommand?.dispose();
    this.subscription?.dispose();
    for (const emitter of [
      this.expanded,
      this.collapsed,
      this.selected,
      this.visibility,
      this.checked,
    ])
      emitter.dispose();
    this.nodes.clear();
    this.identities.clear();
    this.roots = [];
    this.selectedKeys = [];
    if (requestedTreeView.value?.id === this.id) requestedTreeView.value = undefined;
    codeTreeViews.value = codeTreeViews.value.filter((view) => view !== (this as unknown));
    changed();
  }
}
export function createCodeTreeView<T>(
  id: string,
  options: vscode.TreeViewOptions<T>,
): vscode.TreeView<T> {
  if (codeTreeViews.value.some((view) => view.id === id)) throw new Error(`TreeView 已注册：${id}`);
  let view: CodeTreeView<T> | undefined;
  const registration = registerCommand?.(`${id}.focus`, () => view?.requestFocus());
  try { view = new CodeTreeView(id, options.treeDataProvider, options, registration); }
  catch (error) { registration?.dispose(); throw error; }
  codeTreeViews.value = [...codeTreeViews.value, view as unknown as CodeTreeView<unknown>];
  return view as unknown as vscode.TreeView<T>;
}
export function registerCodeTreeDataProvider<T>(
  id: string,
  provider: vscode.TreeDataProvider<T>,
): vscode.Disposable {
  const view = createCodeTreeView(id, { treeDataProvider: provider });
  return new Disposable(() => view.dispose());
}
