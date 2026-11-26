import type * as vscode from 'vscode';
import { watch } from 'vue';
import { GlobalRelationshipManager, type Role } from '@anh/compat-core';
import { registerPortableRelationshipCommands, type RelationshipCommandManager } from '@anh/compat-core/relationship-commands';
import { getEffectiveSourceDocument } from '../../../andrea-novel-helper/src/context/effectiveDocument';
import { Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { anhRoleLibraryGeneration, readAnhRoleLibrary } from './roleLibrary';

/** One original relationship table per active workspace, shared by commands and graph sessions. */
export function createAnhRelationshipCommandSession() {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false, generation = -1;
  let snapshot: { manager: GlobalRelationshipManager; roles: Role[]; issues: string[] } | undefined;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const assertCurrent = () => { if (retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('关系工作区已切换'); };
  const absolute = (path: string) => /^(?:[A-Za-z]:[\\/]|\/|\\\\)/u.test(path) || !workspace.workspaceFolders?.[0]
    ? path : Uri.joinPath(workspace.workspaceFolders[0].uri, ...path.split('/')).fsPath;
  return {
    assertCurrent,
    assertManagerCurrent(this: void, manager: RelationshipCommandManager) {
      assertCurrent();
      if (snapshot?.manager !== manager || generation !== anhRoleLibraryGeneration()) throw new Error('关系库已改变，请重新执行操作');
    },
    async read(check: () => void) {
      check(); assertCurrent();
      if (!root) throw new Error('请先打开工作区');
      const expected = anhRoleLibraryGeneration();
      if (snapshot && generation === expected) return snapshot;
      const library = await readAnhRoleLibrary(root); check(); assertCurrent();
      if (anhRoleLibraryGeneration() !== expected) throw new Error('关系库在读取期间已改变，请重试');
      // Graph readiness and a command can await the same library load concurrently.
      if (snapshot && generation === expected) return snapshot;
      const manager = new GlobalRelationshipManager();
      const roles = library.roles.map(role => ({ ...role, ...(role.sourcePath ? { sourcePath: absolute(role.sourcePath) } : {}), ...(role.packagePath ? { packagePath: absolute(role.packagePath) } : {}) }));
      for (const role of roles) if (role.uuid) manager.setRoleMapping(role.uuid, role.name);
      manager.addRelationships(library.relationships.map(relationship => ({ ...relationship, metadata: { ...relationship.metadata,
        ...(typeof relationship.metadata?.sourceFile === 'string' ? { sourceFile: absolute(relationship.metadata.sourceFile) } : {}),
      } })));
      generation = expected;
      snapshot = { manager, roles, issues: library.issues.map(issue => `${issue.path}：${issue.message}`) };
      return snapshot;
    },
    dispose() { retired = true; snapshot = undefined; stop(); },
  };
}

export function registerAnhRelationshipCommands(context: vscode.ExtensionContext, session: ReturnType<typeof createAnhRelationshipCommandSession>) {
  const store = useWorkspaceStore(), root = store.state.rootEntry;
  return registerPortableRelationshipCommands(context, {
    assertCurrent: session.assertCurrent,
    assertManagerCurrent: session.assertManagerCurrent,
    async readManager(check) { return (await session.read(check)).manager; },
    sourceDocument: getEffectiveSourceDocument,
    async exportFile(uri, text, check) {
      if (!root) throw new Error('请先打开工作区');
      check(); session.assertCurrent();
      if (!workspace.getWorkspaceFolder(uri)) throw new Error('导出目标不属于当前工作区');
      const { createAnhProjectTextFile } = await import('./projectTextFile'); check();
      const file = createAnhProjectTextFile(workspace.asRelativePath(uri), {
        notify: false, isCurrent: () => { check(); session.assertCurrent(); return true; },
      });
      const before = await file.read(); check(); await file.write(text, before); check();
    },
  });
}
