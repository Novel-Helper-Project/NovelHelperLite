/** Read-only ANH Git baseline. Android uses the existing JGit bridge; browsers inspect their actual directory. */
import { toRaw } from 'vue';
import { gitBaselineNeedsCount } from '@anh/compat-core';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { callExtHost, isStructuredCloneableDirectoryHandle } from 'src/host/mainThreadHost';

export async function readWritingGitGuard(root: FsEntry, check: () => void): Promise<
  { shouldCount(path: string): Promise<boolean> } | undefined
> {
  check();
  if (!await resolveProjectEntry(root, '.git')) return;
  check();
  let files: string[];
  try {
    if (Fs.getPlatform() === 'capacitor') {
      const { nativeGitStatus, resolveNativeWorkspacePath } = await import('src/services/nativeGit');
      const status = await nativeGitStatus(await resolveNativeWorkspacePath(root));
      if (!status.files || !status.conflicts) return;
      files = [...status.files, ...status.conflicts];
    } else if (Fs.getPlatform() === 'node') {
      const { execFile } = await import('node:child_process');
      const run = (args: string[]) => new Promise<string>((resolve, reject) => {
        execFile('git', ['-C', root.path!, ...args], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
          (error, stdout) => error ? reject(new Error(error.message, { cause: error })) : resolve(stdout));
      });
      // HEAD plus index and untracked paths preserve Code's original union fallback.
      files = [];
      for (const args of [['diff', '--name-only', '-z', '--relative', 'HEAD', '--'],
        ['diff', '--cached', '--name-only', '-z', '--relative', '--'],
        ['ls-files', '--others', '--exclude-standard', '-z', '--']]) {
        files.push(...(await run(args)).split('\0').filter(Boolean)); check();
      }
    } else {
      const handle = toRaw(toRaw(root).webHandle) as FileSystemDirectoryHandle | undefined;
      if (!handle || handle.kind !== 'directory') return;
      files = await callExtHost(
        'webGit.changedPaths',
        { handle },
        { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
      );
    }
    check();
  } catch { check(); return; } // Unknown Git state never authorizes persistent cache reuse.
  const fold = Fs.getPlatform() === 'node' && /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(root.path ?? '');
  const key = (path: string) => {
    const relative = path.replace(/\\/g, '/');
    return fold ? relative.toLowerCase() : relative;
  };
  const changed = new Set(files.map(key));
  return { shouldCount: (path) => {
    check();
    return gitBaselineNeedsCount({ baseline: 'HEAD', inChangeList: () => changed.has(key(path)) });
  } };
}
