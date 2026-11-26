import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { useWorkspaceStore } from 'src/stores/workspace';
import { workspaceApi } from './codeWorkspace';
import { showCodeInputBox } from './codeQuickInput';
import { showCodeMessage } from './codeWindowUi';
/** Workspace-backed save dialog, supported by Web and Android directory handles. */
export async function showCodeSaveDialog(options: vscode.SaveDialogOptions = {}) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const folder = workspaceApi.workspaceFolders?.[0];
  if (!root || !folder) throw new Error('请先打开保存文件的工作区');
  const initial = options.defaultUri && workspaceApi.getWorkspaceFolder(options.defaultUri)
    ? workspaceApi.asRelativePath(options.defaultUri) : options.defaultUri?.path.split('/').at(-1) ?? '';
  const relative = await showCodeInputBox({ title: options.title ?? '保存文件', prompt: '输入文件路径',
    value: initial, ignoreFocusOut: true,
    validateInput: value => !value.trim() || /^(?:[A-Za-z]:|[\\/])/.test(value) || value.replace(/\\/g, '/').split('/').some(part => !part || part === '..' || part === '.')
      ? '请输入工作区内的相对文件路径' : undefined,
  });
  if (!relative || store.state.workspaceId !== id || store.state.rootEntry !== root) return;
  const uri = monaco.Uri.joinPath(folder.uri, ...relative.replace(/\\/g, '/').split('/'));
  let exists = false;
  try { await workspaceApi.fs.stat(uri); exists = true; }
  catch (error) { if ((error as { code?: string }).code !== 'FileNotFound') throw error; }
  if (store.state.workspaceId !== id || store.state.rootEntry !== root) return;
  if (exists && await showCodeMessage('warning', `文件 ${relative} 已存在，是否覆盖？`, { modal: true }, '覆盖') !== '覆盖') return;
  if (store.state.workspaceId !== id || store.state.rootEntry !== root) return;
  return uri;
}
