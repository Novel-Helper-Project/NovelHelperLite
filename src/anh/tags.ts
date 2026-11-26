import type * as vscode from 'vscode';
import type { LiteRoleNavigationHost } from '../../../andrea-novel-helper/src/lite/roleNavigation';
import type { LiteTagHost } from '../../../andrea-novel-helper/src/lite/tags';
import {
  PortableTagRoleBindingStore,
  TAG_ROLE_BINDINGS_FILE,
  resolvePortableTagRole,
} from '../../../andrea-novel-helper/src/compat-core/tagRoleBindings';
import { getPortableReferencesForTag } from '../../../andrea-novel-helper/src/Provider/portableTagReferences';
import { collectRoleReferenceLocations } from '../../../andrea-novel-helper/src/Provider/portableRoleReferences';
import { findPortableRoleDefinition } from '../../../andrea-novel-helper/src/Provider/portableRoleNavigation';
import { roleUsageScanDocument } from '../../../andrea-novel-helper/src/roleUsage/portableRoleUsageIndexer';
import { EventEmitter, Uri, workspace, window as codeWindow } from 'src/services/codeApi';
import { createAnhProjectTextFile, createAnhProjectTextBatch } from './projectTextFile';
import { createAnhObsidianIndex } from './obsidianIndex';
import { createAnhRoleTrackingHost } from './roleTracking';
import { buildAnhRoleMarkdown } from './roleMarkdown';
import { invalidateRoleHighlights } from 'src/services/roleHighlight';
import { FileType } from 'src/services/codeWorkspace';
import { createPortableTagRoleCreator } from '../../../andrea-novel-helper/src/commands/portableTagRoleCreation';
import { readRoleResources } from 'src/services/roleResourceDiscovery';
import { useWorkspaceStore } from 'src/stores/workspace';
import { formatUuidV7 } from '../../../andrea-novel-helper/src/compat-core/uuidIdentity';
import { appendRoleToText, includeCreatedRoleFile } from '@anh/compat-core/role-creation';

export function createAnhTagHost(
  getNavigation: () => Promise<LiteRoleNavigationHost | undefined>,
): LiteTagHost {
  const obsidian = createAnhObsidianIndex(),
    tracking = createAnhRoleTrackingHost(getNavigation),
    changes = new EventEmitter<void>();
  const file = createAnhProjectTextFile(TAG_ROLE_BINDINGS_FILE);
  const batch = createAnhProjectTextBatch(),
    root = useWorkspaceStore().state.rootEntry!;
  let disposed = false,
    navigation: LiteRoleNavigationHost | undefined,
    sourceSubscription: vscode.Disposable | undefined;
  const current = () => !disposed && obsidian.isCurrent();
  const bindings = new PortableTagRoleBindingStore({
    ...file,
    isCurrent: current,
    async write(text, expected) {
      await file.write(text, expected);
      if (current()) invalidateRoleHighlights();
    },
  });
  const source = async () => {
    const host = await getNavigation();
    if (!host || !current()) return;
    if (host !== navigation) {
      sourceSubscription?.dispose();
      navigation = host;
      sourceSubscription = host.onDidChangeSources(() => {
        if (current()) changes.fire();
      });
    }
    if (!(await host.refreshRoles()) || !current()) return;
    return host;
  };
  const subscription = obsidian.onDidChange(() => {
    if (current()) changes.fire();
  });
  const host: LiteTagHost = {
    wiki: {
      isCurrent: current,
      enabled: () =>
        workspace.getConfiguration('AndreaNovelHelper.obsidian').get('index.enabled', true),
      getIndex: () =>
        Promise.resolve(
          workspace.getConfiguration('AndreaNovelHelper.obsidian').get('index.enabled', true)
            ? obsidian.index
            : undefined,
        ),
      resolvePath(base, value) {
        const uri = /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(value)
          ? Uri.file(value)
          : Uri.joinPath(base, value);
        return Promise.resolve(current() && workspace.getWorkspaceFolder(uri) ? uri : undefined);
      },
      async existsFile(uri) {
        if (!current() || !workspace.getWorkspaceFolder(uri)) return false;
        try {
          return Number((await workspace.fs.stat(uri)).type) === FileType.File && current();
        } catch {
          return false;
        }
      },
      pathKey(uri) {
        const path = uri.fsPath.replace(/\\/g, '/');
        return uri.scheme === 'file' && /^(?:[A-Za-z]:|\/\/)/.test(path)
          ? path.toLowerCase()
          : path;
      },
    },
    isCurrent: current,
    enabled: () =>
      workspace.getConfiguration('AndreaNovelHelper.obsidian').get('index.enabled', true),
    bindings,
    async snapshot() {
      const navigation = await source();
      const entries = await obsidian.index.getTagEntries(),
        snapshot = await bindings.read();
      return { entries, roles: navigation?.getRoles() ?? [], bindings: snapshot };
    },
    async refresh() {
      await obsidian.index.refresh();
    },
    ensureUuid: (role) => tracking.ensureUuid(role),
    roleMarkdown: buildAnhRoleMarkdown,
    findDefinition: (role, token) => tracking.findDefinition(role, token),
    async resolveRole(tag) {
      const navigation = await source(),
        snapshot = await bindings.read();
      return navigation && current()
        ? resolvePortableTagRole(tag, navigation.getRoles(), snapshot.data).role
        : undefined;
    },
    tagOccurrences: (tag) => obsidian.index.getTagOccurrences(tag),
    async roleReferences(role, token, _document, includeDeclaration = true) {
      const navigation = await source();
      if (!navigation || token.isCancellationRequested || !current()) return;
      const selected = navigation
        .getRoles()
        .find((candidate) =>
          role.uuid
            ? candidate.uuid === role.uuid
            : candidate.name === role.name && candidate.sourcePath === role.sourcePath,
        );
      if (!selected) return;
      const hits = await navigation.getReferenceHits(selected, token);
      if (!hits || !current() || token.isCancellationRequested) return;
      const document = selected.sourcePath
        ? roleUsageScanDocument(Uri.file(selected.sourcePath), '')
        : undefined;
      const definition = document
        ? await findPortableRoleDefinition(selected, document, navigation, token)
        : undefined;
      return current()
        ? (collectRoleReferenceLocations(
            hits,
            definition ? [definition] : [],
            includeDeclaration,
            token,
          ) ?? undefined)
        : undefined;
    },
    references: (tag, token) => getPortableReferencesForTag(host, tag, token),
    onDidChange: changes.event,
    dispose() {
      if (disposed) return;
      disposed = true;
      sourceSubscription?.dispose();
      subscription.dispose();
      tracking.dispose();
      obsidian.dispose();
      changes.dispose();
    },
  };
  host.createRole = createPortableTagRoleCreator({
    text: { appendRoleToText, includeCreatedRoleFile },
    isCurrent: current,
    snapshot: () => host.snapshot(),
    async files() {
      const resources = await readRoleResources(root);
      return current()
        ? resources.files
            .map((file) => file.path)
            .filter((path) => path.startsWith('novel-helper/'))
            .map((path) => path.slice('novel-helper/'.length))
        : [];
    },
    read: (paths) => batch.read(paths),
    commit: (changes, expected, token) => batch.write(changes, expected, token),
    uuid: () => formatUuidV7(Date.now(), crypto.getRandomValues(new Uint8Array(10))),
    async reload() {
      if (current()) {
        invalidateRoleHighlights();
        await source();
        changes.fire();
      }
    },
    async open(role, token) {
      const location = await tracking.findDefinition(role, token);
      if (!location || !current() || token.isCancellationRequested) return;
      const editor = await codeWindow.showTextDocument(location.uri, {
        selection: location.range,
        preview: false,
      });
      if (current() && !token.isCancellationRequested) editor.revealRange(location.range);
    },
  });
  return host;
}
