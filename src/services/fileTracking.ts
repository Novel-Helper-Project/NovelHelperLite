import {
  trackingRelativePath, type TrackingSnapshot, type TrackedFile,
  buildEmptyWritingProjectSummary, buildWritingFileSummary, applyWritingStatsContributionToProjectSummary,
  addWritingSpeedBucket, shouldPersistWritingStats, appendWritingSession,
  renameTrackedPaths,
  createTrackedMetadata,
} from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';
import { updateTrackingDatabase } from './trackingDatabase';
import { resolveProjectEntry } from './projectCompatibility';
import { withWorkspaceMutation, type WorkspaceMutationToken } from './workspaceMutation';
import type { WritingEdit } from 'src/anh/writingActivityRecorder';
export { recordWritingEdit, recordWritingSession, pendingWritingEdits, acknowledgeWritingEdits, discardWritingEdits, type WritingEdit } from 'src/anh/writingActivityRecorder';
import { workspaceRelativePath } from './workspacePaths';
import { findWorkspaceDocumentIdentity, adoptWorkspaceTrackingPaths } from './trackingWorkspacePaths';
export { workspaceRelativePath } from './workspacePaths';

function updateStats(snapshot: TrackingSnapshot, meta: TrackedFile, edits: WritingEdit[]): void {
  if (!edits.length) return;
  const source = meta.writingStats ?? { totalMillis: 0, charsAdded: 0, charsDeleted: 0, lastActiveTime: 0, sessionsCount: 0, averageCPM: 0 };
  const stats = { ...source, buckets: source.buckets?.map(bucket => ({ ...bucket })) ?? [], sessions: source.sessions?.map(session => ({ ...session })) ?? [] };
  const bucketSize = edits.at(-1)?.bucketSizeMs ?? snapshot.projectSummary?.bucketSizeMs ?? 60000;
  for (const edit of edits) {
    stats.charsAdded += edit.added;
    stats.charsDeleted += edit.deleted;
    stats.lastActiveTime = Math.max(stats.lastActiveTime, edit.at);
    const last = stats.sessions.at(-1);
    if (edit.completedSession) {
      appendWritingSession(stats, { start: edit.start, end: edit.at });
      stats.sessionsCount++;
    } else if (edit.at === edit.start) {
      // A count delta is not a zero-length session.
    } else if (last && edit.start <= last.end && edit.at >= last.end) {
      stats.totalMillis += edit.at - last.end;
      last.end = edit.at;
    } else {
      stats.sessions.push({ start: edit.start, end: edit.at });
      stats.sessionsCount++;
      stats.totalMillis += edit.at - edit.start;
    }
    addWritingSpeedBucket(stats.buckets, edit.at, edit.speedAdded ?? edit.added, edit.bucketSizeMs ?? bucketSize, false);
  }
  stats.averageCPM = stats.totalMillis > 0 ? Math.round(stats.charsAdded * 60000 / stats.totalMillis) : 0;
  if (!shouldPersistWritingStats(stats, edits.at(-1)?.persistReadOnlySessions)) return;
  meta.writingStats = stats;
  const now = Date.now();
  const fresh = buildEmptyWritingProjectSummary(bucketSize);
  // Preserve unknown summary fields while recomputing Code's derived totals.
  snapshot.projectSummary = { ...snapshot.projectSummary, ...fresh, today: { ...snapshot.projectSummary?.today, ...fresh.today } };
  for (const file of Object.values(snapshot.files)) {
    if (!file.writingStats) continue;
    const summary = { ...snapshot.fileSummaries[file.uuid], ...buildWritingFileSummary(file.uuid, file.filePath, file.writingStats, bucketSize, now) };
    snapshot.fileSummaries[file.uuid] = summary;
    applyWritingStatsContributionToProjectSummary(snapshot.projectSummary, file.writingStats, 1);
    snapshot.projectSummary.today.peakCPM = Math.max(snapshot.projectSummary.today.peakCPM, summary.todayPeakCPM);
  }
  const today = snapshot.projectSummary.today;
  today.avgCPM = today.millis > 0 ? Math.round(today.chars * 60000 / today.millis) : 0;
}

export async function trackDocument(root: FsEntry, relativePath: string, edits: WritingEdit[] = [], token?: WorkspaceMutationToken, assertCurrent: () => void = () => {}): Promise<string> {
  const path = trackingRelativePath(relativePath);
  return updateTrackingDatabase(root, async snapshot => {
    const identity = await findWorkspaceDocumentIdentity(root, snapshot, path, assertCurrent);
    const storedPath = identity?.path ?? path;
    const existingId = identity?.uuid;
    // A missing shard is an error, never grounds to replace an existing identity.
    if (existingId && !snapshot.files[existingId]) throw new Error(`文件元数据缺失：${existingId}`);
    const uuid = existingId ?? crypto.randomUUID();
    const entry = await resolveProjectEntry(root, path);
    if (!entry || entry.kind !== 'file') throw new Error(`找不到文档：${path}`);
    const bytes = await (await Fs.getBlob(entry)).arrayBuffer();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
    const stat = await Fs.stat(entry);
    const now = Date.now();
    const name = path.split('/').at(-1)!;
    const meta: TrackedFile = {
      ...createTrackedMetadata({ uuid, filePath: storedPath, size: bytes.byteLength, mtime: stat.modified ?? now, hash }, now),
      ...snapshot.files[uuid], filePath: storedPath, fileName: name,
      fileExtension: name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.')).toLowerCase() : '',
      size: bytes.byteLength, mtime: stat.modified ?? now, hash, lastTrackedAt: now, updatedAt: now,
    };
    // Updated byte identity must never make a previous document's count look fresh to Code.
    if (snapshot.files[uuid]?.hash !== hash) {
      delete meta.wordCountStats;
      delete meta.wordCountStatsHash;
      delete meta.wordCountStatsExtension;
    }
    snapshot.files[uuid] = meta;
    // Multiple legacy aliases may carry independent unknown index-entry fields.
    // Keep those rows until an explicit repair rather than silently merging them.
    if (identity?.keys.length === 1) delete snapshot.pathMappings[identity.keys[0]!];
    snapshot.pathMappings[storedPath] = uuid;
    const summary = snapshot.fileSummaries[uuid];
    if (summary) { summary.path = storedPath; summary.updatedAt = now; }
    updateStats(snapshot, meta, edits);
    return uuid;
  }, token, assertCurrent);
}

export function moveTrackedEntry(root: FsEntry | null, entry: FsEntry, target: FsEntry, options: { newName?: string; sourceParent?: FsEntry } = {}): Promise<FsEntry> {
  if (!root) return Promise.reject(new Error('请先打开工作区'));
  return withWorkspaceMutation(async token => {
    const sourcePath = workspaceRelativePath(root, entry.path || '');
    const destPath = workspaceRelativePath(root, `${target.path || root.name}/${options.newName || entry.name}`);
    if (sourcePath === destPath) return entry;
    if (destPath.startsWith(sourcePath + '/')) throw new Error('不能移动到自身子目录');
    if (await resolveProjectEntry(root, destPath)) throw new Error('目标文件已存在');
    const sourceParent = options.sourceParent ?? (sourcePath.includes('/') ? await resolveProjectEntry(root, sourcePath.slice(0, sourcePath.lastIndexOf('/'))) : root);
    if (!sourceParent) throw new Error('源目录不存在');
    let moved: FsEntry | undefined;
    try {
      await updateTrackingDatabase(root, async snapshot => {
        await adoptWorkspaceTrackingPaths(root, snapshot, [sourcePath, destPath]);
        renameTrackedPaths(snapshot, sourcePath, destPath);
        moved = await Fs.move(entry, target, { ...options, sourceParent });
      }, token);
      return moved!;
    } catch (error) {
      if (moved) {
        try { await Fs.move(moved, sourceParent, { newName: entry.name, sourceParent: target }); }
        catch (rollback) { throw new Error(`文件已移至 ${destPath}，数据库更新和文件回退失败，请保留两处数据后检查：${String(error)}；${String(rollback)}`); }
      }
      throw error;
    }
  });
}
