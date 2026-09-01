import Fs, { type FsEntry } from 'src/services/filesystem';
import { readProjectText, resolveProjectEntry, writeProjectText } from './projectCompatibility';

export type NotesOutlineMode = 'tracked' | 'free' | 'notes';

export const CODE_NOTES_PATHS = {
  tracked: 'novel-helper/outline',
  free: 'novel-helper/free-outline',
  notes: 'novel-helper/notes',
} as const satisfies Record<NotesOutlineMode, string>;

export const TRACKED_PACKAGE_FILE_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.txt',
  '.csv',
  '.json',
  '.json5',
  '.ojson',
  '.ojson5',
  '.rjson',
  '.rjson5',
  '.tjson5',
  '.toml',
]);

const INTERNAL_SEGMENTS = new Set([
  '.anh-fsdb',
  'comments',
  'dashboard',
  'free-outline',
  'notes',
  'outline',
  'scripts',
  'templates',
  'typo',
]);

const ROOT_IGNORES = new Set(['.git', '.vscode', 'node_modules', 'out', 'dist', 'target']);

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

function extension(name: string): string {
  const index = name.lastIndexOf('.');
  return index < 0 ? '' : name.slice(index).toLowerCase();
}

function stem(name: string): string {
  const ext = extension(name);
  return ext ? name.slice(0, -ext.length) : name;
}

function replaceInvalidNameCharacters(value: string): string {
  return [...value]
    .map((character) => (character.charCodeAt(0) < 32 || /[<>:"/\\|?*]/u.test(character) ? '-' : character))
    .join('');
}

export function sanitizeMarkdownName(value: string): string {
  const trimmed = value.trim();
  const basename = trimmed.split(/[/\\]/u).filter(Boolean).pop() || '';
  const safe = replaceInvalidNameCharacters(basename);
  if (!safe) return '未命名.md';
  return safe.toLowerCase().endsWith('.md') ? safe : `${safe}.md`;
}

export function sanitizeFolderName(value: string): string {
  const basename = value.trim().split(/[/\\]/u).filter(Boolean).pop() || '';
  return replaceInvalidNameCharacters(basename) || '新建文件夹';
}

export function getTrackedOutlineRelativePath(
  sourceRelativePath: string,
  isDirectory: boolean,
): string | null {
  const relative = posixPath(sourceRelativePath);
  if (!relative || relative === '..' || relative.startsWith('../')) return null;
  if (isDirectory) {
    const key = relative.split('/').filter(Boolean).pop() || 'root';
    return `${relative}/${key}_dir_outline.md`;
  }
  const parts = relative.split('/');
  const fileName = parts.pop() || '';
  parts.push(`${stem(fileName)}_outline.md`);
  return parts.join('/');
}

export function createOutlineMarkdown(sourceName: string, isDirectory: boolean): string {
  return `${isDirectory ? '# 📁目录大纲' : '# 📄文件大纲'}\n${
    isDirectory ? '目录' : '文件'
  }：${sourceName}\n\n`;
}

export function createNoteMarkdown(fileName: string): string {
  return `# ${stem(sanitizeMarkdownName(fileName))}\n\n`;
}

export type IgnoreRule = { pattern: string; enabled: boolean };

export function parseWcignore(content: string | null): IgnoreRule[] {
  return (content || '')
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({
      enabled: !line.startsWith('#') && !line.startsWith('!'),
      pattern: line.replace(/^!/u, '').trim(),
    }));
}

function wildcardExpression(pattern: string, pathAware: boolean): RegExp {
  const body = [...pattern]
    .map((character) => {
      if (character === '*') return pathAware ? '[^/]*' : '.*';
      if (character === '?') return pathAware ? '[^/]' : '.';
      return character.replace(/[.+^${}()|[\]\\]/gu, '\\$&');
    })
    .join('');
  return new RegExp(`^${body}$`, 'u');
}

export function isIgnoredTrackedPath(
  relativePath: string,
  isDirectory: boolean,
  rules: IgnoreRule[],
): boolean {
  const relative = posixPath(relativePath);
  if (!relative) return false;
  const segments = relative.split('/').filter(Boolean);
  const first = segments[0] || '';
  if (ROOT_IGNORES.has(first)) return true;
  if (relative === CODE_NOTES_PATHS.tracked || relative.startsWith(`${CODE_NOTES_PATHS.tracked}/`)) {
    return true;
  }
  if (first === 'novel-helper' && segments[1] && INTERNAL_SEGMENTS.has(segments[1])) return true;

  const basename = segments.at(-1) || '';
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const pattern = posixPath(rule.pattern);
    if (!pattern) continue;
    if (rule.pattern.replace(/\\/gu, '/').endsWith('/')) {
      if (relative.startsWith(`${pattern}/`) || basename === pattern) return true;
      continue;
    }
    const wildcard = /[*?]/u.test(pattern);
    if (pattern.includes('/')) {
      if (wildcard ? wildcardExpression(pattern, true).test(relative) : relative === pattern || relative.endsWith(`/${pattern}`)) {
        return true;
      }
    } else if (wildcard ? wildcardExpression(pattern, false).test(basename) : basename === pattern) {
      return true;
    }
  }
  return isDirectory && basename.startsWith('.');
}

function isTrackedSourceFile(relativePath: string): boolean {
  const relative = posixPath(relativePath);
  const ext = extension(relative);
  if (ext === '.md') return true;
  return relative.split('/')[0] === 'novel-helper' && TRACKED_PACKAGE_FILE_EXTENSIONS.has(ext);
}

async function resolveOrCreateDirectory(root: FsEntry, relativePath: string): Promise<FsEntry> {
  let current = root;
  for (const part of posixPath(relativePath).split('/').filter(Boolean)) {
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
): Promise<NotesOutlineNode[]> {
  const nodes: NotesOutlineNode[] = [];
  for (const entry of await Fs.list(directory)) {
    const relativePath = posixPath(`${relativeBase}/${entry.name}`);
    if (isIgnoredTrackedPath(relativePath, entry.kind === 'directory', rules)) continue;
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
      node.children = await buildTrackedTree(root, entry, relativePath, rules);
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
    return buildTrackedTree(root, root, '', rules);
  }
  const directory = await resolveOrCreateDirectory(root, CODE_NOTES_PATHS[mode]);
  return buildNotesTree(directory, CODE_NOTES_PATHS[mode], true);
}

export async function createNotesFile(
  root: FsEntry,
  mode: Exclude<NotesOutlineMode, 'tracked'>,
  name: string,
  parentRelativePath?: string,
): Promise<FsEntry> {
  const fileName = sanitizeMarkdownName(name);
  const directoryPath = parentRelativePath || CODE_NOTES_PATHS[mode];
  const existing = await resolveProjectEntry(root, `${directoryPath}/${fileName}`);
  if (existing) throw new Error(`文件已存在：${fileName}`);
  return writeProjectText(root, `${directoryPath}/${fileName}`, createNoteMarkdown(fileName));
}

export async function createNotesFolder(
  root: FsEntry,
  mode: Exclude<NotesOutlineMode, 'tracked'>,
  name: string,
  parentRelativePath?: string,
): Promise<FsEntry> {
  const folderName = sanitizeFolderName(name);
  const directory = await resolveOrCreateDirectory(root, parentRelativePath || CODE_NOTES_PATHS[mode]);
  const existing = (await Fs.list(directory)).find((entry) => entry.name === folderName);
  if (existing) throw new Error(`目录已存在：${folderName}`);
  return Fs.mkdir(directory, folderName);
}

export async function ensureTrackedOutline(
  root: FsEntry,
  sourceRelativePath: string,
  isDirectory: boolean,
): Promise<{ entry: FsEntry; relativePath: string; content: string }> {
  const outlineRelative = getTrackedOutlineRelativePath(sourceRelativePath, isDirectory);
  if (!outlineRelative) throw new Error('无法解析对应的大纲路径');
  const targetRelative = `${CODE_NOTES_PATHS.tracked}/${outlineRelative}`;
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
