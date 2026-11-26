import git from 'isomorphic-git';
import type { WebGitFilesystem } from './webGitFilesystem';
import { fastWebGitStatusMatrix, parseGitIndexV2V3 } from './webGitFastStatus';

/** Query real unmerged index stages without modifying the worktree, index, objects or refs. */
export async function readGitWorkspaceConflicts(
  fs: WebGitFilesystem,
  cache?: Record<string, unknown>,
): Promise<string[]> {
  try {
    const raw = await fs.promises.readFile('/repo/.git/index');
    const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
    const fast = parseGitIndexV2V3(bytes);
    if (fast !== null) return fast.unmergedPaths;
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return [];
  }

  // Fallback for index v4 or unusual layouts: dryRun suppresses writes and ref updates.
  try {
    await git.commit({
      fs,
      dir: '/repo',
      dryRun: true,
      noUpdateBranch: true,
      message: 'Validate index before staging',
      author: { name: 'ANH', email: 'index-check@local' },
      ...(cache ? { cache } : {}),
    });
  } catch (error) {
    if (error instanceof git.Errors.UnmergedPathsError) return error.data.filepaths;
    throw error;
  }
  return [];
}

/** Both initial setup and later sync stage additions, modifications and deletions in the real directory. */
export async function stageGitWorkspaceChanges(
  fs: WebGitFilesystem,
  assert: () => void = () => {},
  cache?: Record<string, unknown>,
  handle?: FileSystemDirectoryHandle,
): Promise<number> {
  assert();
  const sharedCache = cache ?? {};
  const conflicts = await readGitWorkspaceConflicts(fs, sharedCache);
  if (conflicts.length) throw new Error(`存在 Git 冲突，请先处理：${conflicts.join('、')}`);
  assert();
  const matrix = handle
    ? await fastWebGitStatusMatrix(handle, fs, sharedCache, '/repo')
    : await git.statusMatrix({ fs, dir: '/repo', cache: sharedCache, refresh: false });
  let stagedCount = 0;
  for (const [filepath, head, workdir, stage] of matrix) {
    assert();
    if (workdir === 0) {
      if (stage !== 0) await git.remove({ fs, dir: '/repo', filepath, cache: sharedCache });
    } else if (workdir !== stage) {
      await git.add({ fs, dir: '/repo', filepath, cache: sharedCache });
    }
    if (head !== workdir) {
      stagedCount++;
    }
  }
  assert();
  return stagedCount;
}
