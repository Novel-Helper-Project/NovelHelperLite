import { watch } from 'vue';
import { commands, workspace, Uri, FileSystemError } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { CODE_NOTES_PATHS, safeWorkspaceRelativePath } from '@anh/compat-core';
import type { TrackedOutlineActionHost } from '../../../andrea-novel-helper/src/commands/trackedOutlineActions';
import { createAnhProjectTextFile } from './projectTextFile';
import { performCodeWorkspaceFileOperation } from 'src/services/codeWorkspaceFileOperations';
import { resolveProjectEntry } from 'src/services/projectCompatibility';

/** ANH physical transactions only; target resolution, prompts and virtual document opening live in Code. */
export function createAnhTrackedOutlineActionHost(refresh?: () => void, ownerCurrent: () => boolean = () => true): TrackedOutlineActionHost | undefined {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) return;
  const configuredRoot = () => (workspace.getConfiguration('AndreaNovelHelper', folder.uri).get<string>('outlinePath', CODE_NOTES_PATHS.tracked)
    || CODE_NOTES_PATHS.tracked).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const outlinePath = safeWorkspaceRelativePath(configuredRoot());
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const isCurrent = () => !retired && ownerCurrent() && store.state.rootEntry === root && store.state.workspaceId === id && configuredRoot() === outlinePath;
  return {
    root: folder.uri, outlineRoot: Uri.joinPath(folder.uri, outlinePath), isCurrent,
    async ensure(relative, text, check) {
      check();
      const target = createAnhProjectTextFile(`${outlinePath}/${safeWorkspaceRelativePath(relative)}`, { isCurrent });
      if (await target.read() === null) { check(); await target.write(text, null); }
      check();
    },
    async follow(relative) {
      // Standalone portable-command hosts may omit outline providers; the full extension supplies this hook.
      if ((await commands.getCommands(true)).includes('_anh.host.followOutline')) await commands.executeCommand('_anh.host.followOutline', relative);
    },
    async createSource(parent, name, kind, text, check) {
      check();
      const uri = Uri.joinPath(parent, name), relative = safeWorkspaceRelativePath(workspace.asRelativePath(uri));
      if (kind === 'file') {
        const target = createAnhProjectTextFile(relative, { isCurrent });
        if (await resolveProjectEntry(root, relative)) throw FileSystemError.FileExists(uri);
        check(); await target.write(text, null);
      } else {
        await performCodeWorkspaceFileOperation({ kind: 'create', root, source: relative, directory: true }, check);
      }
      check(); return uri;
    },
    refresh: refresh || (() => window.dispatchEvent(new CustomEvent('workspace-files-changed'))),
    dispose() { retired = true; stop(); },
  };
}
