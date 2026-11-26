import { type ContributedCommand, type ContributedMenuItem } from '@anh/compat-core';
import { editorRegistry } from 'src/types/editorProvider';
import { useWorkspaceStore } from 'src/stores/workspace';
import { commands, getCodeCommandFile } from './codeApi';
import { registerEditorContributions, registerEditorTitleContext } from './codeMenus';
import { editorInstanceId } from './editorTabIdentity';

let initialized = false;
export function registerEditorTitleDefaults() {
  if (initialized) return;
  initialized = true;
  const target = () => {
    const captured = getCodeCommandFile();
    if (captured) return captured;
    const store = useWorkspaceStore(),
      id = store.state.editorGroups.activeGroupId;
    return store
      .getGroupFiles(id)
      .find((file) => file.uid === store.state.editorGroups.groups[id]?.activeFileUid);
  };
  const dispatch = (name: string, extra: Record<string, unknown> = {}) => {
    const file = target();
    if (file)
      window.dispatchEvent(
        new CustomEvent(name, { detail: { instanceId: editorInstanceId(file), ...extra } }),
      );
  };
  commands.registerCommand('workbench.action.openSettings', (query) =>
    dispatch('editor-title-settings', { query: typeof query === 'string' ? query : '' }),
  );
  const ids: Record<string, string> = {
    save: 'workbench.action.files.save',
    cut: 'editor.action.clipboardCutAction',
    copy: 'editor.action.clipboardCopyAction',
    paste: 'editor.action.clipboardPasteAction',
  };
  const icons: Record<string, string> = {
    save: 'save',
    cut: 'scissors',
    copy: 'copy',
    paste: 'clippy',
    'switch-to-monaco': 'code',
    'switch-to-milkdown': 'open-preview',
  };
  const actionDefinitions = new Map(
    editorRegistry
      .getAllEditors()
      .flatMap((provider) =>
        (provider.toolbarActions ?? []).map((action) => [action.id, action] as const),
      ),
  );
  const definitions: ContributedCommand[] = [],
    menus: ContributedMenuItem[] = [];
  for (const action of actionDefinitions.values()) {
    const id = ids[action.id] ?? `anhLite.editor.${action.id}`,
      key = `anhLite.title.${id}`;
    definitions.push({
      command: id,
      title: action.title,
      icon: `$(${icons[action.id] ?? 'symbol-file'})`,
      enablement: `${key}.enabled`,
    });
    menus.push({ command: id, when: `${key}.visible`, group: `navigation@${action.order ?? 999}` });
    commands.registerCommand(id, async () => {
      const file = target();
      if (!file) return;
      const current = editorRegistry
        .getToolbarActions(file)
        .find((candidate) => candidate.id === action.id);
      if (
        current &&
        !(typeof current.disabled === 'function' ? current.disabled(file) : current.disabled)
      )
        await current.onClick(file);
    });
  }
  registerEditorTitleContext((file) => {
    const visible = editorRegistry.getToolbarActions(file),
      keys: Record<string, unknown> = {};
    for (const action of actionDefinitions.values()) {
      const id = ids[action.id] ?? `anhLite.editor.${action.id}`,
        current = visible.find((candidate) => candidate.id === action.id);
      keys[`anhLite.title.${id}.visible`] = !!current;
      keys[`anhLite.title.${id}.enabled`] =
        !!current &&
        !(typeof current.disabled === 'function' ? current.disabled(file) : current.disabled);
    }
    return keys;
  });
  registerEditorContributions({ commands: definitions, menus: { 'editor/title': menus } });
}
