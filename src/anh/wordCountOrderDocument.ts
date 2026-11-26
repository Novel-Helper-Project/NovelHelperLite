/** ANH's Code-owned order document, layered on the same JSON/SQLite identity snapshot. */
import {
  WordCountOrderModel,
  orderPathKey,
  resolveOrderPath,
  findTrackingKey,
  type TrackingSnapshot,
} from '@anh/compat-core';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { ProjectTextTransaction } from 'src/services/projectFileTransaction';
import { updateTrackingDatabase } from 'src/services/trackingDatabase';
import type { WorkspaceMutationToken } from 'src/services/workspaceMutation';

export const WORD_COUNT_ORDER_PATH = 'novel-helper/wordcount-order.json';
export const orderRoot = (root: FsEntry) => resolveOrderPath(root.path || '/' + root.name);
export const orderAbsolute = (root: FsEntry, relative: string) =>
  resolveOrderPath(orderRoot(root), relative);

function collectRelativeAndAncestorPaths(
  snapshot: TrackingSnapshot,
  extraEntries: readonly string[] = [],
): string[] {
  const result = new Set<string>();
  const addWithAncestors = (raw: string) => {
    const normalized = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!normalized || /^[a-z]:/i.test(normalized)) return;
    const parts = normalized.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      result.add(parts.slice(0, i).join('/'));
    }
  };
  for (const key of Object.keys(snapshot.pathMappings)) addWithAncestors(key);
  for (const entry of extraEntries) addWithAncestors(entry);
  return [...result];
}

function inferPreviousRootsFromSnapshot(root: FsEntry, snapshot: TrackingSnapshot): string[] {
  const roots = new Set<string>();
  const folderName = (root.name || '').trim();
  const folderMarker = folderName ? `/${folderName}/` : '';
  const folderMarkerLower = folderMarker.toLowerCase();

  for (const [path, uuid] of Object.entries(snapshot.pathMappings)) {
    const absolute = snapshot.files[uuid]?.filePath?.replace(/\\/g, '/');
    if (!absolute || !/^(?:[a-z]:\/|\/)/i.test(absolute)) continue;
    const normalizedKey = path.replace(/\\/g, '/');
    const isWindows = /^[a-z]:/i.test(absolute);
    if (!/^(?:[a-z]:\/|\/)/i.test(normalizedKey)) {
      const suffix = '/' + normalizedKey;
      if (isWindows ? absolute.toLowerCase().endsWith(suffix.toLowerCase()) : absolute.endsWith(suffix)) {
        roots.add(absolute.slice(0, -suffix.length) || '/');
        continue;
      }
    }
    if (folderMarker) {
      const hay = isWindows ? absolute.toLowerCase() : absolute;
      const needle = isWindows ? folderMarkerLower : folderMarker;
      const idx = hay.lastIndexOf(needle);
      if (idx >= 0) {
        roots.add(absolute.slice(0, idx + folderMarker.length - 1));
      }
    }
  }
  return [...roots];
}

export function createOrderModel(
  root: FsEntry,
  text: string | null,
  snapshot: TrackingSnapshot,
  changed: () => void = () => {},
  extraRelativeEntries: readonly string[] = [],
) {
  const base = orderRoot(root),
    prefix = orderPathKey(base).replace(/\/$/, '') + '/';
  const relative = (path: string) =>
    orderPathKey(path).startsWith(prefix)
      ? path.replace(/\\/g, '/').slice(base.replace(/\\/g, '/').replace(/\/$/, '').length + 1)
      : '';
  const previousRoots = inferPreviousRootsFromSnapshot(root, snapshot);
  const relativeCandidates = collectRelativeAndAncestorPaths(snapshot, extraRelativeEntries);
  const kinds = new Map<string, 'file' | 'directory'>();
  const model = new WordCountOrderModel(base, text === null ? undefined : JSON.parse(text), {
    kind: (path) => {
      if (orderPathKey(path) === orderPathKey(base)) return 'directory';
      const known = kinds.get(orderPathKey(path));
      if (known) return known;
      const key = findTrackingKey(snapshot.pathMappings, relative(path));
      return key
        ? snapshot.files[snapshot.pathMappings[key]!]?.isDirectory
          ? 'directory'
          : 'file'
        : undefined;
    },
    fileUuid: (path) => {
      const key = findTrackingKey(snapshot.pathMappings, relative(path));
      return key ? snapshot.pathMappings[key] : undefined;
    },
    fileUuidsUnder: (path) => {
      const parent = orderPathKey(path).replace(/\/$/, '');
      return Object.entries(snapshot.pathMappings).flatMap(([relative, uuid]) => {
        const key = orderPathKey(orderAbsolute(root, relative));
        return key === parent || key.startsWith(parent + '/') ? [uuid] : [];
      });
    },
    createUuid: () => crypto.randomUUID(),
    changed,
    previousRoots,
    relativePaths: () => relativeCandidates,
  });
  return { model, kinds };
}
export async function readOrderDocument(
  root: FsEntry,
  snapshot: TrackingSnapshot,
  assertCurrent: () => void = () => {},
) {
  const tx = new ProjectTextTransaction(root, assertCurrent),
    text = await tx.read(WORD_COUNT_ORDER_PATH);
  assertCurrent();
  if (text !== null) {
    try {
      return { ...createOrderModel(root, text, snapshot), tx, text };
    } catch (firstError) {
      let topLevelNames: string[] = [];
      try {
        const entries = await Fs.list(root);
        topLevelNames = entries.map((entry) => entry.name).filter((name) => name && !name.startsWith('.'));
      } catch {
        throw firstError;
      }
      assertCurrent();
      return { ...createOrderModel(root, text, snapshot, () => {}, topLevelNames), tx, text };
    }
  }
  return { ...createOrderModel(root, text, snapshot), tx, text };
}

/** Publish ordering before the tracking commit, then compensate if that commit fails.
 * Both writes share the caller's mutation token. Ordinary-error recovery is guarded by byte equality.
 */
export async function updateTrackingWithOrder<T>(
  root: FsEntry,
  mutate: (snapshot: TrackingSnapshot, model: WordCountOrderModel, kinds: Map<string, 'file' | 'directory'>) => Promise<T>,
  token: WorkspaceMutationToken,
  assertCurrent: () => void,
  verify: () => Promise<void> = async () => {},
  prepare: (snapshot: TrackingSnapshot) => Promise<void> = async () => {},
) {
  let rollback: (() => Promise<void>) | undefined;
  try {
    return await updateTrackingDatabase(
      root,
      async (snapshot) => {
        await prepare(snapshot); assertCurrent();
        const document = await readOrderDocument(root, snapshot, assertCurrent);
        const before =
          document.text === null
            ? JSON.stringify(document.model.snapshot())
            : JSON.stringify(JSON.parse(document.text));
        const result = await mutate(snapshot, document.model, document.kinds);
        if (JSON.stringify(document.model.snapshot()) !== before) {
          const next = JSON.stringify(document.model.snapshot(), null, 2);
          await document.tx.commit(new Map([[WORD_COUNT_ORDER_PATH, next]]));
          rollback = async () => {
            // Do not use the old workspace qualification here: recovery still owns the captured root.
            const recovery = new ProjectTextTransaction(root);
            if ((await recovery.read(WORD_COUNT_ORDER_PATH)) !== next)
              throw new Error('排序文件已被其他程序修改，无法自动恢复');
            await recovery.commit(new Map([[WORD_COUNT_ORDER_PATH, document.text]]));
          };
        } else await document.tx.check();
        await verify();
        assertCurrent();
        return result;
      },
      token,
      assertCurrent,
    );
  } catch (error) {
    if (rollback)
      try {
        await rollback();
      } catch (recoveryError) {
        throw new Error(
          `工程操作失败，排序文件需要检查恢复：${String(recoveryError)}；${String(error)}`,
        );
      }
    throw error;
  }
}
