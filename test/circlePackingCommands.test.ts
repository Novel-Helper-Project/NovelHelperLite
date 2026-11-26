/* eslint-disable @typescript-eslint/require-await -- Mock asynchronous editor boundaries. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { registerPortableCirclePackingCommands } from '../../andrea-novel-helper/src/commands/portableCirclePacking';
import type { PortableCirclePackingDataProvider, CirclePackingTreeNode } from '../../andrea-novel-helper/src/compat-core/circlePackingData';

const state = vi.hoisted(() => ({ commands: new Map<string, () => unknown>(), changes: new Set<() => void>(), root: '/book', open: vi.fn(), show: vi.fn(), info: vi.fn(), error: vi.fn(), documents: [] as { fsPath: string; roles: { key: string; occurrences: number }[] }[] }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Disposable,
    commands: { registerCommand(id: string, run: () => unknown) { if (state.commands.has(id)) throw new Error('duplicate command'); state.commands.set(id, run); return new Disposable(() => { state.commands.delete(id); }); } },
    workspace: { get workspaceFolders() { return [{ uri: URI.file(state.root) }]; }, openTextDocument: state.open, onDidChangeWorkspaceFolders(listener: () => void) { state.changes.add(listener); return new Disposable(() => { state.changes.delete(listener); }); } },
    window: { showTextDocument: state.show, showInformationMessage: state.info, showErrorMessage: state.error },
  };
});
vi.mock('../../andrea-novel-helper/src/context/roleUsageStore', () => ({ getAllRoleUsageDocEntries: () => state.documents }));

const owned: vscode.Disposable[] = [];
const prefix = 'AndreaNovelHelper.circlePacking.';
const dataset = { roleReferences: { title: '角色引用分析', items: [] }, fileTimeline: { files: [], totalFiles: 0 } };
function fixture() {
  const provider = { getRoleReferenceDataset: vi.fn(async () => dataset.roleReferences), getFileTimelineData: vi.fn(async () => dataset.fileTimeline), getCompleteDataset: vi.fn(async () => dataset), exportToJson: vi.fn(async () => JSON.stringify(dataset, null, 2)) };
  const controller = registerPortableCirclePackingCommands({ subscriptions: owned } as vscode.ExtensionContext, provider);
  return { provider, controller, run: (suffix: string) => state.commands.get(prefix + suffix)!() };
}
beforeEach(() => { vi.clearAllMocks(); state.root = '/book'; state.documents = []; state.open.mockResolvedValue({ uri: URI.parse('untitled:export'), languageId: 'json' }); state.show.mockResolvedValue({}); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); state.commands.clear(); state.changes.clear(); vi.restoreAllMocks(); });

describe('shared original Circle Packing public commands', () => {
  it('returns actual data through the original three command identifiers', async () => {
    const f = fixture(); expect(await f.run('getRoleReferenceData')).toEqual(dataset.roleReferences); expect(await f.run('getFileTimelineData')).toEqual(dataset.fileTimeline); expect(await f.run('getCompleteDataset')).toEqual(dataset);
    f.controller.dispose(); expect(state.commands.size).toBe(0); expect(state.changes.size).toBe(0);
  });
  it('exports original pretty JSON to a standard untitled document without writing workspace files', async () => {
    const f = fixture(); await f.run('exportToJson'); expect(state.open).toHaveBeenCalledWith({ content: JSON.stringify(dataset, null, 2), language: 'json' }); expect(state.show).toHaveBeenCalledOnce(); expect(state.info).toHaveBeenCalledWith('数据已导出到新文档');
  });
  it('reports data failure and does not open an empty export', async () => {
    const f = fixture(); f.provider.exportToJson.mockRejectedValueOnce(new Error('failed read')); await f.run('exportToJson'); expect(state.open).not.toHaveBeenCalled(); expect(state.error).toHaveBeenCalledOnce();
    f.provider.getCompleteDataset.mockRejectedValueOnce(new Error('failed read')); await expect(f.run('getCompleteDataset')).rejects.toThrow('failed read');
  });
  it('does not duplicate a pending export and allows a later retry', async () => {
    const f = fixture(); let release!: (value: string) => void;
    f.provider.exportToJson.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const pending = f.run('exportToJson'); await f.run('exportToJson'); expect(f.provider.exportToJson).toHaveBeenCalledOnce(); release('{}'); await pending; await f.run('exportToJson'); expect(state.show).toHaveBeenCalledTimes(2);
  });
  it('rejects data and suppresses late errors after leaving and returning to the same root', async () => {
    const f = fixture(); let reject!: (error: Error) => void;
    f.provider.getCompleteDataset.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail; }));
    const pending = f.run('getCompleteDataset'), rejected = expect(pending).rejects.toThrow('old read');
    state.root = '/other'; state.changes.forEach(change => change()); state.root = '/book'; reject(new Error('old read')); await rejected;
    expect(state.error).not.toHaveBeenCalled(); await expect(f.run('getCompleteDataset')).rejects.toThrow('工作区已切换');
  });
  it('does not show a document whose asynchronous creation crossed extension unload', async () => {
    const f = fixture(); let release!: (doc: unknown) => void; state.open.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const pending = f.run('exportToJson'); await vi.waitFor(() => expect(state.open).toHaveBeenCalledOnce()); f.controller.dispose(); release({}); await pending; expect(state.show).not.toHaveBeenCalled(); expect(state.info).not.toHaveBeenCalled();
  });
  it('keeps the original debug command and reports actual counts', async () => {
    const f = fixture(), log = vi.spyOn(console, 'log').mockImplementation(() => {}); await f.run('debugPrintStats'); expect(log).toHaveBeenCalledWith('角色数量:', 0); expect(log).toHaveBeenCalledWith('文件数量:', 0);
  });
  it('reports export document failures instead of silently swallowing them', async () => {
    const f = fixture(); state.open.mockRejectedValueOnce(new Error('document unavailable')); await f.run('exportToJson'); expect(state.error).toHaveBeenCalledWith('导出数据失败: Error: document unavailable'); expect(state.show).not.toHaveBeenCalled();
  });
  it('rolls back earlier registrations when a later original command already exists', () => {
    const existing = () => undefined; state.commands.set(prefix + 'getFileTimelineData', existing);
    expect(fixture).toThrow('duplicate command'); expect([...state.commands.keys()]).toEqual([prefix + 'getFileTimelineData']); expect(state.commands.get(prefix + 'getFileTimelineData')).toBe(existing); expect(state.changes.size).toBe(0);
  });
});

describe('native Code Circle Packing adapter', () => {
  async function create(children: (node?: CirclePackingTreeNode) => Promise<CirclePackingTreeNode[]>) {
    // Keep native activation types outside Lite's stricter source project.
    const nativePath = '../../andrea-novel-helper/src/data/circlePackingDataProvider';
    const native = await import(nativePath) as { createCirclePackingDataProvider(roles: { name: string; type: string; uuid: string }[], tree: { getChildren: typeof children }): PortableCirclePackingDataProvider };
    return native.createCirclePackingDataProvider([{ name: '安娜', type: '主角', uuid: 'hero' }], { getChildren: children });
  }
  it('uses real numeric tree counts, native relative paths, original usage data and one traversal', async () => {
    state.documents = [{ fsPath: '/book/a.md', roles: [{ key: 'uuid:hero', occurrences: 4 }] }];
    const children = vi.fn(async () => [{ resourceUri: URI.file('/book/a.md'), collapsibleState: 0, getWordCount: () => 17 }]);
    const data = await (await create(children)).getCompleteDataset();
    expect(data.fileTimeline.files).toEqual([{ fsPath: URI.file('/book/a.md').fsPath, label: 'a.md', order: 0, wordCount: 17 }]); expect(data.roleReferences.items[0]?.count).toBe(4); expect(children).toHaveBeenCalledOnce(); expect(state.changes.size).toBe(0);
  });
  it('rejects a native tree read after a root roundtrip and releases its listener', async () => {
    let release!: (value: CirclePackingTreeNode[]) => void;
    const children = vi.fn(() => new Promise<CirclePackingTreeNode[]>(resolve => { release = resolve; })), provider = await create(children);
    const pending = provider.getCompleteDataset(), rejected = expect(pending).rejects.toThrow('工作区已切换'); state.changes.forEach(change => change()); release([]); await rejected; expect(state.changes.size).toBe(0);
  });
});
