import type * as vscode from 'vscode';
import { registerPortableSettingsPages } from '@anh/compat-core/settings-pages';
import { registerPortableSettingsView } from '@anh/compat-core/settings-view';
import { isHelloPageEnabled } from '@anh/compat-core/hello';
import { buildAnhSettingsHtml, createAnhSettingsHost } from './settingsHost';

export function registerAnhSettingsPages(context: vscode.ExtensionContext) {
  const host = createAnhSettingsHost(context);
  const controller = registerPortableSettingsPages(context, {
    ...host,
    buildPageHtml: (webview, page) => buildAnhSettingsHtml(context, webview, page),
  });
  let sidebar: vscode.Disposable;
  try { sidebar = registerPortableSettingsView(context, { ...host, buildHtml: webview => buildAnhSettingsHtml(context, webview, 'settings') }); }
  catch (error) { controller.dispose(); throw error; }
  return { ...controller, dispose() { sidebar.dispose(); controller.dispose(); }, startup: () => isHelloPageEnabled() ? Promise.resolve() : controller.maybePromptFirstUse() };
}
