import type * as vscode from 'vscode';
import { watch } from 'vue';
import { registerPortableResourceCreation, formatUuidV7 } from '@anh/compat-core/resource-creation';
import { Disposable, workspace } from 'src/services/codeApi';
import { performCodeWorkspaceFileGesture } from 'src/services/codeWorkspaceEdits';
import { useWorkspaceStore } from 'src/stores/workspace';
import { refreshAnhRoleLibraryAfterFileGesture } from './roleLibrary';

/** ANH files use the editor's real create gesture and the original tracking/rollback participants. */
export function registerAnhResourceCreation(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) return;
  let retired = false;
  const lifecycle = new Disposable(watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' }));
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  try {
    const registration = registerPortableResourceCreation(context, {
      root: folder.uri, isCurrent: current,
      uuid: () => formatUuidV7(Date.now(), crypto.getRandomValues(new Uint8Array(10))),
      async publish(uri, text, check) {
        check();
        await performCodeWorkspaceFileGesture({ kind: 'create', root, source: workspace.asRelativePath(uri, false), contents: new TextEncoder().encode(text) }, check);
        check();
      },
      async refresh(check) {
        check(); await refreshAnhRoleLibraryAfterFileGesture(root, check); check();
        window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      },
    });
    const result = new Disposable(() => { retired = true; lifecycle.dispose(); registration.dispose(); });
    context.subscriptions.push(result); return result;
  } catch (error) { retired = true; lifecycle.dispose(); throw error; }
}
