import type * as vscode from 'vscode';
import { Uri } from 'src/services/codeApi';

/** The original Code page runs in the normal isolated extension Webview. */
export function buildPatchouliHtml(webview: vscode.Webview, options: { spaRoot: vscode.Uri; route?: string }): string {
  if (options.route !== '/patchouli-preview') throw new Error('Unknown ANH preview page');
  const js = webview.asWebviewUri(Uri.joinPath(options.spaRoot, 'preview.js')).toString();
  const css = webview.asWebviewUri(Uri.joinPath(options.spaRoot, 'preview.css')).toString();
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'unsafe-inline'; style-src ${webview.cspSource} 'unsafe-inline'; img-src data: blob: https: http:; font-src data:;">
<title>Patchouli Preview</title><link rel="stylesheet" href="${css}"><style>html,body,#q-app{width:100%;height:100%;margin:0;overflow:hidden}</style></head>
<body><div id="q-app"></div><script src="${js}"></script></body></html>`;
}
