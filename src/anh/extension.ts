import type * as vscode from 'vscode';
import { watch } from 'vue';
import * as core from '../../../andrea-novel-helper/src/lite/extension';
import { Disposable, extensions } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { registerAnhHost } from './host';
import { registerAnhContributions } from './contributions';
import { registerAnhPreview } from './preview';
import { registerAnhScripts } from './scripts';
import { registerAnhTypst } from './typst';
import { registerAnhBatchExport } from './batchExport';
import { registerAnhTypoFeature } from './typo';
import { registerAnhLookupKeys } from './lookupKeys';
import { registerAnhTrackingMaintenance } from './trackingMaintenance';
import { registerAnhDatabaseManagement } from './databaseManagement';
import { registerAnhWordCountTree } from './wordCountTree';
import { registerAnhGuidePages } from './guidePages';
import { registerAnhProjectInitWizard } from './projectInitWizard';
import { registerAnhHelloPage } from './helloPage';
import { registerAnhProjectSettings } from './projectSettings';
import { registerAnhOutlines } from './outlines';
import { registerAnhNotesTrees } from './notesTrees';
import { registerAnhWritingDashboard } from './writingDashboard';
import { registerAnhTimeStats } from './timeStats';
import { registerAnhSettingsPages } from './settingsPages';
import { registerAnhEditorSettings } from './editorSettings';
import { registerAnhGlobalRolePanel } from './globalRolePanel';
import { registerAnhRelationshipGraph } from './relationshipGraph';
import { registerAnhCirclePacking } from './circlePacking';
import { registerAnhNameGeneratorCommands } from './nameGeneratorCommands';
import { registerAnhSelectionRoleCreation } from './selectionRoleCreation';
import { registerAnhCommentsManager } from './commentsManager';
import { registerAnhCommentsExport } from './commentsExport';
import { registerAnhCommentsTree } from './commentsTree';
import { registerAnhResourceCreation } from './resourceCreation';
import { registerAnhPackageTree } from './packageTree';

let coreEntered = false;

/** ANH owns its platform adapters and reuses Code's actual portable business entry. */
export async function activate(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  context.subscriptions.push(new Disposable(watch(
    [() => store.state.rootEntry, () => store.state.workspaceId],
    () => { retired = true; },
    { flush: 'sync' },
  )));
  context.subscriptions.push(registerAnhHost());
  registerAnhContributions(context);
  registerAnhResourceCreation(context);
  registerAnhPackageTree(context);
  registerAnhNameGeneratorCommands(context);
  registerAnhSelectionRoleCreation(context);
  registerAnhCommentsManager(context);
  registerAnhCommentsExport(context);
  registerAnhCommentsTree(context);
  registerAnhOutlines(context);
  registerAnhNotesTrees(context);
  const scripts = registerAnhScripts(context);
  registerAnhPreview(context, scripts);
  registerAnhGlobalRolePanel(context);
  registerAnhRelationshipGraph(context);
  registerAnhWritingDashboard(context);
  registerAnhTimeStats(context);
  registerAnhEditorSettings(context);
  const settingsPages = registerAnhSettingsPages(context);
  registerAnhTypst(context, scripts);
  registerAnhBatchExport(context);
  registerAnhTypoFeature(context);
  registerAnhLookupKeys(context);
  registerAnhTrackingMaintenance(context);
  registerAnhDatabaseManagement(context);
  const wordCount = registerAnhWordCountTree(context);
  registerAnhCirclePacking(context, wordCount?.provider);
  registerAnhGuidePages(context);
  registerAnhProjectInitWizard(context);
  registerAnhProjectSettings(context);
  const hello = registerAnhHelloPage(context);
  coreEntered = true;
  const api = await core.activate(context);
  if (!retired && store.state.rootEntry === root && store.state.workspaceId === id &&
    extensions.getExtension(context.extension.id)) {
    await hello.startup();
    if (!retired && store.state.rootEntry === root && store.state.workspaceId === id && extensions.getExtension(context.extension.id)) await settingsPages.startup();
  }
  return api;
}

export async function deactivate() {
  if (!coreEntered) return;
  coreEntered = false;
  // Flush Code's asynchronous writing/navigation services while their adapters still exist.
  await core.deactivate();
}
