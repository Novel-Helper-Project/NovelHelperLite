import { createAnhVisualDocument } from './visualDocument';
import { TimelineEditorController } from '@anh/compat-core/timeline-controller';
import type { TimelineEditorHost } from '../../../andrea-novel-helper/packages/webview/src/types/timelineHost';
import { type OpenFile } from 'src/stores/workspace';
import { loadRoleLibrarySnapshot } from 'src/services/roleCompatibility';
import { readTrackingDatabase } from 'src/services/trackingDatabase';
import { resolveCodeEntry } from 'src/services/codeWorkspace';
import { Uri, workspace, window as codeWindow } from 'src/services/codeApi';

/** ANH's original timeline UI edits the same document as its source and split views. */
export function createAnhTimelineEditor(file: OpenFile): TimelineEditorHost & { save(): Promise<boolean>; dispose(): void } {
  const bridge = createAnhVisualDocument(file, TimelineEditorController);
  const { root, valid, publish } = bridge;
  let resourcesRevision = 0;
  const targets = new Map<string, string>();
  const folder = workspace.workspaceFolders?.[0];
  const absolute = (path: string) => !folder || /^(?:[A-Za-z]:[\\/]|\/|\\\\)/u.test(path)
    ? path : Uri.joinPath(folder.uri, ...path.split('/')).fsPath;

  const loadResources = async () => {
    const revision = ++resourcesRevision;
    targets.clear();
    if (!valid() || !root) return;
    const [library, tracking] = await Promise.allSettled([loadRoleLibrarySnapshot(root), readTrackingDatabase(root)]);
    if (!valid() || revision !== resourcesRevision) return;
    const roles = library.status === 'fulfilled' ? library.value.roles.filter(role => !!role.uuid).map(role => {
      if (role.sourcePath) targets.set(`character:${role.uuid}`, absolute(role.sourcePath));
      return { uuid: role.uuid!, name: role.name, type: role.type || '未分类', color: role.color };
    }) : [];
    // Database UUIDs and relative mappings are the cross-device identity; do not use
    // the previous device's absolute filePath or invent IDs for untracked files.
    const articles = tracking.status === 'fulfilled' ? Object.entries(tracking.value.snapshot.pathMappings)
      .filter(([path, uuid]) => !!tracking.value.snapshot.files[uuid] && /\.(md|txt)$/iu.test(path) &&
        !path.endsWith('_outline.md') && !/(^|[\\/])novel-helper([\\/]|$)/u.test(path))
      .map(([path, uuid]) => {
        const fullPath = absolute(path), title = path.replace(/\\/g, '/').split('/').at(-1)!;
        targets.set(`article:${uuid}`, fullPath);
        return { uuid, title, path, fullPath };
      }).sort((a, b) => a.title.localeCompare(b.title, 'zh-CN')) : [];
    publish({ type: 'rolesAndArticlesData', roles, articles });
    const issues = [library, tracking].flatMap(result => result.status === 'rejected' ? [String(result.reason)] : []);
    if (library.status === 'fulfilled') issues.push(...library.value.issues.map(issue => `${issue.path}：${issue.message}`));
    if (issues.length) publish({ type: 'timelineResourceError', error: issues.join('\n') });
  };
  const openTarget = async (type: unknown, uuid: unknown) => {
    if (!valid() || typeof type !== 'string' || typeof uuid !== 'string') return;
    const revision = resourcesRevision, path = targets.get(`${type}:${uuid}`);
    if (!path) throw new Error('未找到当前工程中对应 UUID 的资源，请刷新资源列表');
    const uri = Uri.file(path), resolved = await resolveCodeEntry(uri);
    if (!valid() || revision !== resourcesRevision || resolved.root !== root) return;
    const source = await workspace.openTextDocument(uri);
    if (!valid() || revision !== resourcesRevision) return;
    await codeWindow.showTextDocument(source, { preview: false });
  };
  return {
    save: () => bridge.save(),
    onMessage: listener => bridge.onMessage(listener),
    postMessage(message) {
      if (!valid() || !message || typeof message !== 'object') return;
      const value = message as { type?: string; roleUuid?: unknown; resourceType?: unknown; resourceUuid?: unknown };
      if (value.type === 'requestRolesAndArticles') void loadResources();
      else if (value.type === 'jumpToDefinition' || value.type === 'jumpToRoleDefinition') {
        void openTarget(value.type === 'jumpToRoleDefinition' ? 'character' : value.resourceType,
          value.type === 'jumpToRoleDefinition' ? value.roleUuid : value.resourceUuid)
          .catch(error => publish({ type: 'timelineResourceError', error: String(error) }));
      } else bridge.postMessage(message);
    },
    dispose() { resourcesRevision++; targets.clear(); bridge.dispose(); },
  };
}
