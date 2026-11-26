/* eslint-disable @typescript-eslint/require-await */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createWebGitFilesystem } from '../src/services/webGitFilesystem';
import {
  createCompanionGitHttpClient,
  detectDirectGitApiRemote,
  resolveWebGitTransportMode,
} from '../src/services/webGitHttpTransport';
import {
  directApiFetch,
  directApiPullOrClone,
  directApiPush,
} from '../src/services/webGitProviderApi';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../src/services/webGitCompanionBridge';

class MemFile {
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

class MemDir {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, MemDir | MemFile>();
  constructor(readonly name: string) {}
  queryPermission() {
    return Promise.resolve('granted' as PermissionState);
  }
  requestPermission() {
    return Promise.resolve('granted' as PermissionState);
  }
  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MemDir> {
    const existing = this.children.get(name);
    if (existing instanceof MemDir) return existing;
    if (existing) throw new DOMException('wrong type', 'TypeMismatchError');
    if (!options?.create) throw new DOMException('missing', 'NotFoundError');
    const dir = new MemDir(name);
    this.children.set(name, dir);
    return dir;
  }
  async getFileHandle(name: string, options?: { create?: boolean }): Promise<MemFile> {
    const existing = this.children.get(name);
    if (existing instanceof MemFile) return existing;
    if (existing) throw new DOMException('wrong type', 'TypeMismatchError');
    if (!options?.create) throw new DOMException('missing', 'NotFoundError');
    const file = new MemFile(name);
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

function makeWorkspaceFs(name: string) {
  const root = new MemDir(name);
  return createWebGitFilesystem({
    kind: 'directory',
    name,
    path: name,
    webHandle: root as unknown as FileSystemDirectoryHandle,
  });
}

describe('Web Git 3-tier transport & direct GitHub/GitLab API sync', () => {
  it('resolves transport tiers deterministically (companion > corsProxy > direct-api > direct-http)', () => {
    const gh = 'https://github.com/writer/my-novel.git';
    const gl = 'https://gitlab.com/team/sub/my-novel.git';
    const gitee = 'https://gitee.com/writer/my-novel.git';

    expect(detectDirectGitApiRemote(gh)).toMatchObject({
      provider: 'github',
      owner: 'writer',
      repo: 'my-novel',
      projectPath: 'writer/my-novel',
    });
    expect(detectDirectGitApiRemote(gl)).toMatchObject({
      provider: 'gitlab',
      owner: 'team/sub',
      repo: 'my-novel',
      projectPath: 'team/sub/my-novel',
    });
    expect(detectDirectGitApiRemote(gitee)).toBeNull();

    expect(resolveWebGitTransportMode(gitee, { companionAvailable: true })).toBe('companion');
    expect(resolveWebGitTransportMode(gh, { companionAvailable: true, corsProxy: 'https://p.example' })).toBe('companion');
    expect(resolveWebGitTransportMode(gh, { corsProxy: 'https://p.example' })).toBe('cors-proxy');
    expect(resolveWebGitTransportMode(gh, {})).toBe('direct-api');
    expect(resolveWebGitTransportMode(gl, {})).toBe('direct-api');
    expect(resolveWebGitTransportMode(gitee, {})).toBe('direct-http');
  });

  it('adapts binary request/response chunks through the Companion HTTP client and base64 codecs', async () => {
    const sampleBytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    expect(base64ToUint8Array(uint8ArrayToBase64(sampleBytes))).toEqual(sampleBytes);

    let capturedBody: Uint8Array | undefined;
    const client = createCompanionGitHttpClient(async (req) => {
      capturedBody = req.body;
      return {
        url: req.url,
        statusCode: 200,
        statusMessage: 'OK',
        headers: { 'content-type': 'application/x-git-upload-pack-result' },
        body: new Uint8Array([9, 8, 7]),
      };
    });

    async function* reqBody() {
      yield new Uint8Array([1, 2]);
      yield new Uint8Array([3, 4]);
    }
    const res = await client.request({
      url: 'https://gitee.com/u/r.git/git-upload-pack',
      method: 'POST',
      headers: { Authorization: 'Basic abc' },
      body: reqBody(),
    });
    expect(capturedBody).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(res.statusCode).toBe(200);
    const chunks: number[] = [];
    for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
      chunks.push(...chunk);
    }
    expect(chunks).toEqual([9, 8, 7]);
  });

  it('clones, modifies, and pushes atomically via GitHub Git Data API and blocks non-fast-forward overwrite', async () => {
    const fsApi = makeWorkspaceFs('gh-book');
    await fsApi.promises.mkdir('/repo/novel-helper');
    const remote = detectDirectGitApiRemote('https://github.com/writer/star-book.git')!;

    let headSha = 'commit-1111111';
    const blobs = new Map<string, string>([
      ['blob-ch1', uint8ArrayToBase64(new TextEncoder().encode('# 第一章\n旧内容\n'))],
      ['blob-old', uint8ArrayToBase64(new TextEncoder().encode('待删除草稿'))],
    ]);
    let treeItems = [
      { path: 'chapters/ch1.md', type: 'blob', sha: 'blob-ch1' },
      { path: 'draft.txt', type: 'blob', sha: 'blob-old' },
    ];
    let patchedRefSha = '';
    const postedTreeEntries: Array<{ path: string; sha: string | null }> = [];
    let blobSeq = 0;

    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

      if (method === 'GET' && url.endsWith('/git/ref/heads/main')) {
        return json({ object: { sha: headSha } });
      }
      if (method === 'GET' && url.includes('/git/commits/')) {
        return json({ tree: { sha: 'tree-base-1' } });
      }
      if (method === 'GET' && url.includes('/git/trees/tree-base-1')) {
        return json({ tree: treeItems });
      }
      if (method === 'GET' && url.includes('/git/blobs/')) {
        const sha = url.split('/').pop()!;
        return json({ content: blobs.get(sha) ?? '', encoding: 'base64' });
      }
      if (method === 'POST' && url.endsWith('/git/blobs')) {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { content: string };
        const sha = `blob-new-${++blobSeq}`;
        blobs.set(sha, body.content);
        return json({ sha }, 201);
      }
      if (method === 'POST' && url.endsWith('/git/trees')) {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
          tree: Array<{ path: string; sha: string | null }>;
        };
        postedTreeEntries.push(...body.tree);
        return json({ sha: 'tree-new-2' }, 201);
      }
      if (method === 'POST' && url.endsWith('/git/commits')) {
        return json({ sha: 'commit-2222222' }, 201);
      }
      if (method === 'PATCH' && url.endsWith('/git/refs/heads/main')) {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { sha: string; force: boolean };
        expect(body.force).toBe(false);
        patchedRefSha = body.sha;
        headSha = body.sha;
        treeItems = [
          { path: 'chapters/ch1.md', type: 'blob', sha: 'blob-new-1' },
          { path: 'chapters/ch2.md', type: 'blob', sha: 'blob-new-2' },
        ];
        return json({ object: { sha: headSha } });
      }
      return json({ message: `unhandled ${method} ${url}` }, 404);
    }) as typeof fetch;

    const cloned = await directApiPullOrClone(fsApi, {
      remote,
      branch: 'main',
      token: 'ghp_test',
      isClone: true,
      fetchImpl: fakeFetch,
    });
    expect(cloned.changedFiles).toBe(2);
    expect(await fsApi.promises.readFile('/repo/chapters/ch1.md', 'utf8')).toBe('# 第一章\n旧内容\n');

    await fsApi.promises.writeFile('/repo/chapters/ch1.md', '# 第一章\n新修订\n');
    await fsApi.promises.writeFile('/repo/chapters/ch2.md', '# 第二章\n新章节\n');
    await fsApi.promises.unlink('/repo/draft.txt');

    const fetched = await directApiFetch(fsApi, { remote, branch: 'main', token: 'ghp_test', fetchImpl: fakeFetch });
    expect(fetched.ahead).toBe(1);
    expect(fetched.behind).toBe(0);

    const pushed = await directApiPush(fsApi, {
      remote,
      branch: 'main',
      token: 'ghp_test',
      commitMessage: '更新第一章并新增第二章',
      fetchImpl: fakeFetch,
    });
    expect(pushed.remoteOid).toBe('commit-2222222');
    expect(patchedRefSha).toBe('commit-2222222');
    expect(postedTreeEntries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'chapters/ch1.md' }),
        expect.objectContaining({ path: 'chapters/ch2.md' }),
        { path: 'draft.txt', mode: '100644', type: 'blob', sha: null },
      ]),
    );

    // Remote advances independently -> push must refuse rather than force-overwrite.
    headSha = 'commit-remote-333';
    await fsApi.promises.writeFile('/repo/chapters/ch2.md', '# 第二章\n冲突编辑\n');
    await expect(
      directApiPush(fsApi, { remote, branch: 'main', token: 'ghp_test', fetchImpl: fakeFetch }),
    ).rejects.toThrow('尚未拉取');
  });

  it('pulls and pushes atomically via GitLab Repository Commits API', async () => {
    const fsApi = makeWorkspaceFs('gl-book');
    const remote = detectDirectGitApiRemote('https://gitlab.com/group/novel-repo.git')!;
    let commitActions: Array<{ action: string; file_path: string }> = [];

    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

      if (method === 'GET' && url.includes('/repository/branches/main')) {
        return json({ commit: { id: 'gl-commit-1' } });
      }
      if (method === 'GET' && url.includes('/repository/tree')) {
        return json([{ path: 'outline.md', type: 'blob' }]);
      }
      if (method === 'GET' && url.includes('/repository/files/outline.md/raw')) {
        return new Response('# 大纲\n初始设定\n', { status: 200 });
      }
      if (method === 'POST' && url.endsWith('/repository/commits')) {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
          actions: Array<{ action: string; file_path: string }>;
        };
        commitActions = body.actions;
        return json({ id: 'gl-commit-2' }, 201);
      }
      return json({ message: `unhandled ${method} ${url}` }, 404);
    }) as typeof fetch;

    const pulled = await directApiPullOrClone(fsApi, {
      remote,
      branch: 'main',
      token: 'glpat_test',
      isClone: true,
      fetchImpl: fakeFetch,
    });
    expect(pulled.changedFiles).toBe(1);
    expect(await fsApi.promises.readFile('/repo/outline.md', 'utf8')).toBe('# 大纲\n初始设定\n');

    await fsApi.promises.writeFile('/repo/outline.md', '# 大纲\n更新设定\n');
    await fsApi.promises.writeFile('/repo/ch1.md', '# 第一章\n');
    const pushed = await directApiPush(fsApi, {
      remote,
      branch: 'main',
      token: 'glpat_test',
      commitMessage: 'GitLab 同步',
      fetchImpl: fakeFetch,
    });
    expect(pushed.remoteOid).toBe('gl-commit-2');
    expect(commitActions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'update', file_path: 'outline.md' }),
        expect.objectContaining({ action: 'create', file_path: 'ch1.md' }),
      ]),
    );
  });

  it('ships a valid Manifest V3 companion extension manifest', async () => {
    const manifestPath = path.resolve(process.cwd(), 'companion-extension', 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as {
      manifest_version: number;
      host_permissions: string[];
      background: { service_worker: string };
      content_scripts: Array<{ js: string[] }>;
    };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.host_permissions).toEqual(
      expect.arrayContaining(['https://github.com/*', 'https://gitlab.com/*', 'https://gitee.com/*']),
    );
    expect(manifest.background.service_worker).toBe('background.js');
    expect(manifest.content_scripts[0]?.js).toEqual(['content.js']);
  });
});
