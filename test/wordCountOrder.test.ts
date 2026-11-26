import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import nativeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  WordCountOrderModel,
  resolveOrderPath,
  orderPathKey,
  compareNames,
  sortItems,
  type TrackingSnapshot,
  type WordCountOrderDB,
  emptyTrackingSnapshot,
  createTrackedMetadata,
} from '@anh/compat-core';
import Fs, { type FsEntry } from '../src/services/filesystem';
import {
  createOrderModel,
  updateTrackingWithOrder,
  WORD_COUNT_ORDER_PATH,
  orderAbsolute,
} from '../src/anh/wordCountOrderDocument';
import { withWorkspaceMutation } from '../src/services/workspaceMutation';
import { writeProjectText, readProjectText } from '../src/services/projectCompatibility';
import { readTrackingDatabase, updateTrackingDatabase } from '../src/services/trackingDatabase';
import { performWorkspaceFileOperation } from '../src/services/workspaceFileOperations';
import { registerAnhFileOperations } from '../src/anh/fileOperations';

const tracking = vi.hoisted(() => ({ uuids: new Map<string, string>(), paths: [] as string[] }));
vi.mock('../../andrea-novel-helper/src/utils/tracker/globalFileTracking', () => ({
  getFileUuid: (file: string) => tracking.uuids.get(orderPathKey(file)),
  getTrackedRelativeKeys: () => tracking.paths,
}));
vi.mock('monaco-editor', () => ({}));
vi.mock('src/services/storage', () => ({
  storage: {
    get: () => Promise.resolve(null),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  },
}));
const nativeOrderSource = '../../andrea-novel-helper/src/utils/Order/wordCountOrder.ts';
const { WordCountOrderManager } = (await import(nativeOrderSource)) as {
  WordCountOrderManager: new (
    root: string,
  ) => WordCountOrderModel & {
    flush(): void;
    dispose(): void;
    edit<T>(action: (model: WordCountOrderModel) => T, check?: () => void): T;
  };
};
let root: FsEntry;
let registrations: { dispose(): void }[];
const managers: InstanceType<typeof WordCountOrderManager>[] = [];
beforeEach(async () => {
  root = {
    name: 'book',
    kind: 'directory',
    path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-order-')),
  };
  registrations = [];
  tracking.uuids.clear();
  tracking.paths = [];
});
afterEach(async () => {
  for (const value of registrations) value.dispose();
  for (const manager of managers.splice(0))
    try {
      manager.dispose();
    } catch {
      /* Deliberate conflicts retain the external file. */
    }
  vi.restoreAllMocks();
  await fs.rm(root.path!, { recursive: true, force: true });
});
const doc = (values: Partial<WordCountOrderDB> = {}) => ({
  version: 3,
  indexes: {},
  folderManual: {},
  dirUuidMap: {},
  ...values,
});
const host = (kind: 'file' | 'directory' = 'file') => ({
  kind: () => kind,
  fileUuid: () => 'file-id',
  createUuid: () => 'dir-id',
  changed: vi.fn(),
});

describe('Code-owned order model', () => {
  it('publishes native command candidates before adopting them and preserves both disk and memory on failure', async () => {
    const file = path.join(root.path!, 'chapter10.txt'),
      orderFile = path.join(root.path!, WORD_COUNT_ORDER_PATH);
    await fs.writeFile(file, 'text');
    tracking.uuids.set(orderPathKey(file), 'kept-uuid');
    const manager = new WordCountOrderManager(root.path!);
    managers.push(manager);
    manager.edit((model) => model.setIndex(file, 20));
    expect(JSON.parse(await fs.readFile(orderFile, 'utf8')).indexes['f:kept-uuid']).toBe(20);
    expect(manager.getIndex(file)).toBe(20);
    const before = await fs.readFile(orderFile, 'utf8');
    expect(() =>
      manager.edit((model) => {
        model.setIndex(file, 99);
        throw new Error('candidate failed');
      }),
    ).toThrow('candidate failed');
    expect(await fs.readFile(orderFile, 'utf8')).toBe(before);
    expect(manager.getIndex(file)).toBe(20);
    expect(() =>
      manager.edit((model) => {
        model.setIndex(file, 100);
        nativeFs.writeFileSync(orderFile, '{"external":true}');
      }),
    ).toThrow('其他程序修改');
    expect(await fs.readFile(orderFile, 'utf8')).toBe('{"external":true}');
    expect(manager.getIndex(file)).toBe(20);
  });
  it('refuses to publish a native order candidate after its session is retired', async () => {
    const file = path.join(root.path!, 'chapter.txt');
    await fs.writeFile(file, 'text');
    const manager = new WordCountOrderManager(root.path!);
    managers.push(manager);
    let current = true;
    expect(() =>
      manager.edit(
        (model) => {
          model.setIndex(file, 77);
          current = false;
        },
        () => {
          if (!current) throw new Error('retired');
        },
      ),
    ).toThrow('retired');
    expect(manager.getIndex(file)).toBeUndefined();
    await expect(fs.readFile(path.join(root.path!, WORD_COUNT_ORDER_PATH))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
  it('normalizes Windows, POSIX and UNC roots without folding POSIX case', () => {
    expect(resolveOrderPath('C:\\')).toBe('C:\\');
    expect(resolveOrderPath('/', 'chapters/../Book')).toBe('/Book');
    expect(resolveOrderPath('\\\\server\\share', 'Book')).toBe('\\\\server\\share\\Book');
    expect(orderPathKey('C:\\BOOK')).toBe(orderPathKey('c:/book'));
    expect(orderPathKey('/Book')).not.toBe(orderPathKey('/book'));
    expect(resolveOrderPath('C:\\Books\\Novel', 'c:/books/novel/章节.txt')).toBe('C:\\Books\\Novel\\章节.txt');
    expect(resolveOrderPath('//HOST/Share/Book', '//host/share/book/章节.txt')).toBe('//HOST/Share/Book/章节.txt');
  });
  it.each([1, 2, 3])(
    'rebinds v%i from Windows to Android while preserving IDs and unknown fields',
    (version) => {
      const prior = 'D:\\Writing\\Book',
        target = '/storage/books/Book';
      const indexes =
        version === 1
          ? { [prior + '\\正文']: 10, [prior + '\\正文\\开篇.md']: 20 }
          : version === 2
            ? { ['dir:' + prior + '\\正文']: 10, ['p:' + prior + '\\正文\\开篇.md']: 20 }
            : { 'd:kept-directory': 10, 'f:kept-file': 20 };
      const snapshot: TrackingSnapshot = emptyTrackingSnapshot();
      snapshot.pathMappings['正文'] = 'kept-directory';
      snapshot.pathMappings['正文/开篇.md'] = 'kept-file';
      snapshot.files['kept-directory'] = {
        uuid: 'kept-directory',
        filePath: prior + '\\正文',
        isDirectory: true,
      } as TrackingSnapshot['files'][string];
      snapshot.files['kept-file'] = {
        uuid: 'kept-file',
        filePath: prior + '\\正文\\开篇.md',
      } as TrackingSnapshot['files'][string];
      const input = {
        version,
        indexes,
        folderManual: { [prior]: true },
        dirUuidMap: version === 3 ? { [prior + '\\正文']: 'kept-directory' } : {},
        future: { keep: ['all'] },
      };
      const { model } = createOrderModel(
        { ...root, path: target },
        JSON.stringify(input),
        snapshot,
      );
      expect(model.isManual(target)).toBe(true);
      expect(model.getIndex(target + '/正文')).toBe(10);
      expect(model.getIndex(target + '/正文/开篇.md')).toBe(20);
      expect(model.snapshot().indexes['f:kept-file']).toBe(20);
      expect(model.snapshot().future).toEqual({ keep: ['all'] });
      const back = new WordCountOrderModel(prior, model.snapshot(), {
        ...host(),
        kind: (file) => (file.endsWith('正文') ? 'directory' : 'file'),
        fileUuid: () => 'kept-file',
      });
      expect(back.isManual(prior)).toBe(true);
      expect(back.getIndex(prior + '\\正文')).toBe(10);
      expect(back.getIndex(prior + '\\正文\\开篇.md')).toBe(20);
    },
  );
  it('uses explicit shared root metadata for an otherwise empty portable document', () => {
    const model = new WordCountOrderModel(
      '/phone/book',
      doc({ workspaceRoot: 'D:/book', folderManual: { 'D:/book': true } }),
      host(),
    );
    expect(model.isManual('/phone/book')).toBe(true);
  });
  it('infers legacy foreign desktop root when folderManual contains directories whose child files are tracked or on disk', () => {
    const oldRoot = "D:\\Novels\\Andrea's Travel Log neo";
    const snapshot = emptyTrackingSnapshot();
    snapshot.pathMappings['测试章节/第一章.md'] = 'chap-1';
    snapshot.files['chap-1'] = {
      ...createTrackedMetadata({
        uuid: 'chap-1',
        filePath: '测试章节/第一章.md',
        size: 10,
        mtime: 1,
        hash: 'h1',
      }),
    };
    const legacyDoc = doc({
      folderManual: {
        [oldRoot]: true,
        [`${oldRoot}\\测试章节`]: true,
      },
      dirUuidMap: {
        [`${oldRoot}\\测试章节`]: 'dir-1',
      },
      indexes: {
        'd:dir-1': 10,
        'f:chap-1': 20,
      },
    });
    const browserRoot: FsEntry = {
      kind: 'directory',
      name: "Andrea's Travel Log neo",
      path: "Andrea's Travel Log neo",
    };
    const { model } = createOrderModel(browserRoot, JSON.stringify(legacyDoc), snapshot);
    expect(model.isManual(orderAbsolute(browserRoot, ''))).toBe(true);
    expect(model.isManual(orderAbsolute(browserRoot, '测试章节'))).toBe(true);
    expect(model.getIndex(orderAbsolute(browserRoot, '测试章节/第一章.md'))).toBe(20);
  });

  it('infers legacy foreign desktop root when pathMappings stored absolute paths matching the folder name', () => {
    const oldRoot = "D:\\Novels\\Andrea's Travel Log neo";
    const snapshot = emptyTrackingSnapshot();
    snapshot.pathMappings[`${oldRoot.toLowerCase()}/测试章节/第一章.md`] = 'chap-1';
    snapshot.files['chap-1'] = {
      ...createTrackedMetadata({
        uuid: 'chap-1',
        filePath: `${oldRoot}\\测试章节\\第一章.md`,
        size: 10,
        mtime: 1,
        hash: 'h1',
      }),
    };
    const legacyDoc = doc({
      folderManual: { [oldRoot]: true },
      dirUuidMap: { [`${oldRoot}\\测试章节`]: 'dir-1' },
      indexes: { 'd:dir-1': 10 },
    });
    const browserRoot: FsEntry = {
      kind: 'directory',
      name: "Andrea's Travel Log neo",
      path: "Andrea's Travel Log neo",
    };
    const { model } = createOrderModel(browserRoot, JSON.stringify(legacyDoc), snapshot);
    expect(model.isManual(orderAbsolute(browserRoot, ''))).toBe(true);
    expect(model.getIndex(orderAbsolute(browserRoot, '测试章节'))).toBe(10);
  });

  it('rejects ambiguous legacy roots, invalid fields, unknown versions and conflicting case aliases', () => {
    expect(
      () =>
        new WordCountOrderModel('/phone/book', doc({ folderManual: { 'D:/book': true } }), host()),
    ).toThrow('根路径不明确');
    expect(() => new WordCountOrderModel('/book', doc({ version: 99 }), host())).toThrow('版本');
    expect(() => new WordCountOrderModel('/book', doc({ indexes: { a: NaN } }), host())).toThrow(
      '字段',
    );
    expect(
      () =>
        new WordCountOrderModel(
          'C:/book',
          doc({ folderManual: { 'C:/book': true, 'c:/BOOK': false } }),
          host(),
        ),
    ).toThrow('冲突');
  });
  it('keeps stable identifiers case-sensitive while only path keys use platform case rules', () => {
    const indexes = { 'f:Alpha': 10, 'f:alpha': 20, 'd:Delta': 30, 'd:delta': 40 };
    const model = new WordCountOrderModel('C:/book', doc({ indexes }), host());
    expect(model.snapshot().indexes).toEqual(indexes);
  });
  it('upgrades legacy file and directory keys and clears both stable and fallback keys', () => {
    const model = new WordCountOrderModel(
      '/book',
      doc({ indexes: { 'p:/book/a.md': 12 } }),
      host(),
    );
    expect(model.getIndex('/book/a.md')).toBe(12);
    expect(model.snapshot().indexes).toEqual({ 'f:file-id': 12 });
    model.clearIndex('/book/a.md');
    expect(model.snapshot().indexes).toEqual({});
    const directory = new WordCountOrderModel(
      '/book',
      doc({ indexes: { 'p:/book/sub': 14 } }),
      host('directory'),
    );
    expect(directory.getIndex('/book/sub')).toBe(14);
    expect(directory.snapshot().indexes).toEqual({ 'd:dir-id': 14 });
  });
  it('keeps a newly assigned path index when tracking later supplies the file UUID', () => {
    const trackingState: { uuid?: string } = {};
    const model = new WordCountOrderModel('/book', undefined, {
      ...host(),
      fileUuid: () => trackingState.uuid,
    });
    model.setIndex('/book/a.md', 20);
    trackingState.uuid = 'delayed-id';
    expect(model.getIndex('/book/a.md')).toBe(20);
    expect(model.snapshot().indexes).toEqual({ 'f:delayed-id': 20 });
    model.removePath('/book/a.md');
    expect(model.getIndex('/book/a.md')).toBeUndefined();
  });
  it('keeps directory IDs through moves and removes nested identities on deletion', () => {
    const model = new WordCountOrderModel(
      '/book',
      doc({
        workspaceRoot: '/book',
        indexes: { 'd:dir-id': 10, 'f:nested': 20, 'p:/book/old/file.md': 30 },
        dirUuidMap: { '/book/old': 'dir-id' },
        folderManual: { '/book/old': true },
      }),
      {
        ...host('directory'),
        kind: (file) => (file.endsWith('.md') ? 'file' : 'directory'),
        fileUuid: () => undefined,
        fileUuidsUnder: () => ['nested'],
      },
    );
    model.renamePath('/book/old', '/book/new');
    expect(model.isManual('/book/new')).toBe(true);
    expect(model.snapshot().dirUuidMap['/book/new']).toBe('dir-id');
    expect(model.snapshot().indexes['p:/book/new/file.md']).toBe(30);
    model.removePath('/book/new');
    expect(model.snapshot().indexes).toEqual({});
    expect(model.snapshot().dirUuidMap).toEqual({});
  });
  it('reuses the original chapter, Chinese, Roman and version ordering algorithm', () => {
    const names = [
      '终章.md',
      '第十章.md',
      '序章.md',
      '第二章.md',
      '番外.md',
      '普通.md',
      '第III章.md',
    ];
    expect([...names].sort(compareNames)).toEqual([
      '第二章.md',
      '第III章.md',
      '第十章.md',
      '番外.md',
      '普通.md',
      '序章.md',
      '终章.md',
    ]);
    const items = names.map((label) => ({ label, collapsibleState: 0 }));
    items.push({ label: '目录', collapsibleState: 1 });
    sortItems(items);
    expect(items[0]!.label).toBe('目录');
    expect(items.slice(1).map((item) => item.label)).toEqual([...names].sort(compareNames));
  });
});

describe('native Code adapter', () => {
  it.each(['json', 'sqlite'] as const)('reads original ordering after a foreign-root %s directory moves before its first save', async format => {
    const oldRoot = 'C:/Desktop/OldBook', oldFile = oldRoot + '/Chapters/Start.md', uuid = 'original-file';
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format }));
    await writeProjectText(root, 'Chapters/Start.md', '回家接着写');
    await updateTrackingDatabase(root, snapshot => {
      snapshot.files[uuid] = { ...createTrackedMetadata({ uuid, filePath: oldFile, size: 1, mtime: 1, hash: '' }) };
      snapshot.pathMappings[oldFile.toLowerCase()] = uuid;
    });
    await writeProjectText(root, WORD_COUNT_ORDER_PATH, JSON.stringify({ version: 1, indexes: { [oldFile]: 20 }, folderManual: { [oldRoot + '/Chapters']: true }, dirUuidMap: {}, futureField: '保留原文档字段' }));
    registrations.push(registerAnhFileOperations());
    await performWorkspaceFileOperation({ root, kind: 'rename', source: 'Chapters', target: 'Moved' });
    const filename = path.join(root.path!, 'Moved/Start.md'), text = (await readProjectText(root, WORD_COUNT_ORDER_PATH))!;
    tracking.uuids.set(orderPathKey(filename), uuid); tracking.paths = ['Moved/Start.md'];
    const manager = new WordCountOrderManager(root.path!); managers.push(manager);
    expect(manager.isManual(path.join(root.path!, 'Moved'))).toBe(true);
    expect(manager.getIndex(filename)).toBe(20);
    expect(manager.snapshot()).toEqual(JSON.parse(text));
    expect(manager.snapshot().futureField).toBe('保留原文档字段');
  });

  it('flushes inside the debounce interval and Lite reads the identical document', async () => {
    await writeProjectText(root, '正文/开篇.md', '原稿');
    const filename = path.join(root.path!, '正文/开篇.md');
    tracking.uuids.set(orderPathKey(filename), 'file-id');
    const manager = new WordCountOrderManager(root.path!);
    managers.push(manager);
    manager.toggleManual(path.join(root.path!, '正文'));
    manager.setIndex(filename, 25);
    manager.dispose();
    const text = (await readProjectText(root, WORD_COUNT_ORDER_PATH))!;
    const snapshot = emptyTrackingSnapshot();
    snapshot.pathMappings['正文/开篇.md'] = 'file-id';
    const lite = createOrderModel(root, text, snapshot).model;
    expect(lite.isManual(path.join(root.path!, '正文'))).toBe(true);
    expect(lite.getIndex(filename)).toBe(25);
    expect(lite.snapshot()).toEqual(JSON.parse(text));
  });
  it('does not overwrite malformed, newer or externally modified order files', async () => {
    for (const text of ['{broken', JSON.stringify(doc({ version: 99 }))]) {
      await writeProjectText(root, WORD_COUNT_ORDER_PATH, text);
      expect(() => new WordCountOrderManager(root.path!)).toThrow();
      expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe(text);
    }
    await writeProjectText(root, WORD_COUNT_ORDER_PATH, JSON.stringify(doc()));
    const manager = new WordCountOrderManager(root.path!);
    managers.push(manager);
    manager.setIndex(path.join(root.path!, 'a.md'), 12);
    await writeProjectText(root, WORD_COUNT_ORDER_PATH, 'external');
    expect(() => manager.flush()).toThrow('其他程序');
    expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe('external');
  });
});

describe.each(['json', 'sqlite'] as const)('order and %s tracking transactions', (format) => {
  async function seed() {
    await writeProjectText(
      root,
      '.vscode/settings.json',
      JSON.stringify({ 'AndreaNovelHelper.database.backend': format }),
    );
    await writeProjectText(root, '正文/开篇.md', '原稿');
    await updateTrackingDatabase(root, (snapshot) => {
      snapshot.pathMappings['正文'] = 'folder';
      snapshot.pathMappings['正文/开篇.md'] = 'file-id';
      snapshot.files.folder = {
        uuid: 'folder',
        filePath: 'D:/old/book/正文',
        isDirectory: true,
      } as TrackingSnapshot['files'][string];
      snapshot.files['file-id'] = {
        uuid: 'file-id',
        filePath: 'D:/old/book/正文/开篇.md',
      } as TrackingSnapshot['files'][string];
    });
    const text = JSON.stringify(
      doc({
        folderManual: { 'D:/old/book/正文': true },
        dirUuidMap: { 'D:/old/book/正文': 'stable-directory' },
        indexes: { 'd:stable-directory': 10, 'f:file-id': 20 },
        future: { preserved: true },
      }),
    );
    await writeProjectText(root, WORD_COUNT_ORDER_PATH, text);
    registrations.push(registerAnhFileOperations());
    return text;
  }
  it('renames and deletes directories through real editor file operations with original stable IDs', async () => {
    await seed();
    await performWorkspaceFileOperation({ root, kind: 'rename', source: '正文', target: '手机稿' });
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings['手机稿/开篇.md']).toBe('file-id');
    const value = createOrderModel(
      root,
      await readProjectText(root, WORD_COUNT_ORDER_PATH),
      snapshot,
    ).model;
    expect(value.isManual(orderAbsolute(root, '手机稿'))).toBe(true);
    expect(value.snapshot().dirUuidMap[orderAbsolute(root, '手机稿')]).toBe('stable-directory');
    expect(value.snapshot().indexes['f:file-id']).toBe(20);
    expect(value.snapshot().future).toEqual({ preserved: true });
    await performWorkspaceFileOperation({
      root,
      kind: 'delete',
      source: '手机稿',
      recursive: true,
    });
    const removed = JSON.parse(
      (await readProjectText(root, WORD_COUNT_ORDER_PATH))!,
    ) as WordCountOrderDB;
    expect(removed.indexes).toEqual({});
    expect(removed.folderManual).toEqual({});
    expect(removed.dirUuidMap).toEqual({});
  });
  it('publishes root migration before a rename removes the last old-root metadata hint', async () => {
    await seed();
    // Only the root manual flag needs rebinding; UUID-based file indexes do not change on rename.
    await writeProjectText(
      root,
      WORD_COUNT_ORDER_PATH,
      JSON.stringify(doc({ folderManual: { 'D:/old/book': true }, indexes: { 'f:file-id': 20 } })),
    );
    await performWorkspaceFileOperation({ root, kind: 'rename', source: '正文', target: '手机稿' });
    const current = (await readTrackingDatabase(root)).snapshot;
    expect(current.files['file-id']!.filePath).toBe('手机稿/开篇.md');
    const order = createOrderModel(
      root,
      await readProjectText(root, WORD_COUNT_ORDER_PATH),
      current,
    ).model;
    expect(order.isManual(root.path!)).toBe(true);
    expect(order.snapshot().workspaceRoot).toBe(root.path);
  });
  it('restores physical files and ordering when the tracking publication fails', async () => {
    const text = await seed(),
      before = (await readTrackingDatabase(root)).snapshot;
    const original = Fs.writeText;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (dir, name, contents) => {
      if (format === 'json' && name === 'index.json')
        throw new Error('tracking publication failed');
      return original.call(Fs, dir, name, contents);
    });
    if (format === 'sqlite') {
      const originalBinary = Fs.writeBinary;
      vi.spyOn(Fs, 'writeBinary').mockImplementation(async (dir, name, bytes) => {
        if (name === 'tracking.db') throw new Error('tracking publication failed');
        return originalBinary.call(Fs, dir, name, bytes);
      });
    }
    await expect(
      performWorkspaceFileOperation({ root, kind: 'rename', source: '正文', target: '手机稿' }),
    ).rejects.toThrow();
    expect(await readProjectText(root, '正文/开篇.md')).toBe('原稿');
    expect(await readProjectText(root, '手机稿/开篇.md')).toBeNull();
    expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe(text);
    expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual(before.pathMappings);
  });
  it('keeps tracking unchanged when order publication fails and protects external order edits', async () => {
    const text = await seed(),
      before = (await readTrackingDatabase(root)).snapshot;
    const original = Fs.writeText;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (dir, name, contents) => {
      if (name === 'wordcount-order.json') throw new Error('order publication failed');
      return original.call(Fs, dir, name, contents);
    });
    await expect(
      performWorkspaceFileOperation({ root, kind: 'rename', source: '正文', target: '手机稿' }),
    ).rejects.toThrow();
    expect(await readProjectText(root, '正文/开篇.md')).toBe('原稿');
    expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe(text);
    expect((await readTrackingDatabase(root)).snapshot.pathMappings).toEqual(before.pathMappings);
  });
  it('compensates order writes on session invalidation without overwriting another writer', async () => {
    await seed();
    await expect(
      withWorkspaceMutation((token) =>
        updateTrackingWithOrder(
          root,
          (_snapshot, model) => {
            model.toggleManual(orderAbsolute(root, '正文'));
            return Promise.resolve();
          },
          token,
          () => {},
          async () => {
            await writeProjectText(root, WORD_COUNT_ORDER_PATH, 'external writer');
            throw new Error('workspace switched');
          },
        ),
      ),
    ).rejects.toThrow('需要检查恢复');
    expect(await readProjectText(root, WORD_COUNT_ORDER_PATH)).toBe('external writer');
  });
});
