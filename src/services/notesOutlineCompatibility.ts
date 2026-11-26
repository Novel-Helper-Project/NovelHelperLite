import { withWorkspaceMutation, type WorkspaceMutationToken } from './workspaceMutation';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { codeConfiguration } from './codeConfiguration';
import { readProjectText, resolveProjectEntry, writeProjectText } from './projectCompatibility';

import {
  CODE_NOTES_PATHS,
  safeWorkspaceRelativePath as safeRelativePath,
  sanitizeMarkdownName,
  sanitizeFolderName,
  getTrackedOutlineRelativePath,
  createOutlineMarkdown,
  createNoteMarkdown,
  parseOutlineWcignore as parseWcignore,
  isIgnoredTrackedPath,
  isTrackedSourceFile,
  type NotesOutlineMode,
  type OutlineIgnoreRule as IgnoreRule,
} from '@anh/compat-core';
export {
  CODE_NOTES_PATHS,
  TRACKED_PACKAGE_FILE_EXTENSIONS,
  sanitizeMarkdownName,
  sanitizeFolderName,
  getTrackedOutlineRelativePath,
  createOutlineMarkdown,
  createNoteMarkdown,
  parseOutlineWcignore as parseWcignore,
  isIgnoredTrackedPath,
  type NotesOutlineMode,
  type OutlineIgnoreRule as IgnoreRule,
} from '@anh/compat-core';

export type NotesOutlineNode = {
  id: string;
  label: string;
  kind: 'file' | 'directory';
  entry: FsEntry;
  parent?: FsEntry;
  relativePath: string;
  children?: NotesOutlineNode[];
};

function posixPath(value: string): string {
  return value.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

function noteParent(mode: 'notes' | 'free', value?: string): string {
  const base = CODE_NOTES_PATHS[mode];
  if (value === '') throw new Error('目标不在便签或自由大纲目录内');
  const path = safeRelativePath(value ?? base);
  if (path !== base && !path.startsWith(`${base}/`))
    throw new Error('目标不在便签或自由大纲目录内');
  return path;
}

function extension(name: string): string {
  const index = name.lastIndexOf('.');
  return index < 0 ? '' : name.slice(index).toLowerCase();
}

async function resolveOrCreateDirectory(root: FsEntry, relativePath: string): Promise<FsEntry> {
  let current = root;
  for (const part of safeRelativePath(relativePath).split('/').filter(Boolean)) {
    const existing = (await Fs.list(current)).find((entry) => entry.name === part);
    if (existing && existing.kind !== 'directory') throw new Error(`${part} 已存在且不是目录`);
    current = existing || (await Fs.mkdir(current, part));
  }
  return current;
}

async function buildNotesTree(
  directory: FsEntry,
  relativeBase: string,
  markdownOnly: boolean,
): Promise<NotesOutlineNode[]> {
  const children = await Fs.list(directory);
  const nodes: NotesOutlineNode[] = [];
  for (const entry of children) {
    const relativePath = posixPath(`${relativeBase}/${entry.name}`);
    if (entry.kind === 'directory') {
      nodes.push({
        id: relativePath,
        label: entry.name,
        kind: 'directory',
        entry,
        parent: directory,
        relativePath,
        children: await buildNotesTree(entry, relativePath, markdownOnly),
      });
    } else if (!markdownOnly || extension(entry.name) === '.md') {
      nodes.push({
        id: relativePath,
        label: entry.name,
        kind: 'file',
        entry,
        parent: directory,
        relativePath,
      });
    }
  }
  return nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.label.localeCompare(b.label, 'zh-CN');
  });
}

async function buildTrackedTree(
  root: FsEntry,
  directory: FsEntry,
  relativeBase: string,
  rules: IgnoreRule[],
  outlinePath: string,
): Promise<NotesOutlineNode[]> {
  const nodes: NotesOutlineNode[] = [];
  for (const entry of await Fs.list(directory)) {
    const relativePath = posixPath(`${relativeBase}/${entry.name}`);
    if (relativePath === outlinePath || relativePath.startsWith(`${outlinePath}/`)) continue;
    if (isIgnoredTrackedPath(relativePath, entry.kind === 'directory', rules, outlinePath))
      continue;
    if (entry.kind === 'file' && !isTrackedSourceFile(relativePath)) continue;
    const node: NotesOutlineNode = {
      id: relativePath,
      label: entry.name,
      kind: entry.kind,
      entry,
      parent: directory,
      relativePath,
    };
    if (entry.kind === 'directory') {
      node.children = await buildTrackedTree(root, entry, relativePath, rules, outlinePath);
    }
    nodes.push(node);
  }
  return nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.label.localeCompare(b.label, 'zh-CN');
  });
}

export async function loadNotesOutlineTree(
  root: FsEntry,
  mode: NotesOutlineMode,
): Promise<NotesOutlineNode[]> {
  if (mode === 'tracked') {
    const rules = parseWcignore(await readProjectText(root, '.wcignore'));
    return buildTrackedTree(root, root, '', rules, await getOutlineRootPath(root));
  }
  const directory = await resolveProjectEntry(root, CODE_NOTES_PATHS[mode]);
  if (!directory) return [];
  if (directory.kind !== 'directory') throw new Error('便签或大纲路径不是目录');
  return buildNotesTree(directory, CODE_NOTES_PATHS[mode], true);
}

async function unlockedCreateNotesFile(
  root: FsEntry,
  mode: Exclude<NotesOutlineMode, 'tracked'>,
  name: string,
  parentRelativePath?: string,
): Promise<FsEntry> {
  const fileName = sanitizeMarkdownName(name);
  const directoryPath = noteParent(mode, parentRelativePath);
  const existing = await resolveProjectEntry(root, `${directoryPath}/${fileName}`);
  if (existing) throw Object.assign(new Error(`文件已存在：${fileName}`), { code: 'FileExists' });
  return writeProjectText(root, `${directoryPath}/${fileName}`, createNoteMarkdown(fileName));
}

async function unlockedCreateNotesFolder(
  root: FsEntry,
  mode: Exclude<NotesOutlineMode, 'tracked'>,
  name: string,
  parentRelativePath?: string,
): Promise<FsEntry> {
  const folderName = sanitizeFolderName(name);
  const directory = await resolveOrCreateDirectory(root, noteParent(mode, parentRelativePath));
  const existing = (await Fs.list(directory)).find((entry) => entry.name === folderName);
  if (existing) throw Object.assign(new Error(`目录已存在：${folderName}`), { code: 'FileExists' });
  return Fs.mkdir(directory, folderName);
}

async function unlockedEnsureTrackedOutline(
  root: FsEntry,
  sourceRelativePath: string,
  isDirectory: boolean,
): Promise<{ entry: FsEntry; relativePath: string; content: string }> {
  const outlineRelative = getTrackedOutlineRelativePath(sourceRelativePath, isDirectory);
  if (!outlineRelative) throw new Error('无法解析对应的大纲路径');
  const targetRelative = `${await getOutlineRootPath(root)}/${outlineRelative}`;
  let entry = await resolveProjectEntry(root, targetRelative);
  if (!entry) {
    const name = sourceRelativePath.split('/').filter(Boolean).pop() || 'root';
    entry = await writeProjectText(root, targetRelative, createOutlineMarkdown(name, isDirectory), {
      onlyIfMissing: true,
    });
  }
  if (entry.kind !== 'file') throw new Error('大纲目标不是文件');
  return { entry, relativePath: targetRelative, content: await Fs.readText(entry) };
}

export async function getOutlineRootPath(root: FsEntry): Promise<string> {
  await codeConfiguration.load(root);
  const configured = codeConfiguration.getConfiguration('AndreaNovelHelper', { root }).get<string>('outlinePath', CODE_NOTES_PATHS.tracked);
  if (typeof configured !== 'string' || !configured.trim()) return CODE_NOTES_PATHS.tracked;
  try {
    return safeRelativePath(configured);
  } catch {
    throw new Error(
      'Code 大纲路径位于工作区之外，Lite 无法访问；请在 Code 中设置为工作区内的相对路径',
    );
  }
}

export function createNotesFile(
  root: FsEntry,
  mode: 'notes' | 'free',
  name: string,
  parent?: string,
  token?: WorkspaceMutationToken,
): ReturnType<typeof unlockedCreateNotesFile> {
  return withWorkspaceMutation(() => unlockedCreateNotesFile(root, mode, name, parent), token);
}

export function createNotesFolder(
  root: FsEntry,
  mode: 'notes' | 'free',
  name: string,
  parent?: string,
  token?: WorkspaceMutationToken,
): ReturnType<typeof unlockedCreateNotesFolder> {
  return withWorkspaceMutation(() => unlockedCreateNotesFolder(root, mode, name, parent), token);
}

export function ensureTrackedOutline(
  root: FsEntry,
  path: string,
  isDirectory: boolean,
  token?: WorkspaceMutationToken,
): ReturnType<typeof unlockedEnsureTrackedOutline> {
  return withWorkspaceMutation(() => unlockedEnsureTrackedOutline(root, path, isDirectory), token);
}
