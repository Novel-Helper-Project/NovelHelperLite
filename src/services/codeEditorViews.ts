import type * as vscode from 'vscode';
import { watch } from 'vue';
import { CancellationTokenSource, FileSystemError, getCodeCommandFile, workspace, window as codeWindow } from './codeApi';
import { ensureCodeEditorGroupColumn } from './codeEditorGroupColumns';
import { editorRegistry } from 'src/types/editorProvider';
import { useWorkspaceStore } from 'src/stores/workspace';
import Fs from './filesystem';
import { codeDocumentUri } from './codeDocumentUri';

/** The editor picker is generic; ANH editors participate through the same registry. */
export async function showCodeOpenWith(resource?: vscode.Uri, targetGroupId?: string) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const captured = getCodeCommandFile(), groupId = targetGroupId ?? captured?.editorGroupId ?? store.state.editorGroups.activeGroupId;
  const group = store.state.editorGroups.groups[groupId];
  const target = resource ?? (captured ? codeDocumentUri(captured) : (() => {
    const tab = store.getGroupFiles(groupId).find(file => file.uid === group?.activeFileUid);
    return tab ? codeDocumentUri(tab) : undefined;
  })());
  if (!group || !target) throw FileSystemError.Unavailable('请选择要打开的文件');
  const cancellation = new CancellationTokenSource();
  let retired = false;
  const stop = watch(() => [store.state.rootEntry, store.state.workspaceId, store.state.editorGroups.groups[groupId]],
    () => { retired = true; cancellation.cancel(); }, { flush: 'sync' });
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id &&
    store.state.editorGroups.groups[groupId] === group;
  const assertCurrent = () => { if (!current()) throw FileSystemError.Unavailable('打开方式请求已失效'); };
  try {
    const document = await workspace.openTextDocument(target);
    assertCurrent();
    const file = store.state.openFiles.find(file => codeDocumentUri(file).toString() === document.uri.toString());
    if (!file || file.webviewId || file.isSettings) throw FileSystemError.Unavailable('目标不是工程文档');
    const tab = group.tabs.find(tab => tab.fileUid === file.uid);
    const existing = store.getGroupFiles(groupId).find(candidate => candidate.uid === file.uid);
    const mode = existing?.editorMode ?? existing?.activeEditorId ?? 'monaco';
    const items: (vscode.QuickPickItem & { viewType: string; provider?: NonNullable<ReturnType<typeof editorRegistry.getEditorById>> })[] = [
      { label: '文本编辑器', description: '直接编辑源文件', viewType: 'default', picked: mode === 'monaco' || mode === 'default' },
    ];
    for (const provider of editorRegistry.getAllEditors()) {
      if (provider.id === 'monaco' || provider.id === 'default') continue;
      const candidate = { ...file, editorMode: provider.id };
      if (!editorRegistry.getCompatibleEditors(candidate, true).includes(provider)) continue;
      items.push({ label: provider.name, description: provider.description ?? '',
        viewType: provider.id, provider, picked: mode === provider.id });
    }
    const selected = await codeWindow.showQuickPick(items, {
      title: '打开方式', placeHolder: `选择打开 ${file.name} 的方式`, matchOnDescription: true,
    }, cancellation.token);
    assertCurrent();
    if (!selected || Array.isArray(selected)) return;
    if (!store.state.openFiles.includes(file) || tab && !group.tabs.includes(tab))
      throw FileSystemError.Unavailable('目标文档或标签页已关闭');
    if (selected.provider && editorRegistry.getEditorById(selected.viewType) !== selected.provider)
      throw FileSystemError.Unavailable('所选编辑器已卸载');
    await openCodeEditorWith(document.uri, selected.viewType, undefined, { id: groupId, assertCurrent });
    assertCurrent();
  } finally { stop(); cancellation.dispose(); }
}

/** Generic tab-bound editor selection, shared by built-in and extension editors. */
export async function openCodeEditorWith(
  uri: vscode.Uri,
  viewType: string,
  options?: vscode.TextDocumentShowOptions | vscode.ViewColumn,
  targetGroup?: { id: string; assertCurrent(): void },
  isCurrent: () => boolean = () => true,
) {
  if (!uri || typeof uri.toString !== 'function') throw new Error('openWith requires a URI');
  if (!isCurrent()) throw FileSystemError.Unavailable('打开编辑器请求已失效');
  const text = viewType === 'default' || viewType === 'monaco';
  if (text && !targetGroup) {
    await codeWindow.showTextDocument(uri, options);
    return;
  }
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  targetGroup?.assertCurrent();
  const provider = text ? null : editorRegistry.getEditorById(viewType);
  if (!text && !provider) throw new Error(`未注册编辑器：${viewType}`);
  const document = await workspace.openTextDocument(uri);
  targetGroup?.assertCurrent();
  if (!isCurrent() || store.state.rootEntry !== root || store.state.workspaceId !== id)
    throw FileSystemError.Unavailable('工作区已切换');
  const file = store.state.openFiles.find((file) => codeDocumentUri(file).toString() === document.uri.toString());
  if (!file || provider && editorRegistry.getEditorById(viewType) !== provider)
    throw new Error('编辑器或文档已关闭');
  if (provider && file.fsEntry && !file.mediaUrl && /\.(?:jpe?g|png|gif|bmp|webp|svg|ico|pdf)$/i.test(file.name)) {
    const blob = await Fs.getBlob(file.fsEntry);
    targetGroup?.assertCurrent();
    if (!isCurrent() || store.state.rootEntry !== root || store.state.workspaceId !== id || !store.state.openFiles.includes(file) ||
      editorRegistry.getEditorById(viewType) !== provider) throw FileSystemError.Unavailable('媒体文档或编辑器已关闭');
    if (blob.type.startsWith('image/') || blob.type.includes('pdf')) {
      file.mime = blob.type;
      file.isImage = blob.type.startsWith('image/');
      file.mediaUrl = URL.createObjectURL(blob);
    }
  }
  const candidate = { ...file, editorMode: viewType };
  if (provider && !editorRegistry.getCompatibleEditors(candidate, true).includes(provider))
    throw new Error('此编辑器不支持该文件');
  const settings = typeof options === 'number' ? { viewColumn: options } : (options ?? {});
  const previous = store.state.editorGroups.activeGroupId;
  let group = targetGroup?.id ?? previous;
  if (Number(settings.viewColumn) === -2)
    group = store.splitEditorGroup(group, 'right', false) ?? group;
  else if (settings.viewColumn && Number(settings.viewColumn) > 0)
    group = ensureCodeEditorGroupColumn(Number(settings.viewColumn)) ?? group;
  group = store.openFileInGroup(file.uid, targetGroup || settings.viewColumn !== undefined ? group : undefined, !settings.preserveFocus) ?? group;
  const tab = store.getGroupFiles(group).find((tab) => tab.uid === file.uid);
  if (!tab) throw new Error('无法打开编辑器标签页');
  tab.editorMode = text ? 'monaco' : viewType;
  if (settings.preserveFocus) store.focusEditorGroup(previous);
  globalThis.window?.dispatchEvent(new CustomEvent('open-editor'));
}
