import type * as vscode from 'vscode';
import type { LiteCommentsHost } from '../../../andrea-novel-helper/src/lite/comments';
import lightIcon from '../../../andrea-novel-helper/images/comments_light.svg?raw';
import darkIcon from '../../../andrea-novel-helper/images/comments_dark.svg?raw';
import {
  Disposable,
  EventEmitter,
  Uri,
  getCodeEditor,
  TextEditorRevealType,
  Selection,
  workspace,
} from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import {
  loadDocumentComments,
  addDocumentComment,
  changeDocumentComment,
  onDidChangeDocumentComments,
  relinkDocumentComments,
} from 'src/services/commentsCompatibility';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import {
  createCommentAnchor,
  resolveCommentRanges,
} from '../../../andrea-novel-helper/src/comments/portableCommentAnchors';
import type { CommentAnchor } from '@anh/compat-core';
import { planCommentRelink } from '../../../andrea-novel-helper/src/comments/portableCommentRelink';

/** ANH owns the original comment layout and storage; the editor exposes standard documents. */
export function createAnhCommentsHost(): LiteCommentsHost {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const isCurrent = () =>
    !!root && store.state.rootEntry === root && store.state.workspaceId === id;
  const path = (document: vscode.TextDocument) => {
    if (!isCurrent() || !root) throw new Error('工作区已切换');
    if (!workspace.getWorkspaceFolder(document.uri)) throw new Error('文档不属于当前工作区');
    return workspace.asRelativePath(document.uri);
  };
  return {
    icons: {
      light: Uri.parse(`data:image/svg+xml,${encodeURIComponent(lightIcon)}`),
      dark: Uri.parse(`data:image/svg+xml,${encodeURIComponent(darkIcon)}`),
    },
    isCurrent,
    onDidChange(listener, thisArgs, disposables) {
      const changes = new EventEmitter<void>();
      const event = () => changes.fire();
      window.addEventListener('workspace-files-changed', event);
      const binding = changes.event(listener, thisArgs),
        local = onDidChangeDocumentComments(event);
      const disposable = new Disposable(() => {
        window.removeEventListener('workspace-files-changed', event);
        binding.dispose();
        local.dispose();
        changes.dispose();
      });
      disposables?.push(disposable);
      return disposable;
    },
    async load(document) {
      return (await loadDocumentComments(root!, path(document))).threads;
    },
    relink(document, options, assert) {
      return relinkDocumentComments(
        root!,
        path(document),
        (threads) => planCommentRelink(document, threads, options),
        () => {
          path(document);
          assert();
        },
      );
    },
    async add(document, anchor, body, author, assert) {
      const relative = path(document);
      assert();
      if (!(await document.save())) throw new Error('保存正文未完成，未创建批注');
      assert();
      return addDocumentComment(root!, relative, anchor, body, author, () => {
        path(document);
        assert();
      });
    },
    async change(document, threadId, value, assert) {
      const loaded = await loadDocumentComments(root!, path(document));
      assert();
      if (!loaded.docUuid) throw new Error('文档尚无批注');
      await changeDocumentComment(root!, loaded.docUuid, threadId, value, () => {
        path(document);
        assert();
      });
    },
    open(document) {
      path(document);
      const group = store.state.editorGroups.groups[store.state.editorGroups.activeGroupId];
      const tab =
        group &&
        store
          .getGroupFiles(group.id)
          .find((file) => file.path === document.fileName && file.uid === group.activeFileUid);
      if (!tab) throw new Error('请选择批注所属标签页');
      window.dispatchEvent(
        new CustomEvent('editor-title-comments', { detail: { instanceId: editorInstanceId(tab) } }),
      );
    },
    error: (error) => console.warn('[ANH][Comments]', error),
  };
}

export function currentCommentAnchor(instance: number): CommentAnchor {
  const editor = getCodeEditor(instance);
  if (!editor) throw new Error('请切换到文本编辑器后选中要批注的文字');
  const selections = editor.selections.filter((selection) => !selection.isEmpty);
  if (!selections.length) throw new Error('请先选择要批注的文本');
  return createCommentAnchor(editor.document, selections);
}
export function revealComment(instance: number, anchor: CommentAnchor): boolean {
  const editor = getCodeEditor(instance);
  if (!editor) return false;
  const ranges = resolveCommentRanges(editor.document, anchor);
  if (!ranges.length) return false;
  editor.selections = ranges.map((range) => new Selection(range.start, range.end));
  editor.revealRange(ranges[0]!, TextEditorRevealType.InCenter);
  return true;
}
