import type * as vscode from 'vscode';
import { registerPortableProjectSettingsPage } from '@anh/compat-core/project-settings';
import { createAnhProjectTextBatch } from './projectTextFile';
import { createUuid } from 'src/services/projectCompatibility';
import { useProjectStore } from 'src/stores/project';
import { commands, Uri, workspace, window as codeWindow } from 'src/services/codeApi';

/** ANH extension wiring only; Lite Editor supplies the standard editor and workspace APIs. */
export function registerAnhProjectSettings(context: vscode.ExtensionContext) {
  return registerPortableProjectSettingsPage(context, {
    captureWorkspace(guard) {
      const batch = createAnhProjectTextBatch(), root = batch.root;
      const folder = workspace.workspaceFolders?.[0];
      if (!folder) throw new Error('请先打开一个工作区');
      const assertCurrent = () => {
        guard(); if (!batch.isCurrent()) throw new Error('工作区已切换');
      };
      return {
        name: root.name, path: root.path || folder.uri.fsPath, createUuid,
        filePath: relative => Uri.joinPath(folder.uri, relative).fsPath,
        isCurrent: batch.isCurrent, assertCurrent,
        async read(relative) { assertCurrent(); return (await batch.read([relative])).get(relative) ?? null; },
        async write(plan, token) { assertCurrent(); await batch.write(plan.changes, plan.expected, token); assertCurrent(); },
        async open(relative) {
          assertCurrent();
          if ((await batch.read([relative])).get(relative) === null) {
            void codeWindow.showWarningMessage(`文件不存在，请先在项目设置页保存: ${relative}`); return;
          }
          assertCurrent(); const document = await workspace.openTextDocument(Uri.joinPath(folder.uri, relative)); assertCurrent();
          await codeWindow.showTextDocument(document, { preview: false });
        },
        async refresh() {
          assertCurrent(); const project = useProjectStore();
          if (project.state.root === root) await project.refresh();
          assertCurrent();
          try { await commands.executeCommand('AndreaNovelHelper.refreshRoles'); } catch { /* optional contribution */ }
          assertCurrent();
        },
      };
    },
  });
}
