import type { FsEntry } from './filesystem';
import { ProjectTextTransaction } from './projectFileTransaction';
import { withWorkspaceMutation } from './workspaceMutation';

export const TRACKING_GIT_RULES = [
  '# ANH: sync document identities, comments and writing statistics',
  '!/novel-helper/',
  '!/novel-helper/.anh-fsdb/',
  '!/novel-helper/.anh-fsdb/**',
  '!/novel-helper/comments/',
  '!/novel-helper/comments/**',
  '/novel-helper/.anh-fsdb/tracking.db-wal',
  '/novel-helper/.anh-fsdb/tracking.db-shm',
  '/novel-helper/.anh-fsdb/tracking.db-journal',
] as const;
/** Explicit user action; preserve all original rules and only append scoped overrides. */
export function enableTrackingGitSync(root: FsEntry): Promise<void> {
  return withWorkspaceMutation(async () => {
    const tx = new ProjectTextTransaction(root);
    const before = await tx.read('.gitignore') ?? '';
    const block = TRACKING_GIT_RULES.join('\n');
    if (before.replace(/\r\n/g, '\n').trimEnd().endsWith(block)) return;
    const newline = before.includes('\r\n') ? '\r\n' : '\n';
    await tx.commit(new Map([['.gitignore', before + (before.endsWith('\n') || !before ? '' : newline) + newline + TRACKING_GIT_RULES.join(newline) + newline]]));
  });
}
