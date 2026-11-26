import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { DataTransfer, DataTransferItem } from '@anh/compat-core';
import {
  codeTreeViews,
  createCodeTreeView,
  type CodeTreeView,
} from '../src/services/codeTreeViews';
import { treeDragMarker, treeMimeType } from '../src/services/codeTreeDragAndDrop';

type Item = { id: string };
function create(controller: vscode.TreeDragAndDropController<Item>, id = 'tree') {
  const source = [{ id: 'one' }, { id: 'two' }, { id: 'target' }];
  const view = createCodeTreeView(id, {
    treeDataProvider: {
      getChildren: () => source,
      getTreeItem: (item) => ({ id: item.id, label: item.id }),
    },
    canSelectMany: true,
    dragAndDropController: controller,
  }) as unknown as CodeTreeView<Item>;
  return { source, view };
}
async function loaded(view: CodeTreeView<Item>) {
  await vi.waitFor(() => expect(view.roots).toHaveLength(3));
}
function browserData(values = new Map<string, string>(), files: File[] = []) {
  return {
    get types() {
      return [...values.keys(), ...(files.length ? ['Files'] : [])];
    },
    files,
    getData: (type: string) => values.get(type) ?? '',
    setData: (type: string, value: string) => {
      values.set(type, value);
    },
  } as unknown as globalThis.DataTransfer;
}
afterEach(() => {
  for (const view of codeTreeViews.value) view.dispose();
});

describe('VS Code DataTransfer contract', () => {
  it('normalizes MIME lookup and iteration while retaining object identity', async () => {
    const value = { name: '角色甲' },
      item = new DataTransferItem(value),
      data = new DataTransfer();
    data.set('Application/JSON', item);
    expect(data.get('APPLICATION/json')).toBe(item);
    expect(item.value).toBe(value);
    expect(await item.asString()).toBe('{"name":"角色甲"}');
    expect(item.asFile()).toBeUndefined();
    const receiver = { seen: '' };
    data.forEach(function (this: typeof receiver, entry, mime, transfer) {
      this.seen = mime;
      expect(entry).toBe(item);
      expect(transfer).toBe(data);
    }, receiver);
    expect(receiver.seen).toBe('application/json');
    expect([...data]).toEqual([['application/json', item]]);
    data.set('APPLICATION/JSON', new DataTransferItem('plain'));
    expect(await data.get('application/json')!.asString()).toBe('plain');
  });
  it('rejects unstringifiable objects asynchronously', async () => {
    const value: { self?: unknown } = {};
    value.self = value;
    await expect(new DataTransferItem(value).asString()).rejects.toThrow();
  });
});

describe('TreeView drag and drop host', () => {
  it('claims a transfer once while a drop is still running and cancels its token on target disposal', async () => {
    let finish!: () => void, token!: vscode.CancellationToken;
    const drop = vi.fn(
      (
        _target: Item | undefined,
        _data: vscode.DataTransfer,
        cancellation: vscode.CancellationToken,
      ) => {
        token = cancellation;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    );
    const { view } = create({
      dragMimeTypes: [],
      dropMimeTypes: [treeMimeType('tree')],
      handleDrop: drop,
    });
    await loaded(view);
    const drag = view.beginDrag(view.roots[0]!)!,
      first = view.drop(undefined, drag);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(await view.drop(undefined, drag)).toBe(false);
    expect(drop).toHaveBeenCalledOnce();
    view.dispose();
    expect(token.isCancellationRequested).toBe(true);
    finish();
    await first;
  });
  it('waits for async drag and preserves selected objects and original target', async () => {
    let finish!: () => void;
    const payload = { id: 'private' },
      drop = vi.fn();
    const { source, view } = create({
      dragMimeTypes: ['application/custom'],
      dropMimeTypes: ['APPLICATION/CUSTOM'],
      handleDrag: async (items, data) => {
        expect(items[0]).toBe(source[0]);
        expect(items[1]).toBe(source[1]);
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        data.set('application/custom', new DataTransferItem(payload));
      },
      handleDrop: drop,
    });
    await loaded(view);
    view.select(view.roots[0]!);
    view.select(view.roots[1]!, true);
    const drag = view.beginDrag(view.roots[0]!)!;
    const job = view.drop(view.roots[2], drag);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(drop).not.toHaveBeenCalled();
    finish();
    expect(await job).toBe(true);
    expect(drop.mock.calls[0]![0]).toBe(source[2]);
    expect((drop.mock.calls[0]![1] as vscode.DataTransfer).get('application/custom')!.value).toBe(
      payload,
    );
    expect(await view.drop(view.roots[2], drag)).toBe(false);
    expect(drop).toHaveBeenCalledTimes(1);
  });
  it('provides the automatic tree MIME and an undefined root target', async () => {
    const drop = vi.fn(),
      { source, view } = create(
        { dragMimeTypes: [], dropMimeTypes: [treeMimeType('mixed')], handleDrop: drop },
        'MiXeD',
      );
    await loaded(view);
    const drag = view.beginDrag(view.roots[0]!)!;
    expect(view.acceptsDrop([treeMimeType('mixed')])).toBe(true);
    expect(await view.drop(undefined, drag)).toBe(true);
    expect(drop.mock.calls[0]![0]).toBeUndefined();
    expect(
      (drop.mock.calls[0]![1] as vscode.DataTransfer).get(treeMimeType('mixed'))!.value,
    ).toEqual([source[0]]);
  });
  it('requires dropMimeTypes even for a drop within the same tree', async () => {
    const drop = vi.fn(),
      { view } = create({ dragMimeTypes: [], dropMimeTypes: [], handleDrop: drop });
    await loaded(view);
    expect(view.acceptsDrop([treeMimeType('tree')])).toBe(false);
    expect(await view.drop(undefined, view.beginDrag(view.roots[0]!)!)).toBe(false);
    expect(drop).not.toHaveBeenCalled();
  });
  it('never serializes extension payloads into browser transfers', async () => {
    const { view } = create({
      dragMimeTypes: ['application/private'],
      dropMimeTypes: [],
      handleDrag: (_source, data) => {
        data.set('application/private', new DataTransferItem({ secret: 'must-stay-in-host' }));
      },
    });
    await loaded(view);
    const drag = view.beginDrag(view.roots[0]!)!,
      browser = browserData();
    drag.writeBrowserTransfer(browser);
    await drag.ready;
    expect(browser.getData(treeDragMarker)).toBe(drag.id);
    expect(browser.getData('application/private')).toBe('');
    expect(JSON.stringify(browser.types)).not.toContain('must-stay-in-host');
    drag.endBrowserDrag();
    expect(await view.drop(undefined, browser)).toBe(false);
  });
  it('passes only declared MIME types between separate controllers', async () => {
    const declared = { shared: true },
      hidden = { shared: false },
      drop = vi.fn();
    const first = create(
      {
        dragMimeTypes: ['application/declared'],
        dropMimeTypes: [],
        handleDrag: (_source, data) => {
          data.set('application/declared', new DataTransferItem(declared));
          data.set('application/hidden', new DataTransferItem(hidden));
        },
      },
      'first',
    );
    const second = create(
      {
        dragMimeTypes: [],
        dropMimeTypes: ['application/declared', 'application/hidden'],
        handleDrop: drop,
      },
      'second',
    );
    await loaded(first.view);
    await loaded(second.view);
    expect(await second.view.drop(undefined, first.view.beginDrag(first.view.roots[0]!)!)).toBe(
      true,
    );
    const data = drop.mock.calls[0]![1] as vscode.DataTransfer;
    expect(data.get('application/declared')!.value).toBe(declared);
    expect(data.get('application/hidden')).toBeUndefined();
  });
  it('keeps additional MIME payloads within the same controller', async () => {
    const drop = vi.fn(),
      value = { extra: true };
    const { view } = create({
      dragMimeTypes: [],
      dropMimeTypes: ['application/additional'],
      handleDrop: drop,
      handleDrag: (_source, data) => {
        data.set('application/additional', new DataTransferItem(value));
      },
    });
    await loaded(view);
    await view.drop(undefined, view.beginDrag(view.roots[0]!)!);
    expect(
      (drop.mock.calls[0]![1] as vscode.DataTransfer).get('application/additional')!.value,
    ).toBe(value);
  });
  it.each(['refresh', 'dispose', 'hide'] as const)(
    'cancels a pending drag after %s without waiting for the extension',
    async (action) => {
      let token!: vscode.CancellationToken;
      const drop = vi.fn(),
        { view } = create({
          dragMimeTypes: [],
          dropMimeTypes: [],
          handleDrop: drop,
          handleDrag: (_source, _data, cancellation) => {
            token = cancellation;
            return new Promise<void>(() => undefined);
          },
        });
      await loaded(view);
      view.setVisible(true);
      const job = view.drop(undefined, view.beginDrag(view.roots[0]!)!);
      await vi.waitFor(() => expect(token).toBeDefined());
      if (action === 'refresh') await view.refresh();
      else if (action === 'hide') view.setVisible(false);
      else view.dispose();
      expect(token.isCancellationRequested).toBe(true);
      expect(await job).toBe(false);
      expect(drop).not.toHaveBeenCalled();
    },
  );
  it('rejects a stale target without invoking the controller', async () => {
    const drop = vi.fn(),
      { view } = create({ dragMimeTypes: [], dropMimeTypes: [], handleDrop: drop });
    await loaded(view);
    const stale = view.roots[0]!;
    await view.refresh();
    expect(await view.drop(stale, new DataTransfer())).toBe(false);
    expect(drop).not.toHaveBeenCalled();
  });
  it('reads all external files and expires their access after drop, without inventing URIs', async () => {
    let files: vscode.DataTransferFile[] = [];
    const { view } = create({
      dragMimeTypes: [],
      dropMimeTypes: ['files'],
      handleDrop: async (_target, data) => {
        files = [...data].map(([, item]) => item.asFile()!);
        expect(files).toHaveLength(2);
        expect(files.map((file) => file.name)).toEqual(['甲.txt', '乙.txt']);
        expect(files[0]!.uri).toBeUndefined();
        expect(await files[0]!.data()).toEqual(new TextEncoder().encode('灵感'));
      },
    });
    await loaded(view);
    expect(view.acceptsDrop(['Files'])).toBe(true);
    expect(
      await view.drop(
        undefined,
        browserData(new Map(), [new File(['灵感'], '甲.txt'), new File(['大纲'], '乙.txt')]),
      ),
    ).toBe(true);
    await expect(files[0]!.data()).rejects.toThrow('已失效');
  });
  it('filters unsupported external data and expires files even if the extension throws', async () => {
    let file!: vscode.DataTransferFile;
    const { view } = create({
      dragMimeTypes: [],
      dropMimeTypes: ['files'],
      handleDrop: (_target, data) => {
        expect(data.get('text/plain')).toBeUndefined();
        file = [...data][0]![1].asFile()!;
        throw new Error('extension failed');
      },
    });
    await loaded(view);
    await expect(
      view.drop(
        undefined,
        browserData(new Map([['text/plain', 'hidden']]), [new File(['x'], 'a')]),
      ),
    ).rejects.toThrow('extension failed');
    await expect(file.data()).rejects.toThrow('已失效');
  });
});
