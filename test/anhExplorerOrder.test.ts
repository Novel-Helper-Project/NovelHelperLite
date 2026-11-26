import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { FsEntry } from '../src/services/filesystem';
import { writeProjectText, readProjectText } from '../src/services/projectCompatibility';
import { updateTrackingDatabase } from '../src/services/trackingDatabase';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import {
  sortExplorerEntries,
  persistExplorerOrder,
  explorerOrderMenu,
  refreshExplorerOrder,
} from '../src/services/explorerOrder';
import { registerAnhWordCountOrder, assertAnhOrderWritable } from '../src/anh/wordCountOrder';
import { WORD_COUNT_ORDER_PATH } from '../src/anh/wordCountOrderDocument';
import { emptyTrackingSnapshot, type WordCountOrderDB } from '@anh/compat-core';

const state = reactive({
  rootEntry: null as FsEntry | null,
  workspaceId: '',
  openFiles: [] as {
    path: string;
    workspaceRoot: FsEntry;
    content: string;
    savedContent: string;
    isReadonly?: boolean;
  }[],
});
const notify = vi.hoisted(() => vi.fn());
vi.mock('src/stores/workspace', () => ({ useWorkspaceStore: () => ({ state }) }));
vi.mock('src/services/codeConfiguration', () => ({
  codeConfiguration: {
    getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
  },
}));
vi.mock('quasar', () => ({ Notify: { create: notify } }));
vi.mock('src/services/filesystem/platform', () => ({ getPlatform: () => 'node' }));
vi.mock('monaco-editor', () => ({}));
vi.mock('src/services/storage', () => ({
  storage: {
    get: () => Promise.resolve(null),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  },
}));
let root: FsEntry;
let extension: { dispose(): void } | undefined;
beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget());
  state.rootEntry = {
    kind: 'directory',
    name: 'book',
    path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-explorer-order-')),
  };
  state.workspaceId = 'book';
  state.openFiles = [];
  root = state.rootEntry;
  notify.mockReset();
});
afterEach(async () => {
  extension?.dispose();
  extension = undefined;
  await withWorkspaceMutation(async () => {});
  state.rootEntry = null;
  await fs.rm(root.path!, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const absolute = (name: string) => path.join(root.path!, name);
const entries = (names = ['第十章.txt', '第二章.txt']) =>
  names.map((name) => ({ path: absolute(name), name, kind: 'file' as const }));
const sorted = (names?: string[]) =>
  sortExplorerEntries(root, root.path!, entries(names), (item) => item).map((item) => item.name);
async function setup(format: 'json' | 'sqlite') {
  await writeProjectText(
    root,
    '.vscode/settings.json',
    JSON.stringify({ 'AndreaNovelHelper.database.backend': format }),
  );
  for (const entry of entries()) await writeProjectText(root, entry.name, '正文');
  const snapshot = emptyTrackingSnapshot();
  for (const [index, entry] of entries().entries()) {
    const uuid = 'file-' + index;
    snapshot.pathMappings[entry.name] = uuid;
    snapshot.files[uuid] = {
      uuid,
      filePath: 'D:/original/book/' + entry.name,
    } as (typeof snapshot.files)[string];
  }
  await updateTrackingDatabase(root, (current) => Object.assign(current, snapshot));
  extension = registerAnhWordCountOrder();
  await refreshExplorerOrder(root);
}

describe('Lite Editor ordering extension point', () => {
  it('retains generic editor order and creates no ANH file when the extension is absent', async () => {
    expect(sorted()).toEqual(['第十章.txt', '第二章.txt']);
    await persistExplorerOrder(
      root,
      root.path!,
      entries().map((entry) => entry.path),
    );
    expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
  });
});

describe.each(['json', 'sqlite'] as const)(
  'ANH explorer contributions with %s tracking',
  (format) => {
    it('persists a drag order, reopens it and restores the original Code automatic ordering', async () => {
      await setup(format);
      expect(sorted()).toEqual(['第二章.txt', '第十章.txt']);
      // Include every actual child; hidden settings directories must retain their own order too.
      const children = ['.vscode', 'novel-helper', '第十章.txt', '第二章.txt'].map(absolute);
      await persistExplorerOrder(root, root.path!, children);
      const document = JSON.parse(
        (await readProjectText(root, WORD_COUNT_ORDER_PATH))!,
      ) as WordCountOrderDB;
      expect(Object.keys(document.indexes)).toContain('f:file-0');
      expect(Object.keys(document.indexes)).toContain('f:file-1');
      expect(sorted()).toEqual(['第十章.txt', '第二章.txt']);
      extension!.dispose();
      extension = registerAnhWordCountOrder();
      await refreshExplorerOrder(root);
      expect(sorted()).toEqual(['第十章.txt', '第二章.txt']);
      expect(explorerOrderMenu(root, root.path!)?.label).toContain('恢复');
      await explorerOrderMenu(root, root.path!)!.run();
      expect(sorted()).toEqual(['第二章.txt', '第十章.txt']);
      expect(notify).not.toHaveBeenCalled();
    });
    it('rejects stale child lists and protects dirty order documents', async () => {
      await setup(format);
      await expect(
        persistExplorerOrder(
          root,
          root.path!,
          entries().map((entry) => entry.path),
        ),
      ).rejects.toThrow('目录内容');
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
      state.openFiles = [
        {
          path: absolute(WORD_COUNT_ORDER_PATH),
          workspaceRoot: root,
          content: 'edited',
          savedContent: 'old',
        },
      ];
      expect(() => assertAnhOrderWritable(root)).toThrow('未保存');
      await expect(explorerOrderMenu(root, root.path!)!.run()).rejects.toThrow('未保存');
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
    });
    it('rejects queued changes after leaving and returning to the same root', async () => {
      await setup(format);
      let release!: () => void, entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const gate = withWorkspaceMutation(async () => {
        entered();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      });
      await started;
      const edit = explorerOrderMenu(root, root.path!)!.run();
      const rejected = expect(edit).rejects.toThrow('工作区已切换');
      state.rootEntry = { ...root, name: 'other' };
      state.rootEntry = root;
      release();
      await gate;
      await rejected;
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBeNull();
    });
    it('refreshes an externally updated order and preserves its unknown fields', async () => {
      await setup(format);
      const document = {
        version: 3,
        indexes: { 'f:file-0': 10, 'f:file-1': 20 },
        folderManual: { 'D:/original/book': true },
        dirUuidMap: {},
        futureData: { keep: 7 },
      };
      await writeProjectText(root, WORD_COUNT_ORDER_PATH, JSON.stringify(document));
      await refreshExplorerOrder(root);
      expect(sorted()).toEqual(['第十章.txt', '第二章.txt']);
      await explorerOrderMenu(root, root.path!)!.run();
      expect(
        (JSON.parse((await readProjectText(root, WORD_COUNT_ORDER_PATH))!) as WordCountOrderDB)
          .futureData,
      ).toEqual({ keep: 7 });
    });
  },
);
