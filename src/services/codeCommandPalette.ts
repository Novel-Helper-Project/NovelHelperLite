import { watch } from 'vue';
import { Notify } from 'quasar';
import { commands, executeCodeCommandForFile, onDidChangeCodeCommands } from './codeApi';
import { commandPaletteItems, codeMenuRevision } from './codeMenus';
import { showCodeQuickPick, type QuickRequest } from './codeQuickInput';
import { useWorkspaceStore } from 'src/stores/workspace';
import { codeContextKeys } from './codeContext';
import { storage } from './storage';

const HISTORY = 'lite.commandPalette.history';
let showing = false;
export async function showCodeCommandPalette() {
  if (showing) return;
  showing = true;
  const store = useWorkspaceStore(),
    groupId = store.state.editorGroups.activeGroupId;
  const file =
    store
      .getGroupFiles(groupId)
      .find((file) => file.uid === store.state.editorGroups.groups[groupId]?.activeFileUid) ?? null;
  const workspaceId = store.state.workspaceId;
  let history: string[] = [],
    request: QuickRequest | undefined;
  let stop = () => {};
  let changes: { dispose(): unknown } | undefined;
  try {
    try {
      const saved = await storage.get<unknown>(HISTORY);
      if (Array.isArray(saved))
        history = saved.filter((value): value is string => typeof value === 'string').slice(0, 30);
    } catch {
      /* History is optional. */
    }
    const getItems = async () =>
      commandPaletteItems(file, await commands.getCommands(true))
        .sort((a, b) => {
          const rank = (id: string) => {
            const index = history.indexOf(id);
            return index < 0 ? 1000 : index;
          };
          return rank(a.id) - rank(b.id) || a.label.localeCompare(b.label);
        })
        .map((item) => ({
          label: item.label,
          description: item.id,
          disabled: !item.enabled,
          command: item.id,
        }));
    const items = await getItems();
    const picked = showCodeQuickPick(
      items,
      { title: '命令面板', placeHolder: '搜索命令名称或 ID…', matchOnDescription: true },
      undefined,
      (value) => {
        request = value;
      },
    );
    const refresh = () => {
      void getItems().then((items) => {
        // The request owns result values; replace by cancelling/reopening would lose scope.
        request?.replaceItems?.(items);
      });
    };
    changes = onDidChangeCodeCommands(refresh);
    stop = watch([codeMenuRevision, codeContextKeys], refresh);
    const selection = await picked;
    if (!selection || Array.isArray(selection)) return;
    if (
      store.state.workspaceId !== workspaceId ||
      (file &&
        !store
          .getGroupFiles(groupId)
          .some(
            (candidate) =>
              candidate.editorInstanceId === file.editorInstanceId && candidate.uid === file.uid,
          ))
    )
      throw new Error('原标签页已关闭或工作区已切换，请重新打开命令面板');
    const current = (await getItems()).find((item) => item.command === selection.command);
    if (!current || current.disabled) return;
    await executeCodeCommandForFile(file, selection.command);
    try {
      await storage.set(
        HISTORY,
        [selection.command, ...history.filter((id) => id !== selection.command)].slice(0, 30),
      );
    } catch {
      /* Executing does not depend on history persistence. */
    }
  } catch (error) {
    Notify.create({ type: 'negative', message: String(error) });
  } finally {
    showing = false;
    stop();
    changes?.dispose();
  }
}
