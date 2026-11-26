import type * as vscode from 'vscode';
import { watch } from 'vue';
import { registerPortableGlobalRolePanel } from '@anh/compat-core/global-role-panel';
import { commands, Disposable, env, FileType, Uri, workspace } from 'src/services/codeApi';
import { resolveCodeWorkspacePath } from 'src/services/codeWorkspace';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhRoleTreeHost } from './roleTree';
import { createAnhProjectTextFile } from './projectTextFile';

/** ANH supplies project data; Lite Editor supplies the standard Webview, command and filesystem APIs. */
export function registerAnhGlobalRolePanel(context: vscode.ExtensionContext) {
  return registerPortableGlobalRolePanel(context, {
    buildHtml(webview) {
      const root = Uri.joinPath(context.extensionUri, 'packages', 'webview', 'dist', 'spa');
      const js = webview.asWebviewUri(Uri.joinPath(root, 'global-role-panel.js')).toString();
      const css = webview.asWebviewUri(Uri.joinPath(root, 'global-role-panel.css')).toString();
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'unsafe-inline'; style-src ${webview.cspSource} 'unsafe-inline'; img-src data: blob: https: http:; font-src data:;">
<title>全局角色面板</title><link rel="stylesheet" href="${css}"><style>html,body,#q-app{width:100%;height:100%;margin:0;overflow:hidden}</style></head>
<body><div id="q-app"></div><script src="${js}"></script></body></html>`;
    },
    captureSession(guard) {
      const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
      if (!root) throw new Error('请先打开一个工作区');
      let retired = false, imageBytes = 0, imageRevision = 0;
      const changed = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
      const isCurrent = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
      const assertCurrent = () => { guard(); if (!isCurrent()) throw new Error('工作区已切换'); };
      const roles = createAnhRoleTreeHost(), images = new Map<string, vscode.Uri>(), cache = new Map<string, string>();
      const sourceKey = (value: string) => {
        if (/^(?![a-z]:[\\/])[a-z][a-z\d+.-]*:/i.test(value)) return value;
        const uri = Uri.file(value);
        return /^\/[a-z]:/i.test(uri.path) || uri.authority ? uri.toString().toLowerCase() : uri.toString();
      };
      const file = (source: string, check = assertCurrent) => {
        check(); const resolved = resolveCodeWorkspacePath(Uri.file(source));
        if (resolved.root !== root || !resolved.parts.length) throw new Error('源文件不属于当前工作区');
        return createAnhProjectTextFile(resolved.parts.join('/'), { isCurrent: () => { check(); return isCurrent(); } });
      };
      return {
        assertCurrent, sourceKey, dirname: value => Uri.joinPath(Uri.file(value), '..').fsPath,
        async getRoles() { assertCurrent(); await roles.refresh(); assertCurrent(); return roles.getRoles(); },
        onDidChangeRoles(listener) {
          return roles.onDidChangeSources(() => { ++imageRevision; cache.clear(); images.clear(); imageBytes = 0; listener(); });
        },
        async resolveImage(raw, role) {
          assertCurrent(); const value = raw.trim().replace(/^<(.+)>$/, '$1'), revision = imageRevision;
          if (/^(https?:|data:|blob:)/i.test(value)) return value;
          try {
            const uri = /^file:/i.test(value) ? Uri.parse(value) : /^(?:[a-z]:[\\/]|[\\/])/i.test(value) ? Uri.file(value)
              : Uri.joinPath(Uri.file(role.sourcePath || ''), '..', ...value.replace(/\\/g, '/').split('/'));
            if (resolveCodeWorkspacePath(uri).root !== root) return undefined;
            const key = uri.toString(), hit = cache.get(key);
            if (hit) { images.set(hit, uri); return hit; }
            const stat = await workspace.fs.stat(uri); assertCurrent();
            if (!(stat.type & FileType.File) || stat.size > 16 * 1024 * 1024 || imageBytes + stat.size > 32 * 1024 * 1024) return undefined;
            const bytes = await workspace.fs.readFile(uri); assertCurrent();
            if (revision !== imageRevision) return undefined;
            if (bytes.length > 16 * 1024 * 1024 || imageBytes + bytes.length > 32 * 1024 * 1024) return undefined;
            const extension = uri.path.split('.').at(-1)?.toLowerCase();
            const mime = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon' } as Record<string, string>)[extension ?? ''];
            if (!mime) return undefined;
            const chunks: string[] = [];
            for (let index = 0; index < bytes.length; index += 8192) chunks.push(String.fromCharCode(...bytes.subarray(index, index + 8192)));
            const display = `data:${mime};base64,${btoa(chunks.join(''))}`;
            imageBytes += bytes.length; cache.set(key, display); images.set(display, uri); return display;
          } catch { return undefined; }
        },
        async openSource(source) {
          assertCurrent();
          if (/^https?:/i.test(source)) { await env.openExternal(Uri.parse(source)); return; }
          const uri = images.get(source) ?? Uri.file(source);
          if (resolveCodeWorkspacePath(uri).root !== root) throw new Error('文件不属于当前工作区');
          const stat = await workspace.fs.stat(uri); assertCurrent();
          await commands.executeCommand(stat.type & FileType.Directory ? 'revealInExplorer' : 'vscode.open', uri);
        },
        async readSource(source) {
          const text = await file(source).read(); assertCurrent();
          if (text === null) throw new Error(`找不到源文件: ${source}`); return text;
        },
        async writeSource(source, content, expected, check) {
          check(); await file(source, check).write(content, expected); check();
        },
        watchSource(source, listener) {
          const uri = Uri.file(source), watcher = workspace.createFileSystemWatcher('**/*');
          const notify = (changed: vscode.Uri) => { if (sourceKey(changed.fsPath) === sourceKey(uri.fsPath)) listener(); };
          return Disposable.from(watcher, watcher.onDidChange(notify), watcher.onDidCreate(notify), watcher.onDidDelete(notify));
        },
        dispose() { retired = true; changed(); roles.dispose(); cache.clear(); images.clear(); },
      };
    },
  });
}
