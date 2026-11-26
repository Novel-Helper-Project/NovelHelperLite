import { EventEmitter } from '@anh/compat-core';
import { toRaw } from 'vue';
import type { FsEntry } from 'src/services/filesystem';

type Owner = { allows(path: string): boolean };
const owners = new WeakMap<FsEntry, Owner[]>();
const managed = new WeakSet<FsEntry>();
export const writingStatsCommitted = new EventEmitter<{ root: FsEntry; path: string }>();

/** Once the ANH session controller owns a root, legacy edit intervals cannot also time it. */
export function claimWritingActivity(root: FsEntry, allows: Owner['allows']) {
  root = toRaw(root);
  const owner = { allows }, list = owners.get(root) ?? [];
  managed.add(root); list.push(owner); owners.set(root, list);
  return { dispose() { const index = list.indexOf(owner); if (index >= 0) list.splice(index, 1); } };
}
export function isSessionManaged(root: FsEntry | null | undefined) { return !!root && managed.has(toRaw(root)); }
export function mayRecordWritingActivity(root: FsEntry | null | undefined, path: string | undefined) {
  if (!root || !isSessionManaged(root)) return true;
  const owner = owners.get(toRaw(root))?.at(-1);
  return !!owner && !!path && owner.allows(path);
}
