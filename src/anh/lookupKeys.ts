/** ANH's optional network generation and original batch command, outside Lite Editor. */
import { watch } from 'vue';
import type * as vscode from 'vscode';
import { createPortableLookupKeyGeneration, registerPortableLookupKeyCommands, type LookupKeyRequest } from '@anh/compat-core/lookup-keys';
import type { LookupKeyGeneratableRole, LookupKeyGenerationKind } from '@anh/compat-core/role-lookup-generation';
import { createPortableClientLLM } from '@anh/compat-core/client-llm';
import { Disposable } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { registerAnhRequestCanceller } from './clientLLMRequests';

export function createAnhLookupKeyGeneration() {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const client = createPortableClientLLM({ isCurrent: current });
  const pending = new Set<AbortController>();
  const abortAll = () => { for (const request of pending) request.abort(); client.abortAll(); };
  const requests = registerAnhRequestCanceller(abortAll);
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; abortAll(); }, { flush: 'sync' });
  const generation = createPortableLookupKeyGeneration({ isCurrent: current, translate: (text, target, options) => client.translateTextWithClientLLM(text, target, options) });
  return {
    async getRequestedLookupKeyCandidates(role: LookupKeyGeneratableRole, kind: LookupKeyGenerationKind, path?: string, request: LookupKeyRequest = {}) {
      const controller = new AbortController(), cancel = () => controller.abort();
      pending.add(controller); request.signal?.addEventListener('abort', cancel, { once: true });
      if (request.signal?.aborted) cancel();
      try { return await generation.getRequestedLookupKeyCandidates(role, kind, path, { signal: controller.signal }); }
      finally { request.signal?.removeEventListener('abort', cancel); pending.delete(controller); }
    },
    isCurrent: current, abortAll,
    dispose() { retired = true; abortAll(); stop(); requests.dispose(); client.dispose(); },
  };
}
export function registerAnhLookupKeys(context: vscode.ExtensionContext) {
  const generation = createAnhLookupKeyGeneration();
  const command = registerPortableLookupKeyCommands(context, { candidates: (role, kind, path, request) => generation.getRequestedLookupKeyCandidates(role, kind, path, request), isCurrent: generation.isCurrent });
  context.subscriptions.push(registerAnhRequestCanceller(command.cancel));
  context.subscriptions.push(new Disposable(() => generation.dispose()));
  return generation;
}
