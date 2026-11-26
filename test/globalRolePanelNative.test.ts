import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import type { GlobalRolePanelHost, GlobalRolePanelSession } from '../../andrea-novel-helper/src/Provider/view/portableGlobalRolePanel';
// Exercise the native entry without pulling its entire desktop activate graph into Lite's type program.
const nativeEntry = '../../andrea-novel-helper/src/Provider/view/' + 'globalRolePanel';
const { registerGlobalRolePanel } = await import(nativeEntry) as { registerGlobalRolePanel: (context: vscode.ExtensionContext) => vscode.Disposable };

const state = vi.hoisted(() => ({ host: undefined as GlobalRolePanelHost | undefined, documents: [] as vscode.TextDocument[],
  changes: new Set<() => void>(), execute: vi.fn(), external: vi.fn() }));
vi.mock('../../andrea-novel-helper/src/Provider/view/portableGlobalRolePanel', async () => {
  const { Disposable } = await import('@anh/compat-core');
  return { registerPortableGlobalRolePanel: (_context: vscode.ExtensionContext, host: GlobalRolePanelHost) => { state.host = host; return new Disposable(() => {}); } };
});
vi.mock('../../andrea-novel-helper/src/activate', () => ({ roles: [], onDidChangeRoles: () => ({ dispose() {} }) }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/html-builder', () => ({ buildHtml: () => 'original Code SPA' }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon() {} }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Uri: URI, Disposable, env: { openExternal: state.external }, commands: { executeCommand: state.execute },
    workspace: { workspaceFolders: [], get textDocuments() { return state.documents; },
      onDidChangeWorkspaceFolders: (listener: () => void) => { state.changes.add(listener); return new Disposable(() => state.changes.delete(listener)); },
    },
  };
});
let directory = '', source = '', book: GlobalRolePanelSession, active = true;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'anh-global-role-native-')); source = join(directory, '角色%2F #.ojson5');
  state.documents = []; active = true; state.execute.mockReset(); state.external.mockReset();
  registerGlobalRolePanel({ extensionUri: URI.file(directory), subscriptions: [] } as unknown as vscode.ExtensionContext);
  book = state.host!.captureSession(() => { if (!active) throw new Error('面板已关闭'); });
});
afterEach(async () => { book.dispose(); state.changes.clear(); await rm(directory, { recursive: true, force: true }); });
describe('native Code adapter for the shared global role panel', () => {
  it('preserves BOM, CRLF, comments and original names when saving the loaded source', async () => {
    const before = '\uFEFF// 原工程\r\n{Anna:{name:"安娜",future:0xFF}}\r\n', after = before.replace('0xFF', '0xFE');
    await writeFile(source, before); expect(await book.readSource(source)).toBe(before);
    await book.writeSource(source, after, before, () => book.assertCurrent());
    expect(await readFile(source, 'utf8')).toBe(after);
    expect(state.execute).toHaveBeenCalledWith('AndreaNovelHelper.refreshRoles');
  });
  it('rejects external changes and dirty native text documents', async () => {
    await writeFile(source, 'before');
    const baseline = await book.readSource(source); await writeFile(source, 'external');
    await expect(book.writeSource(source, 'stale', baseline, () => book.assertCurrent())).rejects.toThrow('已被修改');
    state.documents = [{ uri: URI.file(source), isDirty: true } as unknown as vscode.TextDocument];
    await expect(book.writeSource(source, 'dirty overwrite', 'external', () => book.assertCurrent())).rejects.toThrow('未保存');
    expect(await readFile(source, 'utf8')).toBe('external');
  });
  it('retires reads and writes after leaving and returning to the same native workspace', async () => {
    await writeFile(source, 'before');
    for (const callback of state.changes) callback(); for (const callback of state.changes) callback();
    await expect(book.readSource(source)).rejects.toThrow('工作区已切换');
    await expect(book.writeSource(source, 'late', 'before', () => book.assertCurrent())).rejects.toThrow('工作区已切换');
    expect(await readFile(source, 'utf8')).toBe('before');
  });
  it('checks panel cancellation inside the native transaction', async () => {
    await writeFile(source, 'before'); let checks = 0;
    await expect(book.writeSource(source, 'late', 'before', () => { book.assertCurrent(); if (++checks > 2) throw new Error('面板已关闭'); })).rejects.toThrow('面板已关闭');
    expect(await readFile(source, 'utf8')).toBe('before');
    active = false; await expect(book.readSource(source)).rejects.toThrow('面板已关闭');
  });
  it('resolves pictures relative to external role sources and opens the mapped native URI', async () => {
    const image = join(directory, '头像 #.svg'); await writeFile(image, '<svg/>');
    const webview = { options: { localResourceRoots: [] }, asWebviewUri: (uri: vscode.Uri) => URI.parse(`resource://role/${encodeURIComponent(uri.toString())}`) } as unknown as vscode.Webview;
    const resolved = await book.resolveImage('头像 #.svg', { name: '安娜', type: '主角', sourcePath: source }, webview);
    expect(resolved).toContain('resource://role/');
    expect(webview.options.localResourceRoots?.map(uri => uri.fsPath)).toContain(URI.file(directory).fsPath);
    await book.openSource(resolved!); expect(state.execute.mock.calls.at(-1)?.[0]).toBe('vscode.open');
    expect((state.execute.mock.calls.at(-1)?.[1] as vscode.Uri).toString()).toBe(URI.file(image).toString());
    await book.openSource(directory); expect(state.execute.mock.calls.at(-1)?.[0]).toBe('revealInExplorer');
    expect((state.execute.mock.calls.at(-1)?.[1] as vscode.Uri).toString()).toBe(URI.file(directory).toString());
    expect(await book.resolveImage('https://example.test/avatar.png', { name: '安娜', type: '主角' }, webview)).toBe('https://example.test/avatar.png');
  });
});
