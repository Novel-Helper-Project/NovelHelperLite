import { useWorkspaceStore } from 'src/stores/workspace';
import { groupIds } from './editorGroupLayout';

/** VS Code's explicit columns create missing groups, up to ViewColumn.Nine. */
export function ensureCodeEditorGroupColumn(column: number): string | undefined {
  if (!Number.isInteger(column) || column < 1 || column > 9) return;
  const store = useWorkspaceStore();
  let ids = groupIds(store.state.editorGroups.root);
  while (ids.length < column) {
    if (!store.splitEditorGroup(ids.at(-1)!, 'right', false)) return;
    ids = groupIds(store.state.editorGroups.root);
  }
  return ids[column - 1];
}
