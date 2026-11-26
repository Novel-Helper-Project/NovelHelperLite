import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
const state = vi.hoisted(() => ({ api: undefined as unknown }));
vi.mock('vscode', () => ({ extensions: { getExtension: () => ({ isActive: true, exports: { getAPI: () => state.api } }) } }));
const source = '../../andrea-novel-helper/src/utils/Git/gitGuard.ts';
const { GitGuard } = await import(source) as {
  GitGuard: new () => { init(context: vscode.ExtensionContext): Promise<void>; shouldCountByGitOnly(uri: vscode.Uri): Promise<boolean> };
};
function repo(root: string, modified: string[] = []) {
  return { rootUri: URI.file(root), state: {
    workingTreeChanges: modified.map(file => ({ uri: URI.file(path.join(root, file)) })), indexChanges: [],
  }, diffWithHEAD: vi.fn(() => Promise.resolve('')) };
}
describe('native Code GitGuard repository boundaries', () => {
  it('does not mistake a sibling path for a clean repository', async () => {
    const root = path.resolve('guard-book'), repository = repo(root);
    state.api = { repositories: [repository], getRepository: () => null };
    const guard = new GitGuard(); await guard.init({} as vscode.ExtensionContext);
    expect(await guard.shouldCountByGitOnly(URI.file(path.join(root + '-other', 'chapter.md')))).toBe(true);
    expect(repository.diffWithHEAD).not.toHaveBeenCalled();
    expect(await guard.shouldCountByGitOnly(URI.file(path.join(root, 'chapter.md')))).toBe(false);
  });
  it('selects the deepest fallback repository and uses original union change lists', async () => {
    const root = path.resolve('guard-book'), outer = repo(root), inner = repo(path.join(root, 'nested'), ['手机 灵感.md']);
    state.api = { repositories: [outer, inner], getRepository: () => null };
    const guard = new GitGuard(); await guard.init({} as vscode.ExtensionContext);
    expect(await guard.shouldCountByGitOnly(URI.file(path.join(root, 'nested', '手机 灵感.md')))).toBe(true);
    expect(inner.diffWithHEAD).toHaveBeenCalledWith('手机 灵感.md');
    expect(outer.diffWithHEAD).not.toHaveBeenCalled();
  });
  it('keeps platform filename case rules for repository selection', async () => {
    const root = path.resolve('guard-book'), repository = repo(root);
    state.api = { repositories: [repository], getRepository: () => null };
    const guard = new GitGuard(); await guard.init({} as vscode.ExtensionContext);
    expect(await guard.shouldCountByGitOnly(URI.file(path.join(root.toUpperCase(), 'chapter.md')))).toBe(process.platform !== 'win32');
  });
});
