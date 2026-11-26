import ignore from 'ignore';
import type { WebGitFilesystem } from './webGitFilesystem';
import type { DirectGitApiRemote } from './webGitHttpTransport';
import { base64ToUint8Array, uint8ArrayToBase64 } from './webGitCompanionBridge';

export interface DirectApiSyncState {
  schemaVersion: 1;
  provider: 'github' | 'gitlab';
  remoteUrl: string;
  branch: string;
  commitOid: string;
  /** Map of workspace-relative file path -> SHA-256 hex digest at last synced state. */
  files: Record<string, string>;
  updatedAt: number;
}

export interface DirectApiOperationResult {
  branch: string;
  remoteOid: string;
  ahead: number;
  behind: number;
  changedFiles: number;
  message: string;
}

export interface DirectApiRequestOptions {
  remote: DirectGitApiRemote;
  branch: string;
  token?: string;
  authorName?: string;
  authorEmail?: string;
  commitMessage?: string;
  fetchImpl?: typeof fetch;
}

const SYNC_STATE_IDB_NAME = 'anh-lite-git-api-sync-v1';
const SYNC_STATE_IDB_STORE = 'states';
const SYNC_STATE_WORKSPACE_FILE = '/repo/novel-helper/.anh-fsdb/git-api-sync.json';
const memorySyncStates = new Map<string, DirectApiSyncState>();

function stateKey(remote: DirectGitApiRemote, branch: string): string {
  return `${remote.provider}:${remote.projectPath}:${branch}`;
}

function openApiSyncDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SYNC_STATE_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(SYNC_STATE_IDB_STORE)) {
          req.result.createObjectStore(SYNC_STATE_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readSyncState(
  fs: WebGitFilesystem,
  remote: DirectGitApiRemote,
  branch: string,
): Promise<DirectApiSyncState | null> {
  const key = stateKey(remote, branch);
  try {
    const raw = await fs.promises.readFile(SYNC_STATE_WORKSPACE_FILE, 'utf8');
    const parsed = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) as DirectApiSyncState;
    if (parsed?.schemaVersion === 1 && parsed.provider === remote.provider && parsed.branch === branch) {
      memorySyncStates.set(key, parsed);
      return parsed;
    }
  } catch {
    // Fall through to IndexedDB / memory cache.
  }

  const db = await openApiSyncDb();
  if (db) {
    try {
      const raw = await new Promise<unknown>((resolve) => {
        const tx = db.transaction(SYNC_STATE_IDB_STORE, 'readonly');
        const req = tx.objectStore(SYNC_STATE_IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      });
      if (typeof raw === 'string') {
        const parsed = JSON.parse(raw) as DirectApiSyncState;
        if (parsed?.schemaVersion === 1) {
          memorySyncStates.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // Ignore IDB read failures.
    } finally {
      db.close();
    }
  }
  return memorySyncStates.get(key) ?? null;
}

async function writeSyncState(fs: WebGitFilesystem, state: DirectApiSyncState): Promise<void> {
  const key = `${state.provider}:${state.remoteUrl}:${state.branch}`;
  memorySyncStates.set(key, state);
  const serialized = JSON.stringify(state, null, 2) + '\n';

  // Persist into novel-helper/.anh-fsdb/ only if novel-helper/ already exists.
  try {
    const nhStat = await fs.promises.stat('/repo/novel-helper');
    if (nhStat.isDirectory()) {
      await fs.promises.writeFile(SYNC_STATE_WORKSPACE_FILE, serialized);
    }
  } catch {
    // Bare workspace without novel-helper/ uses IndexedDB + memory.
  }

  const db = await openApiSyncDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(SYNC_STATE_IDB_STORE, 'readwrite');
        tx.objectStore(SYNC_STATE_IDB_STORE).put(serialized, stateKeyFromUrl(state));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // Best-effort persistence.
    } finally {
      db.close();
    }
  }
}

function stateKeyFromUrl(state: DirectApiSyncState): string {
  try {
    const u = new URL(state.remoteUrl);
    const projectPath = u.pathname.replace(/^\/+|\/+$/gu, '').replace(/\.git$/iu, '');
    return `${state.provider}:${projectPath}:${state.branch}`;
  } catch {
    return `${state.provider}:${state.remoteUrl}:${state.branch}`;
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : bytes.slice().buffer;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function loadGitIgnoreMatcher(fs: WebGitFilesystem) {
  const ig = ignore();
  ig.add(['.git/', 'novel-helper/.anh-fsdb/']);
  try {
    const text = await fs.promises.readFile('/repo/.gitignore', 'utf8');
    if (typeof text === 'string' && text.trim()) {
      ig.add(text);
    }
  } catch {
    // No .gitignore present.
  }
  return ig;
}

async function scanWorkspaceFiles(fs: WebGitFilesystem): Promise<Map<string, { bytes: Uint8Array; hash: string }>> {
  const ig = await loadGitIgnoreMatcher(fs);
  const result = new Map<string, { bytes: Uint8Array; hash: string }>();

  const walk = async (relDir: string): Promise<void> => {
    const absDir = relDir ? `/repo/${relDir}` : '/repo';
    let names: string[];
    try {
      names = await fs.promises.readdir(absDir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name === '.git') continue;
      const relPath = relDir ? `${relDir}/${name}` : name;
      const absPath = `/repo/${relPath}`;
      let st;
      try {
        st = await fs.promises.stat(absPath);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (ig.ignores(`${relPath}/`)) continue;
        await walk(relPath);
      } else if (st.isFile()) {
        if (ig.ignores(relPath)) continue;
        const raw = await fs.promises.readFile(absPath);
        const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
        result.set(relPath, { bytes, hash: await sha256Hex(bytes) });
      }
    }
  };

  await walk('');
  return result;
}

function hasLocalEdits(
  localFiles: Map<string, { bytes: Uint8Array; hash: string }>,
  baseline: Record<string, string>,
): boolean {
  for (const [rel, info] of localFiles) {
    if (baseline[rel] !== info.hash) return true;
  }
  for (const rel of Object.keys(baseline)) {
    if (!localFiles.has(rel)) return true;
  }
  return false;
}

async function apiJson<T>(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  providerLabel: string,
): Promise<T> {
  const res = await fetchImpl(url, init);
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    let detail = bodyText.slice(0, 200);
    try {
      const parsed = JSON.parse(bodyText) as { message?: string; error?: string };
      detail = parsed.message || parsed.error || detail;
    } catch {
      // Keep plain text slice.
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`${providerLabel} API 认证或权限不足 (${res.status})：${detail || '请检查 Access Token 权限'}`);
    }
    if (res.status === 404) {
      throw new Error(`${providerLabel} 仓库或分支不存在 (${res.status})：${detail || url}`);
    }
    throw new Error(`${providerLabel} API 请求失败 (${res.status})：${detail || res.statusText}`);
  }
  return (await res.json()) as T;
}

function githubHeaders(token?: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    ...(token?.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
  };
}

function gitlabHeaders(token?: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(token?.trim() ? { 'PRIVATE-TOKEN': token.trim() } : {}),
  };
}

function encodePathSegments(relPath: string): string {
  return relPath.split('/').map(encodeURIComponent).join('/');
}

async function fetchRemoteHeadOid(options: DirectApiRequestOptions): Promise<string | null> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const { remote, branch, token } = options;
  if (remote.provider === 'github') {
    const url = `${remote.apiBase}/repos/${encodeURIComponent(remote.owner)}/${encodeURIComponent(remote.repo)}/git/ref/heads/${encodePathSegments(branch)}`;
    const res = await fetchImpl(url, { method: 'GET', headers: githubHeaders(token) });
    if (res.status === 404 || res.status === 409) return null;
    if (!res.ok) {
      await apiJson(fetchImpl, url, { method: 'GET', headers: githubHeaders(token) }, 'GitHub');
    }
    const data = (await res.json()) as { object?: { sha?: string } };
    return data.object?.sha ?? null;
  }

  const projectId = encodeURIComponent(remote.projectPath);
  const url = `${remote.apiBase}/projects/${projectId}/repository/branches/${encodeURIComponent(branch)}`;
  const res = await fetchImpl(url, { method: 'GET', headers: gitlabHeaders(token) });
  if (res.status === 404) return null;
  if (!res.ok) {
    await apiJson(fetchImpl, url, { method: 'GET', headers: gitlabHeaders(token) }, 'GitLab');
  }
  const data = (await res.json()) as { commit?: { id?: string } };
  return data.commit?.id ?? null;
}

/**
 * Checks remote branch HEAD via GitHub / GitLab REST API without any browser extension or proxy.
 */
export async function directApiFetch(
  fs: WebGitFilesystem,
  options: DirectApiRequestOptions,
): Promise<DirectApiOperationResult> {
  const remoteOid = await fetchRemoteHeadOid(options);
  const baseline = await readSyncState(fs, options.remote, options.branch);
  const localFiles = await scanWorkspaceFiles(fs);
  const behind = remoteOid && baseline?.commitOid !== remoteOid ? 1 : 0;
  const ahead = baseline && hasLocalEdits(localFiles, baseline.files) ? 1 : 0;
  const label = options.remote.provider === 'github' ? 'GitHub' : 'GitLab';
  return {
    branch: options.branch,
    remoteOid: remoteOid ?? '',
    ahead,
    behind,
    changedFiles: 0,
    message: remoteOid
      ? `已通过 ${label} API 获取远端分支 ${options.branch}（${remoteOid.slice(0, 7)}）`
      : `${label} 远端分支 ${options.branch} 尚未创建`,
  };
}

/**
 * Pulls or clones files from GitHub / GitLab REST API into the workspace directory.
 */
export async function directApiPullOrClone(
  fs: WebGitFilesystem,
  options: DirectApiRequestOptions & { isClone?: boolean },
): Promise<DirectApiOperationResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const { remote, branch, token, isClone } = options;
  const label = remote.provider === 'github' ? 'GitHub' : 'GitLab';

  const remoteOid = await fetchRemoteHeadOid(options);
  if (!remoteOid) {
    throw new Error(`${label} 远程仓库中未找到分支 "${branch}"`);
  }

  const baseline = await readSyncState(fs, remote, branch);
  const localFiles = await scanWorkspaceFiles(fs);
  if (!isClone && baseline && hasLocalEdits(localFiles, baseline.files)) {
    throw new Error('工作区存在本地未同步修改，请先推送或提交后再通过 API 拉取');
  }

  const nextFiles: Record<string, string> = {};
  let changedFiles = 0;

  if (remote.provider === 'github') {
    const repoPath = `${encodeURIComponent(remote.owner)}/${encodeURIComponent(remote.repo)}`;
    const commit = await apiJson<{ tree: { sha: string } }>(
      fetchImpl,
      `${remote.apiBase}/repos/${repoPath}/git/commits/${remoteOid}`,
      { method: 'GET', headers: githubHeaders(token) },
      'GitHub',
    );
    const tree = await apiJson<{ tree: Array<{ path: string; type: string; sha: string }> }>(
      fetchImpl,
      `${remote.apiBase}/repos/${repoPath}/git/trees/${commit.tree.sha}?recursive=1`,
      { method: 'GET', headers: githubHeaders(token) },
      'GitHub',
    );
    const remoteBlobPaths = new Set<string>();
    for (const item of tree.tree) {
      if (item.type !== 'blob' || !item.path || item.path.startsWith('.git/')) continue;
      remoteBlobPaths.add(item.path);
      const blob = await apiJson<{ content: string; encoding: string }>(
        fetchImpl,
        `${remote.apiBase}/repos/${repoPath}/git/blobs/${item.sha}`,
        { method: 'GET', headers: githubHeaders(token) },
        'GitHub',
      );
      const bytes =
        blob.encoding === 'base64'
          ? base64ToUint8Array(blob.content.replace(/\s+/gu, ''))
          : new TextEncoder().encode(blob.content);
      const hash = await sha256Hex(bytes);
      nextFiles[item.path] = hash;
      if (localFiles.get(item.path)?.hash !== hash) {
        await fs.promises.writeFile(`/repo/${item.path}`, bytes);
        changedFiles++;
      }
    }
    if (baseline) {
      for (const oldPath of Object.keys(baseline.files)) {
        if (!remoteBlobPaths.has(oldPath)) {
          await fs.promises.unlink(`/repo/${oldPath}`).catch(() => undefined);
          changedFiles++;
        }
      }
    }
  } else {
    const projectId = encodeURIComponent(remote.projectPath);
    const allBlobs: Array<{ path: string; type: string }> = [];
    for (let page = 1; page <= 20; page++) {
      const url = `${remote.apiBase}/projects/${projectId}/repository/tree?ref=${encodeURIComponent(branch)}&recursive=true&per_page=100&page=${page}`;
      const entries = await apiJson<Array<{ path: string; type: string }>>(
        fetchImpl,
        url,
        { method: 'GET', headers: gitlabHeaders(token) },
        'GitLab',
      );
      for (const item of entries) {
        if (item.type === 'blob' && item.path && !item.path.startsWith('.git/')) {
          allBlobs.push(item);
        }
      }
      if (entries.length < 100) break;
    }

    const remoteBlobPaths = new Set<string>();
    for (const item of allBlobs) {
      remoteBlobPaths.add(item.path);
      const rawUrl = `${remote.apiBase}/projects/${projectId}/repository/files/${encodeURIComponent(item.path)}/raw?ref=${encodeURIComponent(branch)}`;
      const res = await fetchImpl(rawUrl, { method: 'GET', headers: gitlabHeaders(token) });
      if (!res.ok) {
        throw new Error(`GitLab 下载文件失败 (${res.status})：${item.path}`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const hash = await sha256Hex(bytes);
      nextFiles[item.path] = hash;
      if (localFiles.get(item.path)?.hash !== hash) {
        await fs.promises.writeFile(`/repo/${item.path}`, bytes);
        changedFiles++;
      }
    }
    if (baseline) {
      for (const oldPath of Object.keys(baseline.files)) {
        if (!remoteBlobPaths.has(oldPath)) {
          await fs.promises.unlink(`/repo/${oldPath}`).catch(() => undefined);
          changedFiles++;
        }
      }
    }
  }

  await writeSyncState(fs, {
    schemaVersion: 1,
    provider: remote.provider,
    remoteUrl: remote.webUrl,
    branch,
    commitOid: remoteOid,
    files: nextFiles,
    updatedAt: Date.now(),
  });

  return {
    branch,
    remoteOid,
    ahead: 0,
    behind: 0,
    changedFiles,
    message: isClone
      ? `已通过 ${label} API 克隆分支 ${branch}（同步 ${changedFiles} 个文件）`
      : changedFiles > 0
        ? `已通过 ${label} API 拉取分支 ${branch}（更新 ${changedFiles} 个文件）`
        : `已通过 ${label} API 检查，工作区已是最新`,
  };
}

/**
 * Pushes local workspace changes as an atomic remote commit via GitHub Git Data API
 * or GitLab Repository Commits API without requiring a browser extension or CORS proxy.
 */
export async function directApiPush(
  fs: WebGitFilesystem,
  options: DirectApiRequestOptions,
): Promise<DirectApiOperationResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const { remote, branch, token } = options;
  const label = remote.provider === 'github' ? 'GitHub' : 'GitLab';
  if (!token?.trim()) {
    throw new Error(`无插件 ${label} API 推送需要填写 Personal Access Token`);
  }

  const remoteOid = await fetchRemoteHeadOid(options);
  const baseline = await readSyncState(fs, remote, branch);
  if (remoteOid && baseline?.commitOid && remoteOid !== baseline.commitOid) {
    throw new Error(`远端 ${label} 分支已有本地尚未拉取的新提交，请先执行拉取（不会强制覆盖）`);
  }

  const localFiles = await scanWorkspaceFiles(fs);
  const commitMessage =
    options.commitMessage?.trim() || `Sync from ANH Lite (${new Date().toISOString()})`;
  const authorName = options.authorName?.trim() || 'ANH Lite';
  const authorEmail = options.authorEmail?.trim() || 'anh-lite@local';

  let newCommitOid: string;
  let changedFiles = 0;

  if (remote.provider === 'github') {
    const repoPath = `${encodeURIComponent(remote.owner)}/${encodeURIComponent(remote.repo)}`;
    let baseTreeSha: string | undefined;
    const remoteExistingPaths = new Set<string>();

    if (remoteOid) {
      const commit = await apiJson<{ tree: { sha: string } }>(
        fetchImpl,
        `${remote.apiBase}/repos/${repoPath}/git/commits/${remoteOid}`,
        { method: 'GET', headers: githubHeaders(token) },
        'GitHub',
      );
      baseTreeSha = commit.tree.sha;
      const tree = await apiJson<{ tree: Array<{ path: string; type: string }> }>(
        fetchImpl,
        `${remote.apiBase}/repos/${repoPath}/git/trees/${baseTreeSha}?recursive=1`,
        { method: 'GET', headers: githubHeaders(token) },
        'GitHub',
      );
      for (const item of tree.tree) {
        if (item.type === 'blob') remoteExistingPaths.add(item.path);
      }
    }

    const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string | null }> = [];
    for (const [relPath, info] of localFiles) {
      if (baseline && baseline.files[relPath] === info.hash && remoteExistingPaths.has(relPath)) {
        continue;
      }
      const createdBlob = await apiJson<{ sha: string }>(
        fetchImpl,
        `${remote.apiBase}/repos/${repoPath}/git/blobs`,
        {
          method: 'POST',
          headers: githubHeaders(token),
          body: JSON.stringify({
            content: uint8ArrayToBase64(info.bytes),
            encoding: 'base64',
          }),
        },
        'GitHub',
      );
      treeEntries.push({ path: relPath, mode: '100644', type: 'blob', sha: createdBlob.sha });
      changedFiles++;
    }

    if (baseline) {
      for (const oldPath of Object.keys(baseline.files)) {
        if (!localFiles.has(oldPath) && remoteExistingPaths.has(oldPath)) {
          treeEntries.push({ path: oldPath, mode: '100644', type: 'blob', sha: null });
          changedFiles++;
        }
      }
    }

    if (!treeEntries.length) {
      return {
        branch,
        remoteOid: remoteOid ?? '',
        ahead: 0,
        behind: 0,
        changedFiles: 0,
        message: `已通过 GitHub API 检查，分支 ${branch} 没有需要推送的新变更`,
      };
    }

    const createdTree = await apiJson<{ sha: string }>(
      fetchImpl,
      `${remote.apiBase}/repos/${repoPath}/git/trees`,
      {
        method: 'POST',
        headers: githubHeaders(token),
        body: JSON.stringify({
          ...(baseTreeSha ? { base_tree: baseTreeSha } : {}),
          tree: treeEntries,
        }),
      },
      'GitHub',
    );

    const createdCommit = await apiJson<{ sha: string }>(
      fetchImpl,
      `${remote.apiBase}/repos/${repoPath}/git/commits`,
      {
        method: 'POST',
        headers: githubHeaders(token),
        body: JSON.stringify({
          message: commitMessage,
          tree: createdTree.sha,
          parents: remoteOid ? [remoteOid] : [],
          author: { name: authorName, email: authorEmail },
        }),
      },
      'GitHub',
    );
    newCommitOid = createdCommit.sha;

    if (remoteOid) {
      await apiJson(
        fetchImpl,
        `${remote.apiBase}/repos/${repoPath}/git/refs/heads/${encodePathSegments(branch)}`,
        {
          method: 'PATCH',
          headers: githubHeaders(token),
          body: JSON.stringify({ sha: newCommitOid, force: false }),
        },
        'GitHub',
      );
    } else {
      await apiJson(
        fetchImpl,
        `${remote.apiBase}/repos/${repoPath}/git/refs`,
        {
          method: 'POST',
          headers: githubHeaders(token),
          body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: newCommitOid }),
        },
        'GitHub',
      );
    }
  } else {
    const projectId = encodeURIComponent(remote.projectPath);
    const remoteExistingPaths = new Set<string>();
    if (remoteOid) {
      for (let page = 1; page <= 20; page++) {
        const entries = await apiJson<Array<{ path: string; type: string }>>(
          fetchImpl,
          `${remote.apiBase}/projects/${projectId}/repository/tree?ref=${encodeURIComponent(branch)}&recursive=true&per_page=100&page=${page}`,
          { method: 'GET', headers: gitlabHeaders(token) },
          'GitLab',
        );
        for (const item of entries) {
          if (item.type === 'blob') remoteExistingPaths.add(item.path);
        }
        if (entries.length < 100) break;
      }
    }

    const actions: Array<{
      action: 'create' | 'update' | 'delete';
      file_path: string;
      content?: string;
      encoding?: 'base64';
    }> = [];

    for (const [relPath, info] of localFiles) {
      if (baseline && baseline.files[relPath] === info.hash && remoteExistingPaths.has(relPath)) {
        continue;
      }
      actions.push({
        action: remoteExistingPaths.has(relPath) ? 'update' : 'create',
        file_path: relPath,
        content: uint8ArrayToBase64(info.bytes),
        encoding: 'base64',
      });
      changedFiles++;
    }

    if (baseline) {
      for (const oldPath of Object.keys(baseline.files)) {
        if (!localFiles.has(oldPath) && remoteExistingPaths.has(oldPath)) {
          actions.push({ action: 'delete', file_path: oldPath });
          changedFiles++;
        }
      }
    }

    if (!actions.length) {
      return {
        branch,
        remoteOid: remoteOid ?? '',
        ahead: 0,
        behind: 0,
        changedFiles: 0,
        message: `已通过 GitLab API 检查，分支 ${branch} 没有需要推送的新变更`,
      };
    }

    const createdCommit = await apiJson<{ id: string }>(
      fetchImpl,
      `${remote.apiBase}/projects/${projectId}/repository/commits`,
      {
        method: 'POST',
        headers: gitlabHeaders(token),
        body: JSON.stringify({
          branch,
          commit_message: commitMessage,
          author_name: authorName,
          author_email: authorEmail,
          actions,
        }),
      },
      'GitLab',
    );
    newCommitOid = createdCommit.id;
  }

  const nextFiles: Record<string, string> = {};
  for (const [relPath, info] of localFiles) {
    nextFiles[relPath] = info.hash;
  }
  await writeSyncState(fs, {
    schemaVersion: 1,
    provider: remote.provider,
    remoteUrl: remote.webUrl,
    branch,
    commitOid: newCommitOid,
    files: nextFiles,
    updatedAt: Date.now(),
  });

  return {
    branch,
    remoteOid: newCommitOid,
    ahead: 0,
    behind: 0,
    changedFiles,
    message: `已通过 ${label} API 推送 ${changedFiles} 个文件变更到分支 ${branch}（${newCommitOid.slice(0, 7)}）`,
  };
}
