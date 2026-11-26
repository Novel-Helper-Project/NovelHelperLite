/* eslint-disable @typescript-eslint/require-await */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import git from 'isomorphic-git';
import {
  GIT_SHADOW_CONFIG_PATH,
  extractSafeGitConfigFromIni,
  isSafeGitRemoteUrl,
  parseGitShadowConfigText,
  renderSafeGitConfigIni,
  sanitizeGitShadowConfig,
  serializeGitShadowConfig,
} from '@anh/compat-core';
import { createWebGitFilesystem } from '../src/services/webGitFilesystem';
import { syncWorkspaceGitShadowConfig } from '../../andrea-novel-helper/src/utils/Git/gitShadowConfigSync';

vi.mock('vscode', () => ({
  workspace: { isTrusted: true, createFileSystemWatcher: vi.fn(), onDidGrantWorkspaceTrust: vi.fn() },
  window: { showInformationMessage: vi.fn() },
  RelativePattern: class {},
  Disposable: class {
    constructor(readonly dispose: () => void) {}
  },
}));

class FakeFile {
  readonly kind = 'file' as const;
  data = new Uint8Array();
  modified = Date.now();
  constructor(readonly name: string) {}
  async getFile() {
    const bytes = this.data.slice();
    return {
      size: bytes.byteLength,
      lastModified: this.modified,
      arrayBuffer: async () => bytes.buffer,
      text: async () => new TextDecoder().decode(bytes),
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
        this.modified = Date.now();
      },
    };
  }
}

class FakeChromiumDir {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, FakeChromiumDir | FakeFile>();
  constructor(readonly name: string, readonly blockGitConfig = true) {}
  queryPermission() {
    return Promise.resolve('granted' as PermissionState);
  }
  requestPermission() {
    return Promise.resolve('granted' as PermissionState);
  }
  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FakeChromiumDir> {
    if (this.name === '.git' && name === 'hooks') {
      throw new DOMException('blocked hooks', 'SecurityError');
    }
    const existing = this.children.get(name);
    if (existing instanceof FakeChromiumDir) return existing;
    if (existing) throw new DOMException('wrong type', 'TypeMismatchError');
    if (!options?.create) throw new DOMException('missing', 'NotFoundError');
    const dir = new FakeChromiumDir(name, this.blockGitConfig);
    this.children.set(name, dir);
    return dir;
  }
  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FakeFile> {
    if (this.blockGitConfig && this.name === '.git' && name === 'config') {
      throw new DOMException('blocked .git/config', 'SecurityError');
    }
    const existing = this.children.get(name);
    if (existing instanceof FakeFile) return existing;
    if (existing) throw new DOMException('wrong type', 'TypeMismatchError');
    if (!options?.create) throw new DOMException('missing', 'NotFoundError');
    const file = new FakeFile(name);
    this.children.set(name, file);
    return file;
  }
  async removeEntry(name: string): Promise<void> {
    if (!this.children.delete(name)) throw new DOMException('missing', 'NotFoundError');
  }
  async *keys() {
    for (const key of this.children.keys()) yield key;
  }
}

describe('Allowlisted Git shadow config sync (compat-core + Lite + Code)', () => {
  const tempDirs: string[] = [];
  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('strictly allowlists Git fields and strips executable/dangerous config keys and credentials', () => {
    const hostileIni = [
      '[core]',
      '\tsshCommand = calc.exe',
      '\tfsmonitor = evil.sh',
      '\thooksPath = /tmp/evil-hooks',
      '[user]',
      '\tname = 林秋',
      '\temail = linqiu@example.com',
      '[remote "origin"]',
      '\turl = https://github.com/user/novel.git',
      '[remote "evil"]',
      '\turl = ext::sh -c calc.exe',
      '[remote "leaked"]',
      '\turl = https://user:secret-token@github.com/user/private.git',
      '[alias]',
      '\tst = !whoami',
    ].join('\n');

    const safe = extractSafeGitConfigFromIni(hostileIni, 'lite', 12345);
    expect(safe.user).toEqual({ name: '林秋', email: 'linqiu@example.com' });
    expect(safe.remotes).toEqual({ origin: { url: 'https://github.com/user/novel.git' } });

    const rendered = renderSafeGitConfigIni(safe);
    expect(rendered).not.toContain('sshCommand');
    expect(rendered).not.toContain('fsmonitor');
    expect(rendered).not.toContain('hooksPath');
    expect(rendered).not.toContain('ext::');
    expect(rendered).not.toContain('secret-token');
    expect(rendered).not.toContain('whoami');

    expect(isSafeGitRemoteUrl('https://github.com/a/b.git')).toBe(true);
    expect(isSafeGitRemoteUrl('ext::sh -c id')).toBe(false);
    expect(isSafeGitRemoteUrl('https://tok:pass@github.com/a/b.git')).toBe(false);
    expect(sanitizeGitShadowConfig({ schemaVersion: 1, source: 'lite', updatedAt: 1, core: { sshCommand: 'bad' } })).toEqual({
      schemaVersion: 1,
      source: 'lite',
      updatedAt: 1,
    });
  });

  it('persists Lite shadow config into novel-helper/.anh-fsdb/git-config.json when Chromium blocks .git/config', async () => {
    const root = new FakeChromiumDir('anh-novel-shadow-test', true);
    await root.getDirectoryHandle('novel-helper', { create: true });
    const entry = {
      kind: 'directory' as const,
      name: root.name,
      path: `${root.name}-${Date.now()}`,
      webHandle: root as unknown as FileSystemDirectoryHandle,
    };
    const fsApi = createWebGitFilesystem(entry);
    await git.init({ fs: fsApi, dir: '/repo', defaultBranch: 'main' });
    await git.setConfig({ fs: fsApi, dir: '/repo', path: 'user.name', value: '网页作者' });
    await git.setConfig({ fs: fsApi, dir: '/repo', path: 'user.email', value: 'web@example.com' });
    await git.addRemote({ fs: fsApi, dir: '/repo', remote: 'origin', url: 'https://github.com/writer/book.git' });

    expect(fsApi.wasGitConfigShadowed()).toBe(true);
    const nhDir = root.children.get('novel-helper') as FakeChromiumDir;
    const fsdbDir = nhDir.children.get('.anh-fsdb') as FakeChromiumDir;
    const shadowFile = fsdbDir.children.get('git-config.json') as FakeFile;
    expect(shadowFile).toBeTruthy();

    const parsed = parseGitShadowConfigText(new TextDecoder().decode(shadowFile.data));
    expect(parsed?.source).toBe('lite');
    expect(parsed?.user).toEqual({ name: '网页作者', email: 'web@example.com' });
    expect(parsed?.remotes?.origin?.url).toBe('https://github.com/writer/book.git');

    // Simulate a fresh page reload with a new shadowKey cache miss: reads back from novel-helper/.anh-fsdb/git-config.json
    const freshFs = createWebGitFilesystem({
      ...entry,
      path: `${entry.path}-reloaded`,
    });
    expect(await git.getConfig({ fs: freshFs, dir: '/repo', path: 'user.name' })).toBe('网页作者');
    expect(await git.getConfig({ fs: freshFs, dir: '/repo', path: 'remote.origin.url' })).toBe(
      'https://github.com/writer/book.git',
    );
  });

  it('Code side refuses untrusted workspaces, heals missing .git/config, applies allowlisted Lite changes, and exports back', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-git-shadow-sync-'));
    tempDirs.push(dir);
    await fs.mkdir(path.join(dir, '.git'), { recursive: true });
    await fs.writeFile(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
    await fs.mkdir(path.join(dir, 'novel-helper', '.anh-fsdb'), { recursive: true });

    const shadowPath = path.join(dir, ...GIT_SHADOW_CONFIG_PATH.split('/'));
    await fs.writeFile(
      shadowPath,
      serializeGitShadowConfig({
        schemaVersion: 1,
        updatedAt: Date.now() + 60_000,
        source: 'lite',
        defaultBranch: 'main',
        user: { name: 'Lite 作者', email: 'lite@example.com' },
        remotes: { origin: { url: 'https://github.com/writer/novel.git' } },
      }),
      'utf8',
    );

    const gitCommands: string[][] = [];
    const fakeRunGit = async (args: string[], cwd: string) => {
      gitCommands.push(args);
      if (args[0] === 'init') {
        await fs.writeFile(path.join(cwd, '.git', 'config'), '[core]\n\trepositoryformatversion = 0\n', 'utf8');
      } else if (args[0] === 'config' && args[1] === '--local') {
        const key = args[2]!;
        const val = args[3]!;
        const current = await fs.readFile(path.join(cwd, '.git', 'config'), 'utf8');
        await fs.writeFile(
          path.join(cwd, '.git', 'config'),
          `${current}\n[user]\n\t${key.split('.')[1]} = ${val}\n`,
          'utf8',
        );
      } else if (args[0] === 'remote' && (args[1] === 'add' || args[1] === 'set-url')) {
        const current = await fs.readFile(path.join(cwd, '.git', 'config'), 'utf8');
        await fs.writeFile(
          path.join(cwd, '.git', 'config'),
          `${current}\n[remote "${args[2]}"]\n\turl = ${args[3]}\n`,
          'utf8',
        );
      }
      return { code: 0, stdout: '', stderr: '' };
    };

    // 1. Untrusted workspace must be skipped completely.
    const untrusted = await syncWorkspaceGitShadowConfig(dir, { isTrusted: false, runGit: fakeRunGit });
    expect(untrusted.skippedReason).toBe('untrusted');
    expect(gitCommands).toEqual([]);

    // 2. Trusted workspace heals init, applies user & confirmed remote, and exports back.
    const confirmed: string[] = [];
    const synced = await syncWorkspaceGitShadowConfig(dir, {
      isTrusted: true,
      runGit: fakeRunGit,
      confirmRemoteChange: async (name, _oldUrl, newUrl) => {
        confirmed.push(`${name}:${newUrl}`);
        return true;
      },
    });
    expect(synced.healedInit).toBe(true);
    expect(synced.appliedUser).toBe(true);
    expect(synced.appliedRemotes).toEqual(['origin']);
    expect(confirmed).toEqual(['origin:https://github.com/writer/novel.git']);
    expect(gitCommands).toEqual([
      ['init', '-b', 'main'],
      ['config', '--local', 'user.name', 'Lite 作者'],
      ['config', '--local', 'user.email', 'lite@example.com'],
      ['remote', 'add', 'origin', 'https://github.com/writer/novel.git'],
    ]);

    // 3. Running sync again is idempotent (no redundant git writes or exports).
    gitCommands.length = 0;
    const secondPass = await syncWorkspaceGitShadowConfig(dir, { isTrusted: true, runGit: fakeRunGit });
    expect(secondPass.healedInit).toBe(false);
    expect(secondPass.appliedUser).toBe(false);
    expect(secondPass.appliedRemotes).toEqual([]);
    expect(gitCommands).toEqual([]);
  });
});
