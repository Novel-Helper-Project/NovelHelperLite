import { describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
vi.mock('src/services/storage', () => ({
  storage: {
    get: () => Promise.resolve(null),
    set: () => Promise.resolve(),
  },
}));
import {
  countAheadBehind,
  getGitStatus,
  probeWorkspaceHasDotGit,
  setGitWorkspaceRoot,
} from '../src/services/gitSync';

describe('Git safe sync state', () => {
  it('classifies ahead, behind and diverged histories', () => {
    expect(countAheadBehind(['local', 'base'], ['base'])).toEqual({ ahead: 1, behind: 0, diverged: false });
    expect(countAheadBehind(['base'], ['remote', 'base'])).toEqual({ ahead: 0, behind: 1, diverged: false });
    expect(countAheadBehind(['local', 'base'], ['remote', 'base'])).toEqual({ ahead: 1, behind: 1, diverged: true });
  });

  it('does not falsely report repository=false when .git exists on disk and status reading fails', async () => {
    const dotGitHandle = {
      kind: 'directory',
      name: '.git',
      getFileHandle: () => Promise.reject(new DOMException('blocked by browser', 'SecurityError')),
      getDirectoryHandle: () => Promise.reject(new DOMException('missing', 'NotFoundError')),
    };
    const rootHandle = {
      kind: 'directory',
      name: 'existing-git-book',
      getDirectoryHandle: (name: string) =>
        name === '.git'
          ? Promise.resolve(dotGitHandle)
          : Promise.reject(new DOMException('missing', 'NotFoundError')),
      getFileHandle: () => Promise.reject(new DOMException('missing', 'NotFoundError')),
    } as unknown as FileSystemDirectoryHandle;
    const reactiveRoot = reactive({
      kind: 'directory' as const,
      name: 'existing-git-book',
      path: 'existing-git-book',
      webHandle: rootHandle,
    });
    expect(await probeWorkspaceHasDotGit(reactiveRoot)).toBe(true);
    setGitWorkspaceRoot(reactiveRoot);
    try {
      const status = await getGitStatus();
      expect(status.repository).toBe(true);
      expect(status.message).toContain('安全策略');
      expect(status.error).toContain('安全策略');
    } finally {
      setGitWorkspaceRoot(null);
    }
  });

  it('installs globalThis.Buffer via bufferPolyfill when absent in browser/worker environments', async () => {
    const { ensureBufferPolyfill } = await import('../src/services/bufferPolyfill');
    const fakeGlobal: { Buffer?: unknown } = {};
    const installed = ensureBufferPolyfill(fakeGlobal);
    expect(typeof fakeGlobal.Buffer).toBe('function');
    expect(installed.from('anh').toString('utf8')).toBe('anh');
  });
});
