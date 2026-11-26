import type * as vscode from 'vscode';
import { EventEmitter, Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import Fs from 'src/services/filesystem';
import { resolveProjectEntry, readProjectText } from 'src/services/projectCompatibility';
import { createAnhProjectTextFile } from './projectTextFile';
import { PortableObsidianProjectIndex } from '../../../andrea-novel-helper/src/language/portableObsidianIndex';
import {
  OBSIDIAN_INDEX_FILE,
  OBSIDIAN_INDEX_GLOB,
  OBSIDIAN_INDEX_EXCLUDE,
} from '../../../andrea-novel-helper/src/compat-core/obsidian';
import { callExtHost } from 'src/host/mainThreadHost';
import {
  addIgnoreContent,
  isIgnoredRelative,
} from '../../../andrea-novel-helper/src/utils/Parser/portableIgnore';
import ignore from 'ignore';

/** Original index engine with Web/Android file transactions. It never opens editor models to scan. */
export function createAnhObsidianIndex() {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) throw new Error('没有打开的工作区');
  const cache = createAnhProjectTextFile(OBSIDIAN_INDEX_FILE, { notify: false }),
    changes = new EventEmitter<void>();
  let disposed = false,
    git = ignore(),
    wc = ignore();
  const current = () =>
    !disposed && store.state.rootEntry === root && store.state.workspaceId === id;
  const relative = (uri: vscode.Uri) =>
    workspace.getWorkspaceFolder(uri)
      ? workspace.asRelativePath(uri).replace(/\\/g, '/')
      : undefined;
  const index = new PortableObsidianProjectIndex({
    isCurrent: () =>
      current() &&
      workspace.getConfiguration('AndreaNovelHelper.obsidian').get('index.enabled', true),
    async files() {
      const texts = await Promise.all([
        readProjectText(root, '.gitignore'),
        readProjectText(root, '.wcignore'),
      ]);
      git = ignore();
      wc = ignore();
      addIgnoreContent(git, '.gitignore', texts[0] ?? '');
      addIgnoreContent(wc, '.wcignore', texts[1] ?? '');
      return workspace.findFiles(OBSIDIAN_INDEX_GLOB, OBSIDIAN_INDEX_EXCLUDE);
    },
    relative,
    uri: (path) => Uri.joinPath(folder.uri, ...path.split('/')),
    key: (path) => path,
    accepts(uri) {
      const path = relative(uri);
      return !!path && !isIgnoredRelative(git, path) && !isIgnoredRelative(wc, path);
    },
    async stat(uri) {
      const path = relative(uri),
        entry = path ? await resolveProjectEntry(root, path) : undefined;
      if (!entry || entry.kind !== 'file') return;
      const stat = await Fs.stat(entry);
      return { size: stat.size ?? 0, mtimeMs: stat.modified ?? 0 };
    },
    async scan(uri) {
      const path = relative(uri),
        entry = path ? await resolveProjectEntry(root, path) : undefined;
      if (!entry || entry.kind !== 'file') throw new Error('标签索引文件已不存在');
      return callExtHost('obsidian.scan', { content: await Fs.readText(entry) });
    },
    readCache: () => cache.read(),
    writeCache: (text, expected) => cache.write(text, expected),
    changed: () => {
      if (current()) changes.fire();
    },
  });
  const invalidate = () => {
    if (current()) {
      index.invalidate();
      changes.fire();
    }
  };
  const subscriptions: vscode.Disposable[] = [
    workspace.onDidSaveTextDocument(invalidate),
    workspace.onDidChangeConfiguration(invalidate),
  ];
  const contentWatcher = workspace.createFileSystemWatcher(OBSIDIAN_INDEX_GLOB);
  const ignoreWatcher = workspace.createFileSystemWatcher('**/{.gitignore,.wcignore}');
  subscriptions.push(contentWatcher, ignoreWatcher,
    contentWatcher.onDidCreate(invalidate), contentWatcher.onDidChange(invalidate), contentWatcher.onDidDelete(invalidate),
    ignoreWatcher.onDidCreate(invalidate), ignoreWatcher.onDidChange(invalidate), ignoreWatcher.onDidDelete(invalidate));
  if (typeof window !== 'undefined') window.addEventListener('workspace-files-changed', invalidate);
  return {
    index,
    onDidChange: changes.event,
    isCurrent: current,
    dispose() {
      if (disposed) return;
      disposed = true;
      index.dispose();
      changes.dispose();
      subscriptions.forEach((subscription) => subscription.dispose());
      if (typeof window !== 'undefined')
        window.removeEventListener('workspace-files-changed', invalidate);
    },
  };
}
