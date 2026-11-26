import type * as vscode from 'vscode';
import * as monaco from 'monaco-editor';
import { watch } from 'vue';
import { useWorkspaceStore } from 'src/stores/workspace';
import { workspaceApi } from './codeWorkspace';
import { FileType } from './codeFileSystems';
import { showCodeQuickPick } from './codeQuickInput';

/** Standard file selection within the currently authorized Web / Android workspace. */
export async function showCodeWorkspaceFileDialog(options: vscode.OpenDialogOptions): Promise<vscode.Uri[] | undefined> {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspaceApi.workspaceFolders?.[0];
  if (!root || !folder) throw new Error('请先打开工作区');
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  const check = () => { if (retired || root !== store.state.rootEntry || id !== store.state.workspaceId) throw new Error('文件选择工作区已切换'); };
  const extensions = Object.values(options.filters ?? {}).flat().map(ext => ext.replace(/^\./, '').toLowerCase());
  const accepts = (name: string) => !extensions.length || extensions.includes('*') || extensions.some(ext => name.toLowerCase().endsWith('.' + ext));
  type Item = vscode.QuickPickItem & { uri: vscode.Uri; directory?: boolean; done?: boolean; selectCurrent?: boolean };
  let current = folder.uri;
  const selected = new Map<string, vscode.Uri>();
  try {
    if (options.defaultUri && workspaceApi.getWorkspaceFolder(options.defaultUri)) {
      try {
        const stat = await workspaceApi.fs.stat(options.defaultUri); check();
        current = stat.type & FileType.Directory ? options.defaultUri : monaco.Uri.joinPath(options.defaultUri, '..');
      } catch { check(); }
    }
    while (true) {
      check(); const entries = await workspaceApi.fs.readDirectory(current); check();
      const items: Item[] = [];
      if (selected.size) items.push({ label: `$(check) 完成选择（${selected.size}）`, uri: current, done: true, alwaysShow: true });
      if (options.canSelectFolders) {
        const relative = current.toString() === folder.uri.toString() ? '.' : workspaceApi.asRelativePath(current, false);
        items.push({ label: `$(check) 选择当前目录：${relative}`, uri: current, selectCurrent: true, alwaysShow: true });
      }
      if (current.toString() !== folder.uri.toString()) items.push({ label: '$(arrow-up) ..', uri: monaco.Uri.joinPath(current, '..'), directory: true, alwaysShow: true });
      for (const [name, type] of entries.sort(([a, ta], [b, tb]) => Number(!!(tb & FileType.Directory)) - Number(!!(ta & FileType.Directory)) || a.localeCompare(b))) {
        if (type & FileType.SymbolicLink) continue;
        const directory = !!(type & FileType.Directory), uri = monaco.Uri.joinPath(current, name);
        if (directory || accepts(name)) items.push({ label: `$(${directory ? 'folder' : 'file'}) ${name}${directory ? '/' : ''}`, uri, directory, picked: selected.has(uri.toString()) });
      }
      const result = await showCodeQuickPick(items, { title: options.title ?? '打开文件', placeHolder: options.openLabel ?? workspaceApi.asRelativePath(current), canPickMany: options.canSelectMany ?? false, ignoreFocusOut: true }); check();
      if (!result) return;
      const choices = Array.isArray(result) ? result : [result];
      if (!choices.length) return;
      if (options.canSelectMany) for (const item of items) if (!item.directory && !item.done && !item.selectCurrent) selected.delete(item.uri.toString());
      for (const item of choices) if ((!item.directory && !item.done) || item.selectCurrent) selected.set(item.uri.toString(), item.uri);
      if (choices.some(item => item.done) || (!options.canSelectMany && choices.some(item => item.selectCurrent))) return [...selected.values()];
      const next = choices.find(item => item.directory);
      if (!next) return [...selected.values()];
      current = next.uri;
    }
  } finally { stop(); }
}
