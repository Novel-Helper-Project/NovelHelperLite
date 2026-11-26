import type { LiteRoleNavigationHost } from '../../../andrea-novel-helper/src/lite/roleNavigation';
import { roleHitAtPosition } from '../../../andrea-novel-helper/src/Provider/portableRoleNavigation';
import { roleDefinitionOffset } from '@anh/compat-core';
import { Location, Uri, workspace } from 'src/services/codeApi';
import { createAnhRoleTreeHost } from './roleTree';
import { buildAnhRoleMarkdown } from './roleMarkdown';
import { useWorkspaceStore } from 'src/stores/workspace';
import { RoleUsageStore } from '../../../andrea-novel-helper/src/context/portableRoleUsageStore';
import { createAnhRoleReferenceIndex } from './roleReferences';
import { supportsRoleNavigation } from '../../../andrea-novel-helper/src/Provider/portableRoleNavigation';
import { isHugeFile } from '../../../andrea-novel-helper/src/utils/supportedLanguages';
import type * as vscode from 'vscode';
import type { RoleFixesSnapshot } from '../../../andrea-novel-helper/src/Provider/portableRoleFixActions';

export function createAnhRoleNavigationHost(usage?: RoleUsageStore): LiteRoleNavigationHost {
  const library = createAnhRoleTreeHost();
  const index = usage ?? new RoleUsageStore();
  const references = createAnhRoleReferenceIndex(library, index);
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  let disposed = false,
    loaded = false,
    revision = 0;
  const subscription = library.onDidChangeSources(() => {
    loaded = false;
    revision++;
  });
  const valid = () => !disposed && store.state.rootEntry === root && store.state.workspaceId === id;
  const ensureLoaded = async () => {
    if (loaded) return true;
    const current = revision,
      issues = await library.refresh();
    if (!valid() || revision !== current) return false;
    loaded = true;
    if (issues.length) console.warn('[ANH][Navigation] role resources:', issues);
    return true;
  };
  const getHits = async (
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): Promise<RoleFixesSnapshot | undefined> => {
    if (!valid() || token.isCancellationRequested) return;
    const current = revision,
      version = document.version;
    if (!loaded && !(await ensureLoaded())) return;
    const alive = () =>
      valid() && revision === current && !document.isClosed && document.version === version;
    if (!alive() || token.isCancellationRequested) return;
    const cfg = workspace.getConfiguration('AndreaNovelHelper', document.uri);
    const occurrences =
      supportsRoleNavigation(document) &&
      !isHugeFile(document, cfg.get<number>('hugeFile.thresholdBytes', 50 * 1024))
        ? library.getDocumentRoleOccurrences(document)
        : undefined;
    return {
      hits: Array.from(occurrences ?? []).flatMap(([role, ranges]) =>
        ranges.map((range) => ({ role, range })),
      ),
      isCurrent: alive,
    };
  };
  return {
    refreshRoles: ensureLoaded,
    onDidChangeSources: library.onDidChangeSources,
    getRoles: () => library.getRoles(),
    async getReferenceHits(role, token) {
      if (!valid() || !library.getRoles().includes(role) || !(await references.ensure(token)))
        return;
      return valid() && !token.isCancellationRequested ? index.getRoleReferences(role) : undefined;
    },
    async rebuildReferences(token) {
      return valid() && (await ensureLoaded()) && (await references.ensure(token, true));
    },
    async ensureReferences(token) {
      return valid() && (await ensureLoaded()) && (await references.ensure(token));
    },
    async clearReferences() {
      references.clear();
      await index.flush();
    },
    roleMarkdown: buildAnhRoleMarkdown,
    getHits: (document, _range, token) => getHits(document, token),
    async getHit(document, position, token) {
      const snapshot = await getHits(document, token);
      if (snapshot?.isCurrent() && !token.isCancellationRequested)
        return roleHitAtPosition(snapshot.hits, position);
    },
    async findDefinition(role, path, token) {
      if (!valid() || token.isCancellationRequested || !library.getRoles().includes(role)) return;
      const current = revision;
      try {
        // Uses the live document, including unsaved edits, instead of a second disk read.
        const document = await workspace.openTextDocument(Uri.file(path));
        if (!valid() || revision !== current || token.isCancellationRequested) return;
        const offset = roleDefinitionOffset(role.name, path, document.getText());
        return offset === undefined
          ? null
          : new Location(document.uri, document.positionAt(offset));
      } catch {
        return null;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      subscription.dispose();
      references.dispose();
      library.dispose();
      if (!usage) void index.dispose();
    },
  };
}
