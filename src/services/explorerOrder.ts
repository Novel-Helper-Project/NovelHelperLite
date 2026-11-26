/** Lite Editor's generic explorer ordering extension point. No writing-specific rules live here. */
import type { FsEntry } from './filesystem';
export interface ExplorerOrderEntry {
  path: string;
  name: string;
  kind: 'file' | 'directory';
}
export interface ExplorerOrderContribution {
  refresh?(root: FsEntry): Promise<void>;
  sort(
    root: FsEntry,
    directory: string,
    children: readonly ExplorerOrderEntry[],
  ): readonly string[];
  persist(root: FsEntry, directory: string, children: readonly string[]): Promise<void>;
  menu?(root: FsEntry, directory: string): { label: string; run(): Promise<void> } | undefined;
}
let contribution: ExplorerOrderContribution | undefined;
export function registerExplorerOrder(value: ExplorerOrderContribution) {
  if (contribution) throw new Error('Explorer ordering is already registered');
  contribution = value;
  return {
    dispose() {
      if (contribution === value) contribution = undefined;
    },
  };
}
export function sortExplorerEntries<T>(
  root: FsEntry,
  directory: string,
  values: readonly T[],
  describe: (entry: T) => ExplorerOrderEntry,
): T[] {
  if (!contribution) return [...values];
  const entries = values.map(describe),
    ordered = contribution.sort(root, directory, entries);
  if (ordered.length !== entries.length || new Set(ordered).size !== entries.length)
    throw new Error('Invalid explorer ordering contribution');
  const byPath = new Map(values.map((value, index) => [entries[index]!.path, value]));
  return ordered.map((path) => {
    if (!byPath.has(path)) throw new Error('Unknown explorer ordering entry');
    return byPath.get(path)!;
  });
}
export async function persistExplorerOrder(
  root: FsEntry,
  directory: string,
  children: readonly string[],
): Promise<void> {
  await contribution?.persist(root, directory, children);
}
export function explorerOrderMenu(root: FsEntry, directory: string) {
  return contribution?.menu?.(root, directory);
}

export async function refreshExplorerOrder(root: FsEntry) {
  await contribution?.refresh?.(root);
}
