import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { orderPathKey, WorkspaceEdit, snapshotWorkspaceEdit, type WordCountOrderModel } from '@anh/compat-core';
import type { WordCountOrderCommandHost } from '@anh/compat-core/word-count-order-commands';
import type { WordCountFileCommandHost } from '@anh/compat-core/word-count-file-commands';
import type { WordCountClipboardHost } from '@anh/compat-core/word-count-clipboard';
import type { WordCountCreateHost } from '@anh/compat-core/word-count-create';

const state = vi.hoisted(() => ({
  ids: new Map<string, string>(),
  documents: [] as { uri: { scheme: string; fsPath: string }; isDirty: boolean }[],
  apply: vi.fn<(edit: vscode.WorkspaceEdit) => Promise<boolean>>(),
  copy: vi.fn<(source: vscode.Uri, target: vscode.Uri) => Promise<void>>(),
}));
vi.mock('vscode', async () => ({
  Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI,
  WorkspaceEdit: (await import('@anh/compat-core')).WorkspaceEdit,
  workspace: { textDocuments: state.documents, applyEdit: state.apply, fs: { copy: state.copy },
    getConfiguration: () => ({ get: (_key: string, fallback: unknown) => _key === 'step' ? 25 : fallback }),
  },
}));
vi.mock('../../andrea-novel-helper/src/utils/tracker/globalFileTracking', () => ({
  getFileUuid: (file: string) => state.ids.get(orderPathKey(file)),
  getTrackedRelativeKeys: () => ['chapter10.txt'],
}));
vi.mock('../../andrea-novel-helper/src/utils/tracker/fileTracker', () => ({ getFileTracker: () => undefined }));
type Manager = WordCountOrderModel & { flush(): void; dispose(): void };
const managerSource = '../../andrea-novel-helper/src/utils/Order/wordCountOrder.ts';
const hostSource = '../../andrea-novel-helper/src/commands/nativeWordCountOrderCommands.ts';
const { WordCountOrderManager } = (await import(managerSource)) as {
  WordCountOrderManager: new (root: string) => Manager;
};
const { createNativeWordCountOrderCommandHost } = (await import(hostSource)) as {
  createNativeWordCountOrderCommandHost(
    this: void,
    root: vscode.Uri,
    provider: { getOrderManager(): Manager; refresh(): void },
    current: () => boolean,
  ): WordCountOrderCommandHost;
};
const fileHostSource = '../../andrea-novel-helper/src/commands/nativeWordCountFileCommands.ts';
const { createNativeWordCountFileCommandHost } = (await import(fileHostSource)) as {
  createNativeWordCountFileCommandHost(this: void, root: vscode.Uri, provider: { getOrderManager(): Manager; refresh(): void }, current: () => boolean): WordCountFileCommandHost;
};
const clipboardHostSource = '../../andrea-novel-helper/src/commands/nativeWordCountClipboard.ts';
const { createNativeWordCountClipboardHost } = (await import(clipboardHostSource)) as {
  createNativeWordCountClipboardHost(this: void, root: vscode.Uri, provider: { getOrderManager(): Manager; refresh(): void }, tree: { selection: [] }, current: () => boolean): WordCountClipboardHost;
};
const createHostSource = '../../andrea-novel-helper/src/commands/nativeWordCountCreate.ts';
const { createNativeWordCountCreateHost } = (await import(createHostSource)) as {
  createNativeWordCountCreateHost(this: void, root: vscode.Uri, provider: { getOrderManager(): Manager; refresh(): void }, current: () => boolean, track: (file: string) => Promise<void>): WordCountCreateHost;
};
let directory: string, manager: Manager, host: WordCountOrderCommandHost, current: boolean;
let root: vscode.Uri, chapter: vscode.Uri, orderFile: string;
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-native-order-command-'));
  root = URI.file(directory);
  chapter = URI.joinPath(root, 'chapter10.txt');
  orderFile = path.join(directory, 'novel-helper', 'wordcount-order.json');
  state.ids.clear();
  state.ids.set(orderPathKey(chapter.fsPath), 'kept-uuid');
  state.documents.length = 0;
  state.copy.mockReset().mockImplementation(async (source, target) => {
    await fs.cp(source.fsPath, target.fsPath, { recursive: true, errorOnExist: true, force: false });
    state.ids.set(orderPathKey(target.fsPath), 'copied-uuid');
  });
  state.apply.mockReset().mockImplementation(async (edit) => {
    for (const operation of snapshotWorkspaceEdit(edit)) {
      if (operation.kind === 'rename') await fs.rename(operation.uri.fsPath, operation.target.fsPath);
      else if (operation.kind === 'delete') await fs.rm(operation.uri.fsPath, { recursive: !!operation.options.recursive });
      else if (operation.kind === 'create') { await fs.writeFile(operation.uri.fsPath, '', { flag: 'wx' }); continue; }
      else throw new Error('Unexpected native resource edit');
      // Native tracker events may run before applyEdit resolves.
      state.ids.delete(orderPathKey(operation.uri.fsPath));
    }
    return true;
  });
  await fs.mkdir(path.dirname(orderFile));
  await fs.writeFile(chapter.fsPath, '正文');
  await fs.writeFile(path.join(directory, '.hidden.md'), 'hidden');
  await fs.writeFile(
    orderFile,
    JSON.stringify({
      version: 3,
      indexes: {},
      folderManual: {},
      dirUuidMap: {},
      workspaceRoot: directory,
      future: { retained: true },
    }),
  );
  manager = new WordCountOrderManager(directory);
  current = true;
  host = createNativeWordCountOrderCommandHost(
    root,
    { getOrderManager: () => manager, refresh() {} },
    () => current,
  );
});
afterEach(async () => {
  manager?.dispose();
  vi.restoreAllMocks();
  await fs.rm(directory, { recursive: true, force: true });
});
describe('original native writing-order command host', () => {
  it('persists complete directory order and stable UUIDs before resolving', async () => {
    const children = await host.children(root);
    expect(children.some((uri) => uri.path.endsWith('/.hidden.md'))).toBe(true);
    await host.edit(
      root,
      (model) => {
        model.toggleManual(root.fsPath);
        model.rewriteSequential(
          root.fsPath,
          children.map((uri) => uri.fsPath),
        );
      },
      children,
    );
    const saved = JSON.parse(await fs.readFile(orderFile, 'utf8'));
    expect(saved.indexes['f:kept-uuid']).toBeTypeOf('number');
    expect(saved.future).toEqual({ retained: true });
    expect(manager.isManual(root.fsPath)).toBe(true);
    expect(children.every((uri) => manager.getIndex(uri.fsPath) !== undefined)).toBe(true);
  });
  it('rejects stale child snapshots and dirty native order documents before invoking a mutation', async () => {
    const children = await host.children(root),
      before = await fs.readFile(orderFile, 'utf8'),
      action = vi.fn();
    await fs.writeFile(path.join(directory, 'late.txt'), 'late');
    await expect(host.edit(root, action, children)).rejects.toThrow('目录内容已改变');
    expect(action).not.toHaveBeenCalled();
    state.documents.push({ uri: URI.file(orderFile), isDirty: true });
    await expect(host.edit(chapter, action)).rejects.toThrow('未保存');
    expect(action).not.toHaveBeenCalled();
    expect(await fs.readFile(orderFile, 'utf8')).toBe(before);
  });
  it('rejects sibling roots and retired sessions', async () => {
    const action = vi.fn(),
      before = await fs.readFile(orderFile, 'utf8');
    await expect(host.validate(URI.file(directory + '-other/chapter.txt'), false)).rejects.toThrow(
      '不属于',
    );
    current = false;
    await expect(host.edit(chapter, action)).rejects.toThrow('工作区已切换');
    expect(action).not.toHaveBeenCalled();
    expect(await fs.readFile(orderFile, 'utf8')).toBe(before);
  });
});

describe('native writing-tree standard file edits', () => {
  const fileHost = () => createNativeWordCountFileCommandHost(root, { getOrderManager: () => manager, refresh() {} }, () => current);
  const check = () => { if (!current) throw new Error('retired'); };
  it('captures UUID removal before tracker events and publishes only after resource edit succeeds', async () => {
    manager.setIndex(chapter.fsPath, 41);
    manager.flush();
    const target = URI.joinPath(root, 'phone.txt');
    let edit = new WorkspaceEdit();
    edit.renameFile(chapter, target, { overwrite: false });
    expect(await fileHost().apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'rename', uri: chapter, target }, check)).toBe(true);
    expect(await fs.readFile(target.fsPath, 'utf8')).toBe('正文');
    state.ids.set(orderPathKey(target.fsPath), 'kept-uuid');
    expect(manager.getIndex(target.fsPath)).toBe(41);
    edit = new WorkspaceEdit(); edit.deleteFile(target);
    expect(await fileHost().apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'delete', uri: target }, check)).toBe(true);
    expect(manager.snapshot().indexes['f:kept-uuid']).toBeUndefined();
    expect(JSON.parse(await fs.readFile(orderFile, 'utf8')).indexes['f:kept-uuid']).toBeUndefined();
  });
  it('keeps original order for a refused file edit and rejects dirty source/order or retired commands', async () => {
    manager.setIndex(chapter.fsPath, 41); manager.flush();
    const before = await fs.readFile(orderFile, 'utf8');
    const edit = new WorkspaceEdit(); edit.deleteFile(chapter);
    state.apply.mockResolvedValue(false);
    const host = fileHost();
    expect(await host.apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'delete', uri: chapter }, check)).toBe(false);
    expect(await fs.readFile(orderFile, 'utf8')).toBe(before);
    expect(manager.getIndex(chapter.fsPath)).toBe(41);
    state.apply.mockClear();
    state.documents.push({ uri: chapter, isDirty: true });
    await expect(host.apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'delete', uri: chapter }, check)).rejects.toThrow('未保存');
    state.documents.length = 0; state.documents.push({ uri: URI.file(orderFile), isDirty: true });
    await expect(host.apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'delete', uri: chapter }, check)).rejects.toThrow('未保存');
    state.documents.length = 0; current = false;
    await expect(host.apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'delete', uri: chapter }, check)).rejects.toThrow('retired');
    expect(state.apply).not.toHaveBeenCalled();
  });
  it('preserves a conflicting external order document and reports the already completed resource edit', async () => {
    manager.setIndex(chapter.fsPath, 41); manager.flush();
    const target = URI.joinPath(root, 'phone.txt'), edit = new WorkspaceEdit();
    edit.renameFile(chapter, target);
    state.apply.mockImplementationOnce(async () => {
      await fs.rename(chapter.fsPath, target.fsPath);
      await fs.writeFile(orderFile, 'external ordering');
      return true;
    });
    await expect(fileHost().apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'rename', uri: chapter, target }, check)).rejects.toThrow('文件编辑已完成');
    expect(await fs.readFile(orderFile, 'utf8')).toBe('external ordering');
    expect(await fs.readFile(target.fsPath, 'utf8')).toBe('正文');
    expect(manager.snapshot().indexes['f:kept-uuid']).toBe(41);
  });
  it('does not overwrite another active order edit while the native resource operation awaits', async () => {
    manager.setIndex(chapter.fsPath, 41); manager.flush();
    const target = URI.joinPath(root, 'phone.txt'), edit = new WorkspaceEdit();
    edit.renameFile(chapter, target);
    state.apply.mockImplementationOnce(async () => {
      await fs.rename(chapter.fsPath, target.fsPath);
      manager.setIndex(URI.joinPath(root, '.hidden.md').fsPath, 99);
      return true;
    });
    await expect(fileHost().apply(edit as unknown as vscode.WorkspaceEdit, { kind: 'rename', uri: chapter, target }, check)).rejects.toThrow('排序数据已改变');
    expect(manager.getIndex(URI.joinPath(root, '.hidden.md').fsPath)).toBe(99);
    manager.flush();
    expect(Object.values(JSON.parse(await fs.readFile(orderFile, 'utf8')).indexes)).toContain(99);
  });
});

describe('native clipboard transport and original order model', () => {
  const host = () => createNativeWordCountClipboardHost(root, { getOrderManager: () => manager, refresh() {} }, { selection: [] }, () => current);
  const check = () => { if (!current) throw new Error('retired'); };
  it('copies with a new UUID and moves with the original UUID while appending configured full-directory indices', async () => {
    manager.toggleManual(root.fsPath); manager.setIndex(chapter.fsPath, 41);
    manager.setIndex(URI.joinPath(root, '.hidden.md').fsPath, 500); manager.flush();
    const copy = URI.joinPath(root, 'copy.txt');
    await host().paste(chapter, copy, false, check);
    expect(await fs.readFile(copy.fsPath, 'utf8')).toBe('正文');
    expect(manager.getIndex(copy.fsPath)).toBe(525);
    expect(manager.snapshot().indexes['f:copied-uuid']).toBe(525);
    expect(manager.snapshot().indexes['f:kept-uuid']).toBe(41);
    const folder = URI.joinPath(root, 'drafts'), hidden = URI.joinPath(folder, '.hidden.md'), target = URI.joinPath(folder, 'chapter10.txt');
    await fs.mkdir(folder.fsPath); await fs.writeFile(hidden.fsPath, 'hidden');
    manager.toggleManual(folder.fsPath); manager.setIndex(hidden.fsPath, 700); manager.flush();
    await host().paste(chapter, target, true, check);
    state.ids.set(orderPathKey(target.fsPath), 'kept-uuid');
    expect(manager.getIndex(target.fsPath)).toBe(725);
    expect(manager.snapshot().indexes['f:kept-uuid']).toBe(725);
    expect(await fs.readFile(target.fsPath, 'utf8')).toBe('正文');
  });
  it('rejects dirty order buffers, recursive targets, symlink paths and retired sessions before transport', async () => {
    const copy = URI.joinPath(root, 'copy.txt');
    state.documents.push({ uri: URI.file(orderFile), isDirty: true });
    await expect(host().paste(chapter, copy, false, check)).rejects.toThrow('未保存');
    state.documents.length = 0;
    const folder = URI.joinPath(root, 'folder'); await fs.mkdir(folder.fsPath);
    await expect(host().paste(folder, URI.joinPath(folder, 'nested'), false, check)).rejects.toThrow('自身或子目录');
    const junction = URI.joinPath(root, 'linked'); await fs.symlink(os.tmpdir(), junction.fsPath, 'junction');
    await expect(host().paste(junction, copy, false, check)).rejects.toThrow('符号链接');
    current = false;
    await expect(host().paste(chapter, copy, false, check)).rejects.toThrow('retired');
    expect(state.copy).not.toHaveBeenCalled(); expect(state.apply).not.toHaveBeenCalled();
  });
  it('marks an already copied resource when external order publication conflicts, retaining external bytes', async () => {
    manager.toggleManual(root.fsPath); manager.flush();
    const copy = URI.joinPath(root, 'copy.txt');
    state.copy.mockImplementationOnce(async (source, target) => {
      await fs.copyFile(source.fsPath, target.fsPath);
      await fs.writeFile(orderFile, 'external order');
    });
    await expect(host().paste(chapter, copy, false, check)).rejects.toMatchObject({ resourceApplied: true });
    expect(await fs.readFile(copy.fsPath, 'utf8')).toBe('正文');
    expect(await fs.readFile(orderFile, 'utf8')).toBe('external order');
  });
});

describe('native writing-tree creation transport', () => {
  const check = () => { if (!current) throw new Error('retired'); };
  const tracking = vi.fn((file: string) => { state.ids.set(orderPathKey(file), 'new-created-uuid'); return Promise.resolve(); });
  const createHost = () => createNativeWordCountCreateHost(root, { getOrderManager: () => manager, refresh() {} }, () => current, tracking);
  it('publishes new file UUID and directory sorting identity without delayed migration timers', async () => {
    manager.toggleManual(root.fsPath); manager.setIndex(chapter.fsPath, 100); manager.setIndex(URI.joinPath(root, '.hidden.md').fsPath, 200); manager.flush();
    const file = URI.joinPath(root, 'phone.md'), folder = URI.joinPath(root, 'ideas');
    await createHost().create({ uri: file, directory: false, position: { anchor: chapter.fsPath, side: 'below' } }, check);
    expect(await fs.readFile(file.fsPath, 'utf8')).toBe('');
    let saved = JSON.parse(await fs.readFile(orderFile, 'utf8'));
    expect(saved.indexes['f:new-created-uuid']).toBe(150);
    expect(Object.keys(saved.indexes).some(key => key.startsWith('p:') && orderPathKey(key.slice(2)) === orderPathKey(file.fsPath))).toBe(false);
    await createHost().create({ uri: folder, directory: true }, check);
    saved = JSON.parse(await fs.readFile(orderFile, 'utf8'));
    const uuid = Object.entries(saved.dirUuidMap as Record<string, string>).find(([name]) => orderPathKey(name) === orderPathKey(folder.fsPath))![1];
    expect(saved.indexes[`d:${uuid}`]).toBe(225);
    expect(saved.future).toEqual({ retained: true });
    expect((await fs.stat(folder.fsPath)).isDirectory()).toBe(true);
  });
  it('rejects overwrite, missing anchors, linked parents, dirty order and retired sessions before creating', async () => {
    await expect(createHost().create({ uri: chapter, directory: false }, check)).rejects.toThrow('已存在');
    const file = URI.joinPath(root, 'phone.md');
    await expect(createHost().create({ uri: file, directory: false, position: { anchor: URI.joinPath(root, 'missing').fsPath, side: 'above' } }, check)).rejects.toThrow('参照项已改变');
    state.documents.push({ uri: URI.file(orderFile), isDirty: true });
    await expect(createHost().create({ uri: file, directory: false }, check)).rejects.toThrow('未保存');
    state.documents.length = 0;
    const junction = URI.joinPath(root, 'link'); await fs.symlink(os.tmpdir(), junction.fsPath, 'junction');
    await expect(createHost().create({ uri: URI.joinPath(junction, 'phone.md'), directory: false }, check)).rejects.toThrow('符号链接');
    current = false;
    await expect(createHost().create({ uri: file, directory: false }, check)).rejects.toThrow('retired');
    await expect(fs.stat(file.fsPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(state.apply).not.toHaveBeenCalled();
  });
  it('does not publish prepared indices after refused apply or an external order conflict', async () => {
    manager.toggleManual(root.fsPath); manager.flush();
    const file = URI.joinPath(root, 'phone.md'), original = await fs.readFile(orderFile, 'utf8');
    state.apply.mockResolvedValueOnce(false);
    await expect(createHost().create({ uri: file, directory: false }, check)).rejects.toThrow('无法新建');
    expect(await fs.readFile(orderFile, 'utf8')).toBe(original);
    state.apply.mockImplementationOnce(async () => { await fs.writeFile(file.fsPath, ''); await fs.writeFile(orderFile, 'external'); return true; });
    await expect(createHost().create({ uri: file, directory: false }, check)).rejects.toThrow('文件已创建');
    expect(await fs.readFile(file.fsPath, 'utf8')).toBe('');
    expect(await fs.readFile(orderFile, 'utf8')).toBe('external');
  });
});
