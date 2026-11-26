import { boot } from 'quasar/wrappers';
import { Notify } from 'quasar';
import { createI18n } from 'vue-i18n';
import messages from '../../../andrea-novel-helper/packages/webview/src/i18n';
import { createAnhExtensionDescriptor } from 'src/anh/manifest';
import { commands } from 'src/services/codeApi';
import { registerWorkspaceExtension } from 'src/services/codeWorkspaceExtensions';
import { registerEditorContributions } from 'src/services/codeMenus';
import { waitForInitialWorkspaceRestore } from 'src/services/workspaceBootstrap';

export default boot(({ app }) => {
  app.use(createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'en-US', messages }));
  const controller = registerWorkspaceExtension(createAnhExtensionDescriptor());
  let disposed = false;
  const report = (error: unknown) => {
    Notify.create({ type: 'negative', message: `ANH 扩展激活失败：${String(error)}` });
  };
  controller.onError = report;
  const command = commands.registerCommand('anhLite.extensions.reload', controller.reload);
  const contribution = registerEditorContributions({
    commands: [{ command: 'anhLite.extensions.reload', title: '重新加载 ANH 扩展', category: '开发人员' }],
  });
  app.onUnmount(() => {
    disposed = true;
    command.dispose();
    contribution.dispose();
    void controller.dispose().catch(report);
  });
  // Let the shell mount immediately, then wait for any persisted workspace restore so we activate once.
  setTimeout(() => {
    void waitForInitialWorkspaceRestore().then(() => {
      if (disposed || controller.hasStarted()) return;
      return controller.reload();
    }).catch(report);
  }, 0);
});
