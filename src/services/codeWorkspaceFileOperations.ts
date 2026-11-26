import { watch } from 'vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { performWorkspaceFileOperation, type WorkspaceFileOperation } from './workspaceFileOperations';
import { FileSystemError } from './codeFileSystems';
import { resolveProjectEntry } from './projectCompatibility';
import type { WorkspaceMutationToken } from './workspaceMutation';

const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/$/, '');
const pathKey = (path: string) => /^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path;
const under = (path: string, base: string) => {
  const value = pathKey(path), parent = pathKey(base);
  return value === parent || value.startsWith(parent + '/');
};
/** Capture session at invocation, including leave-and-return to the very same root. */
export async function performCodeWorkspaceFileOperation(operation: WorkspaceFileOperation, outerCurrent: () => void = () => {}, token?: WorkspaceMutationToken) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, workspaceId = store.state.workspaceId;
  let retired = false;
  const stop = watch(() => [store.state.rootEntry, store.state.workspaceId] as const, () => { retired = true; }, { flush: 'sync' });
  const assertCurrent = () => {
    outerCurrent();
    if (retired || root !== operation.root || store.state.rootEntry !== root || store.state.workspaceId !== workspaceId)
      throw FileSystemError.Unavailable('工作区已切换');
  };
  const base = normalize(operation.root.path || operation.root.name), source = base + '/' + operation.source, target = operation.target ? base + '/' + operation.target : undefined;
  const affected = (file: OpenFile, path: string) => !file.resourceUri && under(normalize(file.path), path);
  const guard = () => {
    for (const file of store.state.openFiles) {
      if (((operation.kind === 'delete' || operation.kind === 'create') && affected(file, source)) || (target && affected(file, target) && !affected(file, source))) {
        if (file.isReadonly || (!file.isImage && file.content !== (file.savedContent ?? '')))
          throw FileSystemError.NoPermissions(`请先保存或关闭目标文档：${file.name}`);
      }
      if (operation.kind === 'rename' && affected(file, source) && file.isReadonly)
        throw FileSystemError.NoPermissions(`文档只读：${file.name}`);
    }
  };
  try {
    assertCurrent();
    const result = await performWorkspaceFileOperation(operation, assertCurrent, guard, token);
    if (operation.source === operation.target) return result;
    // Never modify a different session's tabs after a completed disk transaction.
    if (!retired && store.state.rootEntry === root && store.state.workspaceId === workspaceId) {
      // Close overwritten destinations before assigning their paths to the source documents.
      if (operation.kind === 'rename' && target) {
        for (const file of [...store.state.openFiles]) if (affected(file, target) && !affected(file, source)) store.closeFile(file.path);
      }
      for (const file of [...store.state.openFiles]) {
        if (retired || store.state.rootEntry !== root || store.state.workspaceId !== workspaceId) break;
        if (operation.kind === 'rename' && affected(file, source)) {
          file.path = target! + normalize(file.path).slice(source.length);
          file.name = file.path.split('/').at(-1)!;
          file.workspaceRoot = operation.root;
          // Node/Android saves resolve by path. Web needs a fresh handle after copy+delete.
          delete file.fsEntry; file.handle = null;
          try {
            const entry = await resolveProjectEntry(operation.root, file.path.slice(base.length + 1));
            if (entry && !retired) { file.fsEntry = entry; file.handle = entry.webHandle?.kind === 'file' ? entry.webHandle : null; }
          } catch (error) { console.warn('重定位文档句柄失败，保存时将按新路径解析', error); }
        } else if (((operation.kind === 'delete' || operation.kind === 'create') && affected(file, source)) || (operation.kind === 'copy' && target && affected(file, target))) store.closeFile(file.path);
      }
      if (!retired && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('workspace-files-changed'));
    }
    return result;
  } finally { stop(); }
}
