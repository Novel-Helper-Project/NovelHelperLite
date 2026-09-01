import JSON5 from 'json5';
import Fs, { type FsEntry } from 'src/services/filesystem';
import {
  DEFAULT_LIBRARY_TARGETS,
  parseProjectJson5,
  readProjectText,
  resolveProjectEntry,
} from './projectCompatibility';

export type Role = {
  name: string;
  type: string;
  uuid?: string;
  affiliation?: string;
  aliases?: string[];
  description?: string;
  color?: string;
  backgroundColor?: string;
  wordSegmentFilter?: boolean;
  packagePath?: string;
  sourcePath?: string;
  regex?: string;
  regexFlags?: string;
  priority?: number;
  fixes?: string[];
  style?: Record<string, unknown>;
  [key: string]: unknown;
};

export type ResourceKind = 'role' | 'relationship' | 'timeline' | 'unknown';

export type ParsedResource = {
  kind: ResourceKind;
  roles: Role[];
  value?: unknown;
  format: 'json5' | 'markdown' | 'text' | 'delimited' | 'toml';
  delimiter?: string;
};

const FIELD_ALIASES: Record<string, string> = {
  name: 'name',
  名称: 'name',
  角色: 'name',
  人物: 'name',
  type: 'type',
  类型: 'type',
  uuid: 'uuid',
  id: 'uuid',
  description: 'description',
  desc: 'description',
  描述: 'description',
  简介: 'description',
  affiliation: 'affiliation',
  从属: 'affiliation',
  阵营: 'affiliation',
  势力: 'affiliation',
  alias: 'aliases',
  aliases: 'aliases',
  别名: 'aliases',
  别称: 'aliases',
  fixes: 'fixes',
  fixs: 'fixes',
  fix: 'fixes',
  replacements: 'fixes',
  replacement: 'fixes',
  修复: 'fixes',
  替换: 'fixes',
  color: 'color',
  颜色: 'color',
  backgroundcolor: 'backgroundColor',
  背景色: 'backgroundColor',
  regex: 'regex',
  pattern: 'regex',
  正则: 'regex',
  regexflags: 'regexFlags',
  flags: 'regexFlags',
  flag: 'regexFlags',
  正则标志: 'regexFlags',
  priority: 'priority',
  优先级: 'priority',
  wordsegmentfilter: 'wordSegmentFilter',
  分词过滤: 'wordSegmentFilter',
  extend: 'extends',
  extends: 'extends',
  继承自: 'extends',
  derived: 'derivedFrom',
  derivedfrom: 'derivedFrom',
  派生自: 'derivedFrom',
  includes: 'includes',
  composedof: 'composedOf',
  组合角色: 'composedOf',
  uses: 'uses',
  引用角色: 'uses',
};

export const LOOKUP_KEY_PREFIXES = [
  'lookupkeys',
  'lookupkey',
  'searchkeys',
  'searchkey',
  'querykeys',
  'querykey',
  'indexkeys',
  'indexkey',
  'matchkeys',
  'matchkey',
  'keywords',
  'keyword',
  '查询键',
  '查询词',
  '检索键',
  '检索词',
  '索引键',
  '索引词',
  '反查键',
  '反查词',
  '关键词',
  '关键字',
] as const;

const LIST_FIELDS = new Set(['aliases', 'fixes', 'extends', 'derivedFrom', 'includes', 'composedOf', 'uses']);
const BOOLEAN_FIELDS = new Set(['wordSegmentFilter', 'bold', 'italic', 'underline', 'strikethrough']);
const NUMBER_FIELDS = new Set(['priority']);
const META_KEYS = new Set(['metadata', 'config', 'settings', 'relationships', 'events']);
const KNOWN_FIELD_NAMES = new Set(Object.values(FIELD_ALIASES));

type ResourceKeywords = {
  character: string[];
  sensitive: string[];
  vocabulary: string[];
  regex: string[];
};

function normalizeFieldName(value: string): string {
  const trimmed = value.trim();
  const normalized = trimmed.toLowerCase().replace(/[\s_-]+/gu, '');
  return FIELD_ALIASES[normalized] || FIELD_ALIASES[trimmed] || trimmed;
}

function splitValues(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value];
  const values = raw
    .flatMap((item) => (typeof item === 'string' ? item.split(/[\r\n\t,，;；、]+/u) : item == null ? [] : [String(item)]))
    .map((item) => item.trim().replace(/^[-*+]\s*/u, ''))
    .filter(Boolean);
  return uniqueNfc(values);
}

export function uniqueNfc(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.normalize('NFC');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function isLookupKeyFamily(key: string, extendedPrefixes: readonly string[] = []): boolean {
  const normalized = key.trim().toLowerCase();
  return [...LOOKUP_KEY_PREFIXES, ...extendedPrefixes].some(
    (prefix) => normalized === prefix.toLowerCase() || normalized.startsWith(prefix.toLowerCase()),
  );
}

export function getRoleLookupKeys(role: Role, extendedPrefixes: readonly string[] = []): string[] {
  return uniqueNfc(
    Object.entries(role)
      .filter(([key]) => isLookupKeyFamily(key, extendedPrefixes))
      .flatMap(([, value]) => splitValues(value)),
  );
}

export function getRoleMatchKeys(role: Role, extendedPrefixes: readonly string[] = []): string[] {
  return uniqueNfc([
    role.name,
    ...(role.aliases || []),
    ...(role.fixes || []),
    ...getRoleLookupKeys(role, extendedPrefixes),
  ]);
}

function normalizeFieldValue(key: string, value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (LIST_FIELDS.has(key) || isLookupKeyFamily(key)) return splitValues(value);
  if (BOOLEAN_FIELDS.has(key)) {
    if (typeof value === 'string') return /^(true|1|yes|是|启用)$/iu.test(value.trim());
    return Boolean(value);
  }
  if (NUMBER_FIELDS.has(key)) {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  }
  return value;
}

function normalizeRole(
  input: unknown,
  fallbackType: string,
  sourcePath: string,
  packagePath: string,
  fallbackName?: string,
): Role | null {
  if (typeof input === 'string') {
    const name = input.trim();
    return name ? { name, type: fallbackType, sourcePath, packagePath } : null;
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(source)) {
    const key = normalizeFieldName(rawKey);
    const normalized = normalizeFieldValue(key, value);
    if (normalized !== undefined) output[key] = normalized;
  }
  const name = (typeof output.name === 'string' ? output.name : fallbackName || '').trim();
  if (!name) return null;
  output.name = name;
  output.type = typeof output.type === 'string' ? output.type : fallbackType;
  output.sourcePath = sourcePath;
  output.packagePath = packagePath;
  if (output.aliases) output.aliases = splitValues(output.aliases);
  if (output.fixes) output.fixes = splitValues(output.fixes);
  return output as Role;
}

function jsonRoleCandidates(value: unknown): Array<{ value: unknown; fallbackName?: string }> {
  if (Array.isArray(value)) return value.map((item) => ({ value: item }));
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  for (const key of ['roles', 'characters', 'items', 'nodes']) {
    if (Array.isArray(record[key])) return flattenRoleTree(record[key] as unknown[]);
  }
  if (typeof record.name === 'string') return [{ value: record }];
  return Object.entries(record)
    .filter(([key, item]) => !META_KEYS.has(key.toLowerCase()) && item && typeof item === 'object')
    .flatMap(([name, item]) => {
      if (Array.isArray(item)) return flattenRoleTree(item);
      return [{ value: item, fallbackName: name }];
    });
}

function flattenRoleTree(items: unknown[]): Array<{ value: unknown; fallbackName?: string }> {
  const result: Array<{ value: unknown; fallbackName?: string }> = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      result.push({ value: item });
      continue;
    }
    const record = item as Record<string, unknown>;
    const childKeys = ['children', 'nodes', 'items', 'roles', 'characters'];
    const children = childKeys.flatMap((key) => (Array.isArray(record[key]) ? (record[key] as unknown[]) : []));
    const own = Object.fromEntries(Object.entries(record).filter(([key]) => !childKeys.includes(key)));
    if (typeof own.name === 'string' || typeof own.type === 'string' || typeof own.uuid === 'string') {
      result.push({ value: own });
    }
    if (children.length) result.push(...flattenRoleTree(children));
  }
  return result;
}

function parseJson5Resource(
  content: string,
  fileName: string,
  fallbackType: string,
  sourcePath: string,
  packagePath: string,
): ParsedResource {
  const value: unknown = content.trim() ? JSON5.parse(content) : [];
  const lower = fileName.toLowerCase();
  if (/\.rjson5?$/u.test(lower)) return { kind: 'relationship', roles: [], value, format: 'json5' };
  if (lower.endsWith('.tjson5')) return { kind: 'timeline', roles: [], value, format: 'json5' };
  const roles = jsonRoleCandidates(value)
    .map((candidate) => normalizeRole(candidate.value, fallbackType, sourcePath, packagePath, candidate.fallbackName))
    .filter((role): role is Role => !!role);
  return { kind: 'role', roles, value, format: 'json5' };
}

function stripMarkdown(value: string): string {
  return value
    .replace(/^\s*(?:[-*+]\s+|\d+[.)、]\s+)/u, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/[*_`~]/gu, '')
    .trim();
}

function parseMarkdownResource(
  content: string,
  fallbackType: string,
  sourcePath: string,
  packagePath: string,
): ParsedResource {
  const lines = content.split(/\r?\n/u);
  const headings = lines.flatMap((line, index) => {
    const match = /^(#{1,6})\s+(.+)$/u.exec(line.trim());
    return match ? [{ index, level: match[1]?.length || 1, text: match[2]?.trim() || '' }] : [];
  });
  const roles: Role[] = [];
  for (let headingIndex = 0; headingIndex < headings.length; headingIndex += 1) {
    const heading = headings[headingIndex];
    if (!heading) continue;
    const next = headings[headingIndex + 1];
    const hasField = headings.slice(headingIndex + 1).some(
      (candidate) =>
        candidate.level === heading.level + 1 &&
        candidate.index < (headings.find((item) => item.index > heading.index && item.level <= heading.level)?.index ?? lines.length) &&
        (KNOWN_FIELD_NAMES.has(normalizeFieldName(candidate.text)) || isLookupKeyFamily(candidate.text)),
    );
    const simpleRole = !next || next.level <= heading.level;
    if (!hasField && !(fallbackType !== '角色' && simpleRole)) continue;
    const end = headings.find((candidate) => candidate.index > heading.index && candidate.level <= heading.level)?.index ?? lines.length;
    const raw: Record<string, unknown> = { name: stripMarkdown(heading.text), type: fallbackType };
    let cursor = heading.index + 1;
    const direct: string[] = [];
    while (cursor < end) {
      const fieldMatch = /^(#{1,6})\s+(.+)$/u.exec(lines[cursor]?.trim() || '');
      if (fieldMatch && fieldMatch[1]?.length === heading.level + 1) {
        const key = normalizeFieldName(fieldMatch[2] || '');
        const fieldEnd = headings.find(
          (candidate) => candidate.index > cursor && candidate.level <= heading.level + 1,
        )?.index ?? end;
        const fieldValue = lines.slice(cursor + 1, Math.min(fieldEnd, end)).join('\n').trim();
        raw[key] = normalizeFieldValue(key, LIST_FIELDS.has(key) || isLookupKeyFamily(key) ? splitValues(fieldValue) : stripMarkdown(fieldValue));
        cursor = fieldEnd;
      } else {
        if ((lines[cursor] || '').trim()) direct.push(lines[cursor] || '');
        cursor += 1;
      }
    }
    if (direct.length && !raw.description) raw.description = direct.join('\n').trim();
    const role = normalizeRole(raw, fallbackType, sourcePath, packagePath);
    if (role) roles.push(role);
  }
  return { kind: 'role', roles, format: 'markdown' };
}

function parseTextResource(
  content: string,
  fallbackType: string,
  sourcePath: string,
  packagePath: string,
): ParsedResource {
  const roles = content
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('//'))
    .map((line) => line.replace(/\s+(?:#|\/\/).*$/u, '').trim())
    .map((name) => normalizeRole(name, fallbackType, sourcePath, packagePath))
    .filter((role): role is Role => !!role);
  return { kind: 'role', roles, format: 'text' };
}

function parseDelimitedRows(content: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index] || '';
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else cell += character;
    } else if (character === '"') quoted = true;
    else if (character === delimiter) {
      row.push(cell);
      cell = '';
    } else if (character === '\n') {
      row.push(cell.replace(/\r$/u, ''));
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += character;
  }
  row.push(cell.replace(/\r$/u, ''));
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function detectDelimiter(content: string): string {
  const first = content.split(/\r?\n/u).find((line) => line.trim()) || '';
  return ['\t', ',', ';'].sort((a, b) => first.split(b).length - first.split(a).length)[0] || ',';
}

function parseDelimitedResource(
  content: string,
  fallbackType: string,
  sourcePath: string,
  packagePath: string,
): ParsedResource {
  const delimiter = detectDelimiter(content);
  const rows = parseDelimitedRows(content, delimiter);
  if (!rows.length) return { kind: 'role', roles: [], format: 'delimited', delimiter };
  const first = rows[0] || [];
  const hasHeader = first.some((value) => {
    const normalized = normalizeFieldName(value);
    return KNOWN_FIELD_NAMES.has(normalized) || isLookupKeyFamily(value);
  });
  const headers = hasHeader ? first : ['name', ...first.slice(1).map((_, index) => `lookupKeys_column${index + 2}`)];
  const body = hasHeader ? rows.slice(1) : rows;
  const roles = body
    .map((row) => {
      const raw: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        const key = normalizeFieldName(header) || `lookupKeys_column${index + 1}`;
        raw[key] = row[index]?.trim() || '';
      });
      return normalizeRole(raw, fallbackType, sourcePath, packagePath);
    })
    .filter((role): role is Role => !!role);
  return { kind: 'role', roles, format: 'delimited', delimiter };
}

function parseTomlValue(value: string): unknown {
  const trimmed = value.trim().replace(/\s+#.*$/u, '');
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).replace(/\\n/gu, '\n').replace(/\\t/gu, '\t').replace(/\\"/gu, '"');
  }
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return parseDelimitedRows(trimmed.slice(1, -1), ',')[0]?.map((item) => parseTomlValue(item)) || [];
  }
  if (/^(true|false)$/iu.test(trimmed)) return trimmed.toLowerCase() === 'true';
  if (/^-?\d+(?:\.\d+)?$/u.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function parseTomlResource(
  content: string,
  fallbackType: string,
  sourcePath: string,
  packagePath: string,
): ParsedResource {
  const records: Record<string, unknown>[] = [];
  let current: Record<string, unknown> | null = null;
  for (const line of content.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const table = /^\[\[(?:roles|characters)\]\]$/iu.exec(trimmed);
    if (table) {
      current = {};
      records.push(current);
      continue;
    }
    const namedTable = /^\[([^\]]+)\]$/u.exec(trimmed);
    if (namedTable) {
      current = { name: namedTable[1] };
      records.push(current);
      continue;
    }
    const pair = /^([^=]+?)\s*=\s*(.+)$/u.exec(trimmed);
    if (pair) {
      current ||= {};
      if (!records.includes(current)) records.push(current);
      current[pair[1]?.trim() || ''] = parseTomlValue(pair[2] || '');
    }
  }
  const roles = records
    .map((record) => normalizeRole(record, fallbackType, sourcePath, packagePath))
    .filter((role): role is Role => !!role);
  return { kind: 'role', roles, format: 'toml' };
}

export function parseRoleResource(
  content: string,
  fileName: string,
  fallbackType = '角色',
  sourcePath = fileName,
  packagePath = '',
): ParsedResource {
  const lower = fileName.toLowerCase();
  if (/\.(?:json5?|ojson5?|rjson5?|tjson5)$/u.test(lower)) {
    return parseJson5Resource(content, fileName, fallbackType, sourcePath, packagePath);
  }
  if (/\.md|\.markdown$/u.test(lower)) return parseMarkdownResource(content, fallbackType, sourcePath, packagePath);
  if (/\.csv|\.tsv$/u.test(lower)) return parseDelimitedResource(content, fallbackType, sourcePath, packagePath);
  if (lower.endsWith('.toml')) return parseTomlResource(content, fallbackType, sourcePath, packagePath);
  return parseTextResource(content, fallbackType, sourcePath, packagePath);
}

function mergeRole(base: Role, addition: Role): Role {
  const merged: Role = { ...addition, ...base };
  merged.aliases = uniqueNfc([
    ...(base.aliases || []),
    ...(addition.aliases || []),
    ...(addition.name !== base.name ? [addition.name] : []),
  ]).filter((value) => value !== base.name);
  merged.fixes = uniqueNfc([...(base.fixes || []), ...(addition.fixes || [])]);
  if (base.priority !== undefined || addition.priority !== undefined) {
    merged.priority = Math.min(base.priority ?? 999, addition.priority ?? 999);
  }
  if (base.style || addition.style) merged.style = { ...(addition.style || {}), ...(base.style || {}) };
  return merged;
}

function referenceValues(role: Role): string[] {
  return ['extends', 'extend', 'derivedFrom', 'includes', 'composedOf', 'uses'].flatMap((key) => splitValues(role[key]));
}

export function mergeAndResolveRoles(input: Role[]): Role[] {
  const roles: Role[] = [];
  const uuidMap = new Map<string, number>();
  for (const role of input) {
    const index = role.uuid ? uuidMap.get(role.uuid) : undefined;
    if (index === undefined) {
      roles.push({ ...role });
      if (role.uuid) uuidMap.set(role.uuid, roles.length - 1);
    } else {
      const existing = roles[index];
      if (existing) roles[index] = mergeRole(existing, role);
    }
  }
  const byKey = new Map<string, Role>();
  for (const role of roles) {
    byKey.set(role.name.normalize('NFC'), role);
    if (role.uuid) byKey.set(role.uuid, role);
    for (const alias of role.aliases || []) byKey.set(alias.normalize('NFC'), role);
  }
  const resolving = new Set<Role>();
  const resolved = new Map<Role, Role>();
  const resolve = (role: Role): Role => {
    const ready = resolved.get(role);
    if (ready) return ready;
    if (resolving.has(role)) return role;
    resolving.add(role);
    let output = { ...role };
    for (const reference of referenceValues(role)) {
      const parent = byKey.get(reference.normalize('NFC'));
      if (parent && parent !== role) output = mergeRole(output, resolve(parent));
    }
    resolving.delete(role);
    resolved.set(role, output);
    return output;
  };
  return roles.map(resolve);
}

function fallbackTypeFromName(name: string, keywords: ResourceKeywords): string {
  const lower = name.toLowerCase();
  if (keywords.sensitive.some((keyword) => lower.includes(keyword.toLowerCase()))) return '敏感词';
  if (keywords.vocabulary.some((keyword) => lower.includes(keyword.toLowerCase()))) return '词汇';
  if (keywords.regex.some((keyword) => lower.includes(keyword.toLowerCase()))) return '正则表达式';
  return '角色';
}

function isRoleCandidate(name: string, content: string, keywords: ResourceKeywords): boolean {
  const lower = name.toLowerCase();
  if (/\.rjson5?$|\.tjson5$/u.test(lower)) return false;
  if (/\.ojson5?$/u.test(lower)) return true;
  if (!/\.(?:json5|md|markdown|txt|csv|tsv|toml)$/u.test(lower)) return false;
  if (Object.values(keywords).flat().some((keyword) => lower.includes(keyword.toLowerCase()))) return true;
  if (/\.(?:csv|tsv)$/u.test(lower)) return /(?:^|[,;\t])(?:name|名称|角色|人物)(?:[,;\t]|$)/iu.test(content.split(/\r?\n/u)[0] || '');
  if (/\.md|\.markdown$/u.test(lower)) return /^#{1,4}\s+.+[\s\S]*^#{2,6}\s+(?:描述|别名|类型|颜色|description|alias|type|color)\b/imu.test(content);
  return false;
}

export async function loadRoleLibrary(root: FsEntry): Promise<Role[]> {
  const configText = await readProjectText(root, 'project-config.json5');
  const config = configText ? parseProjectJson5(configText) : null;
  const keywords: ResourceKeywords = {
    character: config?.characterFileKeywords.length ? config.characterFileKeywords : ['character-gallery', 'character', 'role', 'roles', '角色', '人物'],
    sensitive: config?.sensitiveWordsFileKeywords.length ? config.sensitiveWordsFileKeywords : ['sensitive', '敏感词'],
    vocabulary: config?.vocabularyFileKeywords.length ? config.vocabularyFileKeywords : ['vocabulary', 'vocab', '词汇', '术语'],
    regex: config?.regexFileKeywords.length ? config.regexFileKeywords : ['regex', '正则'],
  };
  const explicit = new Set([
    config?.rolesFile || DEFAULT_LIBRARY_TARGETS.rolesFile,
    config?.sensitiveWordsFile || DEFAULT_LIBRARY_TARGETS.sensitiveWordsFile,
    config?.vocabularyFile || DEFAULT_LIBRARY_TARGETS.vocabularyFile,
    config?.regexPatternsFile || DEFAULT_LIBRARY_TARGETS.regexPatternsFile,
  ]);
  const output: Role[] = [];
  const visited = new Set<string>();
  for (const relative of explicit) {
    const entry = await resolveProjectEntry(root, relative);
    if (!entry || entry.kind !== 'file') continue;
    const content = await Fs.readText(entry).catch(() => '');
    const fallbackType = fallbackTypeFromName(entry.name, keywords);
    const packagePath = relative.split('/').slice(1, -1).join('/');
    output.push(
      ...parseRoleResource(content, entry.name, fallbackType, entry.path || relative, packagePath).roles,
    );
    visited.add(relative);
  }
  const visit = async (directory: FsEntry, relativeBase: string) => {
    for (const entry of await Fs.list(directory)) {
      const relative = `${relativeBase}/${entry.name}`.replace(/^\/+|\\/gu, '/');
      if (entry.name === '.git' || entry.name === '.anh-fsdb' || entry.name === 'outline') continue;
      if (entry.kind === 'directory') {
        await visit(entry, relative);
        continue;
      }
      const content = await Fs.readText(entry).catch(() => '');
      if (visited.has(relative) || (!explicit.has(relative) && !isRoleCandidate(entry.name, content, keywords))) continue;
      const fallbackType = fallbackTypeFromName(entry.name, keywords);
      const packagePath = relative.split('/').slice(1, -1).join('/');
      const parsed = parseRoleResource(content, entry.name, fallbackType, entry.path || relative, packagePath);
      output.push(...parsed.roles);
      visited.add(relative);
    }
  };
  const novelHelper = (await Fs.list(root)).find((entry) => entry.name === 'novel-helper' && entry.kind === 'directory');
  if (novelHelper) await visit(novelHelper, 'novel-helper');
  return mergeAndResolveRoles(output);
}
