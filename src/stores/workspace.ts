import { reactive, markRaw, watch } from 'vue';
import {
  groupIds,
  splitLayout,
  removeLayoutGroup,
  setLayoutRatio,
  type EditorLayoutNode,
  type SplitDirection,
} from 'src/services/editorGroupLayout';
import Fs from 'src/services/filesystem';
import {
  readWorkspaceState,
  saveWorkspaceState,
  type PersistedOpenFile,
  type PersistedWorkspaceState,
} from 'src/services/workspaceState';
import type { EditorViewState, ImageViewState, DocumentContentChange } from 'src/types/editorState';
import type { FsEntry } from 'src/services/filesystem/types';
import type { Directory as CapDirectory } from '@capacitor/filesystem';
import { storage } from 'src/services/storage';
import { workspaceDocumentContentChanging, workspaceDocumentClosed } from 'src/services/codeDocumentSignals';

const MAX_PERSIST_CONTENT_LENGTH = 400_000; // ~400 KB
const MAX_PERSIST_STATE_SIZE = 900_000; // ~900 KB JSON length safeguard
const CONTENT_KEY_PREFIX = 'workspace.content';

let nextFileUid = 1;
let nextEditorInstance = 1_000_000_000;
let nextLayoutId = 1;
const layoutId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${nextLayoutId++}`;

/** Registered editor viewType, stored on each tab. */
export type EditorMode = string;

export type DiffFileData = {
  filePath: string;
  staged: boolean;
  original: string;
  modified: string;
  originalLabel: string;
  modifiedLabel: string;
  language?: string;
};

export type OpenFile = {
  uid: number; // 唯一标识符,用于 keep-alive 的 key
  editorInstanceId?: number; // 标签页拥有的编辑器视图身份；uid 始终指向文档
  editorGroupId?: string;
  path: string;
  resourceUri?: string; // Extension FileSystemProvider identity; never a project path.
  isReadonly?: boolean;
  diffData?: DiffFileData; // Git 差异对比视图数据
  name: string;
  content: string;
  handle?: FileSystemFileHandle | null;
  fsEntry?: FsEntry;
  workspaceRoot?: FsEntry;
  trackingError?: string;
  mime?: string;
  mediaUrl?: string;
  isImage?: boolean;
  isSettings?: boolean; // 标记为设置页面
  webviewId?: string; // Ephemeral extension panel; never a workspace document.
  webviewType?: string;
  onSave?: (content: string) => Promise<void> | void; // 自定义保存回调
  savedContent?: string;
  imageState?: ImageViewState;
  viewState?: EditorViewState;
  editorMode?: EditorMode; // 编辑器模式 (Monaco/Milkdown 切换用)
  activeEditorId?: string; // 当前实际使用的编辑器 ID
  lastAccessTime?: number; // 最后访问时间戳 (GC 用)
  isUnloaded?: boolean; // 标记是否已卸载 (只保留状态)
};
export type EditorTab = {
  fileUid: number;
  instanceId: number;
  viewState?: EditorViewState;
  imageState?: ImageViewState;
  editorMode?: EditorMode;
  activeEditorId?: string;
};
export type EditorGroup = { id: string; tabs: EditorTab[]; activeFileUid: number | null; locked?: boolean; lockRevision?: number; automaticLockRevision?: number };
export type EditorGroupsState = {
  root: EditorLayoutNode;
  groups: Record<string, EditorGroup>;
  activeGroupId: string;
};
function emptyEditorGroups(): EditorGroupsState {
  const id = layoutId('group');
  return {
    root: { kind: 'group', id },
    groups: { [id]: { id, tabs: [], activeFileUid: null } },
    activeGroupId: id,
  };
}

type WorkspaceState = {
  editorGroups: EditorGroupsState;
  openFiles: OpenFile[];
  currentFile: OpenFile | null;
  rootHandle: FileSystemDirectoryHandle | null;
  workspaceId: string;
  workspacePath: string;
  workspaceCapDirectory?: CapDirectory | null;
  rootEntry: FsEntry | null;
  sidebarPanelVisible: boolean;
  shellVisible: boolean;
};

const state = reactive<WorkspaceState>({
  editorGroups: emptyEditorGroups(),
  openFiles: [],
  currentFile: null,
  rootHandle: null,
  workspaceId: '',
  workspacePath: '',
  workspaceCapDirectory: null,
  rootEntry: null,
  sidebarPanelVisible: true,
  shellVisible: true,
});

const tabViews = new Map<number, OpenFile>();
let lockWorkspaceRevision = 0;
watch(() => [state.rootEntry, state.workspaceId] as const, () => {
  lockWorkspaceRevision++;
  for (const group of Object.values(state.editorGroups.groups)) {
    if (group.locked && group.automaticLockRevision !== undefined && group.automaticLockRevision === group.lockRevision) {
      group.locked = false; group.lockRevision = (group.lockRevision ?? 0) + 1;
    }
  }
}, { flush: 'sync' });
function ensureEditorGroups() {
  const uids = new Set(state.openFiles.map((file) => file.uid));
  for (const group of Object.values(state.editorGroups.groups)) {
    group.tabs = group.tabs.filter((tab) => uids.has(tab.fileUid));
    if (!group.tabs.some((tab) => tab.fileUid === group.activeFileUid))
      group.activeFileUid = group.tabs[0]?.fileUid ?? null;
  }
  const instances = new Set(
    Object.values(state.editorGroups.groups).flatMap((group) =>
      group.tabs.map((tab) => tab.instanceId),
    ),
  );
  for (const id of tabViews.keys()) if (!instances.has(id)) tabViews.delete(id);
}
function syncActiveDocument() {
  const group = state.editorGroups.groups[state.editorGroups.activeGroupId];
  state.currentFile = state.openFiles.find((file) => file.uid === group?.activeFileUid) ?? null;
}
function focusEditorGroup(id: string) {
  if (!state.editorGroups.groups[id]) return;
  state.editorGroups.activeGroupId = id;
  syncActiveDocument();
  schedulePersist();
}
function makeTab(fileUid: number, source?: EditorTab): EditorTab {
  const copy = source ? (JSON.parse(JSON.stringify(source)) as EditorTab) : {};
  return { ...copy, fileUid, instanceId: nextEditorInstance++ };
}
function openFileInGroup(
  fileUid: number,
  groupId?: string,
  focus = true,
) {
  ensureEditorGroups();
  const previous = state.editorGroups.activeGroupId;
  if (groupId === undefined) {
    groupId = previous;
    const active = state.editorGroups.groups[groupId];
    if (active?.locked && !active.tabs.some(tab => tab.fileUid === fileUid)) {
      const available = groupIds(state.editorGroups.root).filter(id => !state.editorGroups.groups[id]?.locked);
      groupId = available.find(id => state.editorGroups.groups[id]?.tabs.some(tab => tab.fileUid === fileUid))
        ?? available[0] ?? splitEditorGroup(previous, 'right', false) ?? previous;
    }
  }
  const group = state.editorGroups.groups[groupId];
  if (!group || !state.openFiles.some((file) => file.uid === fileUid)) return;
  if (state.openFiles.find(file => file.uid === fileUid)?.webviewId) {
    for (const other of Object.values(state.editorGroups.groups)) if (other !== group) {
      other.tabs = other.tabs.filter(tab => tab.fileUid !== fileUid);
      if (other.activeFileUid === fileUid) other.activeFileUid = other.tabs[0]?.fileUid ?? null;
    }
  }
  if (!group.tabs.some((tab) => tab.fileUid === fileUid)) group.tabs.push(makeTab(fileUid));
  group.activeFileUid = fileUid;
  if (focus) focusEditorGroup(groupId);
  else if (state.editorGroups.activeGroupId !== previous) focusEditorGroup(previous);
  schedulePersist();
  return groupId;
}
/** Explicit lock commands invalidate any previous automatic lease, even when the value is unchanged. */
function setEditorGroupLocked(id: string, locked: boolean) {
  const group = state.editorGroups.groups[id];
  if (!group) return;
  group.lockRevision = (group.lockRevision ?? 0) + 1;
  group.locked = locked;
  schedulePersist();
}
function acquireEditorGroupLock(id: string) {
  const group = state.editorGroups.groups[id], root = state.rootEntry, workspaceId = state.workspaceId;
  if (!group || group.locked) return;
  setEditorGroupLocked(id, true);
  const revision = group.lockRevision!;
  const workspaceRevision = lockWorkspaceRevision;
  group.automaticLockRevision = revision;
  const current = () => lockWorkspaceRevision === workspaceRevision && state.rootEntry === root && state.workspaceId === workspaceId && state.editorGroups.groups[id] === group
    && group.lockRevision === revision && !!group.locked;
  return {
    get isActive() { return current(); },
    dispose() { if (current()) setEditorGroupLocked(id, false); },
  };
}
function getGroupFiles(groupId: string): OpenFile[] {
  const group = state.editorGroups.groups[groupId];
  if (!group) return [];
  return group.tabs.flatMap((tab) => {
    const document = state.openFiles.find((file) => file.uid === tab.fileUid);
    if (!document) return [];
    let view = tabViews.get(tab.instanceId);
    if (!view) {
      const source = () => state.openFiles.find((file) => file.uid === tab.fileUid) ?? document;
      const forwarded: (keyof OpenFile)[] = [
        'uid',
        'path',
        'resourceUri',
        'isReadonly',
        'name',
        'content',
        'handle',
        'fsEntry',
        'workspaceRoot',
        'trackingError',
        'mime',
        'mediaUrl',
        'isImage',
        'isSettings',
        'diffData',
        'webviewId',
        'webviewType',
        'onSave',
        'savedContent',
        'lastAccessTime',
        'isUnloaded',
      ];
      view = { editorInstanceId: tab.instanceId, editorGroupId: groupId } as OpenFile;
      for (const key of forwarded)
        Object.defineProperty(view, key, {
          enumerable: true,
          configurable: true,
          get: () => source()[key],
          set: (value: unknown) => {
            Reflect.set(source(), key, value);
          },
        });
      for (const key of ['viewState', 'imageState', 'editorMode', 'activeEditorId'] as const)
        Object.defineProperty(view, key, {
          enumerable: true,
          configurable: true,
          get: () => tab[key] ?? source()[key],
          set: (value: unknown) => {
            if (tab[key] === value) return;
            Reflect.set(tab, key, value);
            if (key !== 'activeEditorId') {
              schedulePersist(key === 'viewState' ? 800 : 150);
            }
          },
        });
      tabViews.set(tab.instanceId, markRaw(view));
    }
    return [view];
  });
}
function setTabViewState(groupId: string, fileUid: number, viewState?: EditorViewState) {
  const tab = state.editorGroups.groups[groupId]?.tabs.find((tab) => tab.fileUid === fileUid);
  if (!tab) return;
  if (viewState) tab.viewState = viewState;
  else delete tab.viewState;
  schedulePersist(800);
}
function splitEditorGroup(
  groupId: string,
  direction: SplitDirection,
  copyActive = true,
): string | null {
  const source = state.editorGroups.groups[groupId];
  if (!source) return null;
  const id = layoutId('group');
  const current = source.tabs.find((tab) => tab.fileUid === source.activeFileUid);
  if (current && copyActive && state.openFiles.find(file => file.uid === current.fileUid)?.webviewId) {
    source.tabs = source.tabs.filter(tab => tab !== current);
    source.activeFileUid = source.tabs[0]?.fileUid ?? null;
  }
  state.editorGroups.groups[id] = {
    id,
    tabs: current && copyActive ? [makeTab(current.fileUid, current)] : [],
    activeFileUid: current && copyActive ? current.fileUid : null,
  };
  state.editorGroups.root = splitLayout(
    state.editorGroups.root,
    groupId,
    id,
    layoutId('split'),
    direction,
  );
  focusEditorGroup(id);
  return id;
}
function removeEmptyEditorGroup(groupId: string) {
  const group = state.editorGroups.groups[groupId];
  if (!group || group.tabs.length || Object.keys(state.editorGroups.groups).length < 2) return;
  const remaining = removeLayoutGroup(state.editorGroups.root, groupId);
  if (!remaining) return;
  state.editorGroups.root = remaining;
  delete state.editorGroups.groups[groupId];
  if (state.editorGroups.activeGroupId === groupId)
    state.editorGroups.activeGroupId = groupIds(remaining)[0]!;
  syncActiveDocument();
}
function moveEditorTab(fileUid: number, from: string, to: string, copy = false, index?: number) {
  if (state.openFiles.find(file => file.uid === fileUid)?.webviewId) copy = false;
  const source = state.editorGroups.groups[from],
    target = state.editorGroups.groups[to];
  const tab = source?.tabs.find((tab) => tab.fileUid === fileUid);
  if (!source || !target || !tab) return;
  if (source === target) {
    if (index !== undefined) {
      const before = source.tabs.indexOf(tab);
      source.tabs.splice(before, 1);
      source.tabs.splice(
        Math.max(0, Math.min(index > before ? index - 1 : index, source.tabs.length)),
        0,
        tab,
      );
    }
  } else {
    if (!target.tabs.some((tab) => tab.fileUid === fileUid))
      target.tabs.splice(index ?? target.tabs.length, 0, makeTab(fileUid, tab));
    if (!copy) {
      source.tabs = source.tabs.filter((tab) => tab.fileUid !== fileUid);
      if (source.activeFileUid === fileUid) source.activeFileUid = source.tabs[0]?.fileUid ?? null;
      removeEmptyEditorGroup(from);
    }
  }
  target.activeFileUid = fileUid;
  focusEditorGroup(to);
  ensureEditorGroups();
  schedulePersist();
}
function closeEditorTab(groupId: string, fileUid: number) {
  const group = state.editorGroups.groups[groupId];
  if (!group?.tabs.some((tab) => tab.fileUid === fileUid)) return;
  const elsewhere = Object.values(state.editorGroups.groups).some(
    (other) => other.id !== groupId && other.tabs.some((tab) => tab.fileUid === fileUid),
  );
  if (!elsewhere) {
    const file = state.openFiles.find((file) => file.uid === fileUid);
    if (file) closeFile(file.path);
    return;
  }
  const index = group.tabs.findIndex((tab) => tab.fileUid === fileUid);
  group.tabs = group.tabs.filter((tab) => tab.fileUid !== fileUid);
  if (group.activeFileUid === fileUid)
    group.activeFileUid = group.tabs[Math.min(index, group.tabs.length - 1)]?.fileUid ?? null;
  removeEmptyEditorGroup(groupId);
  syncActiveDocument();
  ensureEditorGroups();
  schedulePersist();
}
function joinEditorGroup(groupId: string, targetId?: string) {
  const ids = groupIds(state.editorGroups.root),
    index = ids.indexOf(groupId);
  const target = targetId ?? ids[index + 1] ?? ids[index - 1];
  const group = state.editorGroups.groups[groupId];
  if (!group || !target || target === groupId) return;
  for (const tab of [...group.tabs]) moveEditorTab(tab.fileUid, groupId, target);
  removeEmptyEditorGroup(groupId);
  focusEditorGroup(target);
  schedulePersist();
}
function resizeEditorSplit(id: string, ratio: number) {
  setLayoutRatio(state.editorGroups.root, id, ratio);
  schedulePersist();
}
function serializeEditorGroups(): NonNullable<PersistedWorkspaceState['editorGroups']> {
  return {
    root: JSON.parse(JSON.stringify(state.editorGroups.root)) as EditorLayoutNode,
    activeGroupId: state.editorGroups.activeGroupId,
    groups: Object.values(state.editorGroups.groups).map((group) => ({
      id: group.id,
      ...(group.locked && (group.automaticLockRevision === undefined || group.automaticLockRevision !== group.lockRevision) ? { locked: true } : {}),
      activePath: state.openFiles.find((file) => file.uid === group.activeFileUid && !file.webviewId && !file.resourceUri)?.path ?? null,
      tabs: group.tabs.flatMap((tab) => {
        const file = state.openFiles.find((file) => file.uid === tab.fileUid);
        if (!file || file.webviewId || file.resourceUri) return [];
        const { instanceId: _instance, fileUid: _uid, ...local } = tab;
        void _instance;
        void _uid;
        return [{ path: file.path, ...local }];
      }),
    })),
  };
}
function restoreEditorGroups(persisted?: PersistedWorkspaceState['editorGroups']) {
  state.editorGroups = emptyEditorGroups();
  tabViews.clear();
  const seen = new Set<string>();
  function valid(node: EditorLayoutNode | null | undefined, depth = 0): boolean {
    if (
      !node ||
      typeof node !== 'object' ||
      typeof node.id !== 'string' ||
      seen.has(node.id) ||
      depth > 64
    )
      return false;
    seen.add(node.id);
    return node.kind === 'group'
      ? true
      : node.kind === 'split' &&
          ['horizontal', 'vertical'].includes(node.axis) &&
          Number.isFinite(node.ratio) &&
          node.ratio >= 0.08 &&
          node.ratio <= 0.92 &&
          valid(node.first, depth + 1) &&
          valid(node.second, depth + 1);
  }
  if (persisted && valid(persisted.root) && Array.isArray(persisted.groups)) {
    const ids = groupIds(persisted.root),
      groups: Record<string, EditorGroup> = {};
    for (const id of ids) {
      const saved = persisted.groups.find((group) => group.id === id);
      if (!saved || !Array.isArray(saved.tabs)) {
        restoreEditorGroups();
        return;
      }
      const tabs: EditorTab[] = [];
      for (const tab of saved.tabs) {
        const file = state.openFiles.find((file) => file.path === tab.path);
        if (!file || tabs.some((item) => item.fileUid === file.uid)) continue;
        tabs.push({
          ...makeTab(file.uid),
          ...(tab.viewState && typeof tab.viewState === 'object'
            ? { viewState: tab.viewState }
            : {}),
          ...(tab.imageState && typeof tab.imageState === 'object'
            ? { imageState: tab.imageState }
            : {}),
          ...(typeof tab.editorMode === 'string' && tab.editorMode.length > 0 && tab.editorMode.length < 256
            ? { editorMode: tab.editorMode }
            : {}),
          ...(typeof tab.activeEditorId === 'string' ? { activeEditorId: tab.activeEditorId } : {}),
        });
      }
      const active = state.openFiles.find((file) => file.path === saved.activePath)?.uid;
      groups[id] = {
        id,
        ...(saved.locked === true ? { locked: true } : {}),
        tabs,
        activeFileUid: tabs.some((tab) => tab.fileUid === active)
          ? active!
          : (tabs[0]?.fileUid ?? null),
      };
    }
    state.editorGroups = {
      root: JSON.parse(JSON.stringify(persisted.root)) as EditorLayoutNode,
      groups,
      activeGroupId: ids.includes(persisted.activeGroupId) ? persisted.activeGroupId : ids[0]!,
    };
  }
  // Old sessions become one group; orphaned documents are never silently discarded.
  const target = state.editorGroups.groups[state.editorGroups.activeGroupId]!;
  for (const file of state.openFiles) {
    if (
      !Object.values(state.editorGroups.groups).some((group) =>
        group.tabs.some((tab) => tab.fileUid === file.uid),
      )
    )
      target.tabs.push(makeTab(file.uid));
  }
  if (!target.tabs.some((tab) => tab.fileUid === target.activeFileUid))
    target.activeFileUid =
      target.tabs.find((tab) => tab.fileUid === state.currentFile?.uid)?.fileUid ??
      target.tabs[0]?.fileUid ??
      null;
  syncActiveDocument();
}
function updateFileContent(uid: number, content: string, changes?: readonly DocumentContentChange[]) {
  const file = state.openFiles.find((file) => file.uid === uid);
  if (!file || file.content === content) return;
  workspaceDocumentContentChanging.fire({ file, root: file.workspaceRoot ?? state.rootEntry,
    before: file.content, after: content, at: Date.now(), ...(changes ? { changes } : {}) });
  file.content = content;
  schedulePersist();
}

function upsertAndFocus(file: Omit<OpenFile, 'uid'> & { uid?: number }, focus = true) {
  let document: OpenFile;
  if (!file.workspaceRoot && state.rootEntry && !file.isSettings && !file.webviewId && !file.resourceUri)
    file = { ...file, workspaceRoot: state.rootEntry };
  const idx = state.openFiles.findIndex((f) => f.path === file.path);
  const now = Date.now();
  if (idx >= 0) {
    const existing = state.openFiles[idx];
    if (!existing) return;
    const savedContent = file.savedContent ?? existing.savedContent ?? existing.content;
    const merged: OpenFile = {
      ...existing,
      ...file,
      savedContent,
      uid: existing.uid,
      lastAccessTime: now,
      isUnloaded: false, // 重新加载
    };
    // Reopening a file must not replace an unsaved editor buffer with disk content.
    if (existing.content !== (existing.savedContent ?? existing.content)) {
      merged.content = existing.content;
      merged.savedContent = existing.savedContent ?? existing.content;
    }
    state.openFiles[idx] = merged;
    document = state.openFiles[idx]!;
  } else {
    const savedContent = file.savedContent ?? file.content;
    const newFile: OpenFile = {
      uid: nextFileUid++,
      ...file,
      savedContent,
      lastAccessTime: now,
      isUnloaded: false,
    };
    state.openFiles.push(newFile);
    document = state.openFiles[state.openFiles.length - 1]!;
  }
  if (focus && document) openFileInGroup(document.uid);
  scheduleGC();
  schedulePersist();
  return document;
}
function loadDocument(file: Omit<OpenFile, 'uid'> & { uid?: number }) { return upsertAndFocus(file, false); }

function setActiveFile(path: string, groupId?: string) {
  const target = state.openFiles.find((f) => f.path === path) || null;
  if (target) {
    target.lastAccessTime = Date.now();
  }
  if (target) openFileInGroup(target.uid, groupId);
  else state.currentFile = null;
  schedulePersist();
}

function markEntryHandleRaw(entry: FsEntry | null | undefined) {
  if (entry?.webHandle) {
    entry.webHandle = markRaw(entry.webHandle);
  }
}

function setRootHandle(handle: FileSystemDirectoryHandle | null) {
  state.rootHandle = handle ? markRaw(handle) : null;
}

function setRootEntry(entry: FsEntry | null) {
  markEntryHandleRaw(entry);
  state.rootEntry = entry;
}

function setSidebarPanelVisible(visible: boolean) {
  state.sidebarPanelVisible = visible;
  schedulePersist();
}

function setShellVisible(visible: boolean) {
  state.shellVisible = visible;
  schedulePersist();
}

function updateCurrentContent(content: string) {
  if (!state.currentFile) return;
  updateFileContent(state.currentFile.uid, content);
}

async function reloadWorkspaceFilesFromDisk(): Promise<void> {
  for (const file of state.openFiles) {
    if (!file.fsEntry || file.fsEntry.kind !== 'file') continue;
    if (file.content !== (file.savedContent ?? file.content)) continue;
    try {
      const content = await Fs.readText(file.fsEntry);
      if (file.content !== (file.savedContent ?? file.content)) continue;
      file.content = content;
      file.savedContent = content;
      file.isUnloaded = false;
    } catch (error) {
      console.warn(`同步后刷新文件失败: ${file.path}`, error);
    }
  }
  if (state.currentFile) {
    const current = state.openFiles.find((file) => file.path === state.currentFile?.path);
    if (current) state.currentFile = current;
  }
  schedulePersist();
}

function markFileSaved(file: OpenFile, content: string) {
  const target = state.openFiles.find((item) => item.uid === file.uid && item.path === file.path);
  if (!target) return;
  target.savedContent = content;
  schedulePersist();
}

function markCurrentFileSaved(content: string) {
  if (!state.currentFile) return;
  const activePath = state.currentFile.path;
  const idx = state.openFiles.findIndex((f) => f.path === activePath);
  const savedContentEntry = idx >= 0 ? state.openFiles[idx] : state.currentFile;
  if (!savedContentEntry) return;
  savedContentEntry.savedContent = content;
  if (state.currentFile.path === savedContentEntry.path) {
    state.currentFile.savedContent = content;
  }
  schedulePersist();
}

function closeFile(path: string) {
  const idx = state.openFiles.findIndex((f) => f.path === path);
  if (idx < 0) return;
  const closing = state.openFiles.splice(idx, 1)[0];
  if (closing) workspaceDocumentClosed.fire({ file: closing, root: closing.workspaceRoot ?? state.rootEntry });
  if (closing) {
    for (const group of Object.values(state.editorGroups.groups)) {
      const index = group.tabs.findIndex((tab) => tab.fileUid === closing.uid);
      group.tabs = group.tabs.filter((tab) => tab.fileUid !== closing.uid);
      if (group.activeFileUid === closing.uid)
        group.activeFileUid = group.tabs[Math.min(index, group.tabs.length - 1)]?.fileUid ?? null;
    }
    for (const id of groupIds(state.editorGroups.root)) removeEmptyEditorGroup(id);
    ensureEditorGroups();
  }

  // 如果关闭的是当前文件,需要选择新的当前文件
  if (closing && state.currentFile?.path === closing.path) {
    if (state.openFiles.length === 0) {
      // 没有文件了,设为 null
      state.currentFile = null;
    } else if (idx < state.openFiles.length) {
      // 优先选择右侧的文件(原来 idx 位置的文件)
      state.currentFile = state.openFiles[idx] ?? null;
    } else {
      // 如果关闭的是最后一个,选择新的最后一个
      state.currentFile = state.openFiles[state.openFiles.length - 1] ?? null;
    }
  }

  syncActiveDocument();
  schedulePersist();
}

function setImageViewState(path: string, imageState: ImageViewState) {
  const target = state.openFiles.find((f) => f.path === path);
  if (!target) return;
  target.imageState = imageState;
  schedulePersist();
}

function setEditorViewState(path: string, viewState?: EditorViewState) {
  const target = state.openFiles.find((f) => f.path === path);
  if (!target) return;
  if (viewState) {
    target.viewState = viewState;
  } else {
    delete target.viewState;
  }
  schedulePersist();
}

function setEditorMode(path: string, mode: EditorMode) {
  const target = state.openFiles.find((f) => f.path === path);
  if (!target) return;
  target.editorMode = mode;
  if (state.currentFile?.path === path) {
    state.currentFile.editorMode = mode;
  }
  schedulePersist();
}

function setActiveEditorId(path: string, editorId: string) {
  const target = state.openFiles.find((f) => f.path === path);
  if (!target) return;
  target.activeEditorId = editorId;
  if (state.currentFile?.path === path) {
    state.currentFile.activeEditorId = editorId;
  }
}

function buildContentKey(workspaceId: string, path: string, kind: 'content' | 'saved') {
  return `${CONTENT_KEY_PREFIX}:${encodeURIComponent(workspaceId)}:${kind}:${encodeURIComponent(path)}`;
}

// Tracks the exact string last written per storage key so scrolling/tab switching
// never re-serializes and re-writes unchanged file bodies to synchronous localStorage.
const persistedContentCache = new Map<string, string>();
let lastPersistedStateJson: { workspaceId: string; json: string } | null = null;

async function writePersistedTextIfChanged(key: string, value: string): Promise<void> {
  if (persistedContentCache.get(key) === value) return;
  await storage.set(key, value);
  persistedContentCache.set(key, value);
}

async function serializeOpenFile(workspaceId: string, file: OpenFile): Promise<PersistedOpenFile> {
  const rawContent = file.content ?? '';
  const rawSaved = file.savedContent;

  const contentKey = buildContentKey(workspaceId, file.path, 'content');
  const savedContentKey = buildContentKey(workspaceId, file.path, 'saved');

  if (rawContent.length > MAX_PERSIST_CONTENT_LENGTH) {
    console.warn(
      `跳过持久化过大的文件内容: ${file.path} (${rawContent.length} chars > ${MAX_PERSIST_CONTENT_LENGTH})`,
    );
  } else {
    await writePersistedTextIfChanged(contentKey, rawContent);
  }

  if (rawSaved !== undefined && rawSaved.length <= MAX_PERSIST_CONTENT_LENGTH) {
    await writePersistedTextIfChanged(savedContentKey, rawSaved);
  }

  return {
    path: file.path,
    name: file.name,
    contentKey,
    ...(rawSaved !== undefined ? { savedContentKey } : {}),
    ...(file.mime ? { mime: file.mime } : {}),
    ...(typeof file.isImage === 'boolean' ? { isImage: file.isImage } : {}),
    ...(typeof file.isSettings === 'boolean' ? { isSettings: file.isSettings } : {}),
    ...(file.imageState ? { imageState: file.imageState } : {}),
    ...(file.viewState ? { viewState: file.viewState } : {}),
    ...(file.editorMode ? { editorMode: file.editorMode } : {}),
  };
}

function isEphemeralTabFile(file: {
  path: string;
  webviewId?: string;
  resourceUri?: string;
  diffData?: unknown;
}): boolean {
  return (
    !!file.webviewId ||
    !!file.resourceUri ||
    !!file.diffData ||
    file.path.startsWith('__git_diff__:') ||
    file.path.startsWith('__git_commit_diff__:')
  );
}

async function serializeState(): Promise<PersistedWorkspaceState> {
  const workspaceId = state.workspaceId;
  if (!workspaceId) {
    return { openFiles: [], currentFilePath: null };
  }
  const serializedFiles: PersistedOpenFile[] = [];
  for (const file of state.openFiles) {
    if (isEphemeralTabFile(file)) continue;
    serializedFiles.push(await serializeOpenFile(workspaceId, file));
  }
  return {
    editorGroups: serializeEditorGroups(),
    openFiles: serializedFiles,
    currentFilePath:
      state.currentFile && !isEphemeralTabFile(state.currentFile)
        ? state.currentFile.path
        : null,
    sidebarPanelVisible: state.sidebarPanelVisible,
    shellVisible: state.shellVisible,
  };
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistDeadline = 0;

function schedulePersist(delayMs = 150) {
  if (!state.workspaceId) return;
  const now = Date.now();
  const nextDeadline = now + delayMs;
  if (persistTimer && persistDeadline <= nextDeadline) {
    // Keep an earlier pending flush rather than endlessly extending or starving it.
    return;
  }
  if (persistTimer) clearTimeout(persistTimer);
  persistDeadline = nextDeadline;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistDeadline = 0;
    void persistState();
  }, delayMs);
}

// ========== 标签页 GC 逻辑 ==========
import { useSettingsStore } from './settings';

let gcTimer: ReturnType<typeof setTimeout> | null = null;

// 获取需要被卸载的标签页
function getTabsToUnload(): OpenFile[] {
  const settings = useSettingsStore();
  if (!settings.tabs.enableGC) return [];

  const now = Date.now();
  const idleThreshold = settings.tabs.gcIdleMinutes * 60 * 1000;
  const maxCached = settings.tabs.maxCachedTabs;

  // 过滤掉当前文件、设置页面、未保存的文件
  const candidates = state.openFiles.filter((f) => {
    if (Object.values(state.editorGroups.groups).some((group) => group.activeFileUid === f.uid))
      return false;
    if (f.isSettings || f.webviewId || f.resourceUri) return false; // Settings/panels/provider buffers have no disk restore target.
    if (f.isUnloaded) return false; // 已卸载的不重复处理
    if (f.content !== f.savedContent) return false; // 未保存的不卸载
    return true;
  });

  const toUnload: OpenFile[] = [];

  // 按最后访问时间排序（越早访问的排前面）
  const sorted = [...candidates].sort((a, b) => {
    const timeA = a.lastAccessTime ?? 0;
    const timeB = b.lastAccessTime ?? 0;
    return timeA - timeB;
  });

  // 计算当前已缓存（未卸载）的数量
  const cachedCount = state.openFiles.filter((f) => !f.isUnloaded).length;

  for (const file of sorted) {
    // 如果已缓存数量超过限制，优先卸载
    if (cachedCount - toUnload.length > maxCached) {
      toUnload.push(file);
      continue;
    }

    // 检查空闲时间
    const lastAccess = file.lastAccessTime ?? 0;
    if (now - lastAccess > idleThreshold) {
      toUnload.push(file);
    }
  }

  return toUnload;
}

// 卸载标签页（只保留状态，释放内容）
function unloadTab(file: OpenFile) {
  // 保存编辑器状态，但清空大量内容以节省内存
  file.isUnloaded = true;
  // 不清空 content 和 savedContent，因为重新加载时需要
  // 但可以清理 mediaUrl 以释放 blob URL
  if (file.mediaUrl) {
    URL.revokeObjectURL(file.mediaUrl);
    delete file.mediaUrl;
  }
  console.log(`[TabGC] 已卸载标签页: ${file.name}`);
}

// 执行 GC
function performGC() {
  const tabsToUnload = getTabsToUnload();
  for (const file of tabsToUnload) {
    unloadTab(file);
  }
  if (tabsToUnload.length > 0) {
    schedulePersist();
  }
}

// 调度 GC（延迟执行，避免频繁触发）
function scheduleGC() {
  const settings = useSettingsStore();
  if (!settings.tabs.enableGC) return;

  if (gcTimer) clearTimeout(gcTimer);
  gcTimer = setTimeout(() => {
    gcTimer = null;
    performGC();
  }, 5000); // 5秒后执行 GC
}

// 获取当前缓存的标签页数量（用于 keep-alive 的 max 属性）
function getCachedTabCount(): number {
  return state.openFiles.filter((f) => !f.isUnloaded).length;
}

// 检查文件是否已卸载
function isFileUnloaded(path: string): boolean {
  const file = state.openFiles.find((f) => f.path === path);
  return file?.isUnloaded ?? false;
}

// 重新加载已卸载的文件（当用户点击时调用）
async function reloadUnloadedFile(path: string): Promise<void> {
  const file = state.openFiles.find((f) => f.path === path);
  if (!file || !file.isUnloaded) return;

  // 标记为加载中
  file.isUnloaded = false;
  file.lastAccessTime = Date.now();

  // 如果是图片，需要重新创建 mediaUrl
  if (file.isImage && file.fsEntry) {
    try {
      const blob = await Fs.getBlob(file.fsEntry);
      file.mediaUrl = URL.createObjectURL(blob);
    } catch (e) {
      console.warn('重新加载图片失败', e);
    }
  }

  console.log(`[TabGC] 已重新加载标签页: ${file.name}`);

  // 唤醒后立即检查是否需要卸载其他标签页以保持在缓存限制内
  performGCAfterReload(path);

  schedulePersist();
}

// 唤醒后执行的 GC，排除刚唤醒的文件
function performGCAfterReload(excludePath: string) {
  const settings = useSettingsStore();
  if (!settings.tabs.enableGC) return;

  const maxCached = settings.tabs.maxCachedTabs;
  const cachedCount = state.openFiles.filter((f) => !f.isUnloaded).length;

  // 如果没超过限制，不需要 GC
  if (cachedCount <= maxCached) return;

  // 需要卸载的数量
  const needToUnload = cachedCount - maxCached;

  // 获取可卸载的候选（排除当前文件、刚唤醒的文件、设置页面、未保存的）
  const candidates = state.openFiles.filter((f) => {
    if (Object.values(state.editorGroups.groups).some((group) => group.activeFileUid === f.uid))
      return false;
    if (f.path === excludePath) return false; // 排除刚唤醒的
    if (f.isSettings || f.webviewId || f.resourceUri) return false;
    if (f.isUnloaded) return false;
    if (f.content !== f.savedContent) return false;
    return true;
  });

  // 按最后访问时间排序（最久未访问的优先卸载）
  const sorted = [...candidates].sort((a, b) => {
    const timeA = a.lastAccessTime ?? 0;
    const timeB = b.lastAccessTime ?? 0;
    return timeA - timeB;
  });

  // 卸载需要的数量
  for (let i = 0; i < needToUnload && i < sorted.length; i++) {
    const file = sorted[i];
    if (file) {
      unloadTab(file);
    }
  }
}

async function persistState() {
  const workspaceId = state.workspaceId;
  if (!workspaceId) return;
  const payload = await serializeState();
  const serialized = JSON.stringify(payload);
  if (serialized.length > MAX_PERSIST_STATE_SIZE) {
    console.warn(
      `工作区状态过大，已跳过保存 (约 ${serialized.length} chars > ${MAX_PERSIST_STATE_SIZE})`,
    );
    return;
  }
  if (
    lastPersistedStateJson &&
    lastPersistedStateJson.workspaceId === workspaceId &&
    lastPersistedStateJson.json === serialized
  ) {
    return;
  }
  try {
    await saveWorkspaceState(workspaceId, payload);
    lastPersistedStateJson = { workspaceId, json: serialized };
  } catch (error) {
    console.warn('保存工作区状态失败', error);
  }
}

function normalizeRelativePath(fullPath: string): string {
  const base = state.workspacePath ?? '';
  if (base && fullPath.startsWith(base)) {
    const trimmed = fullPath.slice(base.length).replace(/^[\\/]/u, '');
    if (trimmed) return trimmed;
  }
  const segments = fullPath.split(/[/\\]+/u).filter(Boolean);
  segments.shift();
  return segments.join('/');
}

async function resolveWebFileHandle(fullPath: string): Promise<FileSystemFileHandle | null> {
  if (!state.rootHandle) return null;
  const relative = normalizeRelativePath(fullPath);
  if (!relative) return null;
  const parts = relative.split(/[/\\]+/u).filter(Boolean);
  if (!parts.length) return null;
  const fileName = parts.pop();
  if (!fileName) return null;
  try {
    let current: FileSystemDirectoryHandle = state.rootHandle;
    for (const dir of parts) {
      current = await current.getDirectoryHandle(dir);
    }
    return await current.getFileHandle(fileName);
  } catch {
    return null;
  }
}

async function hydrateOpenFile(file: PersistedOpenFile): Promise<Omit<OpenFile, 'uid'>> {
  const workspaceId = state.workspaceId;
  let content = file.content ?? '';
  let savedContent = file.savedContent;

  if (workspaceId && file.contentKey) {
    try {
      const stored = await storage.get<string>(file.contentKey);
      if (typeof stored === 'string') {
        content = stored;
      }
    } catch (e) {
      console.warn('读取文件内容失败，使用回退内容', e);
    }
  }

  if (workspaceId && file.savedContentKey) {
    try {
      const stored = await storage.get<string>(file.savedContentKey);
      if (typeof stored === 'string') {
        savedContent = stored;
      }
    } catch {
      // ignore
    }
  }

  const hasDraft = savedContent !== undefined && content !== savedContent;
  const restoreText = (disk: string) => ({
    content: hasDraft ? content : disk,
    savedContent: hasDraft ? savedContent! : disk,
  });
  const base: Omit<OpenFile, 'uid'> = {
    ...(state.rootEntry ? { workspaceRoot: state.rootEntry } : {}),
    path: file.path,
    name: file.name,
    content,
    handle: null,
    fsEntry: {
      kind: 'file',
      name: file.name,
      path: file.path,
      ...(state.workspaceCapDirectory ? { capDirectory: state.workspaceCapDirectory } : {}),
    },
    ...(savedContent !== undefined ? { savedContent } : {}),
    ...(file.mime ? { mime: file.mime } : {}),
    ...(typeof file.isImage === 'boolean' ? { isImage: file.isImage } : {}),
    ...(typeof file.isSettings === 'boolean' ? { isSettings: file.isSettings } : {}),
    ...(file.imageState ? { imageState: file.imageState } : {}),
    ...(file.viewState ? { viewState: file.viewState } : {}),
    ...(file.editorMode ? { editorMode: file.editorMode } : {}),
  };

  const platform = Fs.getPlatform();

  if (platform === 'web') {
    const fh = await resolveWebFileHandle(file.path);
    if (fh) {
      try {
        const blob = await fh.getFile();
        const mime = blob.type || file.mime;
        const isImage = !!mime && mime.startsWith('image/');
        const isPdf = !!mime && mime.includes('pdf');
        const content = isImage || isPdf ? '' : await blob.text();
        const nextSavedContent =
          file.savedContent ?? (isImage || isPdf ? (file.savedContent ?? '') : content);
        const mediaUrl = isImage || isPdf ? URL.createObjectURL(blob) : undefined;
        return {
          ...base,
          ...(isImage || isPdf
            ? { content, savedContent: nextSavedContent }
            : restoreText(content)),
          ...(mime ? { mime } : {}),
          handle: fh,
          ...(typeof isImage === 'boolean' ? { isImage } : {}),
          ...(mediaUrl ? { mediaUrl } : {}),
          ...(file.imageState ? { imageState: file.imageState } : {}),
          ...(file.viewState ? { viewState: file.viewState } : {}),
        };
      } catch {
        // 回落到本地存储内容
      }
    }
  } else if (platform === 'node') {
    try {
      const entry: FsEntry = { kind: 'file', name: file.name, path: file.path };
      const content = await Fs.readText(entry);
      return {
        ...base,
        ...restoreText(content),
        ...(file.imageState ? { imageState: file.imageState } : {}),
        ...(file.viewState ? { viewState: file.viewState } : {}),
      };
    } catch {
      // ignore, fallback
    }
  } else if (platform === 'capacitor') {
    const capDirectory = state.workspaceCapDirectory;
    try {
      const entry: FsEntry = {
        kind: 'file',
        name: file.name,
        path: file.path,
        ...(capDirectory ? { capDirectory } : {}),
      };
      const blob = await Fs.getBlob(entry);
      const mime = blob.type || file.mime;
      const isImage = mime ? mime.startsWith('image/') : !!file.isImage;
      const isPdf = mime ? mime.includes('pdf') : false;

      if (isImage) {
        const mediaUrl = URL.createObjectURL(blob);
        const nextSavedContent = file.savedContent ?? '';
        return {
          ...base,
          content: '',
          ...(nextSavedContent !== undefined ? { savedContent: nextSavedContent } : {}),
          ...(mime ? { mime } : {}),
          isImage: true,
          mediaUrl,
          ...(file.imageState ? { imageState: file.imageState } : {}),
          ...(file.viewState ? { viewState: file.viewState } : {}),
        };
      }

      if (isPdf) {
        const mediaUrl = URL.createObjectURL(blob);
        const nextSavedContent = file.savedContent ?? '';
        return {
          ...base,
          content: '',
          ...(nextSavedContent !== undefined ? { savedContent: nextSavedContent } : {}),
          ...(mime ? { mime } : {}),
          mediaUrl,
          ...(file.imageState ? { imageState: file.imageState } : {}),
          ...(file.viewState ? { viewState: file.viewState } : {}),
        };
      }

      const content = await blob.text();
      return {
        ...base,
        ...restoreText(content),
        ...(mime ? { mime } : {}),
        ...(file.imageState ? { imageState: file.imageState } : {}),
        ...(file.viewState ? { viewState: file.viewState } : {}),
      };
    } catch {
      // ignore, fallback
    }
  }

  return base;
}

async function restoreWorkspaceState(expectedWorkspaceId: string, expectedRoot: FsEntry | null) {
  if (!expectedWorkspaceId) return;
  const isStillCurrent = () =>
    state.workspaceId === expectedWorkspaceId && state.rootEntry === expectedRoot;
  try {
    const persisted = await readWorkspaceState(expectedWorkspaceId);
    if (!persisted || !isStillCurrent()) return;
    const hydrated: OpenFile[] = [];
    for (const file of persisted.openFiles) {
      if (isEphemeralTabFile(file)) continue;
      const hydratedFile = await hydrateOpenFile(file);
      if (!isStillCurrent()) return;
      hydrated.push({ uid: nextFileUid++, ...hydratedFile });
    }
    if (!isStillCurrent()) return;
    // Preserve any webview panels (e.g. Hello page / restored views) opened while file hydration ran.
    const liveWebviews = state.openFiles.filter((file) => !!file.webviewId);
    state.openFiles.splice(0, state.openFiles.length, ...hydrated, ...liveWebviews);
    const nextCurrent = persisted.currentFilePath
      ? (hydrated.find((f) => f.path === persisted.currentFilePath) ?? null)
      : null;
    restoreEditorGroups(persisted.editorGroups);
    for (const panel of liveWebviews) {
      openFileInGroup(panel.uid, state.editorGroups.activeGroupId, false);
    }
    state.currentFile = nextCurrent ?? hydrated[0] ?? liveWebviews[0] ?? null;
    if (typeof persisted.sidebarPanelVisible === 'boolean') {
      state.sidebarPanelVisible = persisted.sidebarPanelVisible;
    }
    if (typeof persisted.shellVisible === 'boolean') {
      state.shellVisible = persisted.shellVisible;
    }
  } catch (error) {
    console.warn('恢复工作区状态失败', error);
  }
}

async function switchWorkspace(
  workspaceId: string,
  workspacePath?: string,
  workspaceCapDirectory?: CapDirectory,
  nextRootEntry?: FsEntry | null,
) {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
    persistDeadline = 0;
  }
  if (state.workspaceId) {
    await persistState();
  }
  persistedContentCache.clear();
  lastPersistedStateJson = null;
  const nextWorkspaceId = workspaceId || '';
  const nextWorkspacePath = workspacePath ?? nextWorkspaceId;
  const nextCapDirectory = workspaceCapDirectory ?? null;
  state.workspacePath = nextWorkspacePath;
  state.workspaceCapDirectory = nextCapDirectory;
  if (nextRootEntry !== undefined) {
    markEntryHandleRaw(nextRootEntry);
    state.rootEntry = nextRootEntry;
  }
  state.workspaceId = nextWorkspaceId;
  state.openFiles.splice(0, state.openFiles.length);
  state.currentFile = null;
  state.editorGroups = emptyEditorGroups();
  tabViews.clear();
  state.sidebarPanelVisible = true;
  state.shellVisible = true;
  if (!nextWorkspaceId) return;
  await restoreWorkspaceState(nextWorkspaceId, state.rootEntry);
}

export function useWorkspaceStore() {
  return {
    getGroupFiles,
    focusEditorGroup,
    setEditorGroupLocked,
    acquireEditorGroupLock,
    openFileInGroup,
    splitEditorGroup,
    moveEditorTab,
    closeEditorTab,
    joinEditorGroup,
    resizeEditorSplit,
    setTabViewState,
    updateFileContent,
    serializeEditorGroups,
    restoreEditorGroups,
    state,
    upsertAndFocus,
    loadDocument,
    setActiveFile,
    setRootHandle,
    setRootEntry,
    setSidebarPanelVisible,
    setShellVisible,
    updateCurrentContent,
    reloadWorkspaceFilesFromDisk,
    markCurrentFileSaved,
    markFileSaved,
    closeFile,
    switchWorkspace,
    setImageViewState,
    setEditorViewState,
    setEditorMode,
    setActiveEditorId,
    // GC 相关
    getCachedTabCount,
    isFileUnloaded,
    reloadUnloadedFile,
    performGC,
  };
}
