import { Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readProjectText } from 'src/services/projectCompatibility';
import { ProjectTextTransaction } from 'src/services/projectFileTransaction';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import type * as vscode from 'vscode';

/** Multi-file ANH edits share one captured workspace, dirty-buffer gate and rollback transaction. */
export function createAnhProjectTextBatch() {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) throw new Error('没有打开的工作区');
  const isCurrent = () => store.state.rootEntry === root && store.state.workspaceId === id;
  return {
    root,
    isCurrent,
    async read(paths: readonly string[]) {
      if (!isCurrent()) throw new Error('工作区已切换');
      const values = await Promise.all(
        paths.map(async (path) => [path, await readProjectText(root, path)] as const),
      );
      if (!isCurrent()) throw new Error('工作区已切换');
      return new Map(values);
    },
    write(
      changes: ReadonlyMap<string, string>,
      expected: ReadonlyMap<string, string | null>,
      token: vscode.CancellationToken,
    ) {
      const updates = new Map(changes),
        baselines = new Map(expected);
      return withWorkspaceMutation(async () => {
        const targets = new Map(
          [...new Set([...baselines.keys(), ...updates.keys()])].map((path) => [
            path,
            Uri.joinPath(folder.uri, ...path.split('/')).toString(),
          ]),
        );
        const assert = () => {
          if (!isCurrent() || token.isCancellationRequested)
            throw new Error('创建操作已取消或工作区已切换');
          for (const [path, uri] of targets) {
            if (
              store.state.openFiles.some(
                (file) =>
                  Uri.file(file.path).toString() === uri &&
                  file.content !== (file.savedContent ?? file.content),
              ) ||
              workspace.textDocuments.some(
                (document) => document.isDirty && document.uri.toString() === uri,
              )
            )
              throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
          }
        };
        assert();
        const transaction = new ProjectTextTransaction(root, assert);
        for (const path of updates.keys()) {
          if (!baselines.has(path)) throw new Error(`${path} 缺少原始内容，请刷新后重试`);
        }
        for (const [path, before] of baselines) {
          if ((await transaction.read(path)) !== before)
            throw new Error(`${path} 已被修改，请刷新后重试`);
          assert();
        }
        await transaction.commit(updates);
        for (const file of store.state.openFiles) {
          const path = [...targets].find(([, uri]) => Uri.file(file.path).toString() === uri)?.[0];
          if (path && updates.has(path)) {
            file.content = updates.get(path)!;
            store.markFileSaved(file, file.content);
            getMonacoDocument(file, 'plaintext');
          }
        }
        window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      });
    },
  };
}

/** ANH's optimistic text-file transaction, captured to one workspace and shared by its domain stores. */
export function createAnhProjectTextFile(path: string, options: { notify?: boolean; isCurrent?: () => boolean } = {}) {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  if (!root || !folder) throw new Error('没有打开的工作区');
  const uri = Uri.joinPath(folder.uri, ...path.split('/'));
  const isCurrent = () => store.state.rootEntry === root && store.state.workspaceId === id && options.isCurrent?.() !== false;
  const assertCurrent = () => {
    if (!isCurrent()) throw new Error('工作区已切换');
  };
  return {
    uri,
    isCurrent,
    async read() {
      assertCurrent();
      const text = await readProjectText(root, path);
      assertCurrent();
      return text;
    },
    write(content: string, expected: string | null) {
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
        if (dirty()) throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
        const transaction = new ProjectTextTransaction(root, () => {
          assertCurrent();
          if (dirty()) throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
        });
        if ((await transaction.read(path)) !== expected)
          throw new Error(`${path} 已被修改，请刷新后重试`);
        assertCurrent();
        if (dirty()) throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
        await transaction.commit(new Map([[path, content]]));
        if (isCurrent() && !dirty())
          for (const file of files) {
            file.content = content;
            store.markFileSaved(file, content);
            getMonacoDocument(file, 'plaintext');
          }
        if (options.notify !== false)
          window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      });
    },
  };
}
