import JSON5 from 'json5';
import Fs, { type FsEntry } from 'src/services/filesystem';
import {
  CHARACTER_GALLERY_CSV,
  CHARACTER_GALLERY_JSON5,
  CHARACTER_GALLERY_MARKDOWN,
  REGEX_PATTERNS_JSON5,
  SENSITIVE_WORDS_JSON5,
  VOCABULARY_JSON5,
} from './projectTemplates';

export const PROJECT_MARKDOWN_FILE = 'anhproject.md';
export const PROJECT_JSON5_FILE = 'project-config.json5';

export const DEFAULT_LIBRARY_TARGETS = {
  rolesFile: 'novel-helper/character-gallery.json5',
  sensitiveWordsFile: 'novel-helper/sensitive-words.json5',
  vocabularyFile: 'novel-helper/vocabulary.json5',
  regexPatternsFile: 'novel-helper/regex-patterns.json5',
} as const;

export const DEFAULT_RESOURCE_KEYWORDS = {
  characterFileKeywords: ['character-gallery', 'character', 'role', 'roles', '角色', '人物'],
  sensitiveWordsFileKeywords: ['sensitive-words', 'sensitive', '敏感词'],
  vocabularyFileKeywords: ['vocabulary', 'vocab', '词汇', '词庫', '词库', '术语'],
  regexFileKeywords: ['regex-patterns', 'regex', '正则', '正則', '正则表达式', '正則表達式'],
} as const;

export type ProjectKeywordKey = keyof typeof DEFAULT_RESOURCE_KEYWORDS;
export type ProjectLibraryTargetKey = keyof typeof DEFAULT_LIBRARY_TARGETS;

export interface AnhProjectConfig {
  name: string;
  description: string;
  author: string;
  uuid: string;
  cover: string;
  summary: string;
  tags: string[];
  characterFileKeywords: string[];
  sensitiveWordsFileKeywords: string[];
  vocabularyFileKeywords: string[];
  regexFileKeywords: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectJson5Config {
  rolesFile?: string;
  sensitiveWordsFile?: string;
  vocabularyFile?: string;
  regexPatternsFile?: string;
  defaultRoleLookupKeys: string[];
  extendedLookupKeyPrefixes: string[];
  characterFileKeywords: string[];
  sensitiveWordsFileKeywords: string[];
  vocabularyFileKeywords: string[];
  regexFileKeywords: string[];
  extra: Record<string, unknown>;
}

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

export interface InitializeProjectInput {
  projectName: string;
  projectDescription?: string;
  projectAuthor?: string;
  projectSummary?: string;
  projectTags?: string[];
  rolesFile?: string;
  sensitiveWordsFile?: string;
  vocabularyFile?: string;
  regexPatternsFile?: string;
  defaultRoleLookupKeys?: string[];
  extendedLookupKeyPrefixes?: string[];
  characterFileKeywords?: string[];
  sensitiveWordsFileKeywords?: string[];
  vocabularyFileKeywords?: string[];
  regexFileKeywords?: string[];
  createStructure?: boolean;
  writingStatsMode?: 'ignore' | 'track';
  ignoreHistory?: boolean;
  wcIgnoreVscode?: boolean;
  wcIgnoreOutOfInsights?: boolean;
}

const KEYWORD_SECTIONS: Record<ProjectKeywordKey, string[]> = {
  characterFileKeywords: ['角色文件关键词', '角色关键词', 'characterfilekeywords'],
  sensitiveWordsFileKeywords: ['敏感词文件关键词', '敏感词关键词', 'sensitivewordsfilekeywords'],
  vocabularyFileKeywords: ['词汇文件关键词', '术语文件关键词', 'vocabularyfilekeywords'],
  regexFileKeywords: ['正则文件关键词', '正则表达式文件关键词', 'regexfilekeywords'],
};

const RESOURCE_EXTENSIONS = ['.json5', '.txt', '.md', '.csv', '.toml'];
const ALL_RESOURCE_KEYWORDS = Object.values(DEFAULT_RESOURCE_KEYWORDS).flat();

function normalizeRelativePath(value: string): string {
  const normalized = value.trim().replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || parts.some((part) => part === '..')) {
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

async function ensureProjectDirectory(root: FsEntry, parts: string[]): Promise<FsEntry> {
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
  options: { onlyIfMissing?: boolean } = {},
): Promise<FsEntry> {
  const normalized = normalizeRelativePath(relativePath);
  const parts = normalized.split('/');
  const name = parts.pop();
  if (!name) throw new Error(`无效的文件路径: ${relativePath}`);
  if (options.onlyIfMissing) {
    const existing = await resolveProjectEntry(root, normalized);
    if (existing) return existing;
  }
  const dir = await ensureProjectDirectory(root, parts);
  return Fs.writeText(dir, name, content);
}

export function normalizeStringList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return Array.from(
    new Set(
      items
        .flatMap((item) => (typeof item === 'string' ? item.split(/[\r\n\t,，;；、]+/u) : []))
        .map((item) => item.trim())
        .filter((item) => item && !item.startsWith('//')),
    ),
  );
}

function validDate(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function sectionMap(content: string): Map<string, string> {
  const sections = new Map<string, string>();
  let current = '';
  let buffer: string[] = [];
  const flush = () => {
    if (current) sections.set(current.toLowerCase(), buffer.join('\n').trim());
  };
  for (const line of content.split(/\r?\n/u)) {
    const match = /^##\s+(.+)$/u.exec(line.trim());
    if (match) {
      flush();
      current = match[1]?.trim() ?? '';
      buffer = [];
    } else if (current && line.trim()) {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

function firstSection(sections: Map<string, string>, aliases: string[]): string | undefined {
  for (const alias of aliases) {
    const value = sections.get(alias.toLowerCase());
    if (value !== undefined) return value;
  }
  return undefined;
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
  const sections = sectionMap(content);
  const keyword = (key: ProjectKeywordKey) =>
    normalizeStringList(firstSection(sections, KEYWORD_SECTIONS[key]));
  return {
    name: firstSection(sections, ['项目名称', 'name']) || '未命名项目',
    description: firstSection(sections, ['项目描述', 'description']) || '',
    author: firstSection(sections, ['作者', 'author']) || '作者',
    uuid: firstSection(sections, ['项目UUID', '项目标识', 'uuid']) || createUuid(),
    cover: firstSection(sections, ['封面', 'cover']) || '',
    summary: firstSection(sections, ['项目简介', '简介', 'summary']) || '',
    tags: normalizeStringList(firstSection(sections, ['标签', 'tags'])),
    characterFileKeywords: keyword('characterFileKeywords'),
    sensitiveWordsFileKeywords: keyword('sensitiveWordsFileKeywords'),
    vocabularyFileKeywords: keyword('vocabularyFileKeywords'),
    regexFileKeywords: keyword('regexFileKeywords'),
    createdAt: validDate(firstSection(sections, ['创建时间', 'created']), now),
    updatedAt: validDate(firstSection(sections, ['更新时间', 'updated']), now),
  };
}

export function renderAnhProject(config: AnhProjectConfig): string {
  const keyword = (values: string[]) => values.join(', ');
  return `# ${config.name}\n\n## 项目名称\n${config.name}\n\n## 项目描述\n${config.description}\n\n## 作者\n${config.author}\n\n## 项目UUID\n${config.uuid}\n\n## 封面\n${config.cover}\n\n## 项目简介\n${config.summary}\n\n## 标签\n${config.tags.join(', ')}\n\n## 角色文件关键词\n${keyword(config.characterFileKeywords)}\n\n## 敏感词文件关键词\n${keyword(config.sensitiveWordsFileKeywords)}\n\n## 词汇文件关键词\n${keyword(config.vocabularyFileKeywords)}\n\n## 正则文件关键词\n${keyword(config.regexFileKeywords)}\n\n## 创建时间\n${config.createdAt.toISOString()}\n\n## 更新时间\n${config.updatedAt.toISOString()}\n`;
}

export function parseProjectJson5(content: string): ProjectJson5Config {
  const parsed: unknown = JSON5.parse(content);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('project-config.json5 顶层必须是对象');
  }
  const record = parsed as Record<string, unknown>;
  const pathValue = (key: ProjectLibraryTargetKey) =>
    typeof record[key] === 'string' && record[key].trim()
      ? record[key].trim().replace(/\\/gu, '/')
      : undefined;
  const known = new Set<string>([
    ...Object.keys(DEFAULT_LIBRARY_TARGETS),
    'defaultRoleLookupKeys',
    'extendedLookupKeyPrefixes',
    ...Object.keys(DEFAULT_RESOURCE_KEYWORDS),
  ]);
  const rolesFile = pathValue('rolesFile');
  const sensitiveWordsFile = pathValue('sensitiveWordsFile');
  const vocabularyFile = pathValue('vocabularyFile');
  const regexPatternsFile = pathValue('regexPatternsFile');
  return {
    ...(rolesFile ? { rolesFile } : {}),
    ...(sensitiveWordsFile ? { sensitiveWordsFile } : {}),
    ...(vocabularyFile ? { vocabularyFile } : {}),
    ...(regexPatternsFile ? { regexPatternsFile } : {}),
    defaultRoleLookupKeys: normalizeStringList(record.defaultRoleLookupKeys),
    extendedLookupKeyPrefixes: normalizeStringList(record.extendedLookupKeyPrefixes).map((item) =>
      item.toLowerCase(),
    ),
    characterFileKeywords: normalizeStringList(record.characterFileKeywords),
    sensitiveWordsFileKeywords: normalizeStringList(record.sensitiveWordsFileKeywords),
    vocabularyFileKeywords: normalizeStringList(record.vocabularyFileKeywords),
    regexFileKeywords: normalizeStringList(record.regexFileKeywords),
    extra: Object.fromEntries(Object.entries(record).filter(([key]) => !known.has(key))),
  };
}

export function createEmptyProjectJson5Config(): ProjectJson5Config {
  return {
    ...DEFAULT_LIBRARY_TARGETS,
    defaultRoleLookupKeys: [],
    extendedLookupKeyPrefixes: [],
    characterFileKeywords: [],
    sensitiveWordsFileKeywords: [],
    vocabularyFileKeywords: [],
    regexFileKeywords: [],
    extra: {},
  };
}

function quoteJson5(value: string): string {
  return `'${value.replace(/\\/gu, '/').replace(/'/gu, "\\'")}'`;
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
  const anyPackageResourceExists =
    novelHelper?.kind === 'directory' ? await scanResourceFiles(novelHelper) : false;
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

export function setIgnoreLine(content: string, line: string, enabled: boolean): string {
  const lines = content.split(/\r?\n/u).filter((existing) => existing.trim() !== line);
  if (enabled) lines.push(line);
  return `${lines.filter((value, index, all) => value.trim() || index < all.length - 1).join('\n').trimEnd()}\n`;
}

export async function initializeCodeProject(
  root: FsEntry,
  input: InitializeProjectInput,
): Promise<CodeProjectStatus> {
  const now = new Date();
  const existingMarkdown = await readProjectText(root, PROJECT_MARKDOWN_FILE);
  const existing = existingMarkdown === null ? null : parseAnhProject(existingMarkdown, now);
  const project: AnhProjectConfig = {
    name: input.projectName.trim() || root.name || '未命名项目',
    description: input.projectDescription?.trim() || '这是一个小说项目',
    author: input.projectAuthor?.trim() || '作者',
    uuid: existing?.uuid || createUuid(),
    cover: existing?.cover || '',
    summary: input.projectSummary?.trim() || '项目简介',
    tags: input.projectTags?.length ? normalizeStringList(input.projectTags) : ['小说', '创作'],
    characterFileKeywords: existing?.characterFileKeywords || [],
    sensitiveWordsFileKeywords: existing?.sensitiveWordsFileKeywords || [],
    vocabularyFileKeywords: existing?.vocabularyFileKeywords || [],
    regexFileKeywords: existing?.regexFileKeywords || [],
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await writeProjectText(root, PROJECT_MARKDOWN_FILE, renderAnhProject(project));

  const existingJson5 = await readProjectText(root, PROJECT_JSON5_FILE);
  const projectJson5: ProjectJson5Config = {
    rolesFile: input.rolesFile?.trim() || DEFAULT_LIBRARY_TARGETS.rolesFile,
    sensitiveWordsFile:
      input.sensitiveWordsFile?.trim() || DEFAULT_LIBRARY_TARGETS.sensitiveWordsFile,
    vocabularyFile: input.vocabularyFile?.trim() || DEFAULT_LIBRARY_TARGETS.vocabularyFile,
    regexPatternsFile: input.regexPatternsFile?.trim() || DEFAULT_LIBRARY_TARGETS.regexPatternsFile,
    defaultRoleLookupKeys: normalizeStringList(input.defaultRoleLookupKeys),
    extendedLookupKeyPrefixes: normalizeStringList(input.extendedLookupKeyPrefixes),
    characterFileKeywords: normalizeStringList(input.characterFileKeywords),
    sensitiveWordsFileKeywords: normalizeStringList(input.sensitiveWordsFileKeywords),
    vocabularyFileKeywords: normalizeStringList(input.vocabularyFileKeywords),
    regexFileKeywords: normalizeStringList(input.regexFileKeywords),
    extra: {},
  };
  if (existingJson5 === null) {
    await writeProjectText(root, PROJECT_JSON5_FILE, renderProjectJson5(projectJson5), {
      onlyIfMissing: true,
    });
  }

  if (input.createStructure !== false) {
    const rolesTarget = projectJson5.rolesFile || DEFAULT_LIBRARY_TARGETS.rolesFile;
    const roleStem = rolesTarget.replace(/\.[^/.]+$/u, '');
    await writeProjectText(root, DEFAULT_LIBRARY_TARGETS.rolesFile, CHARACTER_GALLERY_JSON5, {
      onlyIfMissing: true,
    });
    await writeProjectText(root, 'novel-helper/character-gallery.csv', CHARACTER_GALLERY_CSV, {
      onlyIfMissing: true,
    });
    await writeProjectText(root, `${roleStem}.md`, CHARACTER_GALLERY_MARKDOWN, {
      onlyIfMissing: true,
    });
    await writeProjectText(
      root,
      DEFAULT_LIBRARY_TARGETS.sensitiveWordsFile,
      SENSITIVE_WORDS_JSON5,
      { onlyIfMissing: true },
    );
    await writeProjectText(root, DEFAULT_LIBRARY_TARGETS.vocabularyFile, VOCABULARY_JSON5, {
      onlyIfMissing: true,
    });
    await writeProjectText(root, DEFAULT_LIBRARY_TARGETS.regexPatternsFile, REGEX_PATTERNS_JSON5, {
      onlyIfMissing: true,
    });
  }

  const gitignore = (await readProjectText(root, '.gitignore')) || '';
  let nextGitignore = setIgnoreLine(
    gitignore,
    'novel-helper/.anh-fsdb/',
    input.writingStatsMode !== 'track',
  );
  nextGitignore = setIgnoreLine(nextGitignore, '.history/', input.ignoreHistory !== false);
  await writeProjectText(root, '.gitignore', nextGitignore);

  const wcignore = (await readProjectText(root, '.wcignore')) || '';
  let nextWcignore = setIgnoreLine(wcignore, '.vscode/', input.wcIgnoreVscode !== false);
  nextWcignore = setIgnoreLine(
    nextWcignore,
    '.out-of-code-insights/',
    input.wcIgnoreOutOfInsights !== false,
  );
  await writeProjectText(root, '.wcignore', nextWcignore);

  return getCodeProjectStatus(root);
}
