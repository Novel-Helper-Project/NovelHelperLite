import { describe, expect, it } from 'vitest';
import git from 'isomorphic-git';
import { createWebGitFilesystem } from '../src/services/webGitFilesystem';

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
