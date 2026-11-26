/** Generic Code FileSystemProvider routing. Workspace file identities stay in codeWorkspace. */
import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { Disposable, EventEmitter } from '@anh/compat-core';

export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 } as const;
export const FilePermission = { Readonly: 1 } as const;
export const FileChangeType = { Changed: 1, Created: 2, Deleted: 3 } as const;
export class FileSystemError extends Error {
  constructor(message = '', readonly code = 'Unknown') { super(message); this.name = 'FileSystemError'; }
  static FileNotFound(uri: vscode.Uri | string = '') { return new FileSystemError(String(uri), 'FileNotFound'); }
  static FileExists(uri: vscode.Uri | string = '') { return new FileSystemError(String(uri), 'FileExists'); }
  static FileNotADirectory(uri: vscode.Uri | string = '') { return new FileSystemError(String(uri), 'FileNotADirectory'); }
  static FileIsADirectory(uri: vscode.Uri | string = '') { return new FileSystemError(String(uri), 'FileIsADirectory'); }
  static NoPermissions(uri: vscode.Uri | string = '') { return new FileSystemError(String(uri), 'NoPermissions'); }
  static Unavailable(uri: vscode.Uri | string = '') { return new FileSystemError(String(uri), 'Unavailable'); }
}
type Registration = {
  scheme: string;
  provider: vscode.FileSystemProvider;
  readonly: boolean;
  caseSensitive: boolean;
  active: boolean;
};
const providers = new Map<string, Registration>();
const changed = new EventEmitter<{ registration: Registration; events: readonly vscode.FileChangeEvent[] }>();
const retired = new EventEmitter<Registration>();
export const onDidChangeProviderFiles = changed.event;
export const onDidRetireFileSystem = retired.event;
export function captureFileSystem(uri: vscode.Uri) {
  const registration = providers.get(uri.scheme);
  if (!registration?.active) throw FileSystemError.Unavailable(`未注册文件系统：${uri.scheme}`);
  return registration;
}
export function assertFileSystem(registration: Registration) {
  if (!registration.active || providers.get(registration.scheme) !== registration)
    throw FileSystemError.Unavailable('文件系统提供器已卸载或替换');
}
export function registerCodeFileSystemProvider(
  scheme: string, provider: vscode.FileSystemProvider,
  options: { isCaseSensitive?: boolean; isReadonly?: boolean | vscode.MarkdownString } = {},
) {
  if (!/^[a-z][a-z\d+.-]*$/.test(scheme) || ['file', 'untitled', 'inmemory'].includes(scheme))
    throw new Error(`不可注册的文件系统协议：${scheme}`);
  if (providers.has(scheme)) throw new Error(`文件系统已注册：${scheme}`);
  const registration: Registration = { scheme, provider, readonly: !!options.isReadonly, caseSensitive: !!options.isCaseSensitive, active: true };
  const subscription = provider.onDidChangeFile(events => {
    if (!registration.active) return;
    const accepted = events.filter(event => event.uri.scheme === scheme && [1, 2, 3].includes(event.type));
    if (accepted.length) changed.fire({ registration, events: accepted });
  });
  providers.set(scheme, registration);
  return new Disposable(() => {
    if (!registration.active) return;
    registration.active = false; subscription.dispose();
    if (providers.get(scheme) === registration) providers.delete(scheme);
    retired.fire(registration);
  });
}
export function isProviderWritable(scheme: string) {
  const registration = providers.get(scheme);
  return registration ? !registration.readonly : undefined;
}
async function invoke<T>(uri: vscode.Uri, write: boolean, action: (registration: Registration) => T | Thenable<T>): Promise<T> {
  const registration = captureFileSystem(uri);
  if (write && registration.readonly) throw FileSystemError.NoPermissions(uri);
  const result = await action(registration);
  assertFileSystem(registration);
  return result;
}
export function sameProviderResource(registration: Registration, first: vscode.Uri, second: vscode.Uri, descendants = false) {
  const normalize = (value: string) => registration.caseSensitive ? value : value.toLowerCase();
  const a = normalize(first.path.replace(/\/$/, '')), b = normalize(second.path.replace(/\/$/, ''));
  return first.scheme === second.scheme && first.authority === second.authority &&
    (a === b || (descendants && b.startsWith(a + '/')));
}
async function maybeStat(uri: vscode.Uri) {
  try { return await providerFilesystem.stat(uri); }
  catch (error) { if (error instanceof Error && 'code' in error && error.code === 'FileNotFound') return undefined; throw error; }
}
export const providerFilesystem = {
  stat: (uri: vscode.Uri): Promise<vscode.FileStat> => invoke(uri, false, async registration => {
    const stat = await registration.provider.stat(uri);
    return { ...stat, ...(registration.readonly ? { permissions: FilePermission.Readonly } : {}) };
  }),
  readFile: (uri: vscode.Uri): Promise<Uint8Array> => invoke(uri, false, async registration => new Uint8Array(await registration.provider.readFile(uri))),
  readDirectory: (uri: vscode.Uri): Promise<[string, vscode.FileType][]> => invoke(uri, false, async registration =>
    (await registration.provider.readDirectory(uri)).map(([name, type]) => [name, type])),
  async createDirectory(uri: vscode.Uri): Promise<void> {
    const registration = captureFileSystem(uri);
    if (registration.readonly) throw FileSystemError.NoPermissions(uri);
    const existing = await maybeStat(uri);
    if (existing) { if (!(existing.type & FileType.Directory)) throw FileSystemError.FileNotADirectory(uri); return; }
    const parent = monaco.Uri.joinPath(uri, '..');
    if (parent.path !== uri.path) await providerFilesystem.createDirectory(parent);
    assertFileSystem(registration);
    await invoke(uri, true, current => current.provider.createDirectory(uri));
  },
  async writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void> {
    const bytes = new Uint8Array(content);
    await invoke(uri, true, registration => registration.provider.writeFile(uri, bytes, { create: true, overwrite: true }));
  },
  async createFile(uri: vscode.Uri, content: Uint8Array, overwrite: boolean): Promise<void> {
    const bytes = content.slice();
    await invoke(uri, true, registration => registration.provider.writeFile(uri, bytes, { create: true, overwrite }));
  },
  async delete(uri: vscode.Uri, options: { recursive?: boolean; useTrash?: boolean } = {}): Promise<void> {
    if (options.useTrash) throw FileSystemError.Unavailable('此文件系统未提供回收站接口');
    await invoke(uri, true, registration => registration.provider.delete(uri, { recursive: options.recursive ?? false }));
  },
  async rename(source: vscode.Uri, target: vscode.Uri, options: { overwrite?: boolean } = {}): Promise<void> {
    const registration = captureFileSystem(source);
    if (registration !== captureFileSystem(target)) throw FileSystemError.Unavailable('不能跨文件系统提供器重命名');
    await invoke(source, true, current => current.provider.rename(source, target, { overwrite: options.overwrite ?? false }));
  },
  async copy(source: vscode.Uri, target: vscode.Uri, options: { overwrite?: boolean } = {}): Promise<void> {
    const from = captureFileSystem(source), to = captureFileSystem(target);
    if (to.readonly) throw FileSystemError.NoPermissions(target);
    if (from === to && sameProviderResource(from, source, target, true)) throw FileSystemError.NoPermissions('不能将资源复制到自身或其子目录');
    if (from === to && from.provider.copy) {
      await invoke(target, true, registration => registration.provider.copy!(source, target, { overwrite: options.overwrite ?? false }));
      return;
    }
    const existing = await maybeStat(target), sourceStat = await providerFilesystem.stat(source);
    assertFileSystem(from); assertFileSystem(to);
    if (existing && !options.overwrite) throw FileSystemError.FileExists(target);
    if (sourceStat.type & FileType.Directory) {
      if (existing && !(existing.type & FileType.Directory)) throw FileSystemError.FileNotADirectory(target);
      await providerFilesystem.createDirectory(target);
      for (const [name] of await providerFilesystem.readDirectory(source)) {
        if (!name || /[/\\]/.test(name) || name === '.' || name === '..') throw FileSystemError.Unavailable('无效的提供器目录项');
        assertFileSystem(from); assertFileSystem(to);
        await providerFilesystem.copy(monaco.Uri.joinPath(source, name), monaco.Uri.joinPath(target, name), options);
      }
    } else {
      if (existing && existing.type & FileType.Directory) throw FileSystemError.FileIsADirectory(target);
      const bytes = await providerFilesystem.readFile(source);
      assertFileSystem(from); assertFileSystem(to);
      await invoke(target, true, registration => registration.provider.writeFile(target, bytes, { create: true, overwrite: options.overwrite ?? false }));
    }
    assertFileSystem(from); assertFileSystem(to);
  },
};

/** A real provider watch, with events filtered to the requested URI subtree and glob. */
export function watchProvider(uri: vscode.Uri, options: { recursive: boolean; excludes: string[] }) {
  const registration = captureFileSystem(uri);
  const watch = registration.provider.watch(uri, options);
  try { assertFileSystem(registration); } catch (error) { watch.dispose(); throw error; }
  let disposed = false;
  const retirement = retired.event(value => { if (value === registration) dispose(); });
  function dispose() { if (!disposed) { disposed = true; watch.dispose(); retirement.dispose(); } }
  return { registration, dispose };
}
