import type * as vscode from 'vscode';
import { watch } from 'vue';
import { collectCirclePackingFiles, PortableCirclePackingDataProvider, type CirclePackingSnapshot } from '@anh/compat-core';
import { registerPortableCirclePackingCommands } from '@anh/compat-core/circle-packing-commands';
import { registerPortableHeatmap, saveCirclePackingJson } from '@anh/compat-core/heatmap';
import type { PortableWordCountProvider } from '@anh/compat-core/word-count-provider';
import { commands, Disposable, Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';

/** ANH data adapter only: existing Code usage index and the actual ordered word-count tree. */
export function createAnhCirclePackingDataProvider(tree: PortableWordCountProvider | undefined) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const assertCurrent = () => {
    if (retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('热力图工作区已切换');
    if (!root || !workspace.workspaceFolders?.[0]) throw new Error('请先打开工作区');
  };
  const provider = new PortableCirclePackingDataProvider({
    assertCurrent,
    async capture(includeReferences = true) {
      assertCurrent();
      if (!tree) throw new Error('字数统计服务未就绪');
      await tree.ensureComputed(); assertCurrent();
      const usage = includeReferences ? await commands.executeCommand<Pick<CirclePackingSnapshot, 'roles' | 'documents'>>('_anh.core.roleUsage.snapshot') : { roles: [], documents: [] };
      assertCurrent();
      const files = await collectCirclePackingFiles<Awaited<ReturnType<PortableWordCountProvider['getChildren']>>[number]>({ children: node => tree.getChildren(node), relative: path => workspace.asRelativePath(path), assertCurrent });
      assertCurrent();
      return { ...usage, files };
    },
  });
  return { provider, dispose() { retired = true; stop(); } };
}

export function registerAnhCirclePacking(context: vscode.ExtensionContext, tree: PortableWordCountProvider | undefined) {
  const adapter = createAnhCirclePackingDataProvider(tree);
  context.subscriptions.push(new Disposable(() => adapter.dispose()));
  registerPortableCirclePackingCommands(context, adapter.provider);
  registerPortableHeatmap(context, {
    captureSession: check => ({ assertCurrent: check, provider: adapter.provider, saveJson: saveCirclePackingJson, dispose() {} }),
    buildHtml(webview) {
      const root = Uri.joinPath(context.extensionUri, 'packages', 'webview', 'dist', 'spa');
      const js = webview.asWebviewUri(Uri.joinPath(root, 'circle-packing.js')).toString();
      const css = webview.asWebviewUri(Uri.joinPath(root, 'circle-packing.css')).toString();
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'unsafe-inline'; style-src ${webview.cspSource} 'unsafe-inline'; img-src data: blob:; font-src data:;">
<title>角色引用热力图</title><link rel="stylesheet" href="${css}"><style>html,body,#q-app{width:100%;height:100%;margin:0;overflow:hidden}</style></head>
<body><div id="q-app"></div><script src="${js}"></script></body></html>`;
    },
  });
  return adapter;
}
