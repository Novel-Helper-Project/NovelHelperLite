import type * as vscode from 'vscode';
import { watch } from 'vue';
import { registerPortableWritingDashboard } from '@anh/compat-core/writing-dashboard';
import { createWhatsNewDataSource } from '@anh/compat-core/whatsnew-data';
import { Uri, Disposable } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhDashboardModelHost } from './writingDashboardHost';

const prefix = '../../../andrea-novel-helper/';
const changelogs = import.meta.glob<string>(['../../../andrea-novel-helper/whatsnew/*.md', '../../../andrea-novel-helper/CHANGELOG.md'], { eager: true, query: '?raw', import: 'default' });
const whatsNew = createWhatsNewDataSource({
  exists: path => path === 'whatsnew' ? Object.keys(changelogs).some(key => key.startsWith(`${prefix}whatsnew/`)) : changelogs[prefix + path] !== undefined,
  list: path => Object.keys(changelogs).filter(key => key.startsWith(`${prefix}${path}/`)).map(key => key.slice(prefix.length + path.length + 1)),
  read: path => { const text = changelogs[prefix + path]; if (text === undefined) throw new Error(`Unknown Code changelog: ${path}`); return text; },
});

export function registerAnhWritingDashboard(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  context.subscriptions.push(new Disposable(() => { retired = true; stop(); }));
  const check = () => {
    if (!root) throw new Error('请先打开工作区');
    if (retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('工作台工作区已切换');
  };
  return registerPortableWritingDashboard(context, {
    assertCurrent: check,
    buildHtml(webview, widget) {
      const base = Uri.joinPath(context.extensionUri, 'packages', 'webview', 'dist', 'spa');
      const js = webview.asWebviewUri(Uri.joinPath(base, 'writing-dashboard.js')).toString(), css = webview.asWebviewUri(Uri.joinPath(base, 'writing-dashboard.css')).toString();
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'unsafe-inline'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data: blob: https: http:; font-src ${webview.cspSource} data:;">
<title>创作工作台</title><link rel="stylesheet" href="${css}"><style>
html,body,#q-app{width:100%;height:100%;margin:0;overflow:hidden;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);}
body.body--dark,body.vscode-dark,body.vscode-high-contrast{
  --dash-page-bg:var(--vscode-editor-background,#1e1e1e);
  --dash-page-fg:var(--vscode-editor-foreground,#cccccc);
  --dash-toolbar-bg:var(--vscode-sideBar-background,#252526);
  --dash-toolbar-border:var(--vscode-panel-border,rgba(255,255,255,0.08));
  --dash-window-bg:var(--vscode-editorWidget-background,var(--vscode-sideBar-background,#252526));
  --dash-window-border:var(--vscode-panel-border,rgba(255,255,255,0.08));
  --dash-titlebar-bg:var(--vscode-titleBar-activeBackground,var(--vscode-sideBar-background,#252526));
  --dash-titlebar-border:var(--vscode-panel-border,rgba(255,255,255,0.08));
  --dash-panel-bg:var(--vscode-sideBar-background,#252526);
  --dash-panel-bg2:var(--vscode-panel-background,var(--vscode-sideBar-background,#252526));
}
body.body--light,body.vscode-light,body.vscode-high-contrast-light{
  --dash-page-bg:var(--vscode-editor-background,#ffffff);
  --dash-page-fg:var(--vscode-editor-foreground,#3b3b3b);
  --dash-toolbar-bg:var(--vscode-sideBar-background,#f3f3f3);
  --dash-toolbar-border:var(--vscode-panel-border,#e5e5e5);
  --dash-accent:var(--vscode-textLink-foreground,var(--vscode-focusBorder,#005fb8));
  --dash-accent-light:var(--vscode-focusBorder,#005fb8);
  --dash-window-bg:var(--vscode-editorWidget-background,var(--vscode-sideBar-background,#f8f8f8));
  --dash-window-border:var(--vscode-panel-border,#d1d5db);
  --dash-titlebar-bg:var(--vscode-titleBar-activeBackground,var(--vscode-sideBar-background,#f3f3f3));
  --dash-titlebar-border:var(--vscode-panel-border,#e5e5e5);
  --dash-title-fg:var(--vscode-editor-foreground,#1f2937);
  --dash-text-secondary:var(--vscode-descriptionForeground,#6b7280);
  --dash-text-muted:var(--vscode-descriptionForeground,#6b7280);
  --dash-text-muted2:var(--vscode-descriptionForeground,#6b7280);
  --dash-border-light:var(--vscode-panel-border,#e5e5e5);
  --dash-border-lighter:var(--vscode-panel-border,#e5e5e5);
  --dash-panel-bg:var(--vscode-sideBar-background,#f8f8f8);
  --dash-panel-bg2:var(--vscode-editor-background,#ffffff);
  --dash-input-fg:var(--vscode-input-foreground,#3b3b3b);
  --dash-table-head:var(--vscode-textLink-foreground,var(--vscode-focusBorder,#005fb8));
  --dash-chart-axis:var(--vscode-editor-foreground,#3b3b3b);
  --dash-chart-line:var(--vscode-panel-border,#e5e5e5);
  --dash-chart-split:var(--vscode-panel-border,#e5e5e5);
  --dash-today-bg:var(--vscode-list-activeSelectionBackground,rgba(37,99,235,0.14));
}
</style></head>
<body data-widget="${widget ?? ''}"><div id="q-app"></div><script src="${js}"></script></body></html>`;
    },
    whatsNew(version) {
      const currentVersion = String(context.extension.packageJSON?.version ?? 'unknown');
      return Promise.resolve({ currentVersion, versions: whatsNew.getAllWhatsNewVersions(), data: whatsNew.getWhatsNewData(version ?? currentVersion) });
    },
    createModel: guard => createAnhDashboardModelHost(() => { guard(); check(); }),
  });
}
