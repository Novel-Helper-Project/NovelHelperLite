import type * as vscode from 'vscode';
import { registerPortableProjectInitWizard } from '@anh/compat-core/project-wizard';
import { createAnhProjectTextBatch } from './projectTextFile';
import { readAnhGuideText } from './guideAssets';
import { createUuid, getCodeProjectStatus, readProjectText } from 'src/services/projectCompatibility';
import { createGitWorkspaceSetup } from 'src/services/gitWorkspaceSetup';
import { codeConfiguration, editCodeSettings } from 'src/services/codeConfiguration';
import { useProjectStore } from 'src/stores/project';
import { useWorkspaceStore } from 'src/stores/workspace';
import { commands, Uri, workspace } from 'src/services/codeApi';

let running = false;

/** ANH adapters only: original Code page, workflow, command and message protocol remain shared. */
export function registerAnhProjectInitWizard(context: vscode.ExtensionContext) {
  let revision = 0;
  context.subscriptions.push(workspace.onDidChangeWorkspaceFolders(() => { ++revision; }));
  return registerPortableProjectInitWizard(context, {
    readText: readAnhGuideText, createUuid,
    isRunning: () => running, setRunning: value => { running = value; },
    captureWorkspace(guard) {
      const store = useWorkspaceStore(), root = store.state.rootEntry, captured = revision;
      const folder = workspace.workspaceFolders?.[0];
      if (!root || !folder) throw new Error('请先打开一个工作区');
      const batch = createAnhProjectTextBatch();
      const isCurrent = () => revision === captured && batch.isCurrent();
      let inputs: readonly string[] = [];
      const assertCurrent = (paths = inputs) => {
        guard();
        if (!isCurrent()) throw new Error('初始化已取消或工作区已切换');
        inputs = paths;
        const targets = new Set([...paths, '.vscode/settings.json'].map(path => Uri.joinPath(folder.uri, ...path.split('/')).toString()));
        if (paths.length && (workspace.textDocuments.some(document => document.isDirty && targets.has(document.uri.toString())) ||
          store.state.openFiles.some(file => targets.has(Uri.file(file.path).toString()) && file.content !== (file.savedContent ?? file.content))))
          throw new Error('初始化目标有未保存的编辑，请先保存后重试');
      };
      return {
        name: root.name, path: root.path || folder.uri.fsPath, assertCurrent, isCurrent,
        async read(path) { assertCurrent(); const text = await readProjectText(root, path); assertCurrent(); return text; },
        applyFiles: (plan, token) => { assertCurrent([...plan.expected.keys()]); return batch.write(plan.changes, plan.expected, token); },
        status: () => { assertCurrent(); return getCodeProjectStatus(root); },
        git: createGitWorkspaceSetup(root, () => assertCurrent()),
        async updateSettings(payload, token) {
          assertCurrent();
          const path = '.vscode/settings.json', expected = await batch.read([path]);
          assertCurrent();
          let text = expected.get(path) ?? '';
          text = editCodeSettings(text, 'AndreaNovelHelper.workspaceDisabled', false);
          text = editCodeSettings(text, 'andrea.roleJson5.openWithRoleManager', payload.openWithRoleManager);
          await batch.write(new Map([[path, text]]), expected, token);
          assertCurrent();
          await codeConfiguration.load(root, true); assertCurrent();
        },
        async refresh() {
          assertCurrent();
          const project = useProjectStore();
          if (project.state.root === root) await project.refresh();
          assertCurrent();
          try { await commands.executeCommand('AndreaNovelHelper.refreshRoles'); } catch { /* optional contribution */ }
          assertCurrent();
        },
      };
    },
  });
}
