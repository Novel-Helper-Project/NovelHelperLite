/* In-memory FileSystemHandle methods preserve the asynchronous browser contract. */
/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it } from 'vitest';
import {
  classifyStatusMatrix,
  webGitCheckoutBranch,
  webGitCommit,
  webGitCommitFileDiff,
  webGitCommitFiles,
  webGitDiscard,
  webGitInit,
  webGitReadFileDiff,
  webGitStage,
  webGitStatus,
  webGitUnstage,
} from '../src/services/webGitOperations';

type MemoryNode = MemoryDirectory | MemoryFile;

class MemoryFile {
  readonly kind = 'file' as const;
  data = new Uint8Array();
  lastModified = 1;
  readCount = 0;
  writeCount = 0;
  constructor(readonly name: string) {}
  async getFile() {
    const bytes = this.data.slice();
    const mtime = this.lastModified;
    return {
      size: bytes.byteLength,
      lastModified: mtime,
      arrayBuffer: () => {
        this.readCount++;
        return Promise.resolve(bytes.buffer);
      },
      text: () => {
        this.readCount++;
        return Promise.resolve(new TextDecoder().decode(bytes));
      },
    };
  }
  async createWritable() {
    let next = this.data;
    return {
      write: async (value: string | ArrayBuffer | Uint8Array) => {
        if (typeof value === 'string') next = new TextEncoder().encode(value);
        else if (value instanceof Uint8Array) next = value.slice();
        else next = new Uint8Array(value.slice(0));
      },
      close: async () => {
        this.writeCount++;
        this.data = next;
      },
    };
  }
}

class MemoryDirectory {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, MemoryNode>();
  constructor(readonly name: string) {}
  queryPermission() { return Promise.resolve('granted' as PermissionState); }
  requestPermission() { return Promise.resolve('granted' as PermissionState); }
  getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const existing = this.children.get(name);
    if (existing instanceof MemoryDirectory) return Promise.resolve(existing);
    if (existing) return Promise.reject(new DOMException('wrong type', 'TypeMismatchError'));
    if (!options?.create) return Promise.reject(new DOMException('missing', 'NotFoundError'));
    const dir = new MemoryDirectory(name);
    this.children.set(name, dir);
    return Promise.resolve(dir);
  }
  getFileHandle(name: string, options?: { create?: boolean }) {
    const existing = this.children.get(name);
    if (existing instanceof MemoryFile) return Promise.resolve(existing);
    if (existing) return Promise.reject(new DOMException('wrong type', 'TypeMismatchError'));
    if (!options?.create) return Promise.reject(new DOMException('missing', 'NotFoundError'));
    const file = new MemoryFile(name);
    this.children.set(name, file);
    return Promise.resolve(file);
  }
  removeEntry(name: string, options?: { recursive?: boolean }) {
    const existing = this.children.get(name);
    if (!existing) return Promise.reject(new DOMException('missing', 'NotFoundError'));
    if (existing instanceof MemoryDirectory && existing.children.size && !options?.recursive) {
      return Promise.reject(new DOMException('not empty', 'InvalidModificationError'));
    }
    this.children.delete(name);
    return Promise.resolve();
  }
  async *keys(): AsyncIterableIterator<string> {
    for (const name of this.children.keys()) yield name;
  }
  async *entries(): AsyncIterableIterator<[string, MemoryNode]> {
    for (const pair of this.children.entries()) yield pair;
  }
}

async function writeText(dir: MemoryDirectory, name: string, text: string) {
  const file = await dir.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  await writable.write(text);
  await writable.close();
}

async function readText(dir: MemoryDirectory, name: string): Promise<string> {
  const file = await dir.getFileHandle(name);
  return (await file.getFile()).text();
}

describe('VS Code aligned Web Git Source Control operations', () => {
  it('classifies isomorphic-git statusMatrix rows into VS Code staged and unstaged buckets', () => {
    const result = classifyStatusMatrix([
      ['untracked.md', 0, 2, 0],
      ['staged-new.md', 0, 2, 2],
      ['staged-new-edited.md', 0, 2, 3],
      ['clean.md', 1, 1, 1],
      ['modified.md', 1, 2, 1],
      ['staged-mod.md', 1, 2, 2],
      ['staged-mod-edited.md', 1, 2, 3],
      ['deleted.md', 1, 0, 1],
      ['staged-del.md', 1, 0, 0],
      ['.git/HEAD', 0, 2, 0],
    ]);

    expect(result.staged).toEqual([
      { path: 'staged-del.md', status: 'D' },
      { path: 'staged-mod-edited.md', status: 'M' },
      { path: 'staged-mod.md', status: 'M' },
      { path: 'staged-new-edited.md', status: 'A' },
      { path: 'staged-new.md', status: 'A' },
    ]);
    expect(result.unstaged).toEqual([
      { path: 'deleted.md', status: 'D' },
      { path: 'modified.md', status: 'M' },
      { path: 'staged-mod-edited.md', status: 'M' },
      { path: 'staged-new-edited.md', status: 'M' },
      { path: 'untracked.md', status: 'U' },
    ]);
    expect(result.files).not.toContain('clean.md');
    expect(result.files).not.toContain('.git/HEAD');
  });

  it('supports init, stage, unstage, diff, commit, discard, and branch creation/switching', async () => {
    const root = new MemoryDirectory('novel-repo');
    const handle = root as unknown as FileSystemDirectoryHandle;
    const config = { remoteUrl: '', branch: 'main' };

    await writeText(root, 'chapter1.md', '# 第一章\n初稿内容');
    await webGitInit({ handle, defaultBranch: 'main' });

    const initialStatus = await webGitStatus({ handle, config });
    expect(initialStatus.repository).toBe(true);
    expect(initialStatus.hasHead).toBe(false);
    expect(initialStatus.unstaged).toEqual([{ path: 'chapter1.md', status: 'U' }]);
    expect(initialStatus.staged).toEqual([]);

    // Stage single file & verify staged diff
    const afterStage = await webGitStage({ handle, config, paths: ['chapter1.md'] });
    expect(afterStage.staged).toEqual([{ path: 'chapter1.md', status: 'A' }]);
    expect(afterStage.unstaged).toEqual([]);

    const stagedDiff = await webGitReadFileDiff({ handle, path: 'chapter1.md', staged: true });
    expect(stagedDiff.original).toBe('');
    expect(stagedDiff.modified).toBe('# 第一章\n初稿内容');

    // Unstage before first commit restores untracked state without deleting file
    const afterUnstage = await webGitUnstage({ handle, config, paths: ['chapter1.md'] });
    expect(afterUnstage.staged).toEqual([]);
    expect(afterUnstage.unstaged).toEqual([{ path: 'chapter1.md', status: 'U' }]);
    expect(await readText(root, 'chapter1.md')).toBe('# 第一章\n初稿内容');

    // Stage & commit
    await webGitStage({ handle, config, paths: ['chapter1.md'] });
    const afterCommit = await webGitCommit({
      handle,
      config,
      message: 'feat: add chapter 1',
      globalName: 'Author',
      globalEmail: 'author@example.com',
    });
    expect(afterCommit.clean).toBe(true);
    expect(afterCommit.hasHead).toBe(true);
    expect(afterCommit.recentCommits?.[0]?.message).toBe('feat: add chapter 1');

    // Modify committed file, inspect working diff, then discard back to HEAD
    await writeText(root, 'chapter1.md', '# 第一章\n修改后的内容');
    const modifiedStatus = await webGitStatus({ handle, config });
    expect(modifiedStatus.unstaged).toEqual([{ path: 'chapter1.md', status: 'M' }]);

    const workingDiff = await webGitReadFileDiff({ handle, path: 'chapter1.md', staged: false });
    expect(workingDiff.original).toBe('# 第一章\n初稿内容');
    expect(workingDiff.modified).toBe('# 第一章\n修改后的内容');

    const afterDiscard = await webGitDiscard({ handle, config, paths: ['chapter1.md'] });
    expect(afterDiscard.clean).toBe(true);
    expect(await readText(root, 'chapter1.md')).toBe('# 第一章\n初稿内容');

    // Stage edit, then edit further, then discard restores the staged blob (not HEAD)
    await writeText(root, 'chapter1.md', '# 第一章\n暂存版本');
    await webGitStage({ handle, config, paths: ['chapter1.md'] });
    await writeText(root, 'chapter1.md', '# 第一章\n未暂存草稿');
    const afterPartialDiscard = await webGitDiscard({ handle, config, paths: ['chapter1.md'] });
    expect(await readText(root, 'chapter1.md')).toBe('# 第一章\n暂存版本');
    expect(afterPartialDiscard.staged).toEqual([{ path: 'chapter1.md', status: 'M' }]);
    expect(afterPartialDiscard.unstaged).toEqual([]);

    // Commit staged change & inspect expandable commit files + commit diff
    const secondCommit = await webGitCommit({
      handle,
      config,
      message: 'chore: update chapter 1',
      globalName: 'Author',
      globalEmail: 'author@example.com',
    });
    const latestOid = secondCommit.recentCommits?.[0]?.oid;
    const initialOid = secondCommit.recentCommits?.[1]?.oid;
    expect(latestOid).toBeTruthy();
    expect(initialOid).toBeTruthy();

    const rootCommitDetails = await webGitCommitFiles({ handle, oid: initialOid! });
    expect(rootCommitDetails.parentOid).toBeNull();
    expect(rootCommitDetails.files).toEqual([{ path: 'chapter1.md', status: 'A' }]);

    const secondCommitDetails = await webGitCommitFiles({ handle, oid: latestOid! });
    expect(secondCommitDetails.parentOid).toBe(initialOid);
    expect(secondCommitDetails.files).toEqual([{ path: 'chapter1.md', status: 'M' }]);

    const commitDiff = await webGitCommitFileDiff({
      handle,
      oid: latestOid!,
      parentOid: initialOid!,
      path: 'chapter1.md',
    });
    expect(commitDiff.original).toBe('# 第一章\n初稿内容');
    expect(commitDiff.modified).toBe('# 第一章\n暂存版本');

    const afterBranch = await webGitCheckoutBranch({
      handle,
      config,
      branch: 'rewrite-arc',
      create: true,
    });
    expect(afterBranch.branch).toBe('rewrite-arc');
    expect(afterBranch.branches).toEqual(expect.arrayContaining(['main', 'rewrite-arc']));

    const backToMain = await webGitCheckoutBranch({
      handle,
      config,
      branch: 'main',
      create: false,
    });
    expect(backToMain.branch).toBe('main');
  });

  it('never rewrites .git/index during read-only status and skips re-hashing unchanged files', async () => {
    const root = new MemoryDirectory('large-novel-repo');
    const handle = root as unknown as FileSystemDirectoryHandle;
    const config = { remoteUrl: '', branch: 'main' };

    await writeText(root, '.gitignore', 'build/\n*.tmp\n');
    await writeText(root, 'chapter1.md', '# 第一章\n正文内容 A');
    await writeText(root, 'chapter2.md', '# 第二章\n正文内容 B');
    const buildDir = await root.getDirectoryHandle('build', { create: true });
    await writeText(buildDir, 'ignored.txt', 'should be skipped');

    const ch1 = (await root.getFileHandle('chapter1.md')) as unknown as MemoryFile;
    const ch2 = (await root.getFileHandle('chapter2.md')) as unknown as MemoryFile;
    ch1.lastModified = 1_700_000_010_000;
    ch2.lastModified = 1_700_000_020_000;

    await webGitInit({ handle, defaultBranch: 'main' });
    await webGitStage({ handle, config });
    await webGitCommit({
      handle,
      config,
      message: 'feat: initial chapters',
      globalName: 'Author',
      globalEmail: 'author@example.com',
    });

    const dotGit = (await root.getDirectoryHandle('.git')) as unknown as MemoryDirectory;
    const indexFile = (await dotGit.getFileHandle('index')) as unknown as MemoryFile;
    indexFile.lastModified = 1_700_000_100_000; // newer than files (non-racy)

    const indexWritesBefore = indexFile.writeCount;
    ch1.readCount = 0;
    ch2.readCount = 0;

    const cleanStatus = await webGitStatus({ handle, config });
    expect(cleanStatus.clean).toBe(true);
    expect(cleanStatus.files).toEqual([]);
    // Critical regression check: status MUST NOT rewrite `.git/index` and MUST NOT re-read unchanged files!
    expect(indexFile.writeCount).toBe(indexWritesBefore);
    expect(ch1.readCount).toBe(0);
    expect(ch2.readCount).toBe(0);

    // Editing a file (even with updated mtime) must still be detected accurately.
    await writeText(root, 'chapter2.md', '# 第二章\n修改后的正文内容 B');
    ch2.lastModified = 1_700_000_200_000;
    const dirtyStatus = await webGitStatus({ handle, config });
    expect(dirtyStatus.clean).toBe(false);
    expect(dirtyStatus.unstaged).toEqual([{ path: 'chapter2.md', status: 'M' }]);
    expect(indexFile.writeCount).toBe(indexWritesBefore);
  });
});
