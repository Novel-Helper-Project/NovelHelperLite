import type * as vscode from 'vscode';
import { watch } from 'vue';
import { safeWorkspaceRelativePath, parseOutlineWcignore } from '@anh/compat-core';
import { PortableOutlineFSProvider } from '../../../andrea-novel-helper/src/Provider/fileSystem/portableOutlineFSProvider';
import { registerPortableOutlineCommands } from '../../../andrea-novel-helper/src/commands/portableOutlineCommands';
import { workspace, commands, Uri, Disposable } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhProjectTextFile } from './projectTextFile';

/** ANH supplies physical-file transactions; the provider and workflows belong to Code. */
export function registerAnhOutlines(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) return;
  let retired = false;
  const outlinePath = safeWorkspaceRelativePath(workspace.getConfiguration('AndreaNovelHelper', folder.uri).get<string>('outlinePath', 'novel-helper/outline'));
  const isCurrent = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const file = (relative: string) => {
    if (!isCurrent()) throw new Error('大纲工作区已切换');
    return createAnhProjectTextFile(`${outlinePath}/${safeWorkspaceRelativePath(relative)}`, { isCurrent });
  };
  const provider = new PortableOutlineFSProvider({
    isCurrent,
    read: relative => file(relative).read(),
    async write(relative, text, expected, assertCurrent) {
      const target = createAnhProjectTextFile(`${outlinePath}/${safeWorkspaceRelativePath(relative)}`, {
        isCurrent: () => { assertCurrent(); return isCurrent(); },
      });
      assertCurrent(); await target.write(text, expected); assertCurrent();
    },
  });
  context.subscriptions.push(provider);
  context.subscriptions.push(new Disposable(watch(
    [() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; provider.dispose(); }, { flush: 'sync' },
  )));
  context.subscriptions.push(workspace.registerFileSystemProvider('andrea-outline', provider, { isCaseSensitive: true }));
  context.subscriptions.push(commands.registerCommand('_anh.host.followOutline', (relative: unknown) => {
    if (typeof relative !== 'string' || !isCurrent()) throw new Error('大纲工作区或目标无效');
    return provider.follow(relative);
  }));
  const controller = registerPortableOutlineCommands(context, {
    root: folder.uri, outlinePath, isCurrent,
    async ensure(relative, text, assertCurrent) {
      const target = file(relative);
      const before = await target.read(); assertCurrent();
      if (before === null) await createAnhProjectTextFile(`${outlinePath}/${safeWorkspaceRelativePath(relative)}`, {
        isCurrent: () => { assertCurrent(); return isCurrent(); },
      }).write(text, null);
      assertCurrent();
    },
    async list(relative) { return workspace.fs.readDirectory(Uri.joinPath(folder.uri, relative)); },
    async rules() {
      return parseOutlineWcignore(await createAnhProjectTextFile('.wcignore', { isCurrent }).read());
    },
  }, provider);
  return { provider, controller };
}
