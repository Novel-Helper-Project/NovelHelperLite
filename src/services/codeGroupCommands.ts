import { nextTick } from 'vue';
import { commands, Disposable, getCodeCommandFile, activateCodeEditor, window as codeWindow } from './codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { groupIds, layoutGeometry, type SplitDirection } from './editorGroupLayout';
import { ensureCodeEditorGroupColumn } from './codeEditorGroupColumns';
import { editorInstanceId } from './editorTabIdentity';

export function registerCodeGroupCommands() {
  const store = useWorkspaceStore();
  const target = () => getCodeCommandFile()?.editorGroupId
    ?? groupIds(store.state.editorGroups.root)[Number(codeWindow.activeTextEditor?.viewColumn) - 1]
    ?? store.state.editorGroups.activeGroupId;
  const focus = async (id: string | undefined) => {
    if (!id) return;
    const root = store.state.rootEntry, workspaceId = store.state.workspaceId;
    store.focusEditorGroup(id);
    await nextTick();
    if (store.state.rootEntry !== root || store.state.workspaceId !== workspaceId || store.state.editorGroups.activeGroupId !== id) return;
    const file = store.getGroupFiles(id).find(file => file.uid === store.state.editorGroups.groups[id]?.activeFileUid);
    activateCodeEditor(file ? editorInstanceId(file) : undefined, true);
  };
  const split = (direction: SplitDirection) => focus(store.splitEditorGroup(store.state.editorGroups.activeGroupId, direction) ?? undefined);
  const neighbor = (delta: number) => {
    const ids = groupIds(store.state.editorGroups.root), index = ids.indexOf(store.state.editorGroups.activeGroupId);
    return focus(ids[(index + delta + ids.length) % ids.length]);
  };
  const adjacent = (direction: SplitDirection) => {
    const groups = layoutGeometry(store.state.editorGroups.root).groups;
    const current = groups.find(group => group.id === store.state.editorGroups.activeGroupId);
    if (!current) return;
    const a = current.rect, vertical = direction === 'up' || direction === 'down';
    const coordinate = (rect: typeof a) => vertical ? rect.y + rect.height / 2 : rect.x + rect.width / 2;
    const perpendicular = (rect: typeof a) => vertical ? rect.x + rect.width / 2 : rect.y + rect.height / 2;
    const candidates = groups.filter(group => {
      if (group === current) return false;
      const b = group.rect, epsilon = 1e-9;
      if (vertical && Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) <= epsilon) return false;
      if (!vertical && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) <= epsilon) return false;
      return direction === 'down' ? b.y >= a.y + a.height - epsilon
        : direction === 'up' ? b.y + b.height <= a.y + epsilon
          : direction === 'right' ? b.x >= a.x + a.width - epsilon : b.x + b.width <= a.x + epsilon;
    });
    candidates.sort((first, second) => Math.abs(coordinate(first.rect) - coordinate(a)) - Math.abs(coordinate(second.rect) - coordinate(a)) ||
      Math.abs(perpendicular(first.rect) - perpendicular(a)) - Math.abs(perpendicular(second.rect) - perpendicular(a)));
    return focus(candidates[0]?.id);
  };
  return Disposable.from(
    commands.registerCommand('workbench.action.splitEditor', () => split('right')),
    ...(['left', 'right', 'up', 'down'] as const).map(direction => commands.registerCommand(
      `workbench.action.splitEditor${direction[0]!.toUpperCase()}${direction.slice(1)}`, () => split(direction))),
    commands.registerCommand('workbench.action.focusNextGroup', () => neighbor(1)),
    commands.registerCommand('workbench.action.focusPreviousGroup', () => neighbor(-1)),
    ...(['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth'] as const).map((name, index) =>
      commands.registerCommand(`workbench.action.focus${name}EditorGroup`, () => focus(ensureCodeEditorGroupColumn(index + 1)))),
    ...(['left', 'right', 'up', 'down'] as const).map(direction => commands.registerCommand(
      `workbench.action.focus${direction === 'up' ? 'Above' : direction === 'down' ? 'Below' : direction === 'left' ? 'Left' : 'Right'}Group`, () => adjacent(direction))),
    commands.registerCommand('workbench.action.joinAllGroups', () => {
      const target = store.state.editorGroups.activeGroupId;
      for (const id of groupIds(store.state.editorGroups.root)) if (id !== target) store.joinEditorGroup(id, target);
    }),
    ...(['lock', 'unlock', 'toggle'] as const).map(action => commands.registerCommand(
      `workbench.action.${action === 'toggle' ? 'toggleEditorGroupLock' : `${action}EditorGroup`}`, () => {
        const id = target(), group = store.state.editorGroups.groups[id];
        if (group) store.setEditorGroupLocked(id, action === 'toggle' ? !group.locked : action === 'lock');
      })),
    commands.registerCommand('workbench.action.focusGroup', column => {
      if (typeof column !== 'number' || !Number.isInteger(column) || column < 1) return;
      return focus(ensureCodeEditorGroupColumn(column));
    }),
  );
}
