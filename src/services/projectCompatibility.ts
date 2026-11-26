import JSON5 from 'json5';
import {
  DEFAULT_PROJECT_KEYWORD_CONFIG, DEFAULT_LIBRARY_TARGETS, PROJECT_MARKDOWN_FILE, PROJECT_JSON5_FILE,
  prepareProjectInitialization, commitProjectInitialization, renderProjectMarkdown, parseProjectMarkdown,
  type InitializeProjectInput, type ProjectInitializationPlan, type ProjectMetadata, type ParsedProjectJson5Config,
  parseProjectJson5Text as parseProjectJson5, createDefaultProjectJson5Config as createEmptyProjectJson5Config,
} from '@anh/compat-core';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { withWorkspaceMutation } from './workspaceMutation';

export { DEFAULT_LIBRARY_TARGETS, PROJECT_MARKDOWN_FILE, PROJECT_JSON5_FILE, setIgnoreLine } from '@anh/compat-core';
export type { InitializeProjectInput } from '@anh/compat-core';

export const DEFAULT_RESOURCE_KEYWORDS = DEFAULT_PROJECT_KEYWORD_CONFIG;

export type ProjectKeywordKey = keyof typeof DEFAULT_RESOURCE_KEYWORDS;
export type ProjectLibraryTargetKey = keyof typeof DEFAULT_LIBRARY_TARGETS;

export type AnhProjectConfig = ProjectMetadata;

export type ProjectJson5Config = ParsedProjectJson5Config;
export { parseProjectJson5, createEmptyProjectJson5Config };
export { normalizeKeywordList as normalizeStringList } from '@anh/compat-core';

export interface CodeProjectStatus {
  hasWorkspace: boolean;
  configExists: boolean;
  keywordConfigExists: boolean;
  novelHelperExists: boolean;
  anyConfiguredExists: boolean;
  anyPackageResourceExists: boolean;
  initialized: boolean;
  missing: Array<'workspace' | 'anhproject.md' | 'project-config.json5' | 'resourceFiles'>;
  project: AnhProjectConfig | null;
  projectJson5: ProjectJson5Config;
  parseError?: string;
}

const RESOURCE_EXTENSIONS = ['.json5', '.txt', '.md', '.csv', '.toml'];
const ALL_RESOURCE_KEYWORDS = Object.values(DEFAULT_RESOURCE_KEYWORDS).flat();

function normalizeRelativePath(value: string): string {
  const normalized = value.trim().replace(/\\/gu, '/').replace(/\/+$/gu, '');
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized) || parts.some((part) => part === '..' || part === '.')) {
    throw new Error(`无效的项目相对路径: ${value}`);
  }
  return parts.join('/');
}

async function findChild(dir: FsEntry, name: string): Promise<FsEntry | null> {
  return (await Fs.list(dir)).find((entry) => entry.name === name) ?? null;
}

export async function resolveProjectEntry(root: FsEntry, relativePath: string): Promise<FsEntry | null> {
  const parts = normalizeRelativePath(relativePath).split('/');
  let current = root;
  for (const [index, part] of parts.entries()) {
    const child = await findChild(current, part);
    if (!child) return null;
    if (index < parts.length - 1 && child.kind !== 'directory') return null;
    current = child;
  }
  return current;
}

export async function ensureProjectDirectory(root: FsEntry, parts: string[]): Promise<FsEntry> {
  let current = root;
  for (const part of parts) {
    const child = await findChild(current, part);
    if (child && child.kind !== 'directory') {
      throw new Error(`${part} 已存在且不是目录`);
    }
    current = child ?? (await Fs.mkdir(current, part));
  }
  return current;
}

export async function readProjectText(root: FsEntry, relativePath: string): Promise<string | null> {
  const entry = await resolveProjectEntry(root, relativePath);
  if (!entry || entry.kind !== 'file') return null;
  return Fs.readText(entry);
}

export async function writeProjectText(
  root: FsEntry,
  relativePath: string,
  content: string,
  options: { onlyIfMissing?: boolean; assertCurrent?: () => void } = {},
): Promise<FsEntry> {
  options.assertCurrent?.();
  const normalized = normalizeRelativePath(relativePath);
  const parts = normalized.split('/');
  const name = parts.pop();
  if (!name) throw new Error(`无效的文件路径: ${relativePath}`);
  if (options.onlyIfMissing) {
    const existing = await resolveProjectEntry(root, normalized);
    if (existing) return existing;
  }
  const dir = await ensureProjectDirectory(root, parts);
  options.assertCurrent?.();
  return Fs.writeText(dir, name, content);
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/gu, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function parseAnhProject(content: string, now = new Date()): AnhProjectConfig {
  return parseProjectMarkdown(content, { createUuid, now });
}

export function renderAnhProject(config: AnhProjectConfig): string {
  return renderProjectMarkdown(config);
}

function quoteJson5(value: string): string {
  return JSON.stringify(value);
}

function renderJson5Array(values: string[]): string {
  if (!values.length) return '[]';
  return `[\n${values.map((value) => `    ${quoteJson5(value)},`).join('\n')}\n  ]`;
}

export function renderProjectJson5(config: ProjectJson5Config): string {
  const extraLines = Object.entries(config.extra).map(
    ([key, value]) => `  ${JSON.stringify(key)}: ${JSON5.stringify(value)},`,
  );
  return [
    '{',
    '  // 项目级资源文件目标路径（相对于工作区根目录）',
    `  rolesFile: ${quoteJson5(config.rolesFile || DEFAULT_LIBRARY_TARGETS.rolesFile)},`,
    `  sensitiveWordsFile: ${quoteJson5(config.sensitiveWordsFile || DEFAULT_LIBRARY_TARGETS.sensitiveWordsFile)},`,
    `  vocabularyFile: ${quoteJson5(config.vocabularyFile || DEFAULT_LIBRARY_TARGETS.vocabularyFile)},`,
    `  regexPatternsFile: ${quoteJson5(config.regexPatternsFile || DEFAULT_LIBRARY_TARGETS.regexPatternsFile)},`,
    '',
    '  // 新建角色时默认补齐的索引键字段',
    `  defaultRoleLookupKeys: ${renderJson5Array(config.defaultRoleLookupKeys)},`,
    '',
    '  // 扩展索引键家族前缀',
    `  extendedLookupKeyPrefixes: ${renderJson5Array(config.extendedLookupKeyPrefixes)},`,
    `  resourceDiscovery: ${quoteJson5(config.resourceDiscovery)},`,
    `  autoDiscovery: ${JSON.stringify(config.autoDiscovery)},`,
    `  includes: ${JSON5.stringify(config.includes)},`,
    `  excludes: ${JSON5.stringify(config.excludes)},`,
    '',
    `  characterFileKeywords: ${renderJson5Array(config.characterFileKeywords)},`,
    `  sensitiveWordsFileKeywords: ${renderJson5Array(config.sensitiveWordsFileKeywords)},`,
    `  vocabularyFileKeywords: ${renderJson5Array(config.vocabularyFileKeywords)},`,
    `  regexFileKeywords: ${renderJson5Array(config.regexFileKeywords)},`,
    ...extraLines,
    '}',
    '',
  ].join('\n');
}

async function scanResourceFiles(dir: FsEntry): Promise<boolean> {
  for (const entry of await Fs.list(dir)) {
    if (entry.kind === 'directory') {
      if (entry.name === 'outline' || entry.name === '.anh-fsdb') continue;
      if (await scanResourceFiles(entry)) return true;
      continue;
    }
    const lower = entry.name.toLowerCase();
    if (
      RESOURCE_EXTENSIONS.some((extension) => lower.endsWith(extension)) &&
      ALL_RESOURCE_KEYWORDS.some((keyword) => lower.includes(keyword.toLowerCase()))
    ) {
      return true;
    }
  }
  return false;
}

export async function getCodeProjectStatus(root: FsEntry | null): Promise<CodeProjectStatus> {
  if (!root) {
    return {
      hasWorkspace: false,
      configExists: false,
      keywordConfigExists: false,
      novelHelperExists: false,
      anyConfiguredExists: false,
      anyPackageResourceExists: false,
      initialized: false,
      missing: ['workspace'],
      project: null,
      projectJson5: createEmptyProjectJson5Config(),
    };
  }
  const [markdown, json5Text, novelHelper] = await Promise.all([
    readProjectText(root, PROJECT_MARKDOWN_FILE),
    readProjectText(root, PROJECT_JSON5_FILE),
    resolveProjectEntry(root, 'novel-helper'),
  ]);
  let projectJson5 = createEmptyProjectJson5Config();
  let parseError: string | undefined;
  if (json5Text !== null) {
    try {
      projectJson5 = parseProjectJson5(json5Text);
    } catch (error) {
      parseError = error instanceof Error ? error.message : String(error);
    }
  }
  const targets = (Object.keys(DEFAULT_LIBRARY_TARGETS) as ProjectLibraryTargetKey[]).map(
    (key) => projectJson5[key] || DEFAULT_LIBRARY_TARGETS[key],
  );
  const configured = await Promise.all(targets.map((target) => resolveProjectEntry(root, target)));
  const anyConfiguredExists = configured.some((entry) => entry?.kind === 'file');
  let anyPackageResourceExists =
    novelHelper?.kind === 'directory' ? await scanResourceFiles(novelHelper) : false;
  if (!parseError && !anyConfiguredExists && !anyPackageResourceExists) {
    try {
      const { readRoleResources } = await import('./roleResourceDiscovery');
      anyPackageResourceExists = (await readRoleResources(root)).files.length > 0;
    } catch (cause) {
      parseError = cause instanceof Error ? cause.message : String(cause);
    }
  }
  const missing: CodeProjectStatus['missing'] = [];
  if (markdown === null) missing.push('anhproject.md');
  if (json5Text === null) missing.push('project-config.json5');
  if (!anyConfiguredExists && !anyPackageResourceExists) missing.push('resourceFiles');
  return {
    hasWorkspace: true,
    configExists: markdown !== null,
    keywordConfigExists: json5Text !== null,
    novelHelperExists: novelHelper?.kind === 'directory',
    anyConfiguredExists,
    anyPackageResourceExists,
    initialized: missing.length === 0 && !parseError,
    missing,
    project: markdown === null ? null : parseAnhProject(markdown),
    projectJson5,
    ...(parseError ? { parseError } : {}),
  };
}

/** The Code-owned initialization plan; hosts only provide filesystem and editor guards. */
export async function initializeCodeProject(
  root: FsEntry,
  input: InitializeProjectInput,
  options: {
    assertCurrent?: () => void;
    apply?: (plan: ProjectInitializationPlan) => Promise<void>;
  } = {},
): Promise<CodeProjectStatus> {
  const assert = () => options.assertCurrent?.();
  const run = async () => {
    assert();
    const plan = await prepareProjectInitialization(input, {
      workspaceName: root.name,
      createUuid,
      read: (path) => readProjectText(root, path),
    });
    assert();
    if (options.apply) await options.apply(plan);
    else await commitProjectInitialization(plan, {
      read: (path) => readProjectText(root, path),
      write: async (path, content) => { await writeProjectText(root, path, content); },
      remove: async (path) => {
        const entry = await resolveProjectEntry(root, path);
        const parent = path.includes('/')
          ? await resolveProjectEntry(root, path.slice(0, path.lastIndexOf('/')))
          : root;
        if (entry && parent) await Fs.remove(entry, parent);
      },
      assertCurrent: assert,
    });
    assert();
    const status = await getCodeProjectStatus(root);
    assert();
    return status;
  };
  // Editor hosts apply under their own captured, dirty-buffer-aware workspace transaction.
  return options.apply ? run() : withWorkspaceMutation(run);
}
