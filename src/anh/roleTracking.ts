import type * as vscode from 'vscode';
import { EventEmitter, Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import type { Role } from '@anh/compat-core';
import { safeResourcePath } from '@anh/compat-core';
import type { RoleTrackingHost } from '../../../andrea-novel-helper/src/Provider/view/portableRoleTrackingView';
import {
  PortableRoleTrackingStore,
  ROLE_TRACKING_FILE,
} from '../../../andrea-novel-helper/src/compat-core/roleTracking';
import type { LiteRoleNavigationHost } from '../../../andrea-novel-helper/src/lite/roleNavigation';
import { collectRoleReferenceLocations } from '../../../andrea-novel-helper/src/Provider/portableRoleReferences';
import { findPortableRoleDefinition } from '../../../andrea-novel-helper/src/Provider/portableRoleNavigation';
import { roleUsageScanDocument } from '../../../andrea-novel-helper/src/roleUsage/portableRoleUsageIndexer';
import { updateRoleUuidText } from '@anh/compat-core/role-uuid-text';
import {
  usesRoleNameHash,
  formatUuidV7,
  formatRoleNameHash,
} from '../../../andrea-novel-helper/src/compat-core/uuidIdentity';
import { buildAnhRoleMarkdown } from './roleMarkdown';
import { createAnhProjectTextFile } from './projectTextFile';

export function createAnhRoleTrackingHost(
  getNavigation: () => Promise<LiteRoleNavigationHost | undefined>,
): RoleTrackingHost {
  const workspaceStore = useWorkspaceStore(),
    root = workspaceStore.state.rootEntry,
    id = workspaceStore.state.workspaceId;
  const file = createAnhProjectTextFile(ROLE_TRACKING_FILE),
    changes = new EventEmitter<void>();
  let disposed = false,
    navigation: LiteRoleNavigationHost | undefined,
    subscription: vscode.Disposable | undefined;
  const current = () =>
    !disposed && workspaceStore.state.rootEntry === root && workspaceStore.state.workspaceId === id;
  const source = async () => {
    const host = await getNavigation();
    if (!current() || !host) return;
    if (navigation !== host) {
      subscription?.dispose();
      navigation = host;
      subscription = host.onDidChangeSources(() => {
        if (current()) changes.fire();
      });
    }
    if (!(await host.refreshRoles()) || !current()) return;
    return host;
  };
  const findRole = (host: LiteRoleNavigationHost, role: Role) =>
    host
      .getRoles()
      .find((candidate) =>
        role.uuid
          ? candidate.uuid === role.uuid
          : candidate.name === role.name && candidate.sourcePath === role.sourcePath,
      );
  const definition = (
    host: LiteRoleNavigationHost,
    role: Role,
    token: vscode.CancellationToken,
  ) => {
    const uri = role.sourcePath ? Uri.file(role.sourcePath) : workspace.workspaceFolders?.[0]?.uri;
    if (!uri) return;
    return findPortableRoleDefinition(role, roleUsageScanDocument(uri, ''), host, token);
  };
  const subscriptions = [
    workspace.onDidChangeTextDocument(() => {
      if (current()) changes.fire();
    }),
    workspace.onDidSaveTextDocument(() => {
      if (current()) changes.fire();
    }),
  ];
  const filesChanged = () => {
    if (current()) changes.fire();
  };
  if (typeof window !== 'undefined')
    window.addEventListener('workspace-files-changed', filesChanged);
  return {
    store: new PortableRoleTrackingStore({ ...file, isCurrent: current }),
    isCurrent: current,
    async getRoles() {
      return (await source())?.getRoles() ?? [];
    },
    roleMarkdown: buildAnhRoleMarkdown,
    async getReferences(role, token) {
      const host = await source();
      if (!host || token.isCancellationRequested) return;
      const selected = findRole(host, role);
      if (!selected) return [];
      const hits = await host.getReferenceHits(selected, token);
      if (!hits || !current() || token.isCancellationRequested) return;
      const target = await definition(host, selected, token);
      return current() && !token.isCancellationRequested
        ? (collectRoleReferenceLocations(hits, target ? [target] : [], true, token) ?? undefined)
        : undefined;
    },
    async findDefinition(role, token) {
      const host = await source(),
        selected = host && findRole(host, role);
      return host && selected ? definition(host, selected, token) : undefined;
    },
    async ensureUuid(role) {
      const host = await source(),
        selected = host && findRole(host, role);
      if (!selected || !current()) return;
      if (selected.uuid) return selected;
      if (!selected.sourcePath) throw new Error('角色缺少源文件，无法保存 UUID');
      const relative = safeResourcePath(workspace.asRelativePath(Uri.file(selected.sourcePath)));
      if (!relative) throw new Error('角色库不属于当前工作区');
      const resource = createAnhProjectTextFile(relative),
        original = await resource.read();
      if (original === null || !current()) throw new Error('角色库已不存在或工作区已切换');
      let uuid: string;
      if (usesRoleNameHash(relative)) {
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(selected.name),
        );
        uuid = formatRoleNameHash(
          Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''),
        );
      } else uuid = formatUuidV7(Date.now(), crypto.getRandomValues(new Uint8Array(10)));
      const updated = updateRoleUuidText(original, selected.sourcePath, [{ ...selected, uuid }]);
      if (!current()) return;
      if (updated !== original) await resource.write(updated, original);
      else selected.uuid = uuid;
      const refreshed = await source();
      return refreshed?.getRoles().find((candidate) => candidate.uuid === uuid);
    },
    onDidChange: changes.event,
    dispose() {
      if (disposed) return;
      disposed = true;
      subscription?.dispose();
      subscriptions.forEach((subscription) => subscription.dispose());
      changes.dispose();
      if (typeof window !== 'undefined')
        window.removeEventListener('workspace-files-changed', filesChanged);
    },
  };
}
