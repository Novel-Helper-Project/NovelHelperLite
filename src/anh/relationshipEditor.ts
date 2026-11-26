import { RelationshipEditorController } from '@anh/compat-core/relationship-controller';
import type { OpenFile } from 'src/stores/workspace';
import { loadRoleLibrarySnapshot } from 'src/services/roleCompatibility';
import { resolveCodeWorkspacePath, resolveCodeEntry } from 'src/services/codeWorkspace';
import { Uri, workspace, WorkspaceEdit, Range, Position, window as codeWindow } from 'src/services/codeApi';
import { saveWorkspaceFile } from '@anh/compat-core';
import { createAnhVisualDocument } from './visualDocument';

/** Original relationship protocol with current-workspace role identities and real documents. */
export function createAnhRelationshipEditor(file: OpenFile) {
  const bridge = createAnhVisualDocument(file, RelationshipEditorController);
  const { root, valid, publish } = bridge;
  let resourceRevision = 0;
  const targets = new Map<string, string>();
  const loadRoles = async () => {
    const revision = ++resourceRevision;
    targets.clear();
    if (!root || !valid()) return;
    try {
      const library = await loadRoleLibrarySnapshot(root);
      if (!valid() || revision !== resourceRevision) return;
      const folder = workspace.workspaceFolders?.[0];
      const groups = new Map<string, unknown[]>();
      for (const role of library.roles) {
        if (!role.uuid || role.type === '敏感词') continue;
        const packagePath = role.packagePath || '默认包';
        const list = groups.get(packagePath) ?? [];
        groups.set(packagePath, list);
        list.push({ uuid: role.uuid, name: role.name, type: role.type, affiliation: role.affiliation,
          color: role.color, description: role.description, extendedFields: role.extendedFields, customFields: role.customFields });
        if (role.sourcePath) targets.set(role.uuid, !folder || /^(?:[A-Za-z]:[\\/]|\/|\\\\)/u.test(role.sourcePath)
          ? role.sourcePath : Uri.joinPath(folder.uri, ...role.sourcePath.split('/')).fsPath);
      }
      publish({ type: 'roleList', data: [...groups].map(([packagePath, roles]) => ({ packagePath, roles })) });
      if (library.issues.length) publish({ type: 'relationshipResourceError', error: library.issues.map(issue => `${issue.path}：${issue.message}`).join('\n') });
    } catch (error) { if (revision === resourceRevision) publish({ type: 'relationshipResourceError', error: String(error) }); }
  };
  const openRole = async (uuid: unknown) => {
    const revision = resourceRevision, path = typeof uuid === 'string' ? targets.get(uuid) : undefined;
    if (!valid()) return;
    if (!path) throw new Error('未找到当前工程中的角色 UUID，请刷新角色列表');
    const uri = Uri.file(path), resolved = await resolveCodeEntry(uri);
    if (!valid() || revision !== resourceRevision || resolved.root !== root) return;
    const document = await workspace.openTextDocument(uri);
    if (!valid() || revision !== resourceRevision) return;
    // Lite uses the existing real source editor; it does not create a private modal copy.
    await codeWindow.showTextDocument(document, { preview: false });
  };
  let saves = Promise.resolve();
  const saveFile = async (filePath: unknown, content: unknown) => {
    const current = () => { if (!valid()) throw new Error('工作区或关系图已关闭'); };
    try {
      current();
      if (typeof filePath !== 'string' || typeof content !== 'string') throw new Error('无效的文件保存请求');
      const uri = Uri.file(filePath);
      if (resolveCodeWorkspacePath(uri).root !== root) throw new Error('文件不属于当前工作区');
      await saveWorkspaceFile({ workspace, WorkspaceEdit, Range, Position }, uri, content, current);
      publish({ type: 'fileSaveSuccess', filePath });
    } catch (error) { publish({ type: 'fileSaveError', error: `保存文件失败: ${error instanceof Error ? error.message : String(error)}` }); }
  };
  return {
    save: () => bridge.save(), onMessage: (listener: (message: unknown) => void) => bridge.onMessage(listener),
    postMessage(message: unknown) {
      if (!valid() || !message || typeof message !== 'object') return;
      const value = message as { type?: string; roleUuid?: unknown; filePath?: unknown; content?: unknown };
      if (value.type === 'saveFileContent') saves = saves.then(() => saveFile(value.filePath, value.content));
      else if (value.type === 'requestRoleList') void loadRoles();
      else if (value.type === 'jumpToRoleDefinition' || value.type === 'getRoleFilePath')
        void openRole(value.roleUuid).catch(error => publish({ type: 'relationshipResourceError', error: String(error) }));
      else bridge.postMessage(message);
    },
    dispose() { resourceRevision++; targets.clear(); bridge.dispose(); },
  };
}
