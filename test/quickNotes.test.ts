import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { FsEntry } from '../src/services/filesystem/types';

// Device-level settings are absent in this headless fixture; workspace JSONC remains real.
vi.mock('src/services/storage', () => ({ storage: { get: () => Promise.resolve(null) } }));

vi.mock('src/services/filesystem', () => ({
  default: {
    async list(dir: FsEntry) {
      return (await fs.readdir(dir.path!, { withFileTypes: true })).map((entry) => ({
        kind: entry.isDirectory() ? 'directory' : 'file',
        name: entry.name,
        path: path.join(dir.path!, entry.name),
      }));
    },
    readText: (entry: FsEntry) => fs.readFile(entry.path!, 'utf8'),
    async writeText(dir: FsEntry, name: string, content: string) {
      const target = path.join(dir.path!, name);
      await fs.writeFile(target, content);
      return { kind: 'file', name, path: target };
    },
    async mkdir(dir: FsEntry, name: string) {
      const target = path.join(dir.path!, name);
      await fs.mkdir(target);
      return { kind: 'directory', name, path: target };
    },
    async stat(entry: FsEntry) {
      return { modified: (await fs.stat(entry.path!)).mtimeMs };
    },
  },
}));

import {
  captureNote,
  filterNoteCards,
  loadNoteCards,
  NOTE_TEMPLATES,
} from '../src/services/quickNotes';
import {
  createNotesFolder,
  ensureTrackedOutline,
  getOutlineRootPath,
  loadNotesOutlineTree,
} from '../src/services/notesOutlineCompatibility';
import { initializeCodeProject, writeProjectText } from '../src/services/projectCompatibility';

let root: FsEntry;
beforeEach(async () => {
  root = {
    kind: 'directory',
    name: 'book',
    path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-notes-test-')),
  };
});
afterEach(async () => {
  await fs.rm(root.path!, { recursive: true, force: true });
});

describe('notes in a real temporary Code-layout workspace', () => {
  it('does not create directories merely by reading notes or free outlines', async () => {
    expect(await loadNoteCards(root)).toEqual([]);
    expect(await loadNotesOutlineTree(root, 'free')).toEqual([]);
    expect(await fs.readdir(root.path!)).toEqual([]);
  });

  it('captures concurrent same-title notes without replacing either and reads Code subdirectories', async () => {
    await writeProjectText(root, 'novel-helper/notes/旧便签/开场.md', '# 雨夜\n\n桥下的对白\n');
    const date = new Date(2026, 8, 28);
    const [a, b] = await Promise.all([
      captureNote(root, '灵感', '第一条', date),
      captureNote(root, '灵感', '第二条', date),
    ]);
    expect(a.name).toBe('2026-09-28 灵感.md');
    expect(b.name).toBe('2026-09-28 灵感-2.md');
    expect(await fs.readFile(a.path!, 'utf8')).toBe('# 灵感\n\n第一条\n');
    expect(await fs.readFile(b.path!, 'utf8')).toBe('# 灵感\n\n第二条\n');
    const cards = await loadNoteCards(root);
    expect(cards).toHaveLength(3);
    expect(filterNoteCards(cards, '雨夜 对白', [], 'recent').map((card) => card.title)).toEqual([
      '雨夜',
    ]);
    const pinned = 'novel-helper/notes/旧便签/开场.md';
    expect(filterNoteCards(cards, '', [pinned], 'recent')[0]?.relativePath).toBe(pinned);
  });

  it('keeps unknown project data and arbitrary binary files byte-for-byte while adding template notes', async () => {
    const originals = new Map([
      [
        'anhproject.md',
        Buffer.from('# 原项目\r\n## UUID\r\nfixed-id\r\n## 自定义\r\n保留内容\r\n'),
      ],
      [
        'project-config.json5',
        Buffer.from('{ /* keep comment */ includes: ["外部库/**"], future: 42 }'),
      ],
      ['novel-helper/角色.ojson5', Buffer.from('{ 家族: { 子角色: [{ name: "阿宁" }] } }')],
      ['novel-helper/comments/chapter.json', Buffer.from('{"unknown":true}')],
      ['封面.bin', Buffer.from([0, 255, 17, 128, 0])],
    ]);
    for (const [relative, bytes] of originals) {
      const target = path.join(root.path!, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, bytes);
    }
    for (const template of NOTE_TEMPLATES) await captureNote(root, template.label, template.body);
    expect(await loadNoteCards(root)).toHaveLength(4);
    for (const [relative, bytes] of originals)
      expect(await fs.readFile(path.join(root.path!, relative))).toEqual(bytes);
    await initializeCodeProject(root, { projectName: '不能覆盖原项目', createStructure: false });
    for (const [relative, bytes] of originals)
      expect(await fs.readFile(path.join(root.path!, relative))).toEqual(bytes);
  });

  it('uses Code outlinePath, excludes that subtree, and never overwrites an existing outline', async () => {
    await writeProjectText(
      root,
      '.vscode/settings.json',
      '{ "AndreaNovelHelper.outlinePath": "设定/大纲", }',
    );
    await writeProjectText(root, '正文/第一章.md', '# 原文');
    const first = await ensureTrackedOutline(root, '正文/第一章.md', false);
    expect(first.relativePath).toBe('设定/大纲/正文/第一章_outline.md');
    await fs.writeFile(first.entry.path!, '# Code 已有大纲\n');
    expect((await ensureTrackedOutline(root, '正文/第一章.md', false)).content).toBe(
      '# Code 已有大纲\n',
    );
    const tree = await loadNotesOutlineTree(root, 'tracked');
    expect(JSON.stringify(tree)).not.toContain('第一章_outline.md');
  });

  it.each(['/outside', 'C:\\outside', '../outside', 'nested/../outside'])(
    'rejects unsafe outline root %s',
    async (unsafe) => {
      await writeProjectText(
        root,
        '.vscode/settings.json',
        JSON.stringify({ 'AndreaNovelHelper.outlinePath': unsafe }),
      );
      await expect(getOutlineRootPath(root)).rejects.toThrow('相对路径');
    },
  );

  it('rejects notes parents outside the Code notes directory and traversal in folder names', async () => {
    await expect(createNotesFolder(root, 'notes', 'x', '正文')).rejects.toThrow('目录内');
    await expect(
      createNotesFolder(root, 'notes', 'x', 'novel-helper/notes/../outside'),
    ).rejects.toThrow('相对路径');
    const created = await createNotesFolder(root, 'notes', '..');
    expect(created.name).toBe('新建文件夹');
    await expect(captureNote(root, '', '  ')).rejects.toThrow('灵感');
    expect(await loadNoteCards(root)).toEqual([]);
  });

  it.each(['/outside.md', 'C:/outside.md', '../outside.md', 'a/../outside.md', './outside.md'])(
    'rejects project writes to %s',
    async (unsafe) => {
      await expect(writeProjectText(root, unsafe, 'must not be written')).rejects.toThrow(
        '相对路径',
      );
      expect(await fs.readdir(root.path!)).toEqual([]);
    },
  );
});
