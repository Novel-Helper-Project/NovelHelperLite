import type * as vscode from 'vscode';
import { watch } from 'vue';
import { Disposable } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { registerPortableSelectionRoleCreation } from '@anh/compat-core/selection-role-creation';
import { appendRoleToText, includeCreatedRoleFile } from '@anh/compat-core/role-creation';
import { createAnhRoleCreationFiles } from './roleCreationFiles';
import { hashGeneratedName } from './nameGenerator';

export function registerAnhSelectionRoleCreation(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const controller = registerPortableSelectionRoleCreation(context, {
    ...createAnhRoleCreationFiles(current), text: { appendRoleToText, includeCreatedRoleFile }, hashName: hashGeneratedName,
  });
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; controller.cancel(); }, { flush: 'sync' });
  context.subscriptions.push(new Disposable(() => { retired = true; stop(); controller.dispose(); }));
  return controller;
}
