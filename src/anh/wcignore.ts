import type { WcignoreSettingsHost } from '../../../andrea-novel-helper/src/typeset/wcignoreSettings';
import { Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readProjectText, resolveProjectEntry } from 'src/services/projectCompatibility';
import { ProjectTextTransaction } from 'src/services/projectFileTransaction';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { getMonacoDocument } from 'src/services/monacoDocuments';

/** ANH's file adapter; Lite Editor supplies the UI and standard document API. */
export function createWcignoreSettingsHost(): WcignoreSettingsHost | undefined {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) return;
  const uri = Uri.joinPath(folder.uri, '.wcignore');
  const isCurrent = () => store.state.rootEntry === root && store.state.workspaceId === id;
  const assertCurrent = () => {
    if (!isCurrent()) throw new Error('工作区已切换');
  };
  return {
    uri,
    isCurrent,
    async read() {
      assertCurrent();
      return readProjectText(root, '.wcignore');
    },
    async exists(pattern) {
      assertCurrent();
      if (/[*?[\]]/.test(pattern)) return false;
      return !!(await resolveProjectEntry(root, pattern.replace(/\/$/, '')));
    },
    write(content, expected) {
      return withWorkspaceMutation(async () => {
        assertCurrent();
        const files = store.state.openFiles.filter(
          (file) => Uri.file(file.path).toString() === uri.toString(),
        );
        const dirty = () =>
          files.some((file) => file.content !== (file.savedContent ?? file.content)) ||
          workspace.textDocuments.some(
            (document) =>
              document.isDirty && Uri.file(document.fileName).toString() === uri.toString(),
          );
        if (dirty()) throw new Error('.wcignore 有未保存的编辑，请先保存后重试');
        const transaction = new ProjectTextTransaction(root);
        if ((await transaction.read('.wcignore')) !== expected)
          throw new Error('.wcignore 已被其他程序修改，请刷新后重试');
        assertCurrent();
        if (dirty()) throw new Error('.wcignore 有未保存的编辑，请先保存后重试');
        await transaction.commit(new Map([['.wcignore', content]]));
        if (isCurrent() && !dirty())
          for (const file of files) {
            file.content = content;
            store.markFileSaved(file, content);
            getMonacoDocument(file, 'plaintext');
          }
        window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      });
    },
  };
}
