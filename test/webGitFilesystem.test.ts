/* In-memory FileSystemHandle methods preserve the asynchronous browser contract. */
/* eslint-disable @typescript-eslint/require-await */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import git from 'isomorphic-git';
import { createWebGitFilesystem } from '../src/services/webGitFilesystem';
import { readWritingGitGuard } from '../src/anh/writingGitGuard';
import { cloneGitWorkspace, commitGitWorkspace, getGitStatus, setGitWorkspaceRoot } from '../src/services/gitSync';
import { createGitWorkspaceSetup } from '../src/services/gitWorkspaceSetup';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import { stageGitWorkspaceChanges } from '../src/services/gitWorkspaceIndex';
const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock('src/services/storage', () => ({ storage: {
  get: (key: string) => Promise.resolve(saved.get(key)),
  set: (key: string, value: unknown) => { saved.set(key, value); return Promise.resolve(); },
} }));
vi.mock('src/services/filesystem', () => ({ default: {
  getPlatform: () => 'web',
  list: async (entry: { webHandle: MemoryDirectory }) => [...entry.webHandle.children.values()],
} }));

type MemoryNode = MemoryDirectory | MemoryFile;

class MemoryFile {
  readonly kind = 'file' as const;
  data = new Uint8Array();

  constructor(readonly name: string) {}

  async getFile() {
    const bytes = this.data.slice();
    return {
      size: bytes.byteLength,
      lastModified: 1,
      arrayBuffer: () => Promise.resolve(bytes.buffer),
      text: () => Promise.resolve(new TextDecoder().decode(bytes)),
    };
  }

  async createWritable() {
    let next = this.data;
    return {
      write: async (value: string | ArrayBuffer) => {
        next = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value.slice(0));
      },
      close: async () => {
        this.data = next;
      },
    };
  }
}

class MemoryDirectory {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, MemoryNode>();

  constructor(readonly name: string) {}

  queryPermission() {
    return Promise.resolve('granted' as PermissionState);
  }

  requestPermission() {
    return Promise.resolve('granted' as PermissionState);
  }

  getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const existing = this.children.get(name);
    if (existing instanceof MemoryDirectory) return Promise.resolve(existing);
    if (existing) return Promise.reject(new DOMException('wrong type', 'TypeMismatchError'));
    if (!options?.create) return Promise.reject(new DOMException('missing', 'NotFoundError'));
    const directory = new MemoryDirectory(name);
    this.children.set(name, directory);
    return Promise.resolve(directory);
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

  async *keys() {
    for (const name of this.children.keys()) yield name;
  }
}

describe('Web Git real-workspace filesystem', () => {
  it('checks clean, staged, reverted-index and untracked writing paths in the actual browser directory', async () => {
    const root = new MemoryDirectory('writing-book');
    const entry = { kind: 'directory' as const, name: root.name, path: root.name,
      webHandle: root as unknown as FileSystemDirectoryHandle };
    const fs = createWebGitFilesystem(entry);
    expect(await readWritingGitGuard(entry, () => {})).toBeUndefined();
    await git.init({ fs, dir: '/repo', defaultBranch: 'main' });
    expect(await readWritingGitGuard(entry, () => {})).toBeUndefined();
    await fs.promises.writeFile('/repo/手机 灵感.md', 'original');
    await git.add({ fs, dir: '/repo', filepath: '手机 灵感.md' });
    await git.commit({ fs, dir: '/repo', message: 'initial', author: { name: 'Test', email: 'test@example.invalid' } });
    expect(await (await readWritingGitGuard(entry, () => {}))!.shouldCount('手机 灵感.md')).toBe(false);
    await fs.promises.writeFile('/repo/手机 灵感.md', 'staged');
    await git.add({ fs, dir: '/repo', filepath: '手机 灵感.md' });
    expect(await (await readWritingGitGuard(entry, () => {}))!.shouldCount('手机 灵感.md')).toBe(true);
    await fs.promises.writeFile('/repo/手机 灵感.md', 'original');
    await fs.promises.writeFile('/repo/新增.md', 'idea');
    const guard = (await readWritingGitGuard(entry, () => {}))!;
    expect(await guard.shouldCount('手机 灵感.md')).toBe(true);
    expect(await guard.shouldCount('新增.md')).toBe(true);
    expect(await guard.shouldCount('unrelated.md')).toBe(false);
    let retired = false;
    const captured = (await readWritingGitGuard(entry, () => { if (retired) throw new Error('retired'); }))!;
    retired = true;
    expect(() => captured.shouldCount('新增.md')).toThrow('retired');
  });
  it('commits already-staged changes rather than reporting nothing to commit', async () => {
    const root = new MemoryDirectory('staged-book');
    const entry = { kind: 'directory' as const, name: root.name, path: root.name,
      webHandle: root as unknown as FileSystemDirectoryHandle };
    const fs = createWebGitFilesystem(entry);
    await git.init({ fs, dir: '/repo', defaultBranch: 'main' });
    await fs.promises.writeFile('/repo/chapter.md', 'first');
    await git.add({ fs, dir: '/repo', filepath: 'chapter.md' });
    await git.commit({ fs, dir: '/repo', message: 'initial', author: { name: 'Test', email: 'test@example.invalid' } });
    await fs.promises.writeFile('/repo/chapter.md', 'already staged');
    await git.add({ fs, dir: '/repo', filepath: 'chapter.md' });
    setGitWorkspaceRoot(entry);
    const status = await commitGitWorkspace({ remoteUrl: '' });
    expect(status.clean).toBe(true);
    expect(await git.log({ fs, dir: '/repo' })).toHaveLength(2);
    expect(await fs.promises.readFile('/repo/chapter.md', 'utf8')).toBe('already staged');
    // Commit-all should not create an empty commit after an indexed edit is reverted on disk.
    await fs.promises.writeFile('/repo/chapter.md', 'temporary edit');
    await git.add({ fs, dir: '/repo', filepath: 'chapter.md' });
    await fs.promises.writeFile('/repo/chapter.md', 'already staged');
    const unchanged = await commitGitWorkspace({ remoteUrl: '' });
    expect(unchanged.message).toBe('没有需要提交的变更');
    expect(await git.log({ fs, dir: '/repo' })).toHaveLength(2);
    setGitWorkspaceRoot(null);
  });

  it('refuses cloning into a folder containing only .git before making any network request', async () => {
    const root = new MemoryDirectory('existing-repo');
    await root.getDirectoryHandle('.git', { create: true });
    setGitWorkspaceRoot({ kind: 'directory', name: root.name, path: root.name,
      webHandle: root as unknown as FileSystemDirectoryHandle });
    await expect(cloneGitWorkspace({ remoteUrl: 'https://example.invalid/book.git' })).rejects.toThrow('空工作区');
    expect(root.children.has('.git')).toBe(true);
    setGitWorkspaceRoot(null);
  });

  it('supports isomorphic-git init, binary add, commit and status in the selected directory', async () => {
    const root = new MemoryDirectory('book');
    const fs = createWebGitFilesystem({
      kind: 'directory',
      name: 'book',
      path: 'book',
      webHandle: root as unknown as FileSystemDirectoryHandle,
    });

    await git.init({ fs, dir: '/repo', defaultBranch: 'main' });
    await fs.promises.writeFile('/repo/cover.bin', new Uint8Array([0, 255, 1, 2]));
    await git.add({ fs, dir: '/repo', filepath: 'cover.bin' });
    const oid = await git.commit({
      fs,
      dir: '/repo',
      message: 'binary fixture',
      author: { name: 'Test', email: 'test@example.invalid' },
    });

    expect(oid).toMatch(/^[0-9a-f]{40}$/u);
    expect(await fs.promises.readFile('/repo/.git/HEAD', 'utf8')).toContain('refs/heads/main');
    expect(await git.status({ fs, dir: '/repo', filepath: 'cover.bin' })).toBe('unmodified');

    await fs.promises.writeFile('/repo/cover.bin', new Uint8Array([0, 254, 1, 2]));
    expect(await git.status({ fs, dir: '/repo', filepath: 'cover.bin' })).toBe('*modified');
  });
});


describe('original wizard Git setup in a real browser directory', () => {
  beforeEach(() => saved.clear());
  it('configures browser-wide identity before a workspace is opened and keeps local writes unavailable', async () => {
    const setup = createGitWorkspaceSetup(null, () => {});
    await setup.configureIdentity('手机作者', 'phone@example.com', 'global');
    expect(await setup.state()).toMatchObject({ hasRepo: false, globalName: '手机作者', globalScopeLabel: '当前浏览器的 ANH Lite' });
    await expect(setup.init()).rejects.toThrow('工作区');
    await expect(setup.configureIdentity('作者', 'writer@example.com', 'local')).rejects.toThrow('先初始化');
  });
  function book() {
    const handle = new MemoryDirectory('wizard-book');
    const root = { kind: 'directory' as const, name: handle.name, path: handle.name,
      webHandle: handle as unknown as FileSystemDirectoryHandle };
    let current = true;
    const setup = createGitWorkspaceSetup(root, () => { if (!current) throw new Error('workspace retired'); });
    return { root, setup, fs: createWebGitFilesystem(root), retire: () => { current = false; } };
  }
  it('stores browser-wide identity without creating a repository or changing another workspace local identity', async () => {
    const first = book(), second = book();
    expect(await first.setup.state()).toMatchObject({ installed: true, hasRepo: false, globalScopeLabel: '当前浏览器的 ANH Lite' });
    await first.setup.configureIdentity('手机作者', 'phone@example.com', 'global');
    expect((await second.setup.state()).globalName).toBe('手机作者');
    expect((await first.setup.state()).hasRepo).toBe(false);
    await second.setup.init();
    await second.setup.configureIdentity('Code作者', 'code@example.com', 'local');
    expect((await second.setup.state()).localName).toBe('Code作者');
    expect((await first.setup.state()).localName).toBe('');
    expect(await git.getConfig({ fs: second.fs, dir: '/repo', path: 'user.email' })).toBe('code@example.com');
  });
  it('creates real commits with configured identity and later sync keeps using it', async () => {
    const value = book();
    await value.setup.init();
    await value.setup.configureIdentity('手机记录者', 'writer@example.com', 'local');
    await value.fs.promises.writeFile('/repo/.gitignore', 'ignored/\n');
    await value.fs.promises.mkdir('/repo/ignored');
    await value.fs.promises.writeFile('/repo/ignored/private.md', 'ignored');
    await value.fs.promises.writeFile('/repo/灵感.md', '回家继续');
    await value.setup.initialCommit();
    const [initial] = await git.log({ fs: value.fs, dir: '/repo' });
    expect(initial?.commit.author.name).toBe('手机记录者');
    expect(initial?.commit.message.trim()).toBe('chore: initialize novel helper project');
    expect(await git.listFiles({ fs: value.fs, dir: '/repo' })).toEqual(['.gitignore', '灵感.md']);
    await expect(value.setup.initialCommit()).rejects.toThrow('没有需要创建初始提交的变更');
    await value.fs.promises.writeFile('/repo/灵感.md', '回家继续写作');
    setGitWorkspaceRoot(value.root);
    await commitGitWorkspace({ remoteUrl: '' }, '继续写作');
    const [next] = await git.log({ fs: value.fs, dir: '/repo' });
    expect(next?.commit.author.name).toBe('手机记录者');
    expect(next?.commit.author.email).toBe('writer@example.com');
  });
  it('does not substitute a global identity for an invalid local scope request', async () => {
    const value = book();
    await expect(value.setup.configureIdentity('Writer', 'writer@example.com', 'local')).rejects.toThrow('先初始化');
    expect(saved.size).toBe(0);
    await expect(value.setup.configureIdentity('Bad\nName', 'writer@example.com', 'global')).rejects.toThrow('有效');
    expect(saved.size).toBe(0);
    await value.setup.init();
    await expect(value.setup.initialCommit()).rejects.toThrow('有效');
    expect(await git.listFiles({ fs: value.fs, dir: '/repo' })).toEqual([]);
  });
  it('rejects a real unmerged index before staging and preserves every file, object and ref', async () => {
    const value = book(), fs = value.fs, dir = '/repo';
    const author = { name: 'Writer', email: 'writer@example.com' };
    await value.setup.init();
    await value.setup.configureIdentity(author.name, author.email, 'local');
    const commit = async (content: string) => {
      await fs.promises.writeFile('/repo/chapter.md', content);
      await git.add({ fs, dir, filepath: 'chapter.md' });
      await git.commit({ fs, dir, message: content, author });
    };
    await commit('base\n');
    await git.branch({ fs, dir, ref: 'phone' });
    await commit('desktop\n');
    await git.checkout({ fs, dir, ref: 'phone' });
    await commit('phone\n');
    await git.checkout({ fs, dir, ref: 'main' });
    await expect(git.merge({ fs, dir, ours: 'main', theirs: 'phone', author, abortOnConflict: false }))
      .rejects.toMatchObject({ code: 'MergeConflictError' });
    const snapshot = (): Record<string, number[]> => {
      const result: Record<string, number[]> = {};
      const walk = (directory: MemoryDirectory, path: string) => {
        for (const [name, node] of directory.children) {
          if (node instanceof MemoryDirectory) walk(node, `${path}/${name}`);
          else result[`${path}/${name}`] = Array.from(node.data);
        }
      };
      walk(value.root.webHandle as unknown as MemoryDirectory, '');
      return result;
    };
    const before = snapshot();
    expect(await fs.promises.readFile('/repo/chapter.md', 'utf8')).toContain('<<<<<<<');
    await expect(stageGitWorkspaceChanges(fs)).rejects.toThrow('存在 Git 冲突');
    expect(snapshot()).toEqual(before);
    await expect(value.setup.initialCommit()).rejects.toThrow('存在 Git 冲突');
    expect(snapshot()).toEqual(before);
    setGitWorkspaceRoot(value.root);
    try {
      expect(await getGitStatus()).toMatchObject({ repository: true, clean: false, conflicts: ['chapter.md'] });
      expect(snapshot()).toEqual(before);
      await expect(commitGitWorkspace({ remoteUrl: '' })).rejects.toThrow('存在 Git 冲突');
      expect(snapshot()).toEqual(before);
    } finally { setGitWorkspaceRoot(null); }
  });
  it('retires a queued native-or-browser Git operation before it writes', async () => {
    const value = book();
    let release!: () => void;
    const gate = withWorkspaceMutation(() => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const pending = value.setup.init(), failure = expect(pending).rejects.toThrow('retired');
    value.retire(); release(); await gate; await failure;
    expect((await value.fs.promises.readdir('/repo')).length).toBe(0);
  });
  it('initializes and commits cleanly when Chromium blocks .git/hooks and .git/config, and reports blocked .git root clearly', async () => {
    class ChromiumPolicyDirectory extends MemoryDirectory {
      constructor(
        name: string,
        readonly blockHooks: boolean,
        readonly blockGit = false,
        readonly blockGitConfig = false,
      ) {
        super(name);
      }
      override getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MemoryDirectory> {
        if (this.blockGit && name === '.git') {
          return Promise.reject(new DOMException(
            "Failed to execute 'getDirectoryHandle' on 'FileSystemDirectoryHandle': An attempt was made to break through the security policy of the user agent.",
            'SecurityError',
          ));
        }
        if (this.blockHooks && this.name === '.git' && name === 'hooks') {
          return Promise.reject(new DOMException(
            "Failed to execute 'getDirectoryHandle' on 'FileSystemDirectoryHandle': An attempt was made to break through the security policy of the user agent.",
            'SecurityError',
          ));
        }
        const existing = this.children.get(name);
        if (existing instanceof MemoryDirectory) return Promise.resolve(existing);
        if (existing) return Promise.reject(new DOMException('wrong type', 'TypeMismatchError'));
        if (!options?.create) return Promise.reject(new DOMException('missing', 'NotFoundError'));
        const directory = new ChromiumPolicyDirectory(name, this.blockHooks, false, this.blockGitConfig);
        this.children.set(name, directory);
        return Promise.resolve(directory);
      }
      override getFileHandle(name: string, options?: { create?: boolean }): Promise<MemoryFile> {
        if (this.blockGitConfig && this.name === '.git' && name === 'config') {
          return Promise.reject(new DOMException(
            "Failed to execute 'getFileHandle' on 'FileSystemDirectoryHandle': An attempt was made to break through the security policy of the user agent.",
            'SecurityError',
          ));
        }
        return super.getFileHandle(name, options);
      }
    }
    const root = new ChromiumPolicyDirectory('Temp', true, false, true);
    const entry = { kind: 'directory' as const, name: root.name, path: root.name,
      webHandle: root as unknown as FileSystemDirectoryHandle };
    const setup = createGitWorkspaceSetup(entry, () => {});
    const fs = createWebGitFilesystem(entry);
    expect((await setup.state()).hasRepo).toBe(false);
    await setup.init();
    await setup.configureIdentity('Writer', 'writer@example.com', 'local');
    await fs.promises.writeFile('/repo/anhproject.md', '# Temp\n');
    await setup.initialCommit();
    expect((await setup.state())).toMatchObject({ hasRepo: true, localName: 'Writer', localEmail: 'writer@example.com' });
    expect((root.children.get('.git') as MemoryDirectory).children.has('hooks')).toBe(false);
    expect((root.children.get('.git') as MemoryDirectory).children.has('config')).toBe(false);
    setGitWorkspaceRoot(entry);
    try {
      const status = await getGitStatus();
      expect(status.repository).toBe(true);
      expect(status.clean).toBe(true);
      expect(status.branch).toBe('main');
      expect(status.recentCommits?.length).toBe(1);
    } finally {
      setGitWorkspaceRoot(null);
    }
    await expect(fs.promises.writeFile('/repo/.git/hooks/pre-commit', '#!/bin/sh\n')).rejects.toMatchObject({ code: 'EACCES' });

    const blockedRoot = new ChromiumPolicyDirectory('ProtectedTemp', true, true, true);
    const blockedSetup = createGitWorkspaceSetup(
      { kind: 'directory', name: blockedRoot.name, path: blockedRoot.name, webHandle: blockedRoot as unknown as FileSystemDirectoryHandle },
      () => {},
    );
    await expect(blockedSetup.init()).rejects.toThrow('/repo/.git');
  });
  it('treats an empty or partial .git directory without HEAD/config as uninitialized and heals it on init', async () => {
    const root = new MemoryDirectory('Temp');
    await root.getDirectoryHandle('.git', { create: true });
    const entry = { kind: 'directory' as const, name: root.name, path: root.name,
      webHandle: root as unknown as FileSystemDirectoryHandle };
    const setup = createGitWorkspaceSetup(entry, () => {});
    const fs = createWebGitFilesystem(entry);
    expect((await setup.state()).hasRepo).toBe(false);
    await setup.init();
    expect((await setup.state()).hasRepo).toBe(true);
    await setup.configureIdentity('Writer', 'writer@example.com', 'local');
    await fs.promises.writeFile('/repo/anhproject.md', '# Temp\n');
    await setup.initialCommit();
    expect(await git.log({ fs, dir: '/repo' })).toHaveLength(1);
  });
});
