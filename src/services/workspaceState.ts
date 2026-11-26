import { storage } from './storage';
import type { ImageViewState, EditorViewState } from 'src/types/editorState';
import type { EditorLayoutNode } from './editorGroupLayout';

/** Registered editor viewType, stored on each tab. */
export type EditorMode = string;

export interface PersistedOpenFile {
  path: string;
  name: string;
  content?: string;
  contentKey?: string;
  savedContent?: string;
  savedContentKey?: string;
  mime?: string;
  isImage?: boolean;
  isSettings?: boolean; // 标记为设置页面
  imageState?: ImageViewState;
  viewState?: EditorViewState;
  editorMode?: EditorMode; // 编辑器模式
}

export interface PersistedWorkspaceState {
  editorGroups?: {
    root: EditorLayoutNode;
    activeGroupId: string;
    groups: {
      id: string;
      locked?: boolean;
      activePath: string | null;
      tabs: {
        path: string;
        viewState?: EditorViewState;
        imageState?: ImageViewState;
        editorMode?: EditorMode;
        activeEditorId?: string;
      }[];
    }[];
  };
  openFiles: PersistedOpenFile[];
  currentFilePath?: string | null;
  sidebarPanelVisible?: boolean;
  shellVisible?: boolean;
}

const WORKSPACE_STATE_PREFIX = 'workspace.state:';

function getKey(workspaceId: string): string {
  return `${WORKSPACE_STATE_PREFIX}${encodeURIComponent(workspaceId)}`;
}

export async function saveWorkspaceState(
  workspaceId: string,
  state: PersistedWorkspaceState,
): Promise<void> {
  await storage.set(getKey(workspaceId), state);
}

export async function readWorkspaceState(
  workspaceId: string,
): Promise<PersistedWorkspaceState | null> {
  try {
    return await storage.get<PersistedWorkspaceState>(getKey(workspaceId));
  } catch (error) {
    console.warn('读取工作区状态失败', error);
    return null;
  }
}

export async function clearWorkspaceState(workspaceId: string): Promise<void> {
  try {
    await storage.remove(getKey(workspaceId));
  } catch (error) {
    console.warn('清除工作区状态失败', error);
  }
}
