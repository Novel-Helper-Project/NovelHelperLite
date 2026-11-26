import type { FsEntry } from 'src/services/filesystem';
import { callExtHost } from 'src/host/mainThreadHost';
import { readRoleResources } from './roleResourceDiscovery';
import { codeConfiguration } from './codeConfiguration';
import {
  isLookupKeyFamily,
  LOOKUP_KEY_PREFIXES,
  uniqueNfc,
  getRoleLookupKeys,
  getRoleMatchKeys,
  parseRoleResource,
  mergeAndResolveRoles,
  type Role,
  type ResourceKind,
  type ParsedResource,
  type RoleLibraryIssue,
} from './roleLibraryCore';

export type { Role, ResourceKind, ParsedResource, RoleLibraryIssue };
export {
  isLookupKeyFamily,
  LOOKUP_KEY_PREFIXES,
  uniqueNfc,
  getRoleLookupKeys,
  getRoleMatchKeys,
  parseRoleResource,
  mergeAndResolveRoles,
};

let latestIssues: RoleLibraryIssue[] = [];
export function getRoleLibraryIssues(): readonly RoleLibraryIssue[] { return latestIssues; }

export async function loadRoleLibrarySnapshot(root: FsEntry) {
  const [resources] = await Promise.all([readRoleResources(root), codeConfiguration.load(null)]);
  const configuration = codeConfiguration.resolveConfiguration(resources.settings);
  const generation = {
    pinyin: configuration.get<boolean>('AndreaNovelHelper.lookupKeys.autoGeneratePinyin', false),
    romanized: configuration.get<boolean>('AndreaNovelHelper.lookupKeys.autoGenerateRomanized', false),
  };
  const built = await callExtHost('roleLibrary.build', {
    files: resources.files.map((item) => ({
      name: item.entry.name,
      path: item.path,
      packagePath: item.packagePath,
      type: item.type,
      content: item.content,
    })),
    relationshipFiles: resources.relationshipFiles.map((file) => ({
      path: file.path,
      content: file.content,
    })),
    issues: [...resources.issues],
    priority: resources.priority ?? {},
    externalFolders: [...resources.externalFolders],
    ...(resources.defaultColor ? { defaultColor: resources.defaultColor } : {}),
    tags: [...resources.tags.entries()],
    prefixes: [...resources.prefixes],
    generation,
  });
  latestIssues = built.issues;
  return {
    roles: built.roles,
    relationships: built.relationships,
    relationshipStats: built.relationshipStats,
    issues: built.issues,
    settings: resources.settings,
    externalFolders: resources.externalFolders,
    externalScanReport: resources.externalScanReport,
    resourcePaths: resources.files.map((file) => file.path),
  };
}

export async function loadRoleLibrary(root: FsEntry): Promise<Role[]> {
  return (await loadRoleLibrarySnapshot(root)).roles;
}
