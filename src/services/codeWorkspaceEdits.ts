import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { watch } from 'vue';
import { WorkspaceEdit, snapshotWorkspaceEdit, executeWorkspaceEdit, type WorkspaceEditOperation } from '@anh/compat-core';
import { useWorkspaceStore } from 'src/stores/workspace';
import { withWorkspaceMutation, type WorkspaceMutationToken } from './workspaceMutation';
import { codeFilesystem, openCodeTextDocument, resolveCodeWorkspacePath } from './codeWorkspace';
import { applyCodeTextEdits } from './codeWorkspaceTextEdits';
import type { WorkspaceFileOperation } from './workspaceFileOperations';
import { performCodeWorkspaceFileOperation } from './codeWorkspaceFileOperations';
import { assertFileSystem, captureFileSystem, FilePermission, FileSystemError, FileType, providerFilesystem, sameProviderResource } from './codeFileSystems';
import { collectCodeFileEdits, emitCodeFileOperation, type CodeFileGesture } from './codeFileOperationEvents';
import { refreshProviderDocument, relocateProviderDocument } from './codeProviderDocuments';
import { messageApi } from './codeWindowUi';

type ResourceEdit = Exclude<WorkspaceEditOperation, { kind: 'text' }>;
async function maybeStat(uri: vscode.Uri) {
  try { return await codeFilesystem.stat(uri); }
  catch (error) { if ((error as { code?: string }).code === 'FileNotFound') return undefined; throw error; }
}
function affectsCreation(created: vscode.Uri, candidate: vscode.Uri): boolean {
  if (candidate.scheme === 'inmemory') {
    const resolved = resolveCodeWorkspacePath(candidate);
    candidate = monaco.Uri.joinPath(monaco.Uri.file(resolved.root.path || resolved.root.name), ...resolved.parts);
  }
  if (created.scheme !== candidate.scheme) return false;
  if (created.scheme !== 'file') return sameProviderResource(captureFileSystem(created), created, candidate, true);
  const normalize = (path: string) => /^\/[A-Za-z]:/.test(created.path) ? path.toLowerCase() : path;
  const base = normalize(created.path.replace(/\/$/, '')), path = normalize(candidate.path);
  return created.authority === candidate.authority && (path === base || path.startsWith(base + '/'));
}
async function providerOperation(operation: ResourceEdit, bytes: Uint8Array, current: () => void) {
  const store = useWorkspaceStore(), registration = captureFileSystem(operation.uri);
  if (operation.kind === 'rename' && captureFileSystem(operation.target) !== registration) throw FileSystemError.Unavailable('不能跨提供器重命名');
  const matches = (resource: string | undefined, uri: vscode.Uri) => !!resource && sameProviderResource(registration, uri, monaco.Uri.parse(resource), true);
  const guard = () => {
    current(); assertFileSystem(registration);
    for (const file of store.state.openFiles) {
      if ((operation.kind !== 'rename' && matches(file.resourceUri, operation.uri)) || (operation.kind === 'rename' && matches(file.resourceUri, operation.target) && !matches(file.resourceUri, operation.uri))) {
        if (file.isReadonly || file.content !== (file.savedContent ?? '')) throw FileSystemError.NoPermissions(file.name);
      }
      if (operation.kind === 'rename' && matches(file.resourceUri, operation.uri) && file.isReadonly) throw FileSystemError.NoPermissions(file.name);
    }
  };
  guard();
  if (operation.kind === 'create') await providerFilesystem.createFile(operation.uri, bytes, !!operation.options.overwrite);
  else if (operation.kind === 'rename') await providerFilesystem.rename(operation.uri, operation.target, operation.options);
  else await providerFilesystem.delete(operation.uri, operation.options);
  current(); assertFileSystem(registration);
  const oldBase = operation.uri.path.replace(/\/$/, '');
  if (operation.kind === 'rename') for (const file of [...store.state.openFiles]) {
    if (matches(file.resourceUri, operation.target) && !matches(file.resourceUri, operation.uri)) store.closeFile(file.path);
  }
  for (const file of [...store.state.openFiles]) {
    current();
    if (operation.kind === 'rename' && matches(file.resourceUri, operation.uri)) {
      const old = monaco.Uri.parse(file.resourceUri!);
      relocateProviderDocument(file, operation.target.with({ path: operation.target.path.replace(/\/$/, '') + old.path.slice(oldBase.length) }));
    } else if (operation.kind === 'delete' && matches(file.resourceUri, operation.uri)) store.closeFile(file.path);
    else if (operation.kind === 'create' && matches(file.resourceUri, operation.uri)) await refreshProviderDocument(file);
  }
}
type EditCompletion = (context: { current: () => void; token: WorkspaceMutationToken; will: (gesture: CodeFileGesture) => Promise<void> }) => Promise<void>;
export function applyCodeWorkspaceEdit(edit: vscode.WorkspaceEdit): Promise<boolean> { return applyWorkspaceEdit(edit); }
/** Selected language actions use the same transactions; eligibility is rechecked inside the mutation queue. */
export function applyCodeWorkspaceEditOperations(operations: readonly WorkspaceEditOperation[], current: () => void, beforeApply: () => void): Promise<boolean> {
  return applyWorkspaceEdit(new WorkspaceEdit(), undefined, false, { operations, current, beforeApply });
}
async function applyWorkspaceEdit(edit: vscode.WorkspaceEdit, complete?: EditCompletion, rethrow = false,
  selected?: { operations: readonly WorkspaceEditOperation[]; current(): void; beforeApply(): void }): Promise<boolean> {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch(() => [store.state.rootEntry, store.state.workspaceId] as const, () => { retired = true; }, { flush: 'sync' });
  const providers = new Map<string, ReturnType<typeof captureFileSystem>>();
  const current = () => {
    selected?.current();
    if (retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw FileSystemError.Unavailable('工作区已切换');
    for (const registration of providers.values()) assertFileSystem(registration);
  };
  const remember = (operations: readonly WorkspaceEditOperation[]) => {
    for (const operation of operations) for (const uri of operation.kind === 'rename' ? [operation.uri, operation.target] : [operation.uri]) {
      if (!['file', 'untitled', 'inmemory'].includes(uri.scheme)) {
        const previous = providers.get(uri.scheme), registration = captureFileSystem(uri);
        if (previous && previous !== registration) throw FileSystemError.Unavailable('文件系统提供器已切换');
        providers.set(uri.scheme, registration);
      }
    }
  };
  const confirm = async (operations: readonly WorkspaceEditOperation[]) => {
    const marked = operations.flatMap(operation => operation.metadata?.needsConfirmation ? [operation.metadata] : []);
    if (!marked.length) return;
    const detail = [...new Set(marked.map(value => value.label + (value.description ? '\n' + value.description : '')))].join('\n\n');
    if (await messageApi.showWarningMessage('应用扩展请求的文件编辑', { modal: true, detail }, '应用') !== '应用') throw new Error('编辑已取消');
    current();
  };
  const will = async (gesture: CodeFileGesture, token: WorkspaceMutationToken, depth = 0) => {
    const additions = await collectCodeFileEdits(gesture); current();
    for (const addition of additions) {
      const edits = snapshotWorkspaceEdit(addition);
      if (gesture.kind === 'create' && edits.some(edit => affectsCreation(gesture.uri, edit.uri) || (edit.kind === 'rename' && affectsCreation(gesture.uri, edit.target))))
        throw new Error('onWillCreateFiles 不能编辑正在创建的文件');
      await confirm(edits);
      if (!await run(edits, token, depth + 1)) throw new Error('文件事件附加编辑失败');
    }
  };
  const run = async (operations: readonly WorkspaceEditOperation[], token: WorkspaceMutationToken, depth = 0): Promise<boolean> => {
    if (depth > 8) throw new Error('文件事件编辑递归超过限制');
    remember(operations); current();
    return executeWorkspaceEdit(operations, {
      current,
      text: entries => applyCodeTextEdits(entries, current, openCodeTextDocument),
      resource: async operation => {
        const before = await maybeStat(operation.uri); current();
        if (operation.kind === 'create') {
          if (before?.type && before.type & FileType.Directory) throw FileSystemError.FileIsADirectory(operation.uri);
          if (before && !operation.options.overwrite) { if (operation.options.ignoreIfExists) return; throw FileSystemError.FileExists(operation.uri); }
          if (before?.permissions && before.permissions & FilePermission.Readonly) throw FileSystemError.NoPermissions(operation.uri);
        } else {
          if (!before) { if (operation.kind === 'delete' && operation.options.ignoreIfNotExists) return; throw FileSystemError.FileNotFound(operation.uri); }
          if (before.permissions && before.permissions & FilePermission.Readonly) throw FileSystemError.NoPermissions(operation.uri);
        }
        if (operation.kind === 'rename') {
          if (operation.uri.toString() === operation.target.toString()) return;
          const target = await maybeStat(operation.target); current();
          if (target && !operation.options.overwrite) { if (operation.options.ignoreIfExists) return; throw FileSystemError.FileExists(operation.target); }
          if (target?.permissions && target.permissions & FilePermission.Readonly) throw FileSystemError.NoPermissions(operation.target);
        }
        const gesture: CodeFileGesture = operation.kind === 'rename' ? { kind: 'rename', uri: operation.uri, target: operation.target } : { kind: operation.kind, uri: operation.uri };
        await will(gesture, token, depth);
        let bytes = new Uint8Array();
        if (operation.kind === 'create' && operation.options.contents) {
          const source = operation.options.contents;
          bytes = new Uint8Array(source instanceof Uint8Array ? source : await source.data()); current();
        }
        if (operation.uri.scheme === 'file') {
          const from = resolveCodeWorkspacePath(operation.uri);
          if (operation.kind === 'rename') {
            const target = resolveCodeWorkspacePath(operation.target);
            await performCodeWorkspaceFileOperation({ kind: 'rename', root: from.root, source: from.parts.join('/'), target: target.parts.join('/'), overwrite: !!operation.options.overwrite }, current, token);
          } else await performCodeWorkspaceFileOperation({ kind: operation.kind, root: from.root, source: from.parts.join('/'),
            ...(operation.kind === 'create' ? { contents: bytes, overwrite: !!operation.options.overwrite } : { recursive: !!operation.options.recursive }) }, current, token);
        } else await providerOperation(operation, bytes, current);
        // A completed commit must still notify listeners even if a later step fails.
        emitCodeFileOperation(gesture);
      },
    });
  };
  try {
    const operations = selected?.operations ?? snapshotWorkspaceEdit(edit);
    remember(operations); await confirm(operations); current();
    return await withWorkspaceMutation(async token => {
      selected?.beforeApply(); current();
      if (!await run(operations, token)) return false;
      current();
      await complete?.({ current, token, will: gesture => will(gesture, token) });
      return true;
    });
  } catch (error) { if (rethrow) throw error; return false; }
  finally { stop(); }
}

/** Explorer gestures share the applyEdit session, queue and standard will/did event pipeline. */
export async function performCodeWorkspaceFileGesture(operation: WorkspaceFileOperation, outerCurrent: () => void = () => {}) {
  const request = { ...operation, ...(operation.contents ? { contents: operation.contents.slice() } : {}) };
  let result: Awaited<ReturnType<typeof performCodeWorkspaceFileOperation>>;
  const success = await applyWorkspaceEdit(new WorkspaceEdit(), async ({ current, token, will }) => {
    if (useWorkspaceStore().state.rootEntry !== request.root) throw FileSystemError.Unavailable('工作区已切换');
    const base = monaco.Uri.file(request.root.path || request.root.name), uri = monaco.Uri.joinPath(base, request.source);
    const gesture: CodeFileGesture = request.kind === 'rename' ? { kind: 'rename', uri, target: monaco.Uri.joinPath(base, request.target!) }
      : { kind: request.kind === 'copy' ? 'create' : request.kind, uri: request.kind === 'copy' ? monaco.Uri.joinPath(base, request.target!) : uri };
    await will(gesture); current();
    result = await performCodeWorkspaceFileOperation(request, current, token);
    emitCodeFileOperation(gesture);
  }, true, { operations: [], current: outerCurrent, beforeApply: outerCurrent });
  if (!success) throw FileSystemError.Unavailable('文件操作所属工作区已失效');
  return result;
}
