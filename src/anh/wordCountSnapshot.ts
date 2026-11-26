/** ANH snapshot file transport. The original format and restoration rules belong to Code. */
import { WORD_COUNT_SNAPSHOT_PATH, type WordCountSnapshot } from '@anh/compat-core';
import { wordCountResourceKey } from '@anh/compat-core/word-count-file-commands';
import { Uri, workspace } from 'src/services/codeApi';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { readProjectText } from 'src/services/projectCompatibility';
import { ProjectTextTransaction } from 'src/services/projectFileTransaction';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { useWorkspaceStore } from 'src/stores/workspace';
import type { FsEntry } from 'src/services/filesystem';
import type * as vscode from 'vscode';

export function createAnhWordCountSnapshotStore(root: FsEntry, rootUri: vscode.Uri, assertCurrent: () => void) {
  const uri = Uri.joinPath(rootUri, ...WORD_COUNT_SNAPSHOT_PATH.split('/'));
  const snapshotKey = wordCountResourceKey(uri);
  const configuration = () => codeConfiguration.getConfiguration('AndreaNovelHelper.startupSnapshot', { root });
  return {
    async readSnapshot(): Promise<unknown> {
      assertCurrent();
      if (!configuration().get<boolean>('enabled', true)) return null;
      const content = await readProjectText(root, WORD_COUNT_SNAPSHOT_PATH);
      assertCurrent();
      return content;
    },
    writeSnapshot(snapshot: WordCountSnapshot, signal: AbortSignal): Promise<void> {
      return withWorkspaceMutation(async () => {
        const check = () => { assertCurrent(); signal.throwIfAborted(); };
        check();
        const cfg = configuration(), enabled = cfg.get<boolean>('enabled', true);
        if (!enabled && !cfg.get<boolean>('deleteOnDisable', true)) return;
        const content = enabled ? JSON.stringify(snapshot) : null;
        const store = useWorkspaceStore();
        const files = () => store.state.openFiles.filter(file => file.workspaceRoot === root && wordCountResourceKey(Uri.file(file.path)) === snapshotKey);
        const documents = () => workspace.textDocuments.filter(doc => wordCountResourceKey(doc.uri) === snapshotKey);
        const assertWritable = () => {
          check();
          if (files().some(file => file.isReadonly || file.content !== (file.savedContent ?? file.content)) || documents().some(doc => doc.isDirty))
            throw new Error('字数快照有未保存编辑或只读，已保留原文件');
          if (content === null && (files().length || documents().length))
            throw new Error('字数快照仍在编辑器中打开，已保留原文件');
        };
        assertWritable();
        const transaction = new ProjectTextTransaction(root, assertWritable);
        const previous = await transaction.read(WORD_COUNT_SNAPSHOT_PATH);
        assertWritable();
        if (previous === content) return;
        await transaction.commit(new Map([[WORD_COUNT_SNAPSHOT_PATH, content]]));
        assertWritable();
        if (content !== null && files().length) {
          const { getMonacoDocument } = await import('src/services/monacoDocuments');
          assertWritable();
          for (const file of files()) {
            file.content = content; store.markFileSaved(file, content); getMonacoDocument(file, 'json');
          }
        }
      });
    },
  };
}
