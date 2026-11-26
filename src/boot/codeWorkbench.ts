import { registerCodeAppearanceCommands } from 'src/services/codeAppearanceCommands';
import { boot } from 'quasar/wrappers';
import type { Uri } from 'vscode';
import { commands, window as codeWindow, languages } from 'src/services/codeApi';
import { bindCodeWorkspaceSnippets } from 'src/services/codeWorkspaceSnippets';
import { registerCodeSnippetCompletions } from 'src/services/codeSnippetCompletions';
import { bindCodeEditorNavigation } from 'src/services/codeEditorNavigation';
import { registerEditorContributions } from 'src/services/codeMenus';
import { bindCodeViewContainerCommands } from 'src/services/codeViewContainers';
import { showCodeCommandPalette } from 'src/services/codeCommandPalette';
import { bindCodeWindowState } from 'src/services/codeWindowState';
import { toggleCodeOutput } from 'src/services/codeOutputChannels';
import { openCodeWorkspace, pickCodeWorkspace, showCodeRecentWorkspaces } from 'src/services/codeWorkspaceFolders';
import { disposeMainThreadExtensionHost, startMainThreadExtensionHost } from 'src/host/mainThreadHost';
import { bindGitWorkbench } from 'src/services/gitWorkbenchState';
import { bindTrackingBackendResolver } from 'src/services/trackingBackendPrompt';
import { buildAnhLiteAboutPageSpec } from 'src/services/liteAboutInfo';
import { openGenericInfoWebview } from 'src/services/genericInfoWebview';

function openAboutPage(initialTab?: unknown) {
  const tab =
    initialTab === 'lite-editor' || initialTab === 'anh4lite' || initialTab === 'vscode'
      ? initialTab
      : 'overview';
  openGenericInfoWebview(buildAnhLiteAboutPageSpec(), tab);
}

export default boot(({ app }) => {
  startMainThreadExtensionHost();
  app.onUnmount(() => {
    disposeMainThreadExtensionHost();
  });
  bindCodeWindowState();
  registerCodeAppearanceCommands();
  bindGitWorkbench();
  bindTrackingBackendResolver();
  bindCodeViewContainerCommands(commands);
  commands.registerCommand('vscode.openFolder', (uri) => {
    if (!uri || typeof uri !== 'object' || !('scheme' in uri)) return pickCodeWorkspace();
    return openCodeWorkspace(uri as Uri);
  });
  commands.registerCommand('workbench.action.files.openFolder', pickCodeWorkspace);
  commands.registerCommand('workbench.action.openRecent', showCodeRecentWorkspaces);
  bindCodeWorkspaceSnippets();
  registerCodeSnippetCompletions(languages);
  commands.registerCommand('workbench.action.output.toggleOutput', toggleCodeOutput);
  bindCodeEditorNavigation((uri, options) => codeWindow.showTextDocument(uri, options));
  commands.registerCommand('workbench.action.showCommands', () => {
    void showCodeCommandPalette();
  });
  commands.registerCommand('workbench.action.showAboutDialog', openAboutPage);
  commands.registerCommand('liteEditor.openAbout', openAboutPage);
  registerEditorContributions({
    commands: [
      { command: 'workbench.action.output.toggleOutput', title: '切换输出', category: '查看' },
      { command: 'workbench.action.showCommands', title: '显示所有命令', category: '查看' },
      { command: 'editor.action.insertSnippet', title: '插入代码片段', category: '编辑器' },
      { command: 'explorer.openWith', title: '选择打开方式', category: '编辑器' },
      ...(['Left', 'Right', 'Up', 'Down'] as const).map((direction, index) => ({
        command: `workbench.action.splitEditor${direction}`,
        title: `向${['左', '右', '上', '下'][index]}拆分编辑器`,
        category: '查看',
      })),
      { command: 'workbench.action.splitEditor', title: '拆分编辑器', category: '查看' },
      { command: 'workbench.action.focusNextGroup', title: '聚焦下一个编辑器组', category: '查看' },
      {
        command: 'workbench.action.focusPreviousGroup',
        title: '聚焦上一个编辑器组',
        category: '查看',
      },
      { command: 'workbench.action.joinAllGroups', title: '合并所有编辑器组', category: '查看' },
      { command: 'workbench.action.lockEditorGroup', title: '锁定编辑器组', category: '查看' },
      { command: 'workbench.action.unlockEditorGroup', title: '解锁编辑器组', category: '查看' },
      { command: 'workbench.action.toggleEditorGroupLock', title: '切换编辑器组锁定', category: '查看' },
      { command: 'workbench.action.openSettings', title: '打开设置', category: '首选项' },
      { command: 'workbench.action.showAboutDialog', title: '关于 ANH Lite (Lite Editor + ANH4Lite)', category: '帮助' },
    ],
  });
});
