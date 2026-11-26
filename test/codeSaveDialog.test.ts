import { beforeEach, describe, expect, it, vi } from 'vitest';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
const host = vi.hoisted(() => ({ store: { state: { rootEntry: {} as unknown, workspaceId: 'book' } }, input: vi.fn(), stat: vi.fn(), message: vi.fn() }));
vi.mock('monaco-editor', async () => ({ Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI }));
vi.mock('src/stores/workspace', () => ({ useWorkspaceStore: () => host.store }));
vi.mock('src/services/codeWorkspace', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { workspaceApi: { workspaceFolders: [{ uri: URI.file('/book') }], getWorkspaceFolder: () => true, asRelativePath: () => 'chapter.txt', fs: { stat: host.stat } } };
});
vi.mock('src/services/codeQuickInput', () => ({ showCodeInputBox: host.input }));
vi.mock('src/services/codeWindowUi', () => ({ showCodeMessage: host.message }));
import { showCodeSaveDialog } from '../src/services/codeSaveDialog';
beforeEach(() => { host.store.state.rootEntry = {}; host.store.state.workspaceId = 'book'; host.input.mockReset(); host.stat.mockReset(); host.message.mockReset(); });
describe('workspace save dialog for Code exports', () => {
  it('returns an actual workspace URI and validates path traversal before accepting input', async () => {
    host.input.mockImplementation((options: { validateInput: (value: string) => unknown }) => {
      expect(options.validateInput('../outside.txt')).toBeTruthy(); expect(options.validateInput('C:/outside')).toBeTruthy();
      expect(options.validateInput('chapter.txt')).toBeUndefined(); return Promise.resolve('chapter.txt');
    });
    host.stat.mockRejectedValue({ code: 'FileNotFound' });
    expect((await showCodeSaveDialog({ defaultUri: URI.file('/book/chapter.txt') }))?.toString()).toBe(URI.file('/book/chapter.txt').toString());
    expect(host.message).not.toHaveBeenCalled();
  });
  it('requires an explicit overwrite choice for existing exports', async () => {
    host.input.mockResolvedValue('chapter.txt'); host.stat.mockResolvedValue({ type: 1 }); host.message.mockResolvedValue(undefined);
    expect(await showCodeSaveDialog()).toBeUndefined(); expect(host.message).toHaveBeenCalledOnce();
    host.message.mockResolvedValue('覆盖'); expect((await showCodeSaveDialog())?.path).toBe('/book/chapter.txt');
  });
  it('ignores replies after the workspace changes, including during overwrite confirmation', async () => {
    host.input.mockResolvedValue('chapter.txt'); host.stat.mockResolvedValue({ type: 1 });
    host.message.mockImplementation(() => { host.store.state.workspaceId = 'other'; return Promise.resolve('覆盖'); });
    expect(await showCodeSaveDialog()).toBeUndefined();
  });
  it('propagates filesystem failures instead of treating unreadable existing files as absent', async () => {
    host.input.mockResolvedValue('chapter.txt'); host.stat.mockRejectedValue(new Error('Permission denied'));
    await expect(showCodeSaveDialog()).rejects.toThrow('Permission denied'); expect(host.message).not.toHaveBeenCalled();
  });
});
