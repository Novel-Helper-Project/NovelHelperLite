import type * as vscode from 'vscode';
import { watch } from 'vue';
import { registerPortableCommentsExport } from '@anh/compat-core/comments-export';
import { Disposable, Uri, commands, workspace } from 'src/services/codeApi';
import { loadWorkspaceCommentExportRows } from 'src/services/commentsCompatibility';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhProjectTextFile } from './projectTextFile';

/** ANH supplies canonical Code records and its existing workspace text transaction. */
export function registerAnhCommentsExport(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const lifecycle = new Disposable(() => { retired = true; stop(); });
  context.subscriptions.push(lifecycle);
  const check = () => { if (!root || retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('批注导出工作区已切换'); };
  const sourceClean = () => {
    check();
    const isSource = (uri: vscode.Uri) => /^novel-helper\/comments(?:\/|$)/i.test(workspace.asRelativePath(uri));
    if (workspace.textDocuments.some(document => document.isDirty && isSource(document.uri)) || store.state.openFiles.some(file =>
      file.workspaceRoot === root && file.content !== (file.savedContent ?? file.content) && isSource(Uri.file(file.path))))
      throw new Error('批注源文件有未保存的编辑，请先保存后导出');
  };
  try {
    const exporter = registerPortableCommentsExport(context, guard => {
      const folder = workspace.workspaceFolders?.[0]; check();
      if (!folder) throw new Error('请先打开工作区');
      return {
        assertCurrent() { check(); guard(); },
        async read(assert) { sourceClean(); const rows = await loadWorkspaceCommentExportRows(root!, assert); sourceClean(); return rows; },
        defaultUri: name => Uri.joinPath(folder.uri, name),
        async prepare(uri, rows, assert) {
          check(); assert();
          if (workspace.getWorkspaceFolder(uri)?.uri.toString() !== folder.uri.toString()) throw new Error('请选择当前工作区内的导出文件');
          const path = workspace.asRelativePath(uri);
          if (/^novel-helper\/(?:comments|\.anh-fsdb)(?:\/|$)/i.test(path) || rows.some(row => row.filePath.toLowerCase() === path.toLowerCase()))
            throw new Error('导出目标不能覆盖批注源文件或追踪数据库');
          const writable = () => {
            check(); assert(); sourceClean();
            const matches = (target: vscode.Uri) => workspace.asRelativePath(target).toLowerCase() === path.toLowerCase();
            if (workspace.textDocuments.some(document => document.isDirty && matches(document.uri)) || store.state.openFiles.some(file =>
              file.workspaceRoot === root && file.content !== (file.savedContent ?? file.content) && matches(Uri.file(file.path))))
              throw new Error('导出目标有未保存的编辑，请先保存');
          };
          const file = createAnhProjectTextFile(path, { isCurrent: () => { writable(); return true; } });
          const before = await file.read(); check(); assert();
          return { async write(content, live) { check(); live(); sourceClean(); await file.write(content, before); check(); live(); } };
        },
        reveal: uri => commands.executeCommand('revealInExplorer', uri),
      };
    });
    return new Disposable(() => { lifecycle.dispose(); exporter.dispose(); });
  } catch (error) { lifecycle.dispose(); throw error; }
}
