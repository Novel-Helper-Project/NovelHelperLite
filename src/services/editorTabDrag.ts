export const TAB_DRAG_TYPE = 'application/x-anh-editor-tab';
export type TabDrag = { workspaceId: string; groupId: string; uid: number };
export function readTabDrag(event: DragEvent, workspaceId: string): TabDrag | null {
  try {
    const data = JSON.parse(event.dataTransfer?.getData(TAB_DRAG_TYPE) || 'null') as TabDrag | null;
    return data &&
      data.workspaceId === workspaceId &&
      typeof data.groupId === 'string' &&
      Number.isSafeInteger(data.uid)
      ? data
      : null;
  } catch {
    return null;
  }
}
