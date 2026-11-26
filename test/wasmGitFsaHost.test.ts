/* In-memory FileSystemHandle mocks preserve the async browser contract. */
/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it } from 'vitest';
import { createWasmGitFsaHost } from '../src/services/wasmGitFsaHost';
import { isWasmGitJspiSupported } from '../src/services/wasmGitFsaEngine';

type MemNode = MemDir | MemFile;

class MemFile {
  readonly kind = 'file' as const;
  data: Uint8Array;
  lastModified = 1_700_000_000_000;
  movedTo: string | null = null;
  constructor(
    readonly name: string,
    text = '',
    private readonly parentDir?: MemDir,
    readonly enableNativeMove = false,
  ) {
    this.data = new TextEncoder().encode(text);
  }
  async getFile() {
    const bytes = this.data.slice();
    return {
      size: bytes.byteLength,
      lastModified: this.lastModified,
      arrayBuffer: async () => bytes.buffer,
      text: async () => new TextDecoder().decode(bytes),
    };
  }
  async createWritable() {
    let next = this.data;
    return {
      write: async (val: ArrayBuffer | Uint8Array | string) => {
        if (typeof val === 'string') next = new TextEncoder().encode(val);
        else if (val instanceof Uint8Array) next = val.slice();
        else next = new Uint8Array(val.slice(0));
      },
      close: async () => {
        this.data = next;
        this.lastModified += 1000;
      },
    };
  }
  async move(targetDir: MemDir, newName: string) {
    if (!this.enableNativeMove) throw new Error('move not supported');
    this.parentDir?.children.delete(this.name);
    targetDir.children.set(newName, this);
    this.movedTo = newName;
  }
}

class MemDir {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, MemNode>();
  blockConfigAccess = false;
  constructor(readonly name: string) {}
  async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
    if (name === 'hooks' && this.name === '.git') {
      throw new DOMException('blocked hooks', 'SecurityError');
    }
    const ex = this.children.get(name);
    if (ex instanceof MemDir) return ex;
    if (ex) throw new DOMException('type mismatch', 'TypeMismatchError');
    if (!opts?.create) throw new DOMException('not found', 'NotFoundError');
    const dir = new MemDir(name);
    this.children.set(name, dir);
    return dir;
  }
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    if (this.blockConfigAccess && this.name === '.git' && name === 'config') {
      throw new DOMException('blocked .git/config', 'SecurityError');
    }
    const ex = this.children.get(name);
    if (ex instanceof MemFile) return ex;
    if (ex) throw new DOMException('type mismatch', 'TypeMismatchError');
    if (!opts?.create) throw new DOMException('not found', 'NotFoundError');
    const file = new MemFile(name, '', this);
    this.children.set(name, file);
    return file;
  }
  async removeEntry(name: string) {
    if (!this.children.has(name)) throw new DOMException('not found', 'NotFoundError');
    this.children.delete(name);
  }
  async *entries(): AsyncIterableIterator<[string, MemNode]> {
    for (const pair of this.children.entries()) yield pair;
  }
}

describe('wasm-git async FSAFS host adapter', () => {
  it('prefetches file stats in readdirWithStats and supports read/write/rename', async () => {
    const root = new MemDir('book-repo');
    root.children.set('chapter1.md', new MemFile('chapter1.md', '# 第一章', root));
    const sub = new MemDir('notes');
    root.children.set('notes', sub);

    const host = createWasmGitFsaHost(root as unknown as FileSystemDirectoryHandle, 'test-book-1');
    const entries = await host.readdirWithStats('');
    expect(entries).not.toBeNull();
    expect(entries!.find((e) => e.name === 'chapter1.md')?.size).toBe(new TextEncoder().encode('# 第一章').byteLength);
    expect(entries!.find((e) => e.name === 'notes')?.kind).toBe('directory');

    // Write + rename (copy fallback)
    const lockBytes = new TextEncoder().encode('new-index-bytes');
    await host.writeFile('.git/index.lock', lockBytes);
    await host.renameFile('.git/index.lock', '.git/index', lockBytes);
    expect(await host.stat('.git/index.lock')).toBeNull();
    const indexRead = await host.readFile('.git/index');
    expect(new TextDecoder().decode(indexRead?.bytes)).toBe('new-index-bytes');

    // Native FileSystemFileHandle.move() fast-path
    const dotGit = await root.getDirectoryHandle('.git');
    const movable = new MemFile('HEAD.lock', 'ref: refs/heads/main\n', dotGit, true);
    dotGit.children.set('HEAD.lock', movable);
    await host.renameFile('.git/HEAD.lock', '.git/HEAD', movable.data);
    expect(movable.movedTo).toBe('HEAD');
    expect(dotGit.children.has('HEAD')).toBe(true);
    expect(dotGit.children.has('HEAD.lock')).toBe(false);
  });

  it('transparently shadows .git/config and virtualizes .git/hooks when Chromium blocks access', async () => {
    const root = new MemDir('blocked-repo');
    const dotGit = new MemDir('.git');
    dotGit.blockConfigAccess = true;
    dotGit.children.set('HEAD', new MemFile('HEAD', 'ref: refs/heads/main\n', dotGit));
    root.children.set('.git', dotGit);

    const host = createWasmGitFsaHost(root as unknown as FileSystemDirectoryHandle, 'test-blocked-1');

    // Reading blocked `.git/config` returns default shadow config cleanly.
    const cfg = await host.readFile('.git/config');
    expect(cfg).not.toBeNull();
    expect(new TextDecoder().decode(cfg!.bytes)).toContain('repositoryformatversion = 0');
    expect(host.wasGitConfigShadowed()).toBe(true);

    // Writing blocked `.git/config` persists to shadow store instead of throwing SecurityError.
    const customIni = '[core]\n\trepositoryformatversion = 0\n[user]\n\tname = Tester\n\temail = t@example.com\n';
    await host.writeFile('.git/config', new TextEncoder().encode(customIni));
    const afterWrite = await host.readFile('.git/config');
    expect(new TextDecoder().decode(afterWrite!.bytes)).toContain('name = Tester');

    // Virtual `.git/hooks` succeeds without throwing SecurityError.
    await expect(host.mkdir('.git/hooks')).resolves.toBeUndefined();
    expect(await host.stat('.git/hooks')).toEqual({ kind: 'directory', size: 4096, mtimeMs: 0 });
    expect(await host.readdirWithStats('.git/hooks')).toEqual([]);

    // Capability probe returns a boolean cleanly in any runtime.
    expect(typeof isWasmGitJspiSupported()).toBe('boolean');
  });
});
