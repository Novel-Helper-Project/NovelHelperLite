import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import {
  DataTransfer,
  DataTransferItem,
  EventEmitter,
  snapshotWorkspaceEdit,
} from '@anh/compat-core';
import { CancellationTokenSource } from '../src/services/codeRuntimePrimitives';
import {
  createWorkspaceTreeDragController,
  type TreeDropOrder,
  type WorkspaceTreeDropHost,
} from '@anh/compat-core/tree-drag-and-drop';
import { registerPortableScriptTree } from '@anh/compat-core/script-tree';
import { codeTreeViews, type CodeTreeView } from '../src/services/codeTreeViews';

// Load the actual native manager without adding its entire Node extension graph to Lite's browser type program.
const nativeOrderSource = '../../andrea-novel-helper/src/utils/Order/wordCountOrder.ts';
const { WordCountOrderManager } = (await import(nativeOrderSource)) as {
  WordCountOrderManager: new (
    root: string,
  ) => TreeDropOrder & { getIndex(path: string): number | undefined };
};

vi.mock('../../andrea-novel-helper/src/utils/tracker/globalFileTracking', () => ({
  getTrackedRelativeKeys: () => [],
  getFileUuid: (name: string) => `uuid-${name.replace(/\\/g, '/').split('/').at(-1)}`,
}));
const api = vi.hoisted(() => ({
  stat: vi.fn(),
  applyEdit: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));
class MissingFile extends Error {
  readonly code = 'FileNotFound';
}
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { DataTransferItem, WorkspaceEdit, EventEmitter } = await import('@anh/compat-core');
  const { TreeItem, TreeItemCollapsibleState, createCodeTreeView } = await import('../src/services/codeTreeViews');
  const { ThemeIcon } = await import('../src/services/codeRuntimePrimitives');
  return {
    Uri: URI,
    DataTransferItem,
    WorkspaceEdit,
    TreeItem,
    TreeItemCollapsibleState,
    ThemeIcon,
    EventEmitter,
    commands: { registerCommand: () => ({ dispose() {} }) },
    FileType: { File: 1, Directory: 2 },
    get FileSystemError() {
      return MissingFile;
    },
    workspace: {
      fs: {
        stat: api.stat,
        readDirectory: async (resource: vscode.Uri) =>
          (await fs.readdir(resource.fsPath, { withFileTypes: true })).map((entry) => [
            entry.name,
            entry.isDirectory() ? 2 : 1,
          ]),
        readFile: async (resource: vscode.Uri) =>
          new Uint8Array(await fs.readFile(resource.fsPath)),
      },
      applyEdit: api.applyEdit,
    },
    window: {
      createTreeView: createCodeTreeView,
      showInformationMessage: api.info,
      showWarningMessage: api.warning,
      showErrorMessage: api.error,
    },
  };
});
let directory: string;
let order: TreeDropOrder | undefined;
let current: boolean;
let host: WorkspaceTreeDropHost;
let cancellation: CancellationTokenSource;
let refresh = vi.fn();
const uri = (relative = '') => URI.file(path.join(directory, relative));
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-tree-drop-'));
  current = true;
  order = undefined;
  cancellation = new CancellationTokenSource();
  vi.clearAllMocks();
  refresh = vi.fn();
  api.info.mockResolvedValue('启用');
  api.stat.mockImplementation(async (resource: vscode.Uri) => {
    try {
      const stat = await fs.stat(resource.fsPath);
      return { type: stat.isDirectory() ? 2 : 1, size: stat.size, mtime: 0, ctime: 0 };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new MissingFile();
      throw error;
    }
  });
  api.applyEdit.mockImplementation(async (edit: vscode.WorkspaceEdit) => {
    for (const change of snapshotWorkspaceEdit(edit)) {
      if (change.kind !== 'rename') throw new Error('Expected standard rename edit');
      expect(change.options?.overwrite).toBe(false);
      await fs.rename(change.uri.fsPath, change.target.fsPath);
    }
    return true;
  });
  host = {
    mimeType: 'application/vnd.andrea.wordcount.item',
    isCurrent: () => current,
    roots: () => [uri()],
    order: () => order,
    children: async (resource) =>
      (await fs.readdir(resource.fsPath)).map((name) => ({
        resourceUri: URI.joinPath(resource, name),
      })),
    refresh,
  };
});
afterEach(async () => {
  for (const view of codeTreeViews.value) view.dispose();
  cancellation.dispose(true);
  vi.useRealTimers();
  await fs.rm(directory, { recursive: true, force: true });
});
async function seed() {
  await fs.mkdir(path.join(directory, 'chapters'));
  await fs.mkdir(path.join(directory, 'drafts'));
  await fs.writeFile(path.join(directory, 'chapters/a.md'), '甲');
  await fs.writeFile(path.join(directory, 'chapters/b.md'), '乙');
  await fs.writeFile(path.join(directory, 'chapters/c.md'), '丙');
  await fs.writeFile(path.join(directory, 'drafts/anchor.md'), '锚点');
}
async function drop(sources: string[], target?: string) {
  const controller = createWorkspaceTreeDragController(host),
    data = new DataTransfer();
  await controller.handleDrag!(
    sources.map((name) => ({ resourceUri: uri(name) })),
    data,
    cancellation.token,
  );
  await controller.handleDrop!(
    target ? { resourceUri: uri(target) } : undefined,
    data,
    cancellation.token,
  );
}
describe('Code-owned workspace tree controller', () => {
  it('runs the actual portable script tree through the Lite TreeView host', async () => {
    await seed();
    await fs.writeFile(path.join(directory, 'chapters/idea.js'), 'export const idea = "灵感";');
    const changes = new EventEmitter<void>(),
      subscriptions: vscode.Disposable[] = [];
    registerPortableScriptTree({ subscriptions } as vscode.ExtensionContext, {
      isCurrent: () => current,
      root: () => uri(),
      onDidChange: changes.event,
      reload: () => Promise.resolve(),
      run: () => Promise.resolve(),
      pickPlainTextProcessor: () => Promise.resolve(undefined),
      pickTypstRenderer: () => Promise.resolve(undefined),
      renderPlainTextWithProcessor: (_doc, fallback) => Promise.resolve(fallback),
    });
    try {
      const view = codeTreeViews.value.find(
        (view) => view.id === 'andrea.scriptsView',
      )! as CodeTreeView<{ resourceUri: vscode.Uri }>;
      await vi.waitFor(() => {
        expect(view.error).toBe('');
        expect(view.roots).toHaveLength(2);
      });
      const source = view.roots.find((node) => node.item.label === 'chapters')!;
      const destination = view.roots.find((node) => node.item.label === 'drafts')!;
      await view.toggle(source, true);
      const script = source.children![0]!;
      const drag = view.beginDrag(script)!;
      expect(await view.drop(destination, drag)).toBe(true);
      expect(await fs.readFile(path.join(directory, 'drafts/idea.js'), 'utf8')).toContain('灵感');
      await vi.waitFor(() => expect(view.loading).toBe(false));
      await view.toggle(view.roots.find((node) => node.item.label === 'drafts')!, true);
      expect(
        view.roots
          .find((node) => node.item.label === 'drafts')!
          .children!.map((node) => node.item.label),
      ).toContain('idea.js');
      const drafts = view.roots.find((node) => node.item.label === 'drafts')!;
      const movedScript = drafts.children!.find((node) => node.item.label === 'idea.js')!;
      expect(await view.drop(undefined, view.beginDrag(movedScript)!)).toBe(true);
      expect(await fs.readFile(path.join(directory, 'idea.js'), 'utf8')).toContain('灵感');
    } finally {
      for (const subscription of subscriptions) subscription.dispose();
      changes.dispose();
    }
  });
  it('moves selected items through standard edits and preserves binary bytes', async () => {
    await seed();
    const bytes = new Uint8Array([0, 255, 13, 10, 239, 187, 191]);
    await fs.writeFile(path.join(directory, 'chapters/a.md'), bytes);
    await drop(['chapters/a.md', 'chapters/b.md'], 'drafts');
    expect(api.applyEdit).toHaveBeenCalledTimes(2);
    expect(new Uint8Array(await fs.readFile(path.join(directory, 'drafts/a.md')))).toEqual(bytes);
    expect(await fs.readdir(path.join(directory, 'chapters'))).toEqual(['c.md']);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('keeps the native v3 order format and original manual-mode prompt', async () => {
    await seed();
    vi.useFakeTimers();
    const manager = new WordCountOrderManager(directory);
    order = manager;
    await drop(['chapters/a.md'], 'chapters/b.md');
    expect(api.info).toHaveBeenCalledWith(
      '当前为自动排序。启用手动排序以调整顺序？',
      '启用',
      '取消',
    );
    expect(api.applyEdit).not.toHaveBeenCalled();
    expect(manager.getIndex(uri('chapters/b.md').fsPath)).toBe(10);
    expect(manager.getIndex(uri('chapters/a.md').fsPath)).toBe(20);
    expect(manager.getIndex(uri('chapters/c.md').fsPath)).toBe(30);
    await vi.advanceTimersByTimeAsync(700);
    const saved = JSON.parse(
      await fs.readFile(path.join(directory, 'novel-helper/wordcount-order.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(saved).toMatchObject({
      version: 3,
      indexes: { 'f:uuid-b.md': 10, 'f:uuid-a.md': 20, 'f:uuid-c.md': 30 },
      folderManual: { [path.join(directory, 'chapters')]: true },
    });
    const reopened = new WordCountOrderManager(directory);
    expect(reopened.getIndex(uri('chapters/a.md').fsPath)).toBe(20);
  });
  it('skips conflicting sources and never inserts failed moves into target order', async () => {
    await seed();
    await fs.writeFile(path.join(directory, 'drafts/a.md'), '不可覆盖');
    const rewrite = vi.fn();
    order = { isManual: () => true, toggleManual: () => true, rewriteSequential: rewrite };
    await drop(['chapters/a.md', 'chapters/b.md'], 'drafts/anchor.md');
    expect(await fs.readFile(path.join(directory, 'drafts/a.md'), 'utf8')).toBe('不可覆盖');
    expect(await fs.readFile(path.join(directory, 'chapters/a.md'), 'utf8')).toBe('甲');
    expect(api.warning).toHaveBeenCalledOnce();
    expect(rewrite).toHaveBeenCalledWith(
      uri('drafts').fsPath,
      ['drafts/a.md', 'drafts/anchor.md', 'drafts/b.md'].map((name) => uri(name).fsPath),
    );
    expect(rewrite).toHaveBeenCalledWith(
      uri('chapters').fsPath,
      ['chapters/a.md', 'chapters/c.md'].map((name) => uri(name).fsPath),
    );
  });
  it('retains original directory UUIDs, indexes and manual flags through a shared-controller move', async () => {
    await seed();
    vi.useFakeTimers();
    const manager = new WordCountOrderManager(directory);
    order = manager;
    await manager.rewriteSequential(uri().fsPath, [uri('chapters').fsPath]);
    await manager.toggleManual(uri('chapters').fsPath);
    await vi.advanceTimersByTimeAsync(700);
    const filename = path.join(directory, 'novel-helper/wordcount-order.json');
    const before = JSON.parse(await fs.readFile(filename, 'utf8')) as { dirUuidMap: Record<string, string> };
    const identity = before.dirUuidMap[path.join(directory, 'chapters')];
    expect(identity).toBeTypeOf('string');
    await drop(['chapters'], 'drafts');
    expect(manager.getIndex(uri('drafts/chapters').fsPath)).toBe(10);
    expect(manager.isManual(uri('drafts/chapters').fsPath)).toBe(true);
    expect(manager.isManual(uri('chapters').fsPath)).toBe(false);
    await vi.advanceTimersByTimeAsync(700);
    const after = JSON.parse(await fs.readFile(filename, 'utf8')) as { dirUuidMap: Record<string, string>; indexes: Record<string, number> };
    expect(after.dirUuidMap[path.join(directory, 'drafts', 'chapters')]).toBe(identity);
    expect(after.dirUuidMap[path.join(directory, 'chapters')]).toBeUndefined();
    expect(after.indexes[`d:${identity}`]).toBe(10);
    expect(new WordCountOrderManager(directory).getIndex(uri('drafts/chapters').fsPath)).toBe(10);
  });
  it('rejects directory recursion, workspace roots and outside sources before any edit', async () => {
    await seed();
    await fs.mkdir(path.join(directory, 'chapters/child'));
    await drop(['chapters'], 'chapters/child');
    await drop([''], 'drafts');
    await drop(['../outside.md'], 'drafts');
    expect(api.applyEdit).not.toHaveBeenCalled();
    expect(api.error).toHaveBeenCalledTimes(3);
    expect(await fs.readFile(path.join(directory, 'chapters/a.md'), 'utf8')).toBe('甲');
  });
  it('deduplicates selected descendants when their directory is also moved', async () => {
    await seed();
    await drop(['chapters/a.md', 'chapters', 'chapters'], 'drafts');
    expect(api.applyEdit).toHaveBeenCalledOnce();
    expect(await fs.readFile(path.join(directory, 'drafts/chapters/a.md'), 'utf8')).toBe('甲');
  });
  it('leaves the source intact when the transaction host refuses a move', async () => {
    await seed();
    api.applyEdit.mockResolvedValue(false);
    const rewrite = vi.fn();
    order = { isManual: () => true, toggleManual: () => true, rewriteSequential: rewrite };
    await drop(['chapters/a.md'], 'drafts');
    expect(await fs.readFile(path.join(directory, 'chapters/a.md'), 'utf8')).toBe('甲');
    expect(api.error).toHaveBeenCalledOnce();
    expect(rewrite).not.toHaveBeenCalledWith(
      uri('drafts').fsPath,
      expect.anything(),
    );
  });
  it('honors cancellation and workspace changes during the enable-manual prompt', async () => {
    await seed();
    const toggle = vi.fn();
    order = { isManual: () => false, toggleManual: toggle, rewriteSequential: vi.fn() };
    api.info.mockImplementation(() => {
      current = false;
      return Promise.resolve('启用');
    });
    await drop(['chapters/a.md'], 'chapters/b.md');
    expect(toggle).not.toHaveBeenCalled();
    expect(api.applyEdit).not.toHaveBeenCalled();
    current = true;
    cancellation.cancel();
    await drop(['chapters/a.md'], 'drafts');
    expect(api.applyEdit).not.toHaveBeenCalled();
  });
  it('uses the first source parent for a root drop and does no reorder without an order manager', async () => {
    await seed();
    await drop(['chapters/a.md']);
    expect(api.applyEdit).not.toHaveBeenCalled();
    expect(api.info).not.toHaveBeenCalled();
  });
  it('handles malformed drag data without mutating files', async () => {
    await seed();
    const controller = createWorkspaceTreeDragController(host),
      data = new DataTransfer();
    for (const value of ['not-json', '[5]', '["relative.md"]']) {
      data.set(host.mimeType, new DataTransferItem(value));
      await controller.handleDrop!({ resourceUri: uri('drafts') }, data, cancellation.token);
    }
    expect(api.error).toHaveBeenCalledTimes(3);
    expect(api.applyEdit).not.toHaveBeenCalled();
  });
});
