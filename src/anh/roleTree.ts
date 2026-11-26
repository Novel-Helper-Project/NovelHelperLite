import { buildAnhRoleMarkdown } from './roleMarkdown';
import { EventEmitter, Uri, ThemeIcon, workspace } from 'src/services/codeApi';
import type { Role } from '@anh/compat-core';
import type * as vscode from 'vscode';
import type { LiteRoleTreeHost } from '../../../andrea-novel-helper/src/lite/roleTree';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readAnhRoleLibrary, onDidChangeAnhRoleLibrary, invalidateAnhRoleLibrary } from './roleLibrary';
import { collectRoleHighlightCandidates, RoleSearchIndex } from 'src/services/roleHighlightCore';
import { resolveRoleUsageRanges } from '../../../andrea-novel-helper/src/utils/portableRoleUsage';
import icons from '../../../andrea-novel-helper/resources/role-detail-icons.json';
import translations from '../../../andrea-novel-helper/l10n/bundle.l10n.zh-cn.json';

/** File access and bundled Code localization belong to ANH, outside Lite Editor. */
export function createAnhRoleTreeHost(): LiteRoleTreeHost {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  const sourceChanged = new EventEmitter<void>();
  let roles: Role[] = [],
    disposed = false,
    revision = 0,
    snapshotVersion = 0;
  let pending: Promise<readonly { path: string; message: string }[]> | undefined;
  let searchIndex: RoleSearchIndex | undefined, searchSettings = '';
  const occurrences = new WeakMap<
    vscode.TextDocument,
    {
      version: number;
      snapshot: number;
      settings: string;
      ranges: ReadonlyMap<Role, readonly vscode.Range[]>;
    }
  >();
  const valid = () =>
    !disposed && root && store.state.rootEntry === root && store.state.workspaceId === id;
  const absolute = (path: string) =>
    !folder || /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(path)
      ? path
      : Uri.joinPath(folder.uri, ...path.split('/')).fsPath;
  const invalidate = () => {
    revision++;
    snapshotVersion++;
    pending = undefined;
    roles = [];
    searchIndex = undefined;
    sourceChanged.fire(undefined);
  };
  const sourceChange = onDidChangeAnhRoleLibrary(invalidate);
  return {
    getRoles: () => (valid() ? roles : []),
    getDocumentRoleOccurrences(document) {
      if (
        !valid() ||
        document.isClosed ||
        (document.uri.scheme === 'file' && !workspace.getWorkspaceFolder(document.uri))
      )
        return undefined;
      const cfg = workspace.getConfiguration('AndreaNovelHelper', document.uri);
      const options = {
        enableWordSegmentFilter: cfg.get<boolean>('enableWordSegmentFilter', true),
        autoFilterMaxLength: cfg.get<number>('wordSegment.autoFilterMaxLength', 1),
        extendedLookupKeyPrefixes: cfg.get<string[]>('extendedLookupKeyPrefixes', []),
      };
      const settings = JSON.stringify(options);
      const cached = occurrences.get(document);
      if (
        cached?.version === document.version &&
        cached.snapshot === snapshotVersion &&
        cached.settings === settings
      )
        return cached.ranges;
      const text = document.getText();
      const searchKey = JSON.stringify(options.extendedLookupKeyPrefixes);
      if (!searchIndex || searchSettings !== searchKey) {
        searchIndex = new RoleSearchIndex(roles, options); searchSettings = searchKey;
      }
      const candidates = collectRoleHighlightCandidates(text, roles, options, searchIndex);
      const ranges = resolveRoleUsageRanges(document, candidates, text).roleToRanges;
      occurrences.set(document, {
        version: document.version,
        snapshot: snapshotVersion,
        settings,
        ranges,
      });
      return ranges;
    },
    roleTooltip: (role) => buildAnhRoleMarkdown(role, workspace.getConfiguration('AndreaNovelHelper').get<string>('defaultColor')),
    labelForRoleKey(key) {
      const labels: Record<string, string> = translations;
      return labels[key] ?? labels[`role.key.${key}`] ?? key;
    },
    iconForRoleKey(key) {
      const names: Record<string, string> = icons;
      const name = (key.startsWith('role.key.') ? key : `role.key.${key}`).toLowerCase();
      return new ThemeIcon(names[name] ?? names.__default__ ?? 'symbol-field');
    },
    resolveRoleIcon: (role, icon) =>
      icon.startsWith('data:image')
        ? Uri.parse(icon)
        : /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(icon)
          ? Uri.file(icon)
          : Uri.joinPath(
              Uri.file(role.packagePath || folder?.uri.fsPath || ''),
              ...icon.split('/'),
            ),
    expanded: new Set(),
    onDidChangeSources: sourceChanged.event,
    refresh(force = false) {
      if (force) invalidateAnhRoleLibrary();
      if (pending) return pending;
      const current = ++revision;
      if (!root || !valid()) return Promise.resolve([]);
      const job = readAnhRoleLibrary(root)
        .then((library) => {
          if (!valid() || current !== revision) return [];
          roles = library.roles.map((role) => ({
            ...role,
            ...(role.sourcePath ? { sourcePath: absolute(role.sourcePath) } : {}),
            ...(role.packagePath ? { packagePath: absolute(role.packagePath) } : {}),
          }));
          snapshotVersion++;
          searchIndex = undefined;
          return library.issues;
        })
        .finally(() => {
          if (pending === job) pending = undefined;
        });
      pending = job;
      return job;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      revision++;
      roles = [];
      searchIndex = undefined;
      sourceChange.dispose();
      sourceChanged.dispose();
    },
  };
}
