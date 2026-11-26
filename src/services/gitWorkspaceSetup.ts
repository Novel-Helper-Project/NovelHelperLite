import { toRaw } from 'vue';
import { validateProjectGitIdentity, type ProjectGitSetup, type ProjectGitState } from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';
import { storage } from './storage';
import { withWorkspaceMutation } from './workspaceMutation';
import { checkpointTrackingDatabase } from './trackingDatabase';
import {
  callExtHost,
  ensureWebHandleWritePermission,
  isStructuredCloneableDirectoryHandle,
} from 'src/host/mainThreadHost';
import {
  isNativeAndroidGit, resolveNativeWorkspacePath, nativeGitIdentity,
  nativeGitConfigureIdentity, nativeGitInit, nativeGitCommit,
} from './nativeGit';

const GLOBAL_IDENTITY = 'git.identity.v1';

async function browserIdentity(): Promise<{ name: string; email: string }> {
  const saved = await storage.get<{ name?: unknown; email?: unknown }>(GLOBAL_IDENTITY);
  return { name: typeof saved?.name === 'string' ? saved.name : '', email: typeof saved?.email === 'string' ? saved.email : '' };
}

function requireWebHandle(root: FsEntry): FileSystemDirectoryHandle {
  const handle = toRaw(toRaw(root).webHandle) as FileSystemDirectoryHandle | undefined;
  if (!handle || handle.kind !== 'directory') throw new Error('Web Git 需要浏览器工作区目录句柄');
  return handle;
}

/** Read-only identity query; Web Git runs inside Lite Editor's Extension Host Worker. */
export async function readGitWorkspaceIdentity(root: FsEntry | null): Promise<ProjectGitState> {
  if (isNativeAndroidGit()) return nativeGitIdentity(root ? await resolveNativeWorkspacePath(root) : undefined);
  if (Fs.getPlatform() === 'node') {
    const { createNativeProjectGit } = await import('../../../andrea-novel-helper/src/wizard/nativeProjectGit');
    return createNativeProjectGit(root?.path, () => {}).state();
  }
  const global = await browserIdentity();
  if (!root) {
    return {
      installed: true, hasRepo: false, globalName: global.name, globalEmail: global.email,
      localName: '', localEmail: '', globalScopeLabel: '当前浏览器的 ANH Lite', version: 'isomorphic-git',
    };
  }
  const handle = requireWebHandle(root);
  const identity = await callExtHost(
    'webGit.identity',
    { handle },
    { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
  );
  return {
    installed: true,
    hasRepo: identity.hasRepo,
    globalName: global.name,
    globalEmail: global.email,
    version: 'isomorphic-git',
    localName: identity.localName,
    localEmail: identity.localEmail,
    globalScopeLabel: '当前浏览器的 ANH Lite',
  };
}

/** Captured Git setup: Android uses JGit, browser runs isomorphic-git inside Extension Host Worker, Node uses CLI. */
export function createGitWorkspaceSetup(root: FsEntry | null, assert: () => void): ProjectGitSetup {
  const locked = <T>(task: () => Promise<T>) => withWorkspaceMutation(async () => {
    assert(); const value = await task(); assert(); return value;
  });
  const node = async () => {
    const { createNativeProjectGit } = await import('../../../andrea-novel-helper/src/wizard/nativeProjectGit');
    return createNativeProjectGit(root?.path, assert);
  };
  const nativePath = async () => {
    assert();
    if (!root) throw new Error('请先打开一个工作区');
    const path = await resolveNativeWorkspacePath(root);
    assert();
    return path;
  };
  return {
    state: () => locked(() => readGitWorkspaceIdentity(root)),
    init: () => locked(async () => {
      if (!root) throw new Error('请先打开一个工作区');
      const current = await readGitWorkspaceIdentity(root); assert();
      if (current.hasRepo) return;
      if (isNativeAndroidGit()) { await nativeGitInit({ path: await nativePath(), remoteUrl: '', branch: 'main' }); return; }
      if (Fs.getPlatform() === 'node') { await (await node()).init(); return; }
      const handle = requireWebHandle(root);
      await ensureWebHandleWritePermission(handle); assert();
      await callExtHost(
        'webGit.init',
        { handle, defaultBranch: 'main' },
        { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
      );
    }),
    configureIdentity: (name, email, scope) => locked(async () => {
      validateProjectGitIdentity(name, email);
      const current = await readGitWorkspaceIdentity(root); assert();
      if (scope === 'local' && !current.hasRepo) throw new Error('请先初始化 Git 仓库，再配置 local 用户信息');
      if (isNativeAndroidGit()) { await nativeGitConfigureIdentity(root ? await nativePath() : undefined, name, email, scope); return; }
      if (Fs.getPlatform() === 'node') { await (await node()).configureIdentity(name, email, scope); return; }
      if (scope === 'global') { await storage.set(GLOBAL_IDENTITY, { name, email }); return; }
      if (!root) throw new Error('请先打开一个工作区');
      const handle = requireWebHandle(root);
      await ensureWebHandleWritePermission(handle); assert();
      await callExtHost(
        'webGit.configureLocalIdentity',
        { handle, name, email },
        { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
      );
    }),
    initialCommit: () => locked(async () => {
      if (!root) throw new Error('请先打开一个工作区');
      const state = await readGitWorkspaceIdentity(root); assert();
      if (!state.hasRepo) throw new Error('请先初始化 Git 仓库');
      const name = state.localName || state.globalName, email = state.localEmail || state.globalEmail;
      validateProjectGitIdentity(name, email);
      await checkpointTrackingDatabase(root); assert();
      if (isNativeAndroidGit()) {
        await nativeGitCommit({
          path: await nativePath(), remoteUrl: '', authorName: name, authorEmail: email,
          requireChanges: true, message: 'chore: initialize novel helper project',
        });
        return;
      }
      if (Fs.getPlatform() === 'node') { await (await node()).initialCommit(); return; }
      const handle = requireWebHandle(root);
      await ensureWebHandleWritePermission(handle); assert();
      await callExtHost(
        'webGit.initialCommit',
        { handle, globalName: state.globalName, globalEmail: state.globalEmail },
        { forceInMemory: !isStructuredCloneableDirectoryHandle(handle) },
      );
    }),
  };
}
