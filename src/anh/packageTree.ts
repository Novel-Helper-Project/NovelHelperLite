import type * as vscode from 'vscode';
import { watch } from 'vue';
import { PortablePackageManagerProvider, PortableRoleTreeDataProvider, PACKAGE_ROLE_RENDER_OPTIONS, packageNodeId, registerPortablePackageNavigation, type PackageManagerNode } from '@anh/compat-core/package-tree';
import { registerPortablePackageClipboard } from '@anh/compat-core/package-clipboard';
import { registerPortablePackageManagement } from '@anh/compat-core/package-management';
import { registerPortablePackageMaintenance, updateProjectJson5IncludesText, type ExternalRoleFolderScanReport, type PackageRelationshipStatistics } from '@anh/compat-core/package-maintenance';
import { mergeResourceKeywords, parseProjectJson5Text, parseProjectMarkdownKeywords } from '@anh/compat-core';
import { Disposable, RelativePattern, Uri, workspace, window as codeWindow, commands } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { useProjectStore } from 'src/stores/project';
import { createAnhRoleTreeHost } from './roleTree';
import { anhRoleLibraryGeneration, readAnhRoleLibrary, invalidateAnhRoleLibrary, refreshAnhRoleLibraryAfterFileGesture } from './roleLibrary';
import { createAnhProjectTextFile } from './projectTextFile';
import { performCodeWorkspaceFileGesture } from 'src/services/codeWorkspaceEdits';
import { readProjectText } from 'src/services/projectCompatibility';

/** The original package provider runs on the editor's standard TreeView and filesystem APIs. */
export function registerAnhPackageTree(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId, folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) return;
  let retired = false, prepared = false, external: vscode.Uri[] = [], resources = new Set<string>();
  let latestReport: ExternalRoleFolderScanReport | undefined;
  let latestRelationshipStats: PackageRelationshipStatistics | undefined;
  let latestGeneration = -1;
  const owned: vscode.Disposable[] = [];
  const roles = createAnhRoleTreeHost(); owned.push(roles);
  const roleTree = new PortableRoleTreeDataProvider(roles, PACKAGE_ROLE_RENDER_OPTIONS); owned.push(roleTree);
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const assertCurrent = () => { if (!current()) throw new Error('包管理器工作区已切换'); };
  const formatReport = (report: ExternalRoleFolderScanReport): ExternalRoleFolderScanReport => ({
    ...report,
    workspaceRoots: [packageNodeId(folder.uri)],
    ignoredDirectories: [...report.ignoredDirectories],
    markerKeywords: [...report.markerKeywords],
    externalFolders: report.externalFolders.map(item => packageNodeId(Uri.joinPath(folder.uri, ...item.split('/')))),
    sampleMatchedFiles: report.sampleMatchedFiles.map(item => packageNodeId(Uri.joinPath(folder.uri, ...item.split('/')))),
  });
  const cloneReport = (report: ExternalRoleFolderScanReport): ExternalRoleFolderScanReport => ({
    ...report,
    workspaceRoots: [...report.workspaceRoots],
    ignoredDirectories: [...report.ignoredDirectories],
    markerKeywords: [...report.markerKeywords],
    externalFolders: [...report.externalFolders],
    sampleMatchedFiles: [...report.sampleMatchedFiles],
  });
  const applyLibrary = (library: Awaited<ReturnType<typeof readAnhRoleLibrary>>, version: number) => {
    external = library.externalFolders.map(path => Uri.joinPath(folder.uri, ...path.split('/')));
    resources = new Set(library.resourcePaths);
    latestReport = formatReport(library.externalScanReport);
    latestRelationshipStats = {
      totalRoles: library.relationshipStats.totalRoles,
      totalRelationships: library.relationshipStats.totalRelationships,
      relationshipsByType: new Map(library.relationshipStats.relationshipsByType),
    };
    latestGeneration = version;
    prepared = true;
  };
  const prepare = async (check: () => void) => {
    check(); assertCurrent(); if (prepared && latestGeneration === anhRoleLibraryGeneration()) return;
    await roles.refresh(); check(); assertCurrent();
    const version = anhRoleLibraryGeneration();
    const library = await readAnhRoleLibrary(root); check(); assertCurrent();
    applyLibrary(library, version);
  };
  const provider = new PortablePackageManagerProvider(folder.uri, context.workspaceState, {
    isCurrent: current, getRoles: () => roles.getRoles(), roleTree, externalRoots: () => external, prepare,
    async canRunCommand(command) { return (await commands.getCommands()).includes(command); },
  }); owned.push(provider);
  const dispose = () => { retired = true; owned.splice(0).reverse().forEach(item => item.dispose()); };
  try {
    owned.push(new Disposable(watch([() => store.state.rootEntry, () => store.state.workspaceId], () => {
      retired = true; prepared = false; external = []; resources.clear(); latestReport = undefined; latestRelationshipStats = undefined; provider.refresh();
    }, { flush: 'sync' })));
    const clipboard = registerPortablePackageClipboard(context, {
      root: folder.uri, isCurrent: current, externalRoots: () => external, selection: () => view.selection,
      async paste(source, target, cut, check) {
        check(); assertCurrent();
        await performCodeWorkspaceFileGesture({ kind: cut ? 'rename' : 'copy', root, source: workspace.asRelativePath(source, false), target: workspace.asRelativePath(target, false), overwrite: false }, check);
        check();
      },
      async refresh() { assertCurrent(); await refreshAnhRoleLibraryAfterFileGesture(root, assertCurrent); assertCurrent(); },
    }); owned.push(clipboard);
    const view = codeWindow.createTreeView<PackageManagerNode>('packageManagerView', { treeDataProvider: provider, showCollapseAll: true, canSelectMany: true, dragAndDropController: clipboard.dragAndDropController }); owned.push(view);
    owned.push(registerPortablePackageManagement(context, {
      root: folder.uri, isCurrent: current, externalRoots: () => external,
      async keywords(uri, check) {
        const [markdown, json5] = await Promise.all([readProjectText(root, 'anhproject.md'), readProjectText(root, 'project-config.json5')]); check();
        const config = workspace.getConfiguration('AndreaNovelHelper', uri);
        return mergeResourceKeywords(markdown ? parseProjectMarkdownKeywords(markdown) : undefined, json5 ? parseProjectJson5Text(json5) : undefined, {
          characterFileKeywords: config.get<string[]>('customCharacterFileKeywords', []), sensitiveWordsFileKeywords: config.get<string[]>('customSensitiveWordsFileKeywords', []),
          vocabularyFileKeywords: config.get<string[]>('customVocabularyFileKeywords', []), regexFileKeywords: config.get<string[]>('customRegexFileKeywords', []),
        });
      },
      async publish(change, check) {
        check(); assertCurrent();
        const source = workspace.asRelativePath(change.uri, false);
        await performCodeWorkspaceFileGesture(change.kind === 'rename' ? { kind: 'rename', root, source, target: workspace.asRelativePath(change.target, false), overwrite: false }
          : change.kind === 'create' ? { kind: 'create', root, source, directory: true } : { kind: 'delete', root, source, recursive: change.directory }, check);
        check();
      },
      async refresh(check) { check(); assertCurrent(); await refreshAnhRoleLibraryAfterFileGesture(root, check); check(); },
    }));
    owned.push(registerPortablePackageMaintenance(context, {
      root: folder.uri,
      isCurrent: current,
      async getExternalScanReport(check) {
        check(); assertCurrent();
        await prepare(check);
        check(); assertCurrent();
        return cloneReport(latestReport!);
      },
      async rescanExternalFolders(_showStatus, check) {
        check(); assertCurrent();
        const library = await refreshAnhRoleLibraryAfterFileGesture(root, () => { check(); assertCurrent(); });
        check(); assertCurrent();
        applyLibrary(library, anhRoleLibraryGeneration());
        provider.refresh();
        return cloneReport(latestReport!);
      },
      async refreshAfterRescan(check) {
        check(); assertCurrent();
        await roles.refresh();
        check(); assertCurrent();
        provider.refresh();
      },
      async getRelationshipStatistics(check) {
        check(); assertCurrent();
        await prepare(check);
        check(); assertCurrent();
        return {
          totalRoles: latestRelationshipStats!.totalRoles,
          totalRelationships: latestRelationshipStats!.totalRelationships,
          relationshipsByType: new Map(latestRelationshipStats!.relationshipsByType),
        };
      },
      async readIncludes(check) {
        check(); assertCurrent();
        const text = await readProjectText(root, 'project-config.json5');
        check(); assertCurrent();
        if (text === null) return [];
        try { return parseProjectJson5Text(text).includes; }
        catch { return []; }
      },
      async updateIncludes(updater, check) {
        check(); assertCurrent();
        const file = createAnhProjectTextFile('project-config.json5', { notify: true, isCurrent: () => { check(); return current(); } });
        const before = await file.read();
        check(); assertCurrent();
        const next = updateProjectJson5IncludesText(before, updater);
        await file.write(next.text, before);
        check(); assertCurrent();
        const project = useProjectStore();
        if (project.state.root === root) await project.refresh();
        check(); assertCurrent();
      },
      async revealResource(uri, check) {
        check(); assertCurrent();
        await commands.executeCommand('revealInExplorer', uri);
      },
    }));
    owned.push(roles.onDidChangeSources(() => { prepared = false; external = []; resources.clear(); latestReport = undefined; latestRelationshipStats = undefined; provider.refresh(); }));
    owned.push(view.onDidExpandElement(event => provider.onDidExpandElement(event.element)), view.onDidCollapseElement(event => provider.onDidCollapseElement(event.element)));
    const watcher = workspace.createFileSystemWatcher(new RelativePattern(folder.uri, '**/*')); owned.push(watcher);
    const changed = (uri: vscode.Uri) => {
      if (!current() || /(?:^|\/)\.(?:git|anh-fsdb)(?:\/|$)/i.test(workspace.asRelativePath(uri))) return;
      invalidateAnhRoleLibrary();
    };
    owned.push(watcher.onDidCreate(changed), watcher.onDidChange(changed), watcher.onDidDelete(changed));
    owned.push(registerPortablePackageNavigation(context, provider, view, {
      isCurrent: current,
      async isRoleResource(uri, check) { await prepare(check); check(); return resources.has(workspace.asRelativePath(uri, false)); },
    }));
    const result = new Disposable(dispose); context.subscriptions.push(result); return { provider, view, clipboard, dispose: () => result.dispose() };
  } catch (error) { dispose(); throw error; }
}
