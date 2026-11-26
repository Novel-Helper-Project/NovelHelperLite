import { afterEach, describe, expect, it } from 'vitest';
import { createInMemoryHostTransportPair, HostRpcEndpoint } from 'src/host/rpc';
import { bindExtHostRuntime } from 'src/host/extHostRuntime';
import type { ExtHostServiceMap } from 'src/host/protocol';
import { IndexedDbStorageAdapter } from 'src/services/storage/indexedDb';

interface MockFileNode {
  kind: 'file';
  name: string;
  data: Uint8Array;
  lastModified: number;
}

interface MockDirNode {
  kind: 'directory';
  name: string;
  children: Map<string, MockFileNode | MockDirNode>;
}

function createMockFileHandle(node: MockFileNode): FileSystemFileHandle {
  return {
    kind: 'file',
    name: node.name,
    async getFile() {
      const bytes = node.data;
      return {
        size: bytes.byteLength,
        lastModified: node.lastModified,
        text: () => Promise.resolve(new TextDecoder().decode(bytes)),
        arrayBuffer: () =>
          Promise.resolve(
            bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          ),
      } as unknown as File;
    },
    async createWritable() {
      let pending: Uint8Array = new Uint8Array();
      return {
        async write(chunk: unknown) {
          if (typeof chunk === 'string') {
            pending = new TextEncoder().encode(chunk);
          } else if (chunk instanceof ArrayBuffer) {
            pending = new Uint8Array(chunk);
          } else if (chunk instanceof Blob) {
            pending = new Uint8Array(await chunk.arrayBuffer());
          } else if (ArrayBuffer.isView(chunk)) {
            pending = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
          }
        },
        close() {
          node.data = pending;
          node.lastModified = Date.now();
          return Promise.resolve();
        },
        abort() {
          return Promise.resolve();
        },
      } as unknown as FileSystemWritableFileStream;
    },
  } as unknown as FileSystemFileHandle;
}

function createMockDirHandle(node: MockDirNode): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name: node.name,
    async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
      for (const [name, child] of node.children) {
        yield [
          name,
          child.kind === 'directory' ? createMockDirHandle(child) : createMockFileHandle(child),
        ];
      }
    },
    getFileHandle(name: string, options?: { create?: boolean }) {
      const existing = node.children.get(name);
      if (existing && existing.kind === 'file') return Promise.resolve(createMockFileHandle(existing));
      if (!existing && options?.create) {
        const created: MockFileNode = {
          kind: 'file',
          name,
          data: new Uint8Array(),
          lastModified: Date.now(),
        };
        node.children.set(name, created);
        return Promise.resolve(createMockFileHandle(created));
      }
      return Promise.reject(Object.assign(new Error(`Not found: ${name}`), { name: 'NotFoundError' }));
    },
    getDirectoryHandle(name: string, options?: { create?: boolean }) {
      const existing = node.children.get(name);
      if (existing && existing.kind === 'directory') {
        return Promise.resolve(createMockDirHandle(existing));
      }
      if (!existing && options?.create) {
        const created: MockDirNode = { kind: 'directory', name, children: new Map() };
        node.children.set(name, created);
        return Promise.resolve(createMockDirHandle(created));
      }
      return Promise.reject(Object.assign(new Error(`Not found: ${name}`), { name: 'NotFoundError' }));
    },
  } as unknown as FileSystemDirectoryHandle;
}

describe('Async off-main-thread framework offload', () => {
  const originalIndexedDb = globalThis.indexedDB;
  const originalLocalStorage = globalThis.localStorage;

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('runs webFs file read/write/copy/tree/watchSnapshot and csv parse/serialize inside Extension Host RPC', async () => {
    const [mainTransport, extTransport] = createInMemoryHostTransportPair({ clone: false });
    const extEndpoint = new HostRpcEndpoint(extTransport);
    const runtime = bindExtHostRuntime(extEndpoint);
    const mainEndpoint = new HostRpcEndpoint(mainTransport);

    const call = <M extends keyof ExtHostServiceMap>(
      method: M,
      params: ExtHostServiceMap[M]['params'],
    ) => mainEndpoint.call<ExtHostServiceMap[M]['params'], ExtHostServiceMap[M]['result']>(method, params);

    const rootNode: MockDirNode = {
      kind: 'directory',
      name: 'novel',
      children: new Map([
        [
          '.git',
          {
            kind: 'directory',
            name: '.git',
            children: new Map([
              [
                'HEAD',
                {
                  kind: 'file',
                  name: 'HEAD',
                  data: new TextEncoder().encode('ref: refs/heads/main\n'),
                  lastModified: 1000,
                },
              ],
            ]),
          },
        ],
        [
          'chapters',
          {
            kind: 'directory',
            name: 'chapters',
            children: new Map([
              [
                'ch1.md',
                {
                  kind: 'file',
                  name: 'ch1.md',
                  data: new TextEncoder().encode('# 第一章\n你好世界'),
                  lastModified: 2000,
                },
              ],
            ]),
          },
        ],
      ]),
    };

    const rootHandle = createMockDirHandle(rootNode);

    // 1. Write text & read text + bytes
    const { handle: createdHandle } = await call('webFs.writeText', {
      dirHandle: rootHandle,
      name: 'notes.txt',
      content: '异步写入成功',
    });
    expect(await call('webFs.readText', { handle: createdHandle })).toBe('异步写入成功');

    await call('webFs.writeFileHandle', { handle: createdHandle, content: '覆盖写入成功' });
    const bytes = await call('webFs.readBytes', { handle: createdHandle });
    expect(new TextDecoder().decode(bytes)).toBe('覆盖写入成功');

    // 2. Write binary & copy
    const binPayload = new Uint8Array([1, 2, 3, 4]);
    const { handle: binHandle } = await call('webFs.writeBinary', {
      dirHandle: rootHandle,
      name: 'data.bin',
      content: binPayload,
    });
    expect(Array.from(await call('webFs.readBytes', { handle: binHandle }))).toEqual([1, 2, 3, 4]);

    await call('webFs.copy', {
      sourceHandle: createdHandle,
      sourceKind: 'file',
      destDirHandle: rootHandle,
      targetName: 'notes-copy.txt',
    });
    const copyHandle = await rootHandle.getFileHandle('notes-copy.txt');
    expect(await call('webFs.readText', { handle: copyHandle })).toBe('覆盖写入成功');

    // 3. Build tree skips recursive .git descent
    const tree = await call('webFs.buildTree', { dirHandle: rootHandle, basePath: 'novel' });
    const gitNode = tree.find((n) => n.name === '.git');
    const chaptersNode = tree.find((n) => n.name === 'chapters');
    expect(gitNode?.children).toEqual([]);
    expect(chaptersNode?.children?.map((c) => c.name)).toEqual(['ch1.md']);

    // 4. Watch snapshot skips .git and returns accurate stamps
    const snapshot = await call('webFs.watchSnapshot', {
      rootHandle,
      base: [],
      pattern: '**/*',
      nocase: false,
      maxEntries: 500,
    });
    const paths = snapshot.map(([p]) => p);
    expect(paths).toContain('chapters/ch1.md');
    expect(paths).toContain('notes.txt');
    expect(paths.some((p) => p.startsWith('.git'))).toBe(false);

    // 5. CSV parse & serialize in Worker
    const parsedCsv = await call('csv.parse', {
      content: 'name,type\n林雾,主角\n',
      fileName: 'roles.csv',
    });
    expect(parsedCsv.rows).toEqual([
      ['name', 'type'],
      ['林雾', '主角'],
    ]);
    const serializedCsv = await call('csv.serialize', parsedCsv);
    expect(serializedCsv).toBe('name,type\n林雾,主角');

    runtime.dispose();
    extEndpoint.dispose();
    mainEndpoint.dispose();
  });

  it('stores values asynchronously in IndexedDbStorageAdapter and lazily migrates legacy localStorage keys', async () => {
    const kv = new Map<string, unknown>();
    const legacy = new Map<string, string>([['novel-helper-legacyKey', JSON.stringify({ migrated: 42 })]]);

    const mockLocalStorage = {
      get length() {
        return legacy.size;
      },
      key: (i: number) => Array.from(legacy.keys())[i] ?? null,
      getItem: (k: string) => legacy.get(k) ?? null,
      setItem: (k: string, v: string) => {
        legacy.set(k, v);
      },
      removeItem: (k: string) => {
        legacy.delete(k);
      },
    };

    const makeRequest = <T>(executor: () => T) => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        try {
          req.result = executor();
          (req.onsuccess as (() => void) | undefined)?.();
        } catch (err) {
          req.error = err;
          (req.onerror as (() => void) | undefined)?.();
        }
      });
      return req;
    };

    const mockDb = {
      objectStoreNames: { contains: () => true },
      transaction() {
        const tx: Record<string, unknown> = {
          objectStore() {
            return {
              put(val: unknown, key: string) {
                return makeRequest(() => {
                  kv.set(key, val);
                  queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                  return key;
                });
              },
              get(key: string) {
                return makeRequest(() => kv.get(key));
              },
              getKey(key: string) {
                return makeRequest(() => (kv.has(key) ? key : undefined));
              },
              delete(key: string) {
                return makeRequest(() => {
                  kv.delete(key);
                  queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                  return undefined;
                });
              },
              getAllKeys() {
                return makeRequest(() => Array.from(kv.keys()));
              },
            };
          },
        };
        return tx;
      },
      close() {},
    };

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockLocalStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: {
        open() {
          return makeRequest(() => mockDb);
        },
      },
      configurable: true,
      writable: true,
    });

    const adapter = new IndexedDbStorageAdapter('novel-helper-');

    // Legacy key is read seamlessly and migrated into IndexedDB
    expect(await adapter.get<{ migrated: number }>('legacyKey')).toEqual({ migrated: 42 });
    // Flush async lazy migration
    await new Promise((r) => setTimeout(r, 10));
    expect(kv.get('novel-helper-legacyKey')).toEqual({ migrated: 42 });
    expect(legacy.has('novel-helper-legacyKey')).toBe(false);

    // Direct set / has / keys / remove
    await adapter.set('draft', { text: 'hello' });
    expect(await adapter.has('draft')).toBe(true);
    expect(await adapter.get<{ text: string }>('draft')).toEqual({ text: 'hello' });
    expect(await adapter.keys()).toEqual(expect.arrayContaining(['legacyKey', 'draft']));
    await adapter.remove('draft');
    expect(await adapter.has('draft')).toBe(false);
  });
});
