/** Standard Explorer transport. It reveals workspace resources without opening an editor. */
import type * as vscode from 'vscode';
import { nextTick, watch } from 'vue';
import { Disposable } from '@anh/compat-core';
import { useWorkspaceStore } from 'src/stores/workspace';
import Fs, { type FsEntry } from './filesystem';
import { FileSystemError, resolveCodeWorkspacePath, workspaceFolder } from './codeWorkspace';

export interface CodeExplorerRevealRequest {
  readonly root: FsEntry;
  readonly entry: FsEntry;
  /** Actual filesystem names, already decoded, relative to the captured root. */
  readonly parts: readonly string[];
  isCurrent(): boolean;
}
type Revealer = (request: CodeExplorerRevealRequest) => Promise<void>;
let renderer: { reveal: Revealer } | undefined;
let revision = 0;

export function registerCodeExplorerRevealer(reveal: Revealer) {
  if (renderer) throw new Error('资源管理器已注册');
  const owner = { reveal };
  renderer = owner;
  return new Disposable(() => {
    if (renderer === owner) { renderer = undefined; ++revision; }
  });
}

export async function revealCodeResourceInExplorer(resource: vscode.Uri): Promise<void> {
  if (!resource || resource.scheme !== 'file' || typeof resource.path !== 'string')
    throw FileSystemError.NoPermissions('revealInExplorer 需要工作区文件 URI');
  const store = useWorkspaceStore(), { root, parts } = resolveCodeWorkspacePath(resource);
  const owner = renderer, workspaceId = store.state.workspaceId, requestRevision = ++revision;
  if (!owner) throw FileSystemError.Unavailable('资源管理器尚未就绪');
  let retired = false;
  const stop = watch(() => [store.state.rootEntry, store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const isCurrent = () => !retired && renderer === owner && revision === requestRevision &&
    store.state.rootEntry === root && store.state.workspaceId === workspaceId;
  const assertCurrent = () => { if (!isCurrent()) throw FileSystemError.Unavailable('资源定位已失效'); };
  // Match native drive / UNC names without losing the actual casing used by the tree.
  const base = workspaceFolder()!.uri;
  const insensitive = /^\/[a-z]:/i.test(base.path) || !!base.authority;
  const equal = (a: string, b: string) => insensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
  try {
    let entry = root;
    const names: string[] = [];
    for (const part of parts) {
      assertCurrent();
      if (entry.kind !== 'directory') throw FileSystemError.FileNotADirectory(resource);
      const children = await Fs.list(entry);
      assertCurrent();
      const child = children.find(candidate => equal(candidate.name, part));
      if (!child) throw FileSystemError.FileNotFound(resource);
      entry = child; names.push(child.name);
    }
    assertCurrent();
    await owner.reveal({ root, entry, parts: names, isCurrent });
    assertCurrent();
  } finally { stop(); }
}

export interface CodeExplorerNode {
  key: string;
  label: string;
  children?: readonly CodeExplorerNode[];
}

/** Walk the loaded tree by segments; keys may mix native and browser separators. */
export function findCodeExplorerPath<N extends CodeExplorerNode>(tree: readonly N[], parts: readonly string[]): N[] | undefined {
  const root = tree[0];
  if (!root) return;
  const path = [root];
  let node = root;
  for (const part of parts) {
    const child = node.children?.find(candidate => candidate.label === part) as N | undefined;
    if (!child) return;
    path.push(child); node = child;
  }
  return path;
}

export function createCodeExplorerRevealer<N extends CodeExplorerNode>(view: {
  root(): FsEntry | null;
  nodes(): readonly N[];
  refresh(isCurrent: () => boolean): Promise<void>;
  select(path: readonly N[]): void;
  row(key: string): HTMLElement | undefined;
}): Revealer {
  return async request => {
    const isCurrent = () => request.isCurrent() && view.root() === request.root;
    const assertCurrent = () => { if (!isCurrent()) throw FileSystemError.Unavailable('文件树已切换'); };
    assertCurrent();
    let path = findCodeExplorerPath(view.nodes(), request.parts);
    if (!path) {
      await view.refresh(isCurrent);
      assertCurrent();
      path = findCodeExplorerPath(view.nodes(), request.parts);
    }
    if (!path) throw FileSystemError.FileNotFound(request.entry.path ?? request.entry.name);
    view.select(path);
    window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'explorer' }));
    await nextTick();
    assertCurrent();
    const row = view.row(path[path.length - 1]!.key);
    if (!row) throw FileSystemError.Unavailable('文件树目标尚未渲染');
    row.focus({ preventScroll: true });
    assertCurrent();
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
}
