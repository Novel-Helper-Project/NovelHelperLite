import { afterEach, describe, expect, it } from 'vitest';
import { createInMemoryHostTransportPair, HostRpcEndpoint } from '../src/host/rpc';
import { bindExtHostRuntime } from '../src/host/extHostRuntime';
import { MainThreadExtensionHost } from '../src/host/mainThreadHost';
import { analyzeText, trackingSqlChanges, type TrackingSnapshot } from '@anh/compat-core';
import type { HostRpcEnvelope, HostStateMirrorSnapshot } from '../src/host/protocol';

describe('Lite Editor Extension Host RPC & unified backend runtime', () => {
  const disposables: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of disposables.splice(0).reverse()) dispose();
  });

  function createClonedPair() {
    const [mainTransport, extTransport] = createInMemoryHostTransportPair({ clone: true });
    const extEndpoint = new HostRpcEndpoint(extTransport);
    const runtime = bindExtHostRuntime(extEndpoint);
    const mainEndpoint = new HostRpcEndpoint(mainTransport);
    disposables.push(() => {
      mainEndpoint.dispose();
      runtime.dispose();
      extEndpoint.dispose();
    });
    return { mainEndpoint, extEndpoint, runtime };
  }

  it('synchronizes state mirrors monotonically and answers host.ping over structuredClone RPC', async () => {
    const { mainEndpoint, runtime } = createClonedPair();
    const first: HostStateMirrorSnapshot = {
      generation: 2,
      workspace: { workspaceId: 'ws-2', name: 'Novel', path: '/novel', hasWorkspace: true },
      theme: { kind: 2 },
      documents: [{ uri: '/novel/ch1.md', languageId: 'markdown', version: 1, isDirty: false }],
      activeDocumentUri: '/novel/ch1.md',
    };
    const stale: HostStateMirrorSnapshot = {
      ...first,
      generation: 1,
      workspace: { workspaceId: 'ws-1', name: 'Old', path: '/old', hasWorkspace: true },
    };
    mainEndpoint.notify('mirror.sync', first);
    mainEndpoint.notify('mirror.sync', stale);
    const ping = await mainEndpoint.call<void, { ready: true; generation: number }>('host.ping', undefined);
    expect(ping).toEqual({ ready: true, generation: 2 });
    expect(runtime.mirror.current.workspace.workspaceId).toBe('ws-2');
  });

  it('propagates AbortSignal cancellation and preserves serialized Error.code across RPC', async () => {
    const { mainEndpoint, extEndpoint } = createClonedPair();
    let abortedInWorker = false;
    extEndpoint.register('test.slow', (_payload, ctx) => new Promise((_resolve, reject) => {
      ctx.signal.addEventListener('abort', () => {
        abortedInWorker = true;
        reject(new Error('aborted'));
      }, { once: true });
    }));
    extEndpoint.register('test.fail', () => {
      throw Object.assign(new Error('blocked path'), { code: 'EACCES' });
    });

    const controller = new AbortController();
    const pending = mainEndpoint.call('test.slow', null, { signal: controller.signal });
    controller.abort(new Error('user canceled'));
    await expect(pending).rejects.toThrow('user canceled');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(abortedInWorker).toBe(true);

    await expect(mainEndpoint.call('test.fail', null)).rejects.toMatchObject({
      message: 'blocked path',
      code: 'EACCES',
    });
  });

  it('runs obsidian.scan, roleLibrary.build, and sqlite read/commit/optimize inside the unified ExtHost runtime', async () => {
    const { mainEndpoint } = createClonedPair();

    const scan = await mainEndpoint.call<
      { content: string },
      { headings: Array<{ heading: string }>; tags: Array<{ tag: string }>; wikiLinks: string[] }
    >('obsidian.scan', { content: '# 第一章\n这里提到 #重要设定 和 [[角色卡]]\n' });
    expect(scan.headings.map((h) => h.heading)).toEqual(['第一章']);
    expect(scan.tags.map((t) => t.tag)).toContain('#重要设定');
    expect(scan.wikiLinks).toContain('角色卡');

    const roles = await mainEndpoint.call<unknown, { roles: Array<{ name: string; uuid?: string }>; issues: unknown[] }>(
      'roleLibrary.build',
      {
        files: [
          {
            name: 'characters.json5',
            path: 'novel-helper/characters.json5',
            packagePath: '',
            type: '角色',
            content: '[{ name: "林秋", type: "主角", aliases: ["阿秋"] }]',
          },
          {
            name: 'vocab.txt',
            path: 'novel-helper/vocab.txt',
            packagePath: '',
            type: '词汇',
            content: '星港\n',
          },
        ],
        relationshipFiles: [],
        issues: [],
        priority: {},
        externalFolders: [],
        tags: [],
        prefixes: [],
        generation: { pinyin: false, romanized: false },
      },
    );
    expect(roles.issues).toEqual([]);
    expect(roles.roles.map((r) => r.name)).toEqual(expect.arrayContaining(['林秋', '星港']));
    expect(roles.roles.find((r) => r.name === '星港')?.uuid).toBeTruthy();

    const initial = await mainEndpoint.call<{ baseline: Uint8Array | null }, { snapshot: TrackingSnapshot }>(
      'sqlite.read',
      { baseline: null },
    );
    const nextSnapshot: TrackingSnapshot = JSON.parse(JSON.stringify(initial.snapshot)) as TrackingSnapshot;
    nextSnapshot.files['doc-1'] = {
      uuid: 'doc-1',
      filePath: 'chapters/ch1.md',
      fileName: 'ch1.md',
      fileExtension: '.md',
      size: 12,
      mtime: 1,
      hash: 'abc',
      createdAt: 1,
      updatedAt: 1,
      lastTrackedAt: 1,
      writingStats: { totalMillis: 1000, charsAdded: 12, charsDeleted: 0, lastActiveTime: 1, sessionsCount: 1, averageCPM: 12, buckets: [], sessions: [] },
    };
    nextSnapshot.pathMappings['chapters/ch1.md'] = 'doc-1';
    const statements = trackingSqlChanges(initial.snapshot, nextSnapshot);
    const committed = await mainEndpoint.call<
      { baseline: Uint8Array | null; statements: typeof statements },
      { bytes: Uint8Array }
    >('sqlite.commit', { baseline: null, statements });
    expect(committed.bytes).toBeInstanceOf(Uint8Array);
    expect(committed.bytes.byteLength).toBeGreaterThan(0);

    const reopened = await mainEndpoint.call<{ baseline: Uint8Array | null }, { snapshot: TrackingSnapshot }>(
      'sqlite.read',
      { baseline: committed.bytes },
    );
    expect(reopened.snapshot.files['doc-1']?.filePath).toBe('chapters/ch1.md');

    const optimized = await mainEndpoint.call<
      { baseline: Uint8Array; expected: TrackingSnapshot },
      { bytes: Uint8Array }
    >('sqlite.optimize', { baseline: committed.bytes, expected: reopened.snapshot });
    expect(optimized.bytes.byteLength).toBeGreaterThan(0);

    const prose = '第一章 星港\nHello world 123\n';
    const proseStats = await mainEndpoint.call<
      { text: string; roleFileName?: string },
      ReturnType<typeof analyzeText>
    >('writingCount.analyze', { text: prose });
    expect(proseStats).toEqual(analyzeText(prose));

    const roleJson5 = '[{ name: "林秋", description: "主角简介", aliases: ["阿秋"] }]';
    const roleStats = await mainEndpoint.call<
      { text: string; roleFileName?: string },
      ReturnType<typeof analyzeText>
    >('writingCount.analyze', { text: roleJson5, roleFileName: 'characters.ojson5' });
    expect(roleStats.total).toBeGreaterThan(0);
    expect(roleStats.total).toBeLessThan(analyzeText(roleJson5).total);

    const encoded = new TextEncoder().encode(prose);
    const analyzedBytes = await mainEndpoint.call<
      { bytes: Uint8Array; roleFileName?: string },
      { stats: ReturnType<typeof analyzeText>; hash: string }
    >('writingCount.analyzeBytes', { bytes: encoded });
    expect(analyzedBytes.stats).toEqual(proseStats);
    const expectedHash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
    expect(analyzedBytes.hash).toBe(expectedHash);
  });

  it('recovers cleanly on MainThreadExtensionHost when the browser Worker crashes', async () => {
    let created = 0;
    const makeFakeWorker = () => {
      created++;
      const messageListeners = new Set<(event: MessageEvent<HostRpcEnvelope>) => void>();
      const errorListeners = new Set<(event: Event) => void>();
      const [mainTransport, extTransport] = createInMemoryHostTransportPair({ clone: true });
      const extEndpoint = new HostRpcEndpoint(extTransport);
      const runtime = bindExtHostRuntime(extEndpoint);
      const detach = mainTransport.onMessage((msg) => {
        for (const listener of messageListeners) listener({ data: msg } as MessageEvent<HostRpcEnvelope>);
      });
      let crashed = false;
      const worker = {
        postMessage(msg: HostRpcEnvelope) {
          if (created === 1 && msg.kind === 'request' && !crashed) {
            crashed = true;
            queueMicrotask(() => {
              for (const listener of errorListeners) listener(new Event('error'));
            });
            return;
          }
          mainTransport.postMessage(msg);
        },
        addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
          if (type === 'message') messageListeners.add(listener as (event: MessageEvent<HostRpcEnvelope>) => void);
          if (type === 'error' || type === 'messageerror') errorListeners.add(listener as (event: Event) => void);
        },
        removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
          if (type === 'message') messageListeners.delete(listener as (event: MessageEvent<HostRpcEnvelope>) => void);
          if (type === 'error' || type === 'messageerror') errorListeners.delete(listener as (event: Event) => void);
        },
        terminate() {
          detach();
          runtime.dispose();
          extEndpoint.dispose();
          mainTransport.dispose();
        },
      };
      return worker as unknown as Worker;
    };

    const previousWorker = globalThis.Worker;
    globalThis.Worker = class {} as unknown as typeof Worker;
    const host = new MainThreadExtensionHost({ useWorker: true, createWorker: makeFakeWorker });
    disposables.push(() => {
      host.dispose();
      globalThis.Worker = previousWorker;
    });

    await expect(host.call('host.ping', undefined)).rejects.toThrow();
    const recovered = await host.call('host.ping', undefined);
    expect(recovered.ready).toBe(true);
    expect(created).toBe(2);
  });
});
