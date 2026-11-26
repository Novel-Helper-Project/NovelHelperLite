import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Directory } from '@capacitor/filesystem';
const native = vi.hoisted(() => ({ identity: vi.fn(), configureIdentity: vi.fn(), init: vi.fn(), commit: vi.fn(), uri: vi.fn(), checkpoint: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => native,
}));
vi.mock('@capacitor/filesystem', async original => ({ ...(await original<object>()), Filesystem: { getUri: native.uri } }));
vi.mock('src/services/filesystem', () => ({ default: { getPlatform: () => 'capacitor' } }));
vi.mock('src/services/storage', () => ({ storage: { get: vi.fn(), set: vi.fn() } }));
vi.mock('src/services/trackingDatabase', () => ({ checkpointTrackingDatabase: native.checkpoint }));
vi.mock('isomorphic-git', () => ({ default: {
  init: () => { throw new Error('Android must not use browser Git'); },
  statusMatrix: () => { throw new Error('Android must not use browser Git'); },
  getConfig: () => { throw new Error('Android must not use browser Git'); },
} }));
import { createGitWorkspaceSetup } from '../src/services/gitWorkspaceSetup';
const root = { kind: 'directory' as const, name: '手机小说', path: '手机小说', capDirectory: Directory.Documents };
beforeEach(() => {
  vi.resetAllMocks();
  native.uri.mockResolvedValue({ uri: 'file:///storage/emulated/0/Documents/%E6%89%8B%E6%9C%BA%E5%B0%8F%E8%AF%B4' });
  native.identity.mockResolvedValue({ installed: true, hasRepo: true, localName: '手机作者', localEmail: 'phone@example.com', globalName: '', globalEmail: '', globalScopeLabel: '此设备的 ANH Lite' });
});
describe('Android original wizard Git host', () => {
  it('supports app-wide identity before opening a workspace without requesting external storage access', async () => {
    native.identity.mockResolvedValue({ installed: true, hasRepo: false, globalName: '', globalEmail: '', localName: '', localEmail: '' });
    const setup = createGitWorkspaceSetup(null, () => {});
    await setup.state(); await setup.configureIdentity('作者', 'writer@example.com', 'global');
    expect(native.identity).toHaveBeenCalledWith({});
    expect(native.configureIdentity).toHaveBeenCalledWith({ name: '作者', email: 'writer@example.com', scope: 'global' });
    expect(native.uri).not.toHaveBeenCalled();
    await expect(setup.init()).rejects.toThrow('工作区');
    await expect(setup.configureIdentity('作者', 'writer@example.com', 'local')).rejects.toThrow('先初始化');
  });
  it('reads actual native identity, configures JGit and commits with the selected author', async () => {
    const setup = createGitWorkspaceSetup(root, () => {});
    expect(await setup.state()).toMatchObject({ globalScopeLabel: '此设备的 ANH Lite', installed: true });
    await setup.configureIdentity('作者', 'writer@example.com', 'local');
    expect(native.configureIdentity).toHaveBeenCalledWith({ path: '/storage/emulated/0/Documents/手机小说', name: '作者', email: 'writer@example.com', scope: 'local' });
    await setup.initialCommit();
    expect(native.checkpoint).toHaveBeenCalledWith(root);
    expect(native.commit).toHaveBeenCalledWith(expect.objectContaining({ path: '/storage/emulated/0/Documents/手机小说', authorName: '手机作者', authorEmail: 'phone@example.com', message: 'chore: initialize novel helper project' }));
  });
  it('initializes through the native plugin and keeps app-wide identity scope explicit', async () => {
    native.identity.mockResolvedValue({ installed: true, hasRepo: false, globalName: '', globalEmail: '', localName: '', localEmail: '' });
    const setup = createGitWorkspaceSetup(root, () => {});
    await setup.init();
    expect(native.init).toHaveBeenCalledWith({ path: '/storage/emulated/0/Documents/手机小说', remoteUrl: '', branch: 'main' });
    await setup.configureIdentity('作者', 'writer@example.com', 'global');
    expect(native.configureIdentity).toHaveBeenCalledWith(expect.objectContaining({ scope: 'global' }));
    await expect(setup.configureIdentity('作者', 'writer@example.com', 'local')).rejects.toThrow('先初始化');
  });
  it('rejects retired workspace operations and invalid identity before mutating native config', async () => {
    const setup = createGitWorkspaceSetup(root, () => { throw new Error('retired'); });
    await expect(setup.init()).rejects.toThrow('retired');
    expect(native.init).not.toHaveBeenCalled();
    await expect(createGitWorkspaceSetup(root, () => {}).configureIdentity('Bad\nName', 'writer@example.com', 'global')).rejects.toThrow('有效');
    expect(native.configureIdentity).not.toHaveBeenCalled();
  });
});
