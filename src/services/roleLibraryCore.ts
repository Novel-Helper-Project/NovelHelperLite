import JSON5 from 'json5';
import {
  parseJsonRoleData, parseMarkdownRoles, parseTomlRoles, parseDelimitedRoleFile,
  SmartRoleAdder, applyRoleLineage, uniqueRoleKeys, getRoleLookupKeys as codeLookupKeys,
  isLookupKeyFamily, LOOKUP_KEY_PREFIXES, type RolePriorityConfig,
  isRelationshipFile, GlobalRelationshipManager, RelationshipParser, addGeneratedRoleRelationshipsFromRoles,
  createRoleRelationshipEnhancer,
} from '@anh/compat-core';
import { formatRoleNameHash } from '../../../andrea-novel-helper/src/compat-core/uuidIdentity';

export type Role = {
  name: string;
  type: string;
  uuid?: string;
  affiliation?: string;
  aliases?: string[];
  lookupKeys_pinyin?: string[] | undefined;
  lookupKeys_romanized?: string[] | undefined;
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
  hasHeader?: boolean;
};

export type RoleLibraryIssue = { path: string; message: string };

export interface RoleLibraryBuildFile {
  name: string;
  path: string;
  packagePath: string;
  type: string;
  content: string;
}

export interface RoleLibraryBuildInput {
  files: RoleLibraryBuildFile[];
  relationshipFiles: Array<{ path: string; content: string }>;
  issues: RoleLibraryIssue[];
  priority: Partial<RolePriorityConfig>;
  externalFolders: string[];
  defaultColor?: string;
  tags: Array<[string, string[]]>;
  prefixes: string[];
  generation: { pinyin: boolean; romanized: boolean };
}

export interface RoleLibraryBuildOutput {
  roles: Role[];
  relationships: ReturnType<GlobalRelationshipManager['getAllRelationships']>;
  relationshipStats: ReturnType<GlobalRelationshipManager['getStatistics']>;
  issues: RoleLibraryIssue[];
}

export { isLookupKeyFamily, LOOKUP_KEY_PREFIXES };
export const uniqueNfc = uniqueRoleKeys;
export function getRoleLookupKeys(role: Role, prefixes?: readonly string[]): string[] {
  return codeLookupKeys(role, prefixes);
}
export function getRoleMatchKeys(role: Role, prefixes?: readonly string[]): string[] {
  return uniqueRoleKeys([role.name, ...(role.aliases || []), ...(role.fixes || []), ...getRoleLookupKeys(role, prefixes)]);
}

/** Code owns all structural parsers. This helper adds file-system provenance only. */
export function parseRoleResource(content: string, fileName: string, fallbackType = '角色',
  sourcePath = fileName, packagePath = ''): ParsedResource {
  const lower = fileName.toLowerCase();
  if (/\.(?:json5?|ojson5?|rjson5?|tjson5)$/u.test(lower)) {
    const value: unknown = content.trim() ? JSON5.parse(content) : [];
    if (/\.rjson5?$/u.test(lower) || isRelationshipFile(fileName)) return { kind: 'relationship', roles: [], value, format: 'json5' };
    if (lower.endsWith('.tjson5')) return { kind: 'timeline', roles: [], value, format: 'json5' };
    const roles: Role[] = parseJsonRoleData(value, fallbackType);
    for (const role of roles) {
      delete role.__jsonRoleHadExplicitType;
      role.sourcePath = sourcePath;
      role.packagePath = packagePath;
    }
    return { kind: 'role', roles, value, format: 'json5' };
  }
  if (/\.(?:md|markdown)$/u.test(lower)) return { kind: 'role', roles: parseMarkdownRoles(content, sourcePath, packagePath, fallbackType), format: 'markdown' };
  if (/\.(?:csv|tsv)$/u.test(lower)) {
    const parsed = parseDelimitedRoleFile(content, sourcePath, packagePath, fallbackType);
    return { kind: 'role', roles: parsed.roles, format: 'delimited', delimiter: parsed.delimiter, hasHeader: parsed.hasHeader };
  }
  if (lower.endsWith('.toml')) return { kind: 'role', roles: parseTomlRoles(content, sourcePath, packagePath, fallbackType), format: 'toml' };
  const roles: Role[] = fallbackType === '正则表达式' ? [] : content.split(/\r?\n/u).map(line => line.split(/#|\/\//u)[0]?.trim() || '')
    .filter(Boolean).map(name => ({ name, type: fallbackType === '角色' ? 'txt角色' : fallbackType, sourcePath, packagePath,
      ...(fallbackType === '敏感词' ? { color: '#FF0000' } : {}) }));
  return { kind: 'role', roles, format: 'text' };
}

export function mergeAndResolveRoles(input: Role[], priority?: Partial<RolePriorityConfig>, externalFolders: string[] = []): Role[] {
  const roles: Role[] = [];
  const adder = new SmartRoleAdder(roles, priority);
  adder.setExternalFolders(externalFolders);
  for (const role of input) adder.addRole({ ...role });
  applyRoleLineage(roles);
  return roles;
}

/** Pure CPU-bound role library parser, lookup-key generator, merger and relationship resolver (runs in Extension Host). */
export async function buildRoleLibrarySnapshot(input: RoleLibraryBuildInput): Promise<RoleLibraryBuildOutput> {
  const generate = input.generation.pinyin || input.generation.romanized
    ? (await import('@anh/compat-core/role-lookup-generation')).applyGeneratedLookupKeys
    : undefined;
  const roles: Role[] = [];
  const issues: RoleLibraryIssue[] = [...input.issues];
  const tags = new Map<string, string[]>(input.tags);
  for (const item of input.files) {
    try {
      const parsed = parseRoleResource(item.content, item.name, item.type, item.path, item.packagePath);
      if (parsed.format === 'text' || (parsed.format === 'delimited' && !parsed.hasHeader)) {
        for (const role of parsed.roles) {
          if (role.uuid) continue;
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(role.name)));
          const hash = Array.from(digest).map(byte => byte.toString(16).padStart(2, '0')).join('');
          role.uuid = formatRoleNameHash(hash);
          if (role.type === 'txt角色' && input.defaultColor) role.color = input.defaultColor;
        }
      }
      // Match Code's addRole order: generate before UUID merging, then again after lineage.
      for (const role of parsed.roles) generate?.(role, input.generation);
      roles.push(...parsed.roles);
    } catch (cause) {
      issues.push({ path: item.path, message: cause instanceof Error ? cause.message : String(cause) });
    }
  }
  const resolvedRoles = mergeAndResolveRoles(roles, input.priority, input.externalFolders);
  for (const role of resolvedRoles) {
    generate?.(role, input.generation);
    const bound = role.uuid ? tags.get(role.uuid) : undefined;
    if (bound?.length) role.lookupKeys_boundTags = bound;
    // Resolve configured extra prefix families once, without workspace-global mutable parser state.
    if (input.prefixes.length) role.lookupKeys_project = getRoleLookupKeys(role, input.prefixes);
  }
  const relationshipManager = new GlobalRelationshipManager();
  for (const role of resolvedRoles) if (role.uuid) relationshipManager.setRoleMapping(role.uuid, role.name);
  const relationshipParser = new RelationshipParser(relationshipManager);
  for (const file of input.relationshipFiles) {
    try { relationshipParser.parseRelationshipData(JSON5.parse<unknown>(file.content), file.path); }
    catch (cause) { issues.push({ path: file.path, message: cause instanceof Error ? cause.message : String(cause) }); }
  }
  addGeneratedRoleRelationshipsFromRoles(resolvedRoles, relationshipManager);
  createRoleRelationshipEnhancer(relationshipManager).enhanceAllRolesWithRelationships(resolvedRoles);
  return {
    roles: resolvedRoles,
    relationships: relationshipManager.getAllRelationships(),
    relationshipStats: relationshipManager.getStatistics(),
    issues,
  };
}
