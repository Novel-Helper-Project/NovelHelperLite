import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { watch } from 'vue';
import { minimatch } from 'minimatch';
import { EventEmitter } from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';
import { useWorkspaceStore } from 'src/stores/workspace';
import { resolveProjectEntry, ensureProjectDirectory } from './projectCompatibility';
import { withWorkspaceMutation } from './workspaceMutation';
import { getMonacoDocument } from './monacoDocuments';
import { getCodeTextDocument, textDocuments, documentEvents } from './codeTextDocuments';
import { codeDocumentUri } from './codeDocumentUri';
import { createWorkspaceFileWatcher } from './codeWorkspaceWatchers';
import { performCodeWorkspaceFileOperation } from './codeWorkspaceFileOperations';
import { applyCodeWorkspaceEdit } from './codeWorkspaceEdits';
import { codeFileOperationEvents } from './codeFileOperationEvents';
import { openProviderDocument, refreshProviderDocument } from './codeProviderDocuments';
import { FileType, FileSystemError, FileChangeType, providerFilesystem, isProviderWritable, registerCodeFileSystemProvider,
  onDidChangeProviderFiles, sameProviderResource, watchProvider } from './codeFileSystems';
export { FileType, FileSystemError } from './codeFileSystems';

const store = useWorkspaceStore();
export function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  const root = store.state.rootEntry;
  return root
    ? { uri: monaco.Uri.file(root.path || root.name), name: root.name, index: 0 }
    : undefined;
}
function pathParts(uri: vscode.Uri) {
  const root = store.state.rootEntry,
    folder = workspaceFolder();
  if (!root || !folder) throw FileSystemError.Unavailable('没有打开的工作区');
  let resource = uri;
  if (uri.scheme === 'inmemory') {
    const uid = Number(/\/document\/(\d+)$/.exec(uri.path)?.[1]);
    const file = store.state.openFiles.find((file) => file.uid === uid);
    if (!file) throw FileSystemError.FileNotFound(uri);
    resource = monaco.Uri.file(file.path);
  }
  const base = folder.uri.path.replace(/\/$/, ''),
    path = resource.path;
  const insensitive = /^\/[A-Za-z]:/.test(base) || !!folder.uri.authority,
    normalize = (value: string) => (insensitive ? value.toLowerCase() : value);
  if (
    resource.scheme !== folder.uri.scheme ||
    normalize(resource.authority) !== normalize(folder.uri.authority) ||
    (normalize(path) !== normalize(base) && !normalize(path).startsWith(normalize(base) + '/'))
  )
    throw FileSystemError.NoPermissions('URI 不属于当前工作区');
  const parts = path.slice(base.length).split('/').filter(Boolean);
  if (parts.some((part) => part === '..' || part === '.'))
    throw FileSystemError.NoPermissions('不允许父目录跳转');
  return { root, parts };
}
export { pathParts as resolveCodeWorkspacePath };
export async function resolveCodeEntry(
  uri: vscode.Uri,
): Promise<{ root: FsEntry; entry: FsEntry; parent: FsEntry | null }> {
  const { root, parts } = pathParts(uri);
  const entry = parts.length ? await resolveProjectEntry(root, parts.join('/')) : root;
  if (!entry) throw FileSystemError.FileNotFound(uri);
  const parent =
    parts.length > 1
      ? await resolveProjectEntry(root, parts.slice(0, -1).join('/'))
      : parts.length
        ? root
        : null;
  return { root, entry, parent };
}
const updated = () => {
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent('workspace-files-changed'));
};
function assertRoot(root: FsEntry) {
  if (store.state.rootEntry !== root) throw FileSystemError.Unavailable('工作区已切换');
}
const workspaceFilesystem = {
  isWritableFileSystem: (scheme: string) => (scheme === 'file' ? true : undefined),
  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    const { entry } = await resolveCodeEntry(uri),
      stat = await Fs.stat(entry);
    return {
      type: (stat.kind === 'directory' ? FileType.Directory : FileType.File) | (stat.symbolicLink ? FileType.SymbolicLink : 0),
      size: stat.size ?? 0,
      mtime: stat.modified ?? 0,
      ctime: stat.modified ?? 0,
    };
  },
  async readFile(uri: vscode.Uri) {
    const workspaceId = store.state.workspaceId;
    const { root, entry } = await resolveCodeEntry(uri);
    if (entry.kind !== 'file') throw FileSystemError.FileIsADirectory(uri);
    const bytes = new Uint8Array(await (await Fs.getBlob(entry)).arrayBuffer());
    assertRoot(root);
    if (store.state.workspaceId !== workspaceId) throw FileSystemError.Unavailable('工作区已切换');
    return bytes;
  },
  async readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
    const { entry } = await resolveCodeEntry(uri);
    if (entry.kind !== 'directory') throw FileSystemError.FileNotADirectory(uri);
    return (await Fs.list(entry)).map((child) => [
      child.name,
      (child.kind === 'directory' ? FileType.Directory : FileType.File) | (child.symbolicLink ? FileType.SymbolicLink : 0),
    ]);
  },
  async createDirectory(uri: vscode.Uri) {
    const { root, parts } = pathParts(uri);
    await withWorkspaceMutation(async () => {
      assertRoot(root);
      await ensureProjectDirectory(root, parts);
      updated();
    });
  },
  async writeFile(uri: vscode.Uri, bytes: Uint8Array) {
    const { root, parts } = pathParts(uri),
      name = parts.pop();
    if (!name) throw FileSystemError.FileIsADirectory(uri);
    const snapshot = bytes.slice();
    await withWorkspaceMutation(async () => {
      assertRoot(root);
      const parent = parts.length ? await resolveProjectEntry(root, parts.join('/')) : root;
      if (!parent) throw FileSystemError.FileNotFound(uri);
      if (parent.kind !== 'directory') throw FileSystemError.FileNotADirectory(uri);
      const existing = (await Fs.list(parent)).find((entry) => entry.name === name);
      if (existing?.kind === 'directory') throw FileSystemError.FileIsADirectory(uri);
      assertRoot(root);
      const file = store.state.openFiles.find(
        (file) => monaco.Uri.file(file.path).toString() === uri.toString(),
      );
      const baseline = file?.savedContent,
        content = file?.content;
      await Fs.writeBinary(parent, name, snapshot);
      if (file && file.content === content && content === baseline) {
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(snapshot);
          file.content = text;
          store.markFileSaved(file, text);
          getMonacoDocument(file, /\.(md|markdown)$/i.test(file.name) ? 'markdown' : 'plaintext');
        } catch {
          /* Binary content has no text model representation. */
        }
      }
      updated();
    });
  },
  async delete(uri: vscode.Uri, options?: { recursive?: boolean; useTrash?: boolean }) {
    const { root, parts } = pathParts(uri);
    await performCodeWorkspaceFileOperation({ kind: 'delete', root, source: parts.join('/'), ...options });
  },
  async rename(source: vscode.Uri, target: vscode.Uri, options?: { overwrite?: boolean }) {
    const from = pathParts(source), to = pathParts(target);
    await performCodeWorkspaceFileOperation({ kind: 'rename', root: from.root, source: from.parts.join('/'), target: to.parts.join('/'), ...options });
  },
  async copy(source: vscode.Uri, target: vscode.Uri, options?: { overwrite?: boolean }) {
    const from = pathParts(source), to = pathParts(target);
    await performCodeWorkspaceFileOperation({ kind: 'copy', root: from.root, source: from.parts.join('/'), target: to.parts.join('/'), ...options });
  },
};
function filesystemUri(uri: vscode.Uri) {
  if (uri.scheme !== 'inmemory') return uri;
  const uid = Number(/\/document\/(\d+)$/.exec(uri.path)?.[1]);
  const file = store.state.openFiles.find(file => file.uid === uid);
  return file ? codeDocumentUri(file) : uri;
}
export const codeFilesystem = {
  isWritableFileSystem: (scheme: string) => scheme === 'file' ? true : isProviderWritable(scheme),
  stat: (uri: vscode.Uri) => { uri = filesystemUri(uri); return uri.scheme === 'file' ? workspaceFilesystem.stat(uri) : providerFilesystem.stat(uri); },
  readFile: (uri: vscode.Uri) => { uri = filesystemUri(uri); return uri.scheme === 'file' ? workspaceFilesystem.readFile(uri) : providerFilesystem.readFile(uri); },
  readDirectory: (uri: vscode.Uri) => { uri = filesystemUri(uri); return uri.scheme === 'file' ? workspaceFilesystem.readDirectory(uri) : providerFilesystem.readDirectory(uri); },
  createDirectory: (uri: vscode.Uri) => { uri = filesystemUri(uri); return uri.scheme === 'file' ? workspaceFilesystem.createDirectory(uri) : providerFilesystem.createDirectory(uri); },
  writeFile: (uri: vscode.Uri, bytes: Uint8Array) => { uri = filesystemUri(uri); return uri.scheme === 'file' ? workspaceFilesystem.writeFile(uri, bytes) : providerFilesystem.writeFile(uri, bytes); },
  delete: (uri: vscode.Uri, options?: { recursive?: boolean; useTrash?: boolean }) => { uri = filesystemUri(uri); return uri.scheme === 'file' ? workspaceFilesystem.delete(uri, options) : providerFilesystem.delete(uri, options); },
  rename: (source: vscode.Uri, target: vscode.Uri, options?: { overwrite?: boolean }) => source.scheme === 'file' || target.scheme === 'file'
    ? workspaceFilesystem.rename(source, target, options) : providerFilesystem.rename(source, target, options),
  copy: (source: vscode.Uri, target: vscode.Uri, options?: { overwrite?: boolean }) => source.scheme === 'file' || target.scheme === 'file'
    ? workspaceFilesystem.copy(source, target, options) : providerFilesystem.copy(source, target, options),
};

function createProviderWatcher(pattern: vscode.GlobPattern, ignoreCreate = false, ignoreChange = false, ignoreDelete = false): vscode.FileSystemWatcher {
  const base = typeof pattern === 'string' ? workspaceFolder()?.uri : pattern.baseUri;
  const glob = typeof pattern === 'string' ? pattern : pattern.pattern;
  if (!base) return createWorkspaceFileWatcher(null, [], glob, ignoreCreate, ignoreChange, ignoreDelete);
  if (base.scheme === 'file') {
    const { root, parts } = pathParts(base);
    const folder = workspaceFolder()!.uri.path.replace(/\/$/, '');
    const relativeGlob = typeof pattern === 'string' && glob.startsWith(folder + '/') ? glob.slice(folder.length + 1) : glob;
    return createWorkspaceFileWatcher(root, parts, relativeGlob, ignoreCreate, ignoreChange, ignoreDelete);
  }
  const watching = watchProvider(base, { recursive: glob.includes('**'), excludes: [] });
  const created = new EventEmitter<vscode.Uri>(), changed = new EventEmitter<vscode.Uri>(), deleted = new EventEmitter<vscode.Uri>();
  const subscription = onDidChangeProviderFiles(({ registration, events }) => {
    if (registration !== watching.registration) return;
    for (const event of events) {
      if (!sameProviderResource(registration, base, event.uri, true)) continue;
      const relative = event.uri.path.slice(base.path.replace(/\/$/, '').length).replace(/^\//, '');
      if (!minimatch(relative, glob, { dot: true, nocase: !registration.caseSensitive })) continue;
      if (Number(event.type) === FileChangeType.Created && !ignoreCreate) created.fire(event.uri);
      if (Number(event.type) === FileChangeType.Changed && !ignoreChange) changed.fire(event.uri);
      if (Number(event.type) === FileChangeType.Deleted && !ignoreDelete) deleted.fire(event.uri);
    }
  });
  return { ignoreCreateEvents: ignoreCreate, ignoreChangeEvents: ignoreChange, ignoreDeleteEvents: ignoreDelete,
    onDidCreate: created.event, onDidChange: changed.event, onDidDelete: deleted.event,
    dispose() { subscription.dispose(); watching.dispose(); created.dispose(); changed.dispose(); deleted.dispose(); } };
}
let untitled = 1;
export async function openCodeTextDocument(
  resource?: string | vscode.Uri | { language?: string; content?: string },
): Promise<vscode.TextDocument> {
  const uri =
    typeof resource === 'string'
      ? monaco.Uri.file(resource)
      : resource && 'scheme' in resource
        ? resource
        : undefined;
  let file = uri
    ? store.state.openFiles.find(
        (file) =>
          codeDocumentUri(file).toString() === uri.toString() || getMonacoDocumentUri(file.uid) === uri.toString(),
      )
    : undefined;
  if (file?.webviewId) throw FileSystemError.Unavailable('A webview panel is not a TextDocument');
  if (file?.resourceUri) await refreshProviderDocument(file);
  if (!file && uri && !['file', 'inmemory'].includes(uri.scheme)) {
    file = await openProviderDocument(uri);
  }
  if (!file && uri) {
    const { root, entry } = await resolveCodeEntry(uri);
    if (entry.kind !== 'file') throw FileSystemError.FileIsADirectory(uri);
    const text = await Fs.readText(entry);
    if (store.state.rootEntry !== root) throw FileSystemError.Unavailable('工作区已切换');
    file =
      store.loadDocument({
        path: entry.path || uri.path,
        name: entry.name,
        content: text,
        savedContent: text,
        fsEntry: entry,
        workspaceRoot: root,
        handle: entry.webHandle?.kind === 'file' ? entry.webHandle : null,
      }) ?? undefined;
  }
  if (!file) {
    const options =
      resource && typeof resource === 'object' && !('scheme' in resource) ? resource : {};
    const path = `untitled:Untitled-${untitled++}`;
    file =
      store.loadDocument({
        path,
        name: path.slice(9),
        content: options.content ?? '',
        savedContent: '',
      }) ?? undefined;
  }
  if (!file) throw FileSystemError.Unavailable('无法打开文档');
  const language =
    resource && typeof resource === 'object' && 'language' in resource
      ? resource.language
      : undefined;
  const model = getMonacoDocument(
    file,
    language || (/\.typ$/i.test(file.name) ? 'typst' : /\.(md|markdown)$/i.test(file.name) ? 'markdown' : 'plaintext'),
  );
  return getCodeTextDocument(
    () => store.state.openFiles.find((candidate) => candidate.uid === file.uid) ?? file,
    model,
  );
}
const getMonacoDocumentUri = (uid: number) => `inmemory://anh/document/${uid}`;
export class RelativePattern {
  readonly baseUri: vscode.Uri;
  readonly base: string;
  constructor(
    base: vscode.WorkspaceFolder | vscode.Uri | string,
    readonly pattern: string,
  ) {
    this.baseUri =
      typeof base === 'string' ? monaco.Uri.file(base) : 'uri' in base ? base.uri : base;
    this.base = this.baseUri.fsPath;
  }
}
const folderChanges = new EventEmitter<vscode.WorkspaceFoldersChangeEvent>();
watch(
  [() => store.state.rootEntry, () => store.state.workspaceId],
  ([root], [previous]) => {
    const folder = (entry: FsEntry): vscode.WorkspaceFolder => ({
      uri: monaco.Uri.file(entry.path || entry.name),
      name: entry.name,
      index: 0,
    });
    folderChanges.fire({
      added: root ? [folder(root)] : [],
      removed: previous ? [folder(previous)] : [],
    });
  },
  // A leave/return in one tick must still retire in-flight extension requests.
  { flush: 'sync' },
);
export const workspaceApi = {
  fs: codeFilesystem,
  registerFileSystemProvider: registerCodeFileSystemProvider,
  createFileSystemWatcher: createProviderWatcher,
  ...documentEvents,
  ...codeFileOperationEvents,
  get workspaceFolders() {
    const folder = workspaceFolder();
    return folder ? [folder] : undefined;
  },
  get name() {
    return workspaceFolder()?.name;
  },
  get isTrusted() {
    return true;
  },
  get textDocuments() {
    return textDocuments();
  },
  openTextDocument: openCodeTextDocument,
  async saveAll(includeUntitled = false) {
    const documents = textDocuments().filter(
      (document) => document.isDirty && (includeUntitled || !document.isUntitled),
    );
    const results = await Promise.all(documents.map((document) => document.save()));
    return results.every(Boolean);
  },
  applyEdit: applyCodeWorkspaceEdit,
  onDidChangeWorkspaceFolders: folderChanges.event,
  getWorkspaceFolder: (uri: vscode.Uri) => {
    try {
      pathParts(uri);
      return workspaceFolder();
    } catch {
      return undefined;
    }
  },
  asRelativePath: (uri: vscode.Uri | string, includeWorkspaceFolder = false) => {
    try {
      const relative = pathParts(typeof uri === 'string' ? monaco.Uri.file(uri) : uri).parts.join('/');
      return includeWorkspaceFolder ? `${workspaceFolder()!.name}/${relative}` : relative;
    } catch {
      return typeof uri === 'string' ? uri : uri.fsPath;
    }
  },
  async findFiles(
    include: vscode.GlobPattern,
    exclude?: vscode.GlobPattern | null,
    maxResults = Infinity,
    token?: vscode.CancellationToken,
  ): Promise<vscode.Uri[]> {
    const root = store.state.rootEntry,
      folder = workspaceFolder();
    if (!root || !folder || maxResults <= 0) return [];
    const includePattern = typeof include === 'string' ? include : include.pattern;
    const base = typeof include === 'string' ? '' : pathParts(include.baseUri).parts.join('/');
    const excludePattern =
      exclude === null
        ? ''
        : typeof exclude === 'string'
          ? exclude
          : (exclude?.pattern ?? '**/.git/**');
    const excludeBase =
      exclude && typeof exclude !== 'string' ? pathParts(exclude.baseUri).parts.join('/') : '';
    const result: vscode.Uri[] = [],
      queue = [{ entry: root, path: '' }];
    while (queue.length && result.length < maxResults && !token?.isCancellationRequested) {
      const current = queue.shift()!;
      const children = await Fs.list(current.entry);
      assertRoot(root);
      for (const child of children) {
        if (token?.isCancellationRequested) break;
        const path = current.path ? `${current.path}/${child.name}` : child.name;
        if (
          excludePattern &&
          (!excludeBase || path.startsWith(excludeBase + '/')) &&
          minimatch(excludeBase ? path.slice(excludeBase.length + 1) : path, excludePattern, {
            dot: true,
          })
        )
          continue;
        if (child.kind === 'directory') queue.push({ entry: child, path });
        else if (
          (!base || path.startsWith(base + '/')) &&
          minimatch(base ? path.slice(base.length + 1) : path, includePattern, { dot: true })
        )
          result.push(monaco.Uri.joinPath(folder.uri, path));
        if (result.length >= maxResults) break;
      }
    }
    return result;
  },
};
