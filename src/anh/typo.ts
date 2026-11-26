/** ANH adapter: Code's actual scanner, protocols and cache format on Lite's project APIs. */
import { watch } from 'vue';
import type * as vscode from 'vscode';
import { createPortableTypoHttp, createPortableTypoStores, registerPortableTypoService, registerPortableTypoQuickSettings, type ClientLLMHost } from '@anh/compat-core/client-llm';
import { Disposable, Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readTrackingDatabase } from 'src/services/trackingDatabase';
import { createAnhProjectTextFile } from './projectTextFile';
import { createAnhRoleTreeHost } from './roleTree';
import { registerAnhClientLLM } from './clientLLM';

export function registerAnhTypoFeature(context: vscode.ExtensionContext, transport: Pick<ClientLLMHost, 'fetch' | 'timeoutMs'> = {}) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false, stopScans = () => {};
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const client = registerAnhClientLLM(context, transport, () => stopScans());
  const roles = createAnhRoleTreeHost();
  const getUuid = async (document: vscode.TextDocument) => {
    if (!root || !current()) return;
    if (!workspace.getWorkspaceFolder(document.uri)) return;
    const path = workspace.asRelativePath(document.uri);
    if (!path) return;
    const db = await readTrackingDatabase(root);
    return current() ? db.snapshot.pathMappings[path] : undefined;
  };
  const stores = createPortableTypoStores({ isCurrent: current, getUuid,
    writeText(uri, text, expected, valid) {
      return createAnhProjectTextFile(workspace.asRelativePath(uri), { notify: false, isCurrent: () => current() && valid() }).write(text, expected);
    },
  });
  const http = createPortableTypoHttp({ ...transport, isCurrent: current });
  const scanner = registerPortableTypoService(context, {
    isCurrent: current, getUuid, openStore: document => stores.open(document),
    onDidChangeRoles: roles.onDidChangeSources,
    async roles(document) { await roles.refresh(); return current() ? roles.getDocumentRoleOccurrences(document) : undefined; },
    detect: (sentences, ctx) => client.getClientCfg().enabled ? client.detectTyposBatch(sentences, ctx) : http.detectTyposBatchHttp(sentences, ctx),
  });
  stopScans = scanner.abortAll;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; scanner.abortAll(); }, { flush: 'sync' });
  registerPortableTypoQuickSettings(context, async () => {
    if (!root || !current()) return;
    scanner.abortAll();
    const folder = Uri.joinPath(workspace.workspaceFolders![0]!.uri, 'novel-helper', 'typo', 'data');
    let files: [string, vscode.FileType][];
    try { files = await workspace.fs.readDirectory(folder); } catch (error) { if ((error as { code?: string }).code === 'FileNotFound') return; throw error; }
    for (const [name] of files) {
      if (!current()) throw new Error('工作区已切换');
      if (/^[\w-]+\.json$/.test(name)) await workspace.fs.delete(Uri.joinPath(folder, name));
    }
    stores.clear();
  }, current);
  context.subscriptions.push(new Disposable(() => { retired = true; stop(); roles.dispose(); stores.clear(); }));
  return { client, scanner };
}
