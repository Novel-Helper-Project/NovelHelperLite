import type * as vscode from 'vscode';
import { watch } from 'vue';
import { registerPortableCommentsTree, type CommentsTreeHost } from '@anh/compat-core/comments-tree';
import { Disposable, Uri, workspace, window as codeWindow } from 'src/services/codeApi';
import { transferWorkspaceComments } from 'src/services/commentsCompatibility';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readProjectText } from 'src/services/projectCompatibility';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { createAnhCommentsManagerHost } from './commentsManager';

/** The extension supplies Code-format storage; Lite Editor supplies the standard TreeView. */
export function registerAnhCommentsTree(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const lifecycle = new Disposable(() => { retired = true; stop(); }); context.subscriptions.push(lifecycle);
  const assertCurrent = () => { if (!root || retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('批注树工作区已切换'); };
  const cleanSources = () => {
    assertCurrent();
    const source = (uri: vscode.Uri) => /^novel-helper\/comments(?:\/|$)/i.test(workspace.asRelativePath(uri));
    if (workspace.textDocuments.some(document => document.isDirty && source(document.uri)) || store.state.openFiles.some(file =>
      file.workspaceRoot === root && file.content !== (file.savedContent ?? file.content) && source(Uri.file(file.path)))) throw new Error('批注源文件有未保存的编辑，请先保存后迁移');
  };
  try {
    const tree = registerPortableCommentsTree(context, (): CommentsTreeHost => {
      assertCurrent(); const host = createAnhCommentsManagerHost(), folder = workspace.workspaceFolders?.[0];
      return { ...host, assertCurrent() { assertCurrent(); host.assertCurrent(); },
        uri: row => folder && row.filePath ? Uri.joinPath(folder.uri, row.filePath) : undefined,
        async open(row, check) {
          const current = (await host.read(check)).find(value => value.id === row.id && value.docUuid === row.docUuid); check();
          if (!folder || !current?.filePath || current.filePath !== row.filePath) throw new Error('无法定位批注文档，请刷新文件追踪数据');
          const document = await workspace.openTextDocument(Uri.joinPath(folder.uri, current.filePath)); check();
          await codeWindow.showTextDocument(document); check();
        },
        async rebind(rows, target, check) {
          const guard = () => { check(); cleanSources(); };
          guard(); if (!folder || workspace.getWorkspaceFolder(target)?.uri.toString() !== folder.uri.toString()) throw new Error('请选择当前工作区内的目标文档');
          await workspace.openTextDocument(target); guard();
          const result = await transferWorkspaceComments(root!, rows[0]!.docUuid, workspace.asRelativePath(target), rows, guard); guard();
          for (const path of result.paths) {
            const text = await readProjectText(root!, path); guard();
            if (text !== null) for (const file of store.state.openFiles) if (file.workspaceRoot === root && workspace.asRelativePath(Uri.file(file.path)) === path) {
              file.content = text; store.markFileSaved(file, text); getMonacoDocument(file, 'plaintext');
            }
          }
          return result;
        },
      };
    });
    return { provider: tree.provider, dispose() { tree.dispose(); lifecycle.dispose(); } };
  } catch (error) { lifecycle.dispose(); throw error; }
}
