import type * as vscode from 'vscode';
import type { SettingsHost } from '@anh/compat-core/settings-provider';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { watch } from 'vue';
import { useWorkspaceStore } from 'src/stores/workspace';
import { ConfigurationTarget, Disposable, workspace, Uri } from 'src/services/codeApi';
import translations from '../../../andrea-novel-helper/l10n/bundle.l10n.zh-cn.json';

/** Platform config persistence and clean-buffer synchronization for Code settings pages. */
export function createAnhSettingsHost(context: vscode.ExtensionContext): SettingsHost {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  context.subscriptions.push(new Disposable(() => { retired = true; stop(); }));
  const assertCurrent = () => { if (retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('工作区已切换'); };
  return {
    assertCurrent,
    getConfiguration(guard) {
      const settingsUri = workspace.workspaceFolders?.[0] ? Uri.joinPath(workspace.workspaceFolders[0].uri, '.vscode', 'settings.json') : undefined;
      let writingWorkspace = false;
      const check = () => {
        assertCurrent(); guard();
        if (writingWorkspace && settingsUri && (store.state.openFiles.some(file => Uri.file(file.path).toString() === settingsUri.toString() && file.content !== (file.savedContent ?? file.content)) || workspace.textDocuments.some(document => document.uri.toString() === settingsUri.toString() && document.isDirty))) {
          throw new Error('settings.json 有未保存的编辑，请先保存后重试');
        }
      };
      const config = workspace.getConfiguration(undefined, { root, assertCurrent: check });
      return { ...config, async update(key, value, target, overrideInLanguage) {
        writingWorkspace = Number(target) === Number(ConfigurationTarget.Workspace);
        await config.update(key, value, target, overrideInLanguage);
        if (writingWorkspace && settingsUri) {
          check();
          const text = new TextDecoder().decode(await workspace.fs.readFile(settingsUri)); check();
          for (const file of store.state.openFiles.filter(file => Uri.file(file.path).toString() === settingsUri.toString())) {
            file.content = text; store.markFileSaved(file, text); getMonacoDocument(file, 'jsonc');
          }
        }
      } };
    },
    translate: (key, fallback) => (translations as Record<string, string>)[key] ?? fallback,
    buildHtml: webview => buildAnhSettingsHtml(context, webview, 'editor-settings-enhanced'),
  };
}

export function buildAnhSettingsHtml(context: vscode.ExtensionContext, webview: vscode.Webview, page: 'editor-settings-enhanced' | 'quick-settings' | 'settings') {
  const asset = page === 'editor-settings-enhanced' ? page : 'settings-pages';
  const root = Uri.joinPath(context.extensionUri, 'packages', 'webview', 'dist', 'spa');
  const js = webview.asWebviewUri(Uri.joinPath(root, `${asset}.js`)).toString();
  const css = webview.asWebviewUri(Uri.joinPath(root, `${asset}.css`)).toString();
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'unsafe-inline'; style-src ${webview.cspSource} 'unsafe-inline'; img-src data:;">
<title>ANH 设置</title><link rel="stylesheet" href="${css}"><style>html,body,#q-app{width:100%;height:100%;margin:0;overflow:hidden}*{box-sizing:border-box}</style></head>
<body data-page="${page}"><div id="q-app"></div><script src="${js}"></script></body></html>`;
}
