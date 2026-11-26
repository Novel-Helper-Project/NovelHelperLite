import { trackingRelativePath } from '@anh/compat-core';
import type { FsEntry } from './filesystem';

/** Canonical, case-preserving paths shared by editor I/O and extension adapters. */
export function workspaceRelativePath(root: FsEntry, path: string): string {
  const base = (root.path || root.name).replace(/\\/g, '/').replace(/\/$/, '');
  const normalized = path.replace(/\\/g, '/');
  const fold = /^(?:[a-z]:|\/\/)/i.test(base);
  if (
    !(fold
      ? normalized.toLowerCase().startsWith(base.toLowerCase() + '/')
      : normalized.startsWith(base + '/'))
  )
    throw new Error('文件不在当前工作区内');
  return trackingRelativePath(normalized.slice(base.length + 1));
}
