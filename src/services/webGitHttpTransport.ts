import type { GitHttpRequest, GitHttpResponse, HttpClient } from 'isomorphic-git';
import type { CompanionHttpRequest, CompanionHttpResponse } from './webGitCompanionBridge';

export type DirectApiProviderKind = 'github' | 'gitlab';

export interface DirectGitApiRemote {
  provider: DirectApiProviderKind;
  owner: string;
  repo: string;
  /** Full path for GitLab nested groups (`group/subgroup/project`) or `owner/repo` for GitHub. */
  projectPath: string;
  apiBase: string;
  webUrl: string;
}

export type WebGitTransportMode = 'companion' | 'cors-proxy' | 'direct-api' | 'direct-http';

export type CompanionHttpInvoker = (req: CompanionHttpRequest) => Promise<CompanionHttpResponse>;

/**
 * Detects whether a remote HTTPS Git URL belongs to a host whose official REST API
 * supports direct browser CORS commits/sync without any proxy or extension.
 */
export function detectDirectGitApiRemote(remoteUrl: string): DirectGitApiRemote | null {
  const trimmed = remoteUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname
    .replace(/^\/+|\/+$/gu, '')
    .replace(/\.git$/iu, '')
    .split('/')
    .filter(Boolean);

  if (host === 'github.com' || host === 'www.github.com') {
    if (segments.length !== 2) return null;
    const [owner, repo] = segments as [string, string];
    return {
      provider: 'github',
      owner,
      repo,
      projectPath: `${owner}/${repo}`,
      apiBase: 'https://api.github.com',
      webUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  if (host === 'gitlab.com' || host === 'www.gitlab.com') {
    if (segments.length < 2) return null;
    const repo = segments[segments.length - 1]!;
    const owner = segments.slice(0, -1).join('/');
    const projectPath = segments.join('/');
    return {
      provider: 'gitlab',
      owner,
      repo,
      projectPath,
      apiBase: 'https://gitlab.com/api/v4',
      webUrl: `https://gitlab.com/${projectPath}`,
    };
  }

  return null;
}

export function resolveWebGitTransportMode(
  remoteUrl: string,
  options: { companionAvailable?: boolean; corsProxy?: string } = {},
): WebGitTransportMode {
  if (options.companionAvailable) return 'companion';
  if (options.corsProxy?.trim()) return 'cors-proxy';
  if (detectDirectGitApiRemote(remoteUrl)) return 'direct-api';
  return 'direct-http';
}

async function collectBody(body: GitHttpRequest['body']): Promise<Uint8Array | undefined> {
  if (!body) return undefined;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    chunks.push(bytes);
    total += bytes.byteLength;
  }
  if (!total) return undefined;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function singleChunkIterator(bytes: Uint8Array): AsyncIterableIterator<Uint8Array> {
  let done = bytes.byteLength === 0;
  return {
    next() {
      if (done) return Promise.resolve({ done: true, value: undefined });
      done = true;
      return Promise.resolve({ done: false, value: bytes });
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/**
 * Adapts the MV3 Companion Browser Extension bridge into an `isomorphic-git` `HttpClient`
 * so full standard Git Smart HTTP (`fetch`/`pull`/`push`/`clone`) runs CORS-free without
 * sending private repository tokens through any third-party proxy server.
 */
export function createCompanionGitHttpClient(invoke: CompanionHttpInvoker): HttpClient {
  return {
    async request(req: GitHttpRequest): Promise<GitHttpResponse> {
      const body = await collectBody(req.body);
      const res = await invoke({
        url: req.url,
        method: req.method || 'GET',
        headers: { ...(req.headers ?? {}) },
        ...(body ? { body } : {}),
      });
      return {
        url: res.url || req.url,
        method: req.method || 'GET',
        headers: res.headers,
        body: singleChunkIterator(res.body),
        statusCode: res.statusCode,
        statusMessage: res.statusMessage,
      };
    },
  };
}

export function formatWebGitNetworkError(error: unknown, remoteUrl: string): Error {
  const raw = error instanceof Error ? error.message : String(error);
  const looksLikeCors =
    /failed to fetch|networkerror|cors|load failed|typeerror/iu.test(raw) && !/401|403|404/u.test(raw);
  if (!looksLikeCors) {
    return error instanceof Error ? error : new Error(raw);
  }
  const direct = detectDirectGitApiRemote(remoteUrl);
  const hint = direct
    ? `浏览器直连 ${remoteUrl} 被跨域策略拦截。建议安装 ANH Lite Git 伴随浏览器扩展（零代理完整 Git 协议），或在远程设置中填写 CORS 代理；无插件时请确保已填写有效 Access Token 以启用 ${direct.provider === 'github' ? 'GitHub' : 'GitLab'} API 直连。`
    : `浏览器直连 ${remoteUrl} 被跨域策略（CORS）拦截。请安装 ANH Lite Git 伴随浏览器扩展（本地免代理直连所有 Git 托管平台），或在“远程与同步设置”中填写自定义 CORS 代理 URL。`;
  return new Error(`${hint}（原始错误：${raw}）`);
}
