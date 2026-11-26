/** ANH Lite's domain UI adapters. These are not Lite Editor's vscode API. */
import type { Uri } from 'vscode';
import {
  commands,
  getCodeCommandFile,
  window as codeWindow,
  Disposable,
  Uri as CodeUri,
  workspace,
} from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhRoleNavigationHost } from './roleNavigation';
import { createAnhRoleTrackingHost } from './roleTracking';
import { createAnhTagHost } from './tags';
import type { LiteRoleNavigationHost } from '../../../andrea-novel-helper/src/lite/roleNavigation';
import { RoleUsageStore } from '../../../andrea-novel-helper/src/context/portableRoleUsageStore';
import {
  createNotesFile,
  createNotesFolder,
} from 'src/services/notesOutlineCompatibility';
import { resolveCodeEntry } from 'src/services/codeWorkspace';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { createWcignoreSettingsHost } from './wcignore';
import { createAnhRoleTreeHost } from './roleTree';
import { createAnhWritingStatsHost } from './writingStats';
import { createAnhRoleCompletionHost } from './roleCompletion';
import { createAnhRoleDecorationsHost } from './roleDecorations';
import { createAnhCommentsHost } from './comments';
import { revealAnhRoleCard } from './roleCardEditor';
import { acquireCodeTabGroupLock } from 'src/services/codeTabGroups';
import { createAnhTrackedOutlineActionHost } from './trackedOutlineActions';

function targetUri(target: unknown, seen = new Set<unknown>()): Uri | undefined {
  if (typeof target === 'string') return CodeUri.file(target);
  if (target && typeof target === 'object') {
    if (seen.has(target)) return undefined;
    seen.add(target);
    if ('isVirtualInfo' in target && target.isVirtualInfo) throw new Error('请选择实际文件或目录');
    if ('scheme' in target && 'path' in target) return target as Uri;
    for (const key of ['uri', 'resourceUri', 'fullPath', 'path', 'entry'] as const)
      if (key in target) {
        const uri = targetUri(Reflect.get(target, key), seen);
        if (uri) return uri;
      }
  }
  return undefined;
}
function currentFile() {
  const store = useWorkspaceStore(),
    group = store.state.editorGroups.groups[store.state.editorGroups.activeGroupId];
  return (
    getCodeCommandFile() ??
    (group
      ? store.getGroupFiles(group.id).find((file) => file.uid === group.activeFileUid)
      : undefined)
  );
}
function changed() {
  window.dispatchEvent(new CustomEvent('workspace-files-changed'));
}
async function createNote(kind: 'file' | 'folder', mode: unknown, name: unknown, target: unknown) {
  if ((mode !== 'notes' && mode !== 'free') || typeof name !== 'string')
    throw new Error('无效的便签创建参数');
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  if (!root) throw new Error('请先打开工作区');
  const uri = targetUri(target);
  const resolved = uri ? await resolveCodeEntry(uri) : undefined;
  if (resolved && resolved.root !== root) throw new Error('工作区已切换');
  const relative = uri ? workspace.asRelativePath(uri) : undefined;
  const parent =
    resolved?.entry.kind === 'file' ? relative!.split('/').slice(0, -1).join('/') : relative;
  return withWorkspaceMutation(async (token) => {
    if (store.state.rootEntry !== root || store.state.workspaceId !== id)
      throw new Error('工作区已切换');
    const entry = await (kind === 'file'
      ? createNotesFile(root, mode, name, parent, token)
      : createNotesFolder(root, mode, name, parent, token));
    changed();
    return CodeUri.file(entry.path!);
  });
}

export function registerAnhHost() {
  const owned: Disposable[] = [];
  const register: typeof commands.registerCommand = (...args) => {
    const item = commands.registerCommand(...args);
    owned.push(item);
    return item;
  };
  try {
  return Disposable.from(
    register('_anh.host.smartTabGroupLock', () => ({ acquire: acquireCodeTabGroupLock })),
    register('_anh.host.openRelationshipEditor', async target => {
      const uri = targetUri(target) ?? (currentFile() ? CodeUri.file(currentFile()!.path) : undefined);
      if (!uri) throw new Error('请选择关系表文件');
      await commands.executeCommand('vscode.openWith', uri, 'andrea.relationshipJson5Editor');
    }),
    ...(['flow', 'gantt'] as const).map(mode => register(`_anh.host.openTimeline.${mode}`, async target => {
      const uri = targetUri(target) ?? (currentFile() ? CodeUri.file(currentFile()!.path) : undefined);
      if (!uri || !/\.tjson5$/i.test(uri.path)) throw new Error('请选择 TJSON5 时间线文件');
      await commands.executeCommand('vscode.openWith', uri,
        mode === 'flow' ? 'andrea.timelineJson5Editor' : 'andrea.timelineGanttJson5Editor');
    })),
    register('_anh.host.openRelationshipGraph', () => commands.executeCommand('andrea.openRoleRelationshipGraph')),
    register('_anh.host.comments', createAnhCommentsHost),
    register('_anh.host.openRoleEditor', async (nameOrTarget, path) => {
      // Original Code command accepts (name, path), a role object, or the active tab.
      const source =
        nameOrTarget &&
        typeof nameOrTarget === 'object' &&
        'sourcePath' in nameOrTarget &&
        typeof nameOrTarget.sourcePath === 'string'
          ? CodeUri.file(nameOrTarget.sourcePath)
          : undefined;
      const uri =
        typeof path === 'string'
          ? CodeUri.file(path)
          : (source ??
            targetUri(
              nameOrTarget && typeof nameOrTarget === 'object' ? nameOrTarget : undefined,
            ) ??
            (currentFile() ? CodeUri.file(currentFile()!.path) : undefined));
      if (!uri || !/\.(?:o?json5)$/i.test(uri.path))
        throw new Error('请选择 JSON5 或 OJSON5 角色库');
      await commands.executeCommand('vscode.openWith', uri, 'andrea.roleJson5Editor');
      const store = useWorkspaceStore(),
        tab = store
          .getGroupFiles(store.state.editorGroups.activeGroupId)
          .find((file) => CodeUri.file(file.path).toString() === uri.toString());
      const name =
        typeof nameOrTarget === 'string'
          ? nameOrTarget
          : nameOrTarget &&
              typeof nameOrTarget === 'object' &&
              'name' in nameOrTarget &&
              typeof nameOrTarget.name === 'string'
            ? nameOrTarget.name
            : undefined;
      if (tab && name) revealAnhRoleCard(tab, name);
    }),
    register('_anh.host.roleTree', createAnhRoleTreeHost),
    register('_anh.host.roleCompletion', createAnhRoleCompletionHost),
    register('_anh.host.roleDecorations', () => {
      const store = useWorkspaceStore(),
        root = store.state.rootEntry,
        id = store.state.workspaceId;
      return createAnhRoleDecorationsHost(
        () => root,
        () => store.state.rootEntry === root && store.state.workspaceId === id,
      );
    }),
    register('_anh.host.roleNavigation', (usage) =>
      createAnhRoleNavigationHost(usage instanceof RoleUsageStore ? usage : undefined),
    ),
    register('_anh.host.roleTracking', (getNavigation) => {
      if (typeof getNavigation !== 'function') throw new Error('缺少 ANH 角色导航服务');
      return createAnhRoleTrackingHost(
        getNavigation as () => Promise<LiteRoleNavigationHost | undefined>,
      );
    }),
    register('_anh.host.tags', (getNavigation) => {
      if (typeof getNavigation !== 'function') throw new Error('缺少 ANH 角色导航服务');
      return createAnhTagHost(getNavigation as () => Promise<LiteRoleNavigationHost | undefined>);
    }),
    register('_anh.host.writingStats', createAnhWritingStatsHost),
    register('_anh.host.wcignore', createWcignoreSettingsHost),
    register('_anh.host.createNote', (mode, name, target) =>
      createNote('file', mode, name, target),
    ),
    register('_anh.host.createNoteFolder', (mode, name, target) =>
      createNote('folder', mode, name, target),
    ),
    register('_anh.host.refreshNotes', changed),
    register('_anh.host.trackedOutlineActions', () => createAnhTrackedOutlineActionHost()),
    register('_anh.host.openDashboard', () =>
      commands.executeCommand('andrea.openWritingDashboard'),
    ),
    register('_anh.host.openTimeStats', () =>
      commands.executeCommand('AndreaNovelHelper.openTimeStats'),
    ),
    register('_anh.host.openNotes', async (resource) => {
      const uri = targetUri(resource);
      if (uri) {
        if (
          resource &&
          typeof resource === 'object' &&
          'nodeKind' in resource &&
          (resource.nodeKind === 'trackedOutlineFile' ||
            resource.nodeKind === 'trackedOutlineFolder')
        ) {
          return commands.executeCommand(resource.nodeKind === 'trackedOutlineFolder'
            ? 'andrea.notes.openTrackedDirectoryOutline' : 'andrea.notes.openTrackedChapterOutline', resource);
        }
        const { entry } = await resolveCodeEntry(uri);
        if (entry.kind === 'file') return codeWindow.showTextDocument(uri);
      }
      window.dispatchEvent(new CustomEvent('open-notes'));
    }),
  );
  } catch (error) {
    for (const item of owned.reverse()) item.dispose();
    throw error;
  }
}
