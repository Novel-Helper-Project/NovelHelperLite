import type * as vscode from 'vscode';
import { registerPortableCommentsManager, type CommentsManagerHost } from '@anh/compat-core/comments-manager';
import { registerPortableCommentsManagerView } from '@anh/compat-core/comments-manager-view';
import { Disposable, EventEmitter, Uri, workspace, window as codeWindow, Position, Range, Selection, TextEditorRevealType } from 'src/services/codeApi';
import { changeDocumentComment, loadWorkspaceComments, onDidChangeDocumentComments } from 'src/services/commentsCompatibility';
import { useWorkspaceStore } from 'src/stores/workspace';

export function createAnhCommentsManagerHost(): CommentsManagerHost {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const assertCurrent = () => {
    if (!root || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('批注工作区已切换');
  };
  const cleanMetadata = (threadId: string) => {
    assertCurrent();
    const path = `novel-helper/comments/data/${threadId}.json`;
    if (workspace.textDocuments.some(doc => doc.isDirty && workspace.asRelativePath(doc.uri) === path) ||
      store.state.openFiles.some(file => file.workspaceRoot === root && file.content !== (file.savedContent ?? file.content) && workspace.asRelativePath(Uri.file(file.path)) === path))
      throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
  };
  return {
    assertCurrent,
    read: check => loadWorkspaceComments(root!, check),
    async change(row, change, check) {
      await changeDocumentComment(root!, row.docUuid, row.id, { ...change, expectedUpdatedAt: row.updatedAt }, () => { check(); cleanMetadata(row.id); });
      check();
      // Existing clean source tabs must reflect metadata edits made through the overview.
      const { readProjectText } = await import('src/services/projectCompatibility');
      const path = `novel-helper/comments/data/${row.id}.json`, text = await readProjectText(root!, path); check();
      for (const file of store.state.openFiles) {
        if (file.workspaceRoot === root && workspace.asRelativePath(Uri.file(file.path)) === path && file.content === (file.savedContent ?? file.content) && text !== null) {
          cleanMetadata(row.id); file.content = text; store.markFileSaved(file, text);
        }
      }
    },
    async jump(row, check) {
      const current = (await loadWorkspaceComments(root!, check)).find(thread => thread.id === row.id && thread.docUuid === row.docUuid); check();
      if (!current?.filePath || current.filePath !== row.filePath) throw new Error('无法定位批注文档，请刷新文件追踪数据');
      const folder = workspace.workspaceFolders?.[0];
      if (!folder) throw new Error('工作区已关闭');
      const document = await workspace.openTextDocument(Uri.joinPath(folder.uri, current.filePath)); check();
      const editor = await codeWindow.showTextDocument(document); check();
      const target = new Position(Math.min(current.line, Math.max(0, document.lineCount - 1)), 0);
      editor.selection = new Selection(target, target);
      editor.revealRange(new Range(target, target), TextEditorRevealType.InCenterIfOutsideViewport);
    },
    onDidChange(listener, thisArgs, disposables) {
      const events = new EventEmitter<void>(), fire = () => events.fire();
      const binding = events.event(listener, thisArgs), local = onDidChangeDocumentComments(fire);
      window.addEventListener('workspace-files-changed', fire);
      const result = new Disposable(() => { window.removeEventListener('workspace-files-changed', fire); local.dispose(); binding.dispose(); events.dispose(); });
      disposables?.push(result); return result;
    },
  };
}

export function registerAnhCommentsManager(context: vscode.ExtensionContext) {
  const sidebar = registerPortableCommentsManagerView(context, createAnhCommentsManagerHost);
  try { return registerPortableCommentsManager(context, createAnhCommentsManagerHost); }
  catch (error) { sidebar.dispose(); throw error; }
}
