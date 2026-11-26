/** ANH owns its LLM feature. Lite Editor supplies normal configuration/editor APIs. */
import { watch } from 'vue';
import type * as vscode from 'vscode';
import { createPortableClientLLM, registerPortableTranslation, type ClientLLMHost } from '@anh/compat-core/client-llm';
import prompt from '../../../andrea-novel-helper/resources/typo_llm_prompt.txt?raw';
import { commands, Disposable } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { abortAllAnhRequests } from './clientLLMRequests';

export function registerAnhClientLLM(context: vscode.ExtensionContext, transport: Pick<ClientLLMHost, 'fetch' | 'timeoutMs'> = {}, onStop?: () => void) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const client = createPortableClientLLM({ ...transport, readPrompt: () => Promise.resolve(prompt), isCurrent: current });
  const translation = registerPortableTranslation(context, { translate: (text, target, options) => client.translateTextWithClientLLM(text, target, options), isCurrent: current });
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => {
    retired = true; client.abortAll(); translation.abortAll();
  }, { flush: 'sync' });
  context.subscriptions.push(commands.registerCommand('andrea.typo.stopAllRequests', () => { client.abortAll(); translation.abortAll(); abortAllAnhRequests(); onStop?.(); }),
    new Disposable(() => { retired = true; stop(); client.dispose(); }));
  return client;
}
