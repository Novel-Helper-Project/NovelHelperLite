import type * as vscode from 'vscode';
import { registerPortableHelloPage, HELLO_AUTO_OPEN_PROJECT_INIT_KEY } from '@anh/compat-core/hello';
import { readAnhGuideText } from './guideAssets';
import { createGitWorkspaceSetup } from 'src/services/gitWorkspaceSetup';
import { getCodeProjectStatus } from 'src/services/projectCompatibility';
import { useWorkspaceStore } from 'src/stores/workspace';
import { commands, Uri, window as codeWindow, workspace } from 'src/services/codeApi';
import { openCodeWorkspace, registerCodeWorkspaceLocation, resolveCodeWorkspaceLocation } from 'src/services/codeWorkspaceFolders';
import Fs from 'src/services/filesystem';

export function registerAnhHelloPage(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore();
  let revision = 0, disposed = false;
  context.subscriptions.push(workspace.onDidChangeWorkspaceFolders(() => { ++revision; }), { dispose() { disposed = true; } });
  const current = async () => {
    const root = store.state.rootEntry;
    if (!root) return undefined;
    const uri = await registerCodeWorkspaceLocation(root);
    return { name: root.name, path: uri.toString(), displayPath: root.path ?? root.name };
  };
  const controller = registerPortableHelloPage(context, {
    readText: readAnhGuideText, currentWorkspace: current,
    async pickWorkspace(options) {
      const uri = (await codeWindow.showOpenDialog(options))?.[0];
      if (!uri) return undefined;
      const entry = await resolveCodeWorkspaceLocation(uri);
      return { name: entry.name, path: uri.toString(), displayPath: entry.path ?? entry.name };
    },
    normalizePath: path => Uri.parse(path).toString(), workspaceName: path => Uri.parse(path).path.split('/').at(-1) ?? path,
    ensureWorkspace: async path => (await Fs.list(await resolveCodeWorkspaceLocation(Uri.parse(path)))).length > 0,
    async workspaceAvailable(path) {
      // Restoring a browser capability does not imply permission: openCodeWorkspace requests it on user action.
      try { await resolveCodeWorkspaceLocation(Uri.parse(path)); return true; } catch { return false; }
    },
    openWorkspace: path => openCodeWorkspace(Uri.parse(path)),
    projectStatus: () => getCodeProjectStatus(store.state.rootEntry),
    captureGit(guard) {
      const root = store.state.rootEntry, id = store.state.workspaceId, captured = revision;
      return createGitWorkspaceSetup(root, () => {
        guard();
        if (disposed || revision !== captured || store.state.rootEntry !== root || store.state.workspaceId !== id)
          throw new Error('操作期间工作区已切换');
      });
    },
    profile: {
      isStandaloneHost: true,
      badgeText: 'Lite',
      settingsPageLabel: '编辑器设置页',
      settingsPageDescription: '查看和搜索全部 ANH 配置项',
    },
  });
  return {
    async startup() {
      const captured = revision, root = store.state.rootEntry;
      const book = await current();
      if (disposed || captured !== revision || store.state.rootEntry !== root) return;
      if (book && context.globalState.get<string>(HELLO_AUTO_OPEN_PROJECT_INIT_KEY) === book.path) {
        const status = await getCodeProjectStatus(root);
        if (disposed || captured !== revision || store.state.rootEntry !== root) return;
        await context.globalState.update(HELLO_AUTO_OPEN_PROJECT_INIT_KEY, undefined);
        if (!status.configExists && !status.keywordConfigExists && !status.anyConfiguredExists && !status.anyPackageResourceExists) {
          await commands.executeCommand('AndreaNovelHelper.projectInitWizard.graphical'); return;
        }
      }
      await controller.maybeShow();
    },
  };
}
