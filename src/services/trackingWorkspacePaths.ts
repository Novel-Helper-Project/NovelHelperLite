import { isAbsoluteTrackingPath, recoverTrackingWorkspacePath, resolveTrackingDocumentIdentity, planTrackingIdentityPathAdoption, trackingPathIsInside, trackingRelativePath, type FileMetadata, type TrackingSnapshot } from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';

/** Read-only Code path recovery for workspaces moved between Windows, Android and Web. */
export function createTrackingWorkspacePathResolver(root: FsEntry, check: () => void, kind: 'file' | 'entry' = 'file') {
  const prefix = (root.path || root.name).replace(/\\/g, '/').replace(/\/+$/, '');
  const fold = /^(?:[a-z]:|\/\/)/i.test(prefix);
  const directories = new Map<string, Promise<FsEntry[]>>();
  const relative = (input: string) => {
    const value = input.replace(/\\/g, '/');
    for (const base of [prefix, '/' + prefix]) {
      if (trackingPathIsInside(value, base, fold)) return value.slice(base.length).replace(/^\/+/, '');
    }
    return isAbsoluteTrackingPath(value) ? undefined : value;
  };
  const actual = async (input: string): Promise<string | undefined> => {
    const value = relative(input);
    if (!value) return;
    const parts = trackingRelativePath(value).split('/'), names: string[] = [];
    let entry = root;
    for (const part of parts) {
      check(); if (entry.kind !== 'directory' || entry.symbolicLink) return;
      const key = names.join('/');
      let listing = directories.get(key);
      if (!listing) { listing = Fs.list(entry); directories.set(key, listing); }
      const children = await listing; check();
      const exact = children.find(child => child.name === part);
      const folded = children.filter(child => child.name.toLowerCase() === part.toLowerCase());
      if (!exact && folded.length > 1) throw new Error(`存在大小写不同的同名路径，无法确定身份：${value}`);
      const next = exact ?? folded[0];
      if (!next || next.symbolicLink) return;
      names.push(next.name); entry = next;
    }
    return kind === 'entry' || entry.kind === 'file' ? names.join('/') : undefined;
  };
  return async (raw: string, metadata?: FileMetadata) => {
    const recovered = await recoverTrackingWorkspacePath(raw, metadata, {
      resolve: input => isAbsoluteTrackingPath(input) || trackingPathIsInside(input, prefix, fold) ? input.replace(/\\/g, '/') : `${prefix}/${trackingRelativePath(input)}`,
      isInside: input => trackingPathIsInside(input, prefix, fold) || trackingPathIsInside(input, '/' + prefix, fold),
      joinSuffix: parts => `${prefix}/${parts.join('/')}`,
      exists: async input => !!await actual(input),
    });
    check(); return recovered ? actual(recovered) : undefined;
  };
}

export function findWorkspaceDocumentIdentity(root: FsEntry, snapshot: TrackingSnapshot, path: string, check: () => void = () => {}) {
  return resolveTrackingDocumentIdentity(snapshot, path, { resolve: createTrackingWorkspacePathResolver(root, check), check });
}

export async function adoptWorkspaceTrackingPaths(root: FsEntry, snapshot: TrackingSnapshot, scopes: readonly string[], check: () => void = () => {}) {
  const plan = await planTrackingIdentityPathAdoption(snapshot, scopes, { resolve: createTrackingWorkspacePathResolver(root, check, 'entry'), check });
  check(); snapshot.pathMappings = plan.pathMappings; snapshot.index = plan.index;
}
