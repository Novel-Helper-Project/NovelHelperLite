/** Standard folder selection/opening transport. Directory capabilities belong to the editor host. */
import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { Disposable } from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';
import { storage } from './storage';
import { getLocalWorkspaceIdentity, getWorkspaceIdentityHandle } from './workspacePersistence';
import { useWorkspaceStore } from 'src/stores/workspace';
import { showCodeMessage } from './codeWindowUi';
import { showCodeQuickPick } from './codeQuickInput';

type Location = { id: string; name: string; path: string; platform: string; capDirectory?: FsEntry['capDirectory']; lastOpened?: number };
const KEY = 'workbench.workspace.locations.v1';
const entries = new Map<string, FsEntry>();
let records: Promise<Location[]> | undefined, writes: Promise<unknown> = Promise.resolve();
let opener: { open(entry: FsEntry, assert: () => void): Promise<void> } | undefined;
let revision = 0;
const uriFor = (id: string) => monaco.Uri.from({ scheme: 'lite-folder', path: '/' + encodeURIComponent(id) });
async function locations() {
  records ??= storage.get<Location[]>(KEY).then(value => (Array.isArray(value) ? value : []).filter(item =>
    item && typeof item.id === 'string' && typeof item.path === 'string' && typeof item.name === 'string'));
  try { return await records; } catch (error) { records = undefined; throw error; }
}
async function remember(entry: FsEntry, opened = false) {
  const id = await getLocalWorkspaceIdentity(entry), uri = uriFor(id);
  entries.set(uri.toString(), entry);
  const job = writes.then(async () => {
    const existing = await locations(), old = existing.find(item => item.id === id);
    const location: Location = { id, name: entry.name, path: entry.path ?? entry.name, platform: Fs.getPlatform(),
      ...(entry.capDirectory ? { capDirectory: entry.capDirectory } : {}),
      ...(opened ? { lastOpened: Date.now() } : old?.lastOpened ? { lastOpened: old.lastOpened } : {}) };
    const next = [location, ...existing.filter(item => item.id !== id)].slice(0, 40);
    await storage.set(KEY, next); records = Promise.resolve(next);
  });
  writes = job.catch(() => undefined); await job;
  return uri;
}
export const registerCodeWorkspaceLocation = (entry: FsEntry) => remember(entry);

export async function resolveCodeWorkspaceLocation(uri: vscode.Uri): Promise<FsEntry> {
  const local = entries.get(uri.toString());
  if (local) return local;
  if (uri.scheme === 'lite-folder') {
    const location = (await locations()).find(item => uriFor(item.id).toString() === uri.toString() && item.platform === Fs.getPlatform());
    if (location) {
      const handle = location.platform === 'web' ? await getWorkspaceIdentityHandle(location.id) : null;
      if (location.platform === 'web' && !handle) throw new Error('目录授权已失效，请重新选择工作区');
      const entry: FsEntry = { kind: 'directory', name: location.name, path: location.path,
        ...(location.capDirectory ? { capDirectory: location.capDirectory } : {}), ...(handle ? { webHandle: handle } : {}) };
      entries.set(uri.toString(), entry); return entry;
    }
  }
  if (uri.scheme === 'file' && Fs.getPlatform() !== 'web')
    return { kind: 'directory', name: uri.path.split('/').filter(Boolean).at(-1) ?? uri.fsPath, path: uri.fsPath };
  throw new Error('无法访问此工作区，请重新选择目录');
}
async function authorize(entry: FsEntry) {
  const handle = entry.webHandle as (FileSystemDirectoryHandle & {
    queryPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>;
    requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>;
  }) | undefined;
  if (!handle) return;
  if (await handle.queryPermission?.({ mode: 'readwrite' }) === 'granted') return;
  if (await handle.requestPermission?.({ mode: 'readwrite' }) !== 'granted') throw new Error('需要工作区目录读写授权');
}
export async function showCodeOpenDialog(options: vscode.OpenDialogOptions = {}): Promise<vscode.Uri[] | undefined> {
  if (options.canSelectFiles === true || (!options.canSelectFolders && options.canSelectFiles !== false)) {
    const { showCodeWorkspaceFileDialog } = await import('./codeFileOpenDialog');
    return showCodeWorkspaceFileDialog(options);
  }
  if (!options.canSelectFolders || options.canSelectMany)
    throw new Error('当前目录选择器支持单个工作区文件夹');
  try {
    if (Fs.getPlatform() === 'capacitor') await Fs.ensureMobilePermissions();
    const entry = await Fs.pickDirectory();
    return [await remember(entry)];
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError' || /用户取消|cancelled|canceled/i.test(String(error))) return;
    throw error;
  }
}
export function registerCodeWorkspaceOpener(open: (entry: FsEntry, assert: () => void) => Promise<void>) {
  const host = { open }; opener = host;
  return new Disposable(() => { if (opener === host) { opener = undefined; ++revision; } });
}
export async function openCodeWorkspace(uri: vscode.Uri): Promise<boolean> {
  const host = opener;
  if (!host) throw new Error('工作区宿主尚未就绪');
  const request = ++revision, store = useWorkspaceStore(), root = store.state.rootEntry, workspaceId = store.state.workspaceId;
  const assert = () => {
    if (revision !== request || opener !== host || store.state.rootEntry !== root || store.state.workspaceId !== workspaceId)
      throw new Error('工作区打开请求已失效');
  };
  const dirty = () => store.state.openFiles.filter(file => !file.webviewId && file.content !== (file.savedContent ?? file.content))
    .map(file => [file.uid, file.content, file.savedContent]);
  const baseline = JSON.stringify(dirty());
  if (dirty().length && await showCodeMessage('warning', '当前工作区有未保存的编辑，仍要打开另一个工作区吗？', { modal: true }, '打开') !== '打开') return false;
  assert();
  const entry = await resolveCodeWorkspaceLocation(uri); assert(); await authorize(entry); assert();
  if (JSON.stringify(dirty()) !== baseline) throw new Error('等待期间编辑内容已变化，请保存后重新打开工作区');
  // The UI host checks this guard immediately before publishing its prepared tree/root.
  await host.open(entry, () => { assert(); if (JSON.stringify(dirty()) !== baseline) throw new Error('编辑内容已变化，请重新打开工作区'); });
  await remember(entry, true);
  return true;
}
export async function pickCodeWorkspace(): Promise<void> {
  const [uri] = await showCodeOpenDialog({ canSelectFiles: false, canSelectFolders: true }) ?? [];
  if (uri) await openCodeWorkspace(uri);
}
export async function showCodeRecentWorkspaces(): Promise<void> {
  const items = (await locations()).filter(item => item.platform === Fs.getPlatform() && item.lastOpened)
    .sort((a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0))
    .map(item => ({ label: item.name, description: item.path, uri: uriFor(item.id) }));
  const selected = await showCodeQuickPick(items, { title: '最近打开的工作区' });
  if (selected && !Array.isArray(selected)) await openCodeWorkspace(selected.uri);
}
