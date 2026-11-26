import type * as vscode from 'vscode';
import { watch } from 'vue';
import { GlobalRelationshipManager, RoleRelationshipGraphDataProvider, EventEmitter, Disposable, createRoleRelationshipGraphSession } from '@anh/compat-core';
import { registerPortableRoleRelationshipGraph, type RoleRelationshipGraphSessionHost } from '@anh/compat-core/role-relationship-graph';
import type { RoleRelationshipGraphHost } from '../../../andrea-novel-helper/packages/webview/src/types/roleRelationshipGraphHost';
import { loadRoleLibrarySnapshot } from 'src/services/roleCompatibility';
import { useWorkspaceStore } from 'src/stores/workspace';
import { Uri, workspace, window as codeWindow } from 'src/services/codeApi';
import { resolveCodeEntry } from 'src/services/codeWorkspace';
import { createAnhRelationshipCommandSession, registerAnhRelationshipCommands } from './relationshipCommands';

/** Platform data and document access only; the Code session owns the complete message protocol. */
export function createAnhRelationshipGraphSession(check = () => {}, onSourceOpened = () => {}, shared?: ReturnType<typeof createAnhRelationshipCommandSession>): RoleRelationshipGraphSessionHost & vscode.Disposable {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  let disposed = false, retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const assert = () => {
    check();
    if (disposed || retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('图谱工作区已切换');
  };
  const absolute = (path: string) => !folder || /^(?:[A-Za-z]:[\\/]|\/|\\\\)/u.test(path) ? path : Uri.joinPath(folder.uri, ...path.split('/')).fsPath;
  return {
    assertCurrent: assert,
    async readGraph(current) {
      assert(); current(); if (!root) throw new Error('请先打开工作区');
      if (shared) {
        const snapshot = await shared.read(() => { current(); assert(); }); current(); assert();
        return { data: new RoleRelationshipGraphDataProvider(snapshot.roles, snapshot.manager).getGraphData(), issues: snapshot.issues };
      }
      const library = await loadRoleLibrarySnapshot(root); current(); assert();
      const roles = library.roles.map(role => ({ ...role,
        ...(role.sourcePath ? { sourcePath: absolute(role.sourcePath) } : {}),
        ...(role.packagePath ? { packagePath: absolute(role.packagePath) } : {}),
      }));
      const manager = new GlobalRelationshipManager();
      for (const role of roles) if (role.uuid) manager.setRoleMapping(role.uuid, role.name);
      manager.addRelationships(library.relationships.map(relationship => ({ ...relationship, metadata: {
        ...relationship.metadata, ...(typeof relationship.metadata?.sourceFile === 'string' ? { sourceFile: absolute(relationship.metadata.sourceFile) } : {}),
      } })));
      return { data: new RoleRelationshipGraphDataProvider(roles, manager).getGraphData(), issues: library.issues.map(issue => `${issue.path}：${issue.message}`) };
    },
    async openSource(source, current) {
      assert(); current(); const uri = Uri.file(source), resolved = await resolveCodeEntry(uri); current(); assert();
      if (resolved.root !== root) throw new Error('源文件不属于当前工作区');
      const document = await workspace.openTextDocument(uri); current(); assert();
      await codeWindow.showTextDocument(document, { preview: false }); current(); assert(); onSourceOpened();
    },
    dispose() { disposed = true; stop(); },
  };
}

/** In-process harness uses the exact same Code protocol as the production Webview. */
export function createAnhRelationshipGraphHost(onSourceOpened = () => {}): RoleRelationshipGraphHost & vscode.Disposable {
  const messages = new EventEmitter<unknown>(), host = createAnhRelationshipGraphSession(() => {}, onSourceOpened);
  const session = createRoleRelationshipGraphSession(host, message => messages.fire(message));
  return {
    onMessage(listener) { const subscription = messages.event(listener); return () => subscription.dispose(); },
    postMessage: message => session.receive(message),
    dispose() { session.dispose(); host.dispose(); messages.dispose(); },
  };
}

export function registerAnhRelationshipGraph(context: vscode.ExtensionContext) {
  const shared = createAnhRelationshipCommandSession();
  const own = new Disposable(() => shared.dispose()); context.subscriptions.push(own);
  let commands: vscode.Disposable | undefined;
  try {
    commands = registerAnhRelationshipCommands(context, shared);
    const graph = registerPortableRoleRelationshipGraph(context, {
    captureSession: check => createAnhRelationshipGraphSession(check, undefined, shared),
    buildHtml(webview) {
      const root = Uri.joinPath(context.extensionUri, 'packages', 'webview', 'dist', 'spa');
      const js = webview.asWebviewUri(Uri.joinPath(root, 'role-relationship-graph.js')).toString();
      const css = webview.asWebviewUri(Uri.joinPath(root, 'role-relationship-graph.css')).toString();
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'unsafe-inline'; style-src ${webview.cspSource} 'unsafe-inline'; img-src data: blob: https: http:; font-src data:;">
<title>角色关系图谱</title><link rel="stylesheet" href="${css}"><style>html,body,#q-app{width:100%;height:100%;margin:0;overflow:hidden}</style></head>
<body><div id="q-app"></div><script src="${js}"></script></body></html>`;
    },
    });
    const result = new Disposable(() => { graph.dispose(); commands?.dispose(); own.dispose(); });
    context.subscriptions.push(result); return result;
  } catch (error) { commands?.dispose(); own.dispose(); throw error; }
}
