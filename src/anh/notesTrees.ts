import type * as vscode from 'vscode';
import { watch } from 'vue';
import { NotesTreeProvider, type NotesTreeConfig } from '../../../andrea-novel-helper/src/Provider/view/portableNotesTree';
import { NotesItem } from '../../../andrea-novel-helper/src/Provider/view/portableNotesTree';
import { buildTrackedOutlineTooltip } from '../../../andrea-novel-helper/src/Provider/view/trackedOutlineTooltip';
import { renameNotesItem, deleteNotesItem, createDailyPlanWorkflow } from '../../../andrea-novel-helper/src/commands/portableNotesActions';
import { createNoteWorkflow } from '../../../andrea-novel-helper/src/commands/noteWorkflows';
import { CODE_NOTES_PATHS, parseOutlineWcignore, findTrackingKey } from '@anh/compat-core';
import { workspace, commands, window as codeWindow, Uri, Disposable, RelativePattern, FileSystemError } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhProjectTextFile } from './projectTextFile';
import { performCodeWorkspaceFileOperation } from 'src/services/codeWorkspaceFileOperations';
import { createAnhDashboardPlan } from './writingDashboardHost';
import { getTrackedOutlineRelativePath } from '@anh/compat-core';
import Fs from 'src/services/filesystem';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { readTrackingDatabase } from 'src/services/trackingDatabase';
import { createAnhTrackedOutlineActionHost } from './trackedOutlineActions';
import { createTrackedOutlineSource, notesRelativePath, notesTargetUri, openTrackedSourceFile, revealNotesPath,
  revealTrackedOutlineInTree, revealTrackedOutlineStorage, withTrackedOutlineHost, type TrackedOutlineActionHost } from '../../../andrea-novel-helper/src/commands/trackedOutlineActions';

export const ANH_NOTES_VIEW_IDS = ['andrea.notesOutlineTree', 'andrea.notesFreeOutlineTree', 'andrea.notesDailyPlanTree', 'andrea.notesCustomTree'] as const;

/** Only host identity and physical roots differ; tree logic remains owned and used by Code. */
export function registerAnhNotesTrees(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) return;
  let retired = false;
  const isCurrent = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  context.subscriptions.push(new Disposable(watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' })));
  const path = (relative: string) => Uri.joinPath(folder.uri, relative).fsPath;
  let metadata: ReturnType<typeof readTrackingDatabase> | undefined;
  const outlineRoot = () => (workspace.getConfiguration('AndreaNovelHelper', folder.uri).get<string>('outlinePath', CODE_NOTES_PATHS.tracked)
    || CODE_NOTES_PATHS.tracked).replace(/\\/g, '/').replace(/^\/+/, '');
  const configs: NotesTreeConfig[] = [
    { viewId: ANH_NOTES_VIEW_IDS[0], label: '跟随目录大纲', kind: 'outline', resolveRootPath: () => folder.uri.fsPath, ensureRoot: false,
      tracked: {
        rules: async () => parseOutlineWcignore(await createAnhProjectTextFile('.wcignore', { isCurrent }).read()),
        outlineRelativeRoot: outlineRoot,
        async tooltip(sourcePath, isDirectory) {
          const relative = getTrackedOutlineRelativePath(workspace.asRelativePath(Uri.file(sourcePath)), isDirectory);
          const outlineUri = relative ? Uri.joinPath(folder.uri, outlineRoot(), relative) : undefined;
          const outlinePath = outlineUri?.fsPath;
          try {
            if (!isCurrent()) return sourcePath;
            // One read-only snapshot per tree refresh; expanding a directory never reads a database per child.
            const database = await (metadata ??= readTrackingDatabase(root));
            if (!isCurrent()) return sourcePath;
            const getMetadata = (filePath: string) => {
              const key = findTrackingKey(database.snapshot.pathMappings, workspace.asRelativePath(Uri.file(filePath)));
              return key ? database.snapshot.files[database.snapshot.pathMappings[key]!] : undefined;
            };
            let outlineExists = false;
            if (outlineUri) {
              try { await workspace.fs.stat(outlineUri); outlineExists = true; }
              catch (error) { if (!(error instanceof FileSystemError) || error.code !== 'FileNotFound') throw error; }
            }
            if (!isCurrent()) return sourcePath;
            return buildTrackedOutlineTooltip({ sourcePath, outlinePath, sourceMeta: getMetadata(sourcePath),
              outlineMeta: outlineExists && outlinePath ? getMetadata(outlinePath) : undefined });
          } catch (error) {
            if (!isCurrent()) return sourcePath;
            return buildTrackedOutlineTooltip({ sourcePath, outlinePath, readError: error instanceof Error ? error.message : String(error) });
          }
        },
      } },
    { viewId: ANH_NOTES_VIEW_IDS[1], label: '自由大纲', kind: 'note', resolveRootPath: () => path(CODE_NOTES_PATHS.free), ensureRoot: true },
    { viewId: ANH_NOTES_VIEW_IDS[2], label: '每日计划', kind: 'dailyPlan', resolveRootPath: () => path('novel-helper/dashboard/plan'), ensureRoot: true },
    { viewId: ANH_NOTES_VIEW_IDS[3], label: '笔记', kind: 'note', resolveRootPath: () => path(CODE_NOTES_PATHS.notes), ensureRoot: true },
  ];
  const trees = configs.map(config => {
    const provider = new NotesTreeProvider({ ...config, isCurrent });
    context.subscriptions.push(provider);
    // Install before the TreeView listener so its reload sees the new snapshot.
    if (config.kind === 'outline') context.subscriptions.push(provider.onDidChangeTreeData(() => { metadata = undefined; }));
    const view = codeWindow.createTreeView(config.viewId, { treeDataProvider: provider, showCollapseAll: true });
    view.title = config.label; context.subscriptions.push(view);
    const watcher = workspace.createFileSystemWatcher(new RelativePattern(Uri.file(config.resolveRootPath()!), '**/*'));
    context.subscriptions.push(watcher, watcher.onDidCreate(() => provider.refresh()), watcher.onDidChange(() => provider.refresh()), watcher.onDidDelete(() => provider.refresh()));
    return { provider, view };
  });
  const refresh = () => { if (isCurrent()) for (const tree of trees) tree.provider.refresh(); };
  const assertCurrent = () => { if (!isCurrent()) throw new Error('便签工作区已切换'); };
  const contains = (item: NotesItem) => {
    const config = configs.find(config => config.viewId === item.viewId);
    const uri = Uri.file(item.fullPath), base = config && Uri.file(config.resolveRootPath()!);
    return !!base && !!notesRelativePath(base, uri);
  };
  const trackedAction = <T>(run: (host: TrackedOutlineActionHost) => T | Promise<T>) =>
    withTrackedOutlineHost(() => isCurrent() ? createAnhTrackedOutlineActionHost(refresh, isCurrent) : undefined, run);
  const actions = { isCurrent, contains, refresh };
  const register: typeof commands.registerCommand = (...args) => {
    const item = commands.registerCommand(...args);
    // Own every registration immediately, including a later duplicate-command failure.
    context.subscriptions.push(item);
    return item;
  };
  const registerItemCommand = (id: string, run: (item?: NotesItem) => unknown) => register(id, target => {
    if (target !== undefined && !(target instanceof NotesItem)) throw new Error('请选择便签树中的实际条目');
    return run(target);
  });
  const create = async (viewId: string, kind: 'file' | 'folder', item?: NotesItem) => {
    const config = configs.find(config => config.viewId === viewId);
    if (!config || item && !contains(item)) return;
    assertCurrent();
    const base = item ? item.isDirectory ? Uri.file(item.fullPath) : Uri.joinPath(Uri.file(item.fullPath), '..') : Uri.file(config.resolveRootPath()!);
    return createNoteWorkflow({
      isCurrent, refresh,
      async createFile(name, text) {
        assertCurrent();
        const uri = Uri.joinPath(base, name), relative = workspace.asRelativePath(uri);
        const target = createAnhProjectTextFile(relative, { isCurrent });
        if (await target.read() !== null) throw FileSystemError.FileExists(uri);
        assertCurrent(); await target.write(text, null); assertCurrent();
        return uri;
      },
      async createFolder(name) {
        assertCurrent();
        const uri = Uri.joinPath(base, name);
        await withWorkspaceMutation(async token => {
          let current = root;
          const relative = workspace.asRelativePath(base);
          for (const part of relative.split('/').filter(Boolean)) {
            assertCurrent();
            const existing = (await Fs.list(current)).find(child => child.name === part); assertCurrent();
            if (existing && existing.kind !== 'directory') throw FileSystemError.FileNotADirectory(base);
            current = existing || await Fs.mkdir(current, part);
          }
          assertCurrent();
          await performCodeWorkspaceFileOperation({ kind: 'create', root, source: workspace.asRelativePath(uri), directory: true }, assertCurrent, token);
        });
        return uri;
      },
    }, kind, kind === 'file' ? config.kind === 'outline' ? '新章节.md' : '新建文件.md' : config.kind === 'outline' ? '新目录' : '新文件夹');
  };
  registerItemCommand('andrea.notes.rename', (item?: NotesItem) => renameNotesItem(item, actions));
  registerItemCommand('andrea.notes.delete', (item?: NotesItem) => deleteNotesItem(item, actions));
  registerItemCommand('andrea.notes.createInFolder', (item?: NotesItem) => item && create(item.viewId, 'file', item));
  registerItemCommand('andrea.notes.createFolderInFolder', (item?: NotesItem) => item && create(item.viewId, 'folder', item));
  registerItemCommand('andrea.notes.createDailyPlanFolder', (item?: NotesItem) => create(ANH_NOTES_VIEW_IDS[2], 'folder', item));
  (['file', 'folder'] as const).map(kind => registerItemCommand(kind === 'file' ? 'andrea.notes.createTrackedOutlineChapter' : 'andrea.notes.createTrackedOutlineFolder', async (item?: NotesItem) => {
      if (item && !contains(item)) return;
      return trackedAction(host => createTrackedOutlineSource(host, kind, item));
    }));
  register('andrea.notes.createDailyPlan', () => createDailyPlanWorkflow({
      isCurrent, refresh,
      async create(name) {
        assertCurrent();
        const created = await createAnhDashboardPlan(name, assertCurrent); assertCurrent();
        return Uri.joinPath(folder.uri, 'novel-helper/dashboard/plan', created);
      },
    }));
  registerItemCommand('andrea.notes.openTrackedSourceFile', (item?: NotesItem) => {
      if (item && contains(item)) return trackedAction(host => openTrackedSourceFile(host, item));
    });
  register('andrea.notes.revealTrackedInOutlineTree', async (target?: unknown) => {
      if (notesTargetUri(target)) return trackedAction(host => revealTrackedOutlineInTree(host, trees[0]!.provider, trees[0]!.view, target));
    });
  registerItemCommand('andrea.notes.revealTrackedInWritingExplorer', (item?: NotesItem) => {
      if (item && contains(item)) return trackedAction(host => revealNotesPath(host, Uri.file(item.fullPath)));
    });
  registerItemCommand('andrea.notes.revealTrackedOutlineStorage', (item?: NotesItem) => {
      if (item && contains(item)) return trackedAction(host => revealTrackedOutlineStorage(host, item));
    });
  registerItemCommand('andrea.notes.revealInExplorer', (item?: NotesItem) => {
      if (item && contains(item) && isCurrent()) return commands.executeCommand('AndreaNovelHelper.package.revealPath', Uri.file(item.fullPath));
    });
  const changed = () => refresh();
  window.addEventListener('workspace-files-changed', changed);
  window.addEventListener('git-sync-completed', changed);
  context.subscriptions.push(new Disposable(() => { retired = true; metadata = undefined; window.removeEventListener('workspace-files-changed', changed); window.removeEventListener('git-sync-completed', changed); }));
  context.subscriptions.push(workspace.onDidChangeConfiguration(event => {
    if (['AndreaNovelHelper.outlinePath', 'AndreaNovelHelper.writingDashboard.planSidebar.groupByTime',
      'AndreaNovelHelper.wordCount', 'AndreaNovelHelper.database.backend'].some(key => event.affectsConfiguration(key))) refresh();
  }));
  return { trees, refresh };
}
