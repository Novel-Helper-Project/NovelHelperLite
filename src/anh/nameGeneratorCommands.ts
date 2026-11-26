import { watch } from 'vue';
import type * as vscode from 'vscode';
import { Disposable, Uri } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { registerPortableNameGenerator } from '@anh/compat-core/name-generator-commands';
import { appendRoleToText, includeCreatedRoleFile } from '@anh/compat-core/role-creation';
import { createPortableClientLLM } from '@anh/compat-core/client-llm';
import { createAnhRoleCreationFiles } from './roleCreationFiles';
import { registerAnhRequestCanceller } from './clientLLMRequests';
import icon from '../../../andrea-novel-helper/media/hello-icons/settings.svg?url';
import { nameGenerator, hashGeneratedName } from './nameGenerator';

/** ANH supplies platform transactions and network I/O; all five command workflows belong to Code. */
export function registerAnhNameGeneratorCommands(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const client = createPortableClientLLM({ isCurrent: current });
  const controller = registerPortableNameGenerator(context, {
    ...createAnhRoleCreationFiles(current), service: nameGenerator,
    text: { appendRoleToText, includeCreatedRoleFile },
    hashName: hashGeneratedName,
    translate: (text, target, signal) => client.translateTextWithClientLLM(text, target, { signal }),
    setPanelIcon(panel) { panel.iconPath = Uri.parse(icon); },
  });
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => {
    retired = true; controller.cancel(); client.abortAll();
  }, { flush: 'sync' });
  context.subscriptions.push(registerAnhRequestCanceller(() => { controller.cancel(); client.abortAll(); }),
    new Disposable(() => { retired = true; stop(); controller.dispose(); client.dispose(); }));
  return controller;
}
