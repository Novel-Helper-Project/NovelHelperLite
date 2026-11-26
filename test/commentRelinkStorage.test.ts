import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type * as vscode from 'vscode';
import { Position, Selection, type CommentMetadata } from '@anh/compat-core';
vi.mock('vscode', () => import('@anh/compat-core'));
import {
  planCommentRelink,
  type CommentCleanupMode,
} from '../../andrea-novel-helper/src/comments/portableCommentRelink';
import { createCommentAnchor } from '../../andrea-novel-helper/src/comments/portableCommentAnchors';
import {
  addDocumentComment,
  changeDocumentComment,
  loadDocumentComments,
  relinkDocumentComments,
  loadDeletedDocumentComments,
  restoreDocumentComment,
  loadWorkspaceComments,
  transferWorkspaceComments,
} from '../src/services/commentsCompatibility';
import { writeProjectText } from '../src/services/projectCompatibility';
import { readTrackingDatabase, updateTrackingDatabase, TRACKING_DB, TRACKING_DIR } from '../src/services/trackingDatabase';
import { trackDocument } from '../src/services/fileTracking';
import Fs, { type FsEntry } from '../src/services/filesystem';

let root: FsEntry;
beforeEach(async () => {
  root = {
    kind: 'directory',
    name: 'book',
    path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-relink-storage-')),
  };
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root.path!, { recursive: true, force: true });
});
function document(text: string) {
  const lines = text.split(/\r?\n/),
    offsets = [0];
  for (const match of text.matchAll(/\r?\n/g)) offsets.push(match.index + match[0].length);
  const doc = {
    lineCount: lines.length,
    offsetAt: (position: vscode.Position) =>
      offsets[Math.min(position.line, lines.length - 1)]! +
      Math.min(position.character, lines[Math.min(position.line, lines.length - 1)]!.length),
    positionAt: (value: number) => {
      const offset = Math.max(0, Math.min(text.length, value)),
        line = offsets.reduce((last, start, i) => (start <= offset ? i : last), 0);
      return new Position(line, Math.min(offset - offsets[line]!, lines[line]!.length));
    },
    lineAt: (line: number) => ({ text: lines[line]! }),
    getText: (range?: vscode.Range) =>
      range ? text.slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : text,
  } as vscode.TextDocument;
  return doc;
}
async function seed(format: 'json' | 'sqlite', noContext = false) {
  await writeProjectText(
    root,
    '.vscode/settings.json',
    JSON.stringify({ 'AndreaNovelHelper.database.backend': format }),
  );
  await writeProjectText(root, '正文.md', '安娜\r\n\r\n贝拉');
  const anchor = createCommentAnchor(document('安娜\r\n\r\n贝拉'), [
    new Selection(0, 0, 0, 2),
    new Selection(2, 0, 2, 2),
  ]);
  if (noContext) anchor.contexts = anchor.contexts.map(() => ({ before: '', after: '' }));
  Object.assign(anchor, { futureAnchor: { keep: true } });
  const id = await addDocumentComment(root, '正文.md', anchor, '手机记录的灵感', '作者');
  const loaded = await loadDocumentComments(root, '正文.md'),
    uuid = loaded.docUuid!;
  const base = path.join(root.path!, 'novel-helper/comments'),
    meta = path.join(base, 'data', `${id}.json`),
    aggregate = path.join(base, 'content', `${uuid}.md`),
    index = path.join(base, `${uuid}.json`),
    content = path.join(base, 'content', `${id}.md`);
  const metadata = JSON.parse(await fs.readFile(meta, 'utf8')) as Record<string, unknown>;
  metadata.future = { keep: ['原字段'] };
  await fs.writeFile(meta, JSON.stringify(metadata));
  const rawIndex = JSON.parse(await fs.readFile(index, 'utf8')) as Record<string, unknown>;
  rawIndex.futureIndex = 7;
  await fs.writeFile(index, JSON.stringify(rawIndex));
  await fs.appendFile(aggregate, '\n## 自定义说明\n\n原始  **排版**\r\n');
  const tracking = path.join(
    root.path!,
    format === 'sqlite' ? TRACKING_DB : `${TRACKING_DIR}/index.json`,
  );
  return { id, uuid, anchor, meta, aggregate, index, content, tracking };
}
const assertCurrent = () => {};

describe.each(['json', 'sqlite'] as const)('original %s workspace comment relinking', (format) => {
  it('transfers a whole document into an existing tracked document without losing either original format', async () => {
    const f = await seed(format);
    await writeProjectText(root, '续写.md', '家里继续写作');
    const targetId = await addDocumentComment(root, '续写.md', f.anchor, '电脑已有批注');
    const target = await loadDocumentComments(root, '续写.md');
    const targetMd = path.join(root.path!, `novel-helper/comments/content/${target.docUuid}.md`);
    const beforeTarget = await fs.readFile(targetMd, 'utf8');
    const beforeMeta = JSON.parse(await fs.readFile(f.meta, 'utf8')) as CommentMetadata;
    const beforeDatabase = await fs.readFile(f.tracking);
    const beforeSource = await fs.readFile(f.aggregate, 'utf8');
    const rows = (await loadWorkspaceComments(root, assertCurrent)).filter(row => row.docUuid === f.uuid);
    const result = await transferWorkspaceComments(root, f.uuid, '续写.md', rows, assertCurrent);
    expect(result.moved).toBe(1);
    expect(await fs.readFile(f.tracking)).toEqual(beforeDatabase);
    expect(JSON.parse(await fs.readFile(f.meta, 'utf8'))).toEqual({ ...beforeMeta, docUuid: target.docUuid, updatedAt: expect.any(Number) });
    expect(JSON.parse(await fs.readFile(f.index, 'utf8'))).toMatchObject({ threadIds: [], futureIndex: 7 });
    expect(await fs.readFile(f.aggregate, 'utf8')).toBe(beforeSource.split(`## 注解线程 ${f.id}`)[0] + '## 自定义说明\n\n原始  **排版**\r\n');
    expect((await fs.readFile(targetMd, 'utf8')).startsWith(beforeTarget)).toBe(true);
    expect((await loadDocumentComments(root, '续写.md')).threads.map(row => row.id)).toEqual([targetId, f.id]);
    expect((await loadDocumentComments(root, '正文.md')).threads).toEqual([]);
  });

  it('tracks an untracked migration target with the original backend and preserves writing history', async () => {
    const f = await seed(format);
    await updateTrackingDatabase(root, snapshot => {
      snapshot.files[f.uuid]!.futureIdentity = { keep: true };
      snapshot.files[f.uuid]!.writingStats = { totalMillis: 60000, charsAdded: 90, charsDeleted: 3, lastActiveTime: 1, sessionsCount: 1, averageCPM: 90 };
    });
    const before = (await readTrackingDatabase(root)).snapshot.files[f.uuid];
    await writeProjectText(root, '新文档.md', '接续');
    const rows = await loadWorkspaceComments(root, assertCurrent);
    expect((await transferWorkspaceComments(root, f.uuid, '新文档.md', rows, assertCurrent)).moved).toBe(1);
    const { snapshot } = await readTrackingDatabase(root);
    expect(snapshot.files[f.uuid]).toEqual(before);
    const targetUuid = snapshot.pathMappings['新文档.md'];
    expect(targetUuid).toBeTruthy(); expect(targetUuid).not.toBe(f.uuid);
    expect((await loadDocumentComments(root, '新文档.md')).threads[0]).toMatchObject({ id: f.id, docUuid: targetUuid, anchor: f.anchor, future: { keep: ['原字段'] } });
  });

  it('rejects stale transfers and rolls back every comment file if the workspace retires during migration', async () => {
    const f = await seed(format);
    await writeProjectText(root, '续写.md', '目标');
    const targetUuid = await trackDocument(root, '续写.md');
    const rows = await loadWorkspaceComments(root, assertCurrent);
    const files = [f.meta, f.index, f.aggregate, f.tracking];
    const before = await Promise.all(files.map(file => fs.readFile(file)));
    await expect(transferWorkspaceComments(root, f.uuid, '续写.md', rows.map(row => ({ ...row, updatedAt: row.updatedAt - 1 })), assertCurrent)).rejects.toThrow('已变化');
    let current = true;
    const write = Fs.writeText;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (directory, name, text) => {
      const result = await write(directory, name, text);
      if (name === `${f.id}.json`) current = false;
      return result;
    });
    await expect(transferWorkspaceComments(root, f.uuid, '续写.md', rows, () => { if (!current) throw new Error('retired'); })).rejects.toThrow('retired');
    expect(await Promise.all(files.map(file => fs.readFile(file)))).toEqual(before);
    expect(await fs.stat(path.join(root.path!, `novel-helper/comments/${targetUuid}.json`)).catch(() => null)).toBeNull();
    expect(await fs.stat(path.join(root.path!, `novel-helper/comments/content/${targetUuid}.md`)).catch(() => null)).toBeNull();
  });

  it('continues foreign absolute document identity through comments, trash, relinking and writing saves', async () => {
    const f = await seed(format), oldPath = 'C:\\CodeBook\\正文.md';
    await updateTrackingDatabase(root, snapshot => {
      delete snapshot.pathMappings['正文.md']; snapshot.pathMappings[oldPath] = f.uuid;
      const file = snapshot.files[f.uuid]!;
      file.filePath = oldPath; file.futureIdentity = { keep: true };
      file.writingStats = { totalMillis: 60000, charsAdded: 90, charsDeleted: 3, lastActiveTime: 1, sessionsCount: 1, averageCPM: 90 };
    });
    const before = await fs.readFile(f.tracking);
    expect(await loadDocumentComments(root, '正文.md')).toMatchObject({ docUuid: f.uuid, threads: [{ id: f.id }] });
    expect(await fs.readFile(f.tracking)).toEqual(before);
    await relinkDocumentComments(root, '正文.md', threads => [{ id: threads[0]!.id, updatedAt: threads[0]!.updatedAt + 1, anchor: Object.assign({}, threads[0]!.anchor, { futureRelink: true }) }], assertCurrent);
    await changeDocumentComment(root, f.uuid, f.id, { deleted: true });
    expect((await loadDeletedDocumentComments(root, '正文.md')).threads.map(thread => thread.id)).toEqual([f.id]);
    expect(await restoreDocumentComment(root, '正文.md', f.id, assertCurrent)).toBe(true);
    expect(await trackDocument(root, '正文.md', [{ added: 2, deleted: 1, at: 2, start: 2 }])).toBe(f.uuid);
    const { snapshot } = await readTrackingDatabase(root);
    expect(snapshot.pathMappings).toEqual({ '正文.md': f.uuid });
    expect(Object.keys(snapshot.files)).toEqual([f.uuid]);
    expect(snapshot.files[f.uuid]).toMatchObject({ filePath: '正文.md', futureIdentity: { keep: true }, writingStats: { charsAdded: 92, charsDeleted: 4, totalMillis: 60000 } });
    expect((await loadDocumentComments(root, '正文.md')).threads[0]).toMatchObject({ id: f.id, anchor: { futureRelink: true } });
  });

  it('rejects competing recovered document identities without changing the original database', async () => {
    const f = await seed(format);
    await updateTrackingDatabase(root, snapshot => {
      snapshot.files['other-identity'] = { ...snapshot.files[f.uuid]!, uuid: 'other-identity', filePath: 'D:/other/正文.md' };
      snapshot.pathMappings['D:/other/正文.md'] = 'other-identity';
    });
    const before = await fs.readFile(f.tracking);
    await expect(loadDocumentComments(root, '正文.md')).rejects.toThrow('多个文档身份');
    await expect(trackDocument(root, '正文.md')).rejects.toThrow('多个文档身份');
    expect(await fs.readFile(f.tracking)).toEqual(before);
  });

  it('keeps independent unknown index fields on multiple legacy aliases of the same document', async () => {
    const f = await seed(format), alias = 'C:/OldBook/正文.md';
    await updateTrackingDatabase(root, snapshot => {
      snapshot.pathMappings[alias] = f.uuid;
      snapshot.index.entries = Object.entries(snapshot.pathMappings).map(([p, u]) => ({ p, u, d: 0, futureAlias: p }));
    });
    expect(await trackDocument(root, '正文.md')).toBe(f.uuid);
    const { snapshot } = await readTrackingDatabase(root);
    expect(snapshot.pathMappings).toEqual({ '正文.md': f.uuid, [alias]: f.uuid });
    expect(snapshot.index.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ p: alias, futureAlias: alias }),
      expect.objectContaining({ p: '正文.md', futureAlias: '正文.md' }),
    ]));
    expect(Object.keys(snapshot.files)).toEqual([f.uuid]);
  });

  it('scans all original indexes and updates overview tags/status without changing Markdown, messages or tracking bytes', async () => {
    const f = await seed(format);
    await writeProjectText(root, '其他.md', '独立文档');
    const second = await addDocumentComment(root, '其他.md', f.anchor, '第二个灵感');
    const database = await fs.readFile(f.tracking), markdown = await fs.readFile(f.aggregate, 'utf8'), index = await fs.readFile(f.index, 'utf8');
    const before = JSON.parse(await fs.readFile(f.meta, 'utf8')) as CommentMetadata;
    const rows = await loadWorkspaceComments(root, assertCurrent);
    expect(rows.map(row => row.id).sort()).toEqual([f.id, second].sort());
    const row = rows.find(row => row.id === f.id)!; expect(row).toMatchObject({ filePath: '正文.md', line: 0, messages: [{ body: '手机记录的灵感' }] });
    expect(await fs.readFile(f.tracking)).toEqual(database);
    await changeDocumentComment(root, f.uuid, f.id, { tags: [' 灵感 ', '灵感', '待写'], status: 'resolved', expectedUpdatedAt: row.updatedAt });
    const after = JSON.parse(await fs.readFile(f.meta, 'utf8')) as CommentMetadata;
    expect(after).toMatchObject({ ...before, tags: ['灵感', '待写'], status: 'resolved', updatedAt: expect.any(Number) }); expect(after.updatedAt).toBeGreaterThan(row.updatedAt);
    expect(await fs.readFile(f.aggregate, 'utf8')).toBe(markdown); expect(await fs.readFile(f.index, 'utf8')).toBe(index); expect(await fs.readFile(f.tracking)).toEqual(database);
    await expect(changeDocumentComment(root, f.uuid, f.id, { status: 'open', expectedUpdatedAt: row.updatedAt })).rejects.toThrow('已变化');
    expect(JSON.parse(await fs.readFile(f.meta, 'utf8')).status).toBe('resolved');
  });
  it('rolls back an overview metadata write when its workspace expires after I/O', async () => {
    const f = await seed(format), before = await fs.readFile(f.meta, 'utf8'); let current = true;
    const write = Fs.writeText; vi.spyOn(Fs, 'writeText').mockImplementation(async (directory, name, value) => { const result = await write(directory, name, value); if (name === `${f.id}.json`) current = false; return result; });
    await expect(changeDocumentComment(root, f.uuid, f.id, { tags: ['迟到'] }, () => { if (!current) throw new Error('retired'); })).rejects.toThrow('retired');
    expect(await fs.readFile(f.meta, 'utf8')).toBe(before);
  });
  it('retains orphan-index comments with UUID fallback and reports malformed indexes without writes', async () => {
    const f = await seed(format), orphan = 'orphan-doc';
    await writeProjectText(root, `novel-helper/comments/${orphan}.json`, JSON.stringify({ version: '2.0', docUuid: orphan, threadIds: ['orphan-thread'] }));
    await writeProjectText(root, 'novel-helper/comments/data/orphan-thread.json', JSON.stringify({ id: 'orphan-thread', docUuid: orphan, status: 'open', messages: [], createdAt: 1, updatedAt: 2, anchor: { ranges: [] } }));
    const database = await fs.readFile(f.tracking);
    expect((await loadWorkspaceComments(root, assertCurrent)).find(row => row.id === 'orphan-thread')).toMatchObject({ relativePath: orphan, filePath: '' });
    const invalid = '{"docUuid":"wrong","threadIds":[]}'; await writeProjectText(root, `novel-helper/comments/${orphan}.json`, invalid);
    await expect(loadWorkspaceComments(root, assertCurrent)).rejects.toThrow('索引无效');
    expect(await fs.readFile(path.join(root.path!, `novel-helper/comments/${orphan}.json`), 'utf8')).toBe(invalid); expect(await fs.readFile(f.tracking)).toEqual(database);
  });
  it('restores original messages and missing legacy index links from recoverable tombstones', async () => {
    const f = await seed(format, true);
    await relinkDocumentComments(
      root,
      '正文.md',
      (threads) =>
        planCommentRelink(document('全文替换'), threads, {
          strict: true,
          cleanup: 'delete-thread',
        }),
      assertCurrent,
    );
    // Earlier Lite versions removed this link on soft deletion.
    const index = JSON.parse(await fs.readFile(f.index, 'utf8')) as Record<string, unknown>;
    await fs.writeFile(f.index, JSON.stringify({ ...index, threadIds: [] }));
    const trash = await loadDeletedDocumentComments(root, '正文.md');
    expect(trash.threads.map((thread) => thread.id)).toEqual([f.id]);
    const removedMarkdown = await fs.readFile(f.aggregate, 'utf8');
    expect(await restoreDocumentComment(root, '正文.md', f.id, assertCurrent)).toBe(true);
    const restored = await loadDocumentComments(root, '正文.md');
    expect(restored.threads[0]).toMatchObject({
      id: f.id,
      deleted: false,
      future: { keep: ['原字段'] },
      anchor: f.anchor,
      messages: [{ body: '手机记录的灵感' }],
    });
    expect((await fs.readFile(f.aggregate, 'utf8')).startsWith(removedMarkdown)).toBe(true);
    expect(JSON.parse(await fs.readFile(f.index, 'utf8'))).toMatchObject({
      threadIds: [f.id],
      futureIndex: 7,
    });
    expect((await loadDeletedDocumentComments(root, '正文.md')).threads).toEqual([]);
    expect(await restoreDocumentComment(root, '正文.md', f.id, assertCurrent)).toBe(false);
  });

  it('refuses restoring another document and rolls back an expired restore', async () => {
    const f = await seed(format);
    await changeDocumentComment(root, f.uuid, f.id, { deleted: true });
    await writeProjectText(root, '其他.md', '另一篇文章');
    await addDocumentComment(root, '其他.md', f.anchor, '独立批注');
    await expect(restoreDocumentComment(root, '其他.md', f.id, assertCurrent)).rejects.toThrow(
      '不属于当前文档',
    );
    const beforeMeta = await fs.readFile(f.meta, 'utf8'),
      beforeMd = await fs.readFile(f.aggregate, 'utf8'),
      beforeIndex = await fs.readFile(f.index, 'utf8');
    let current = true;
    const realWrite = Fs.writeText;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (directory, name, text) => {
      const entry = await realWrite(directory, name, text);
      if (name === `${f.id}.json`) current = false;
      return entry;
    });
    await expect(
      restoreDocumentComment(root, '正文.md', f.id, () => {
        if (!current) throw new Error('已关闭');
      }),
    ).rejects.toThrow('已关闭');
    expect(await fs.readFile(f.meta, 'utf8')).toBe(beforeMeta);
    expect(await fs.readFile(f.aggregate, 'utf8')).toBe(beforeMd);
    expect(await fs.readFile(f.index, 'utf8')).toBe(beforeIndex);
  });
  it('persists multiple anchors without changing original messages, unknown fields, Markdown or database bytes', async () => {
    const f = await seed(format),
      beforeMeta = JSON.parse(await fs.readFile(f.meta, 'utf8')) as CommentMetadata;
    const markdown = await fs.readFile(f.aggregate, 'utf8'),
      index = await fs.readFile(f.index, 'utf8'),
      database = await fs.readFile(f.tracking);
    const moved = document('序言😀\r\n安娜\r\n\r\n贝拉');
    await relinkDocumentComments(
      root,
      '正文.md',
      (threads) =>
        planCommentRelink(moved, threads, { strict: true, cleanup: 'delete-thread' }, 100),
      assertCurrent,
    );
    const loaded = await loadDocumentComments(root, '正文.md');
    expect(loaded.threads[0]?.anchor.ranges.map((range) => range.start.line)).toEqual([1, 3]);
    expect(JSON.parse(await fs.readFile(f.meta, 'utf8'))).toMatchObject({
      future: { keep: ['原字段'] },
      messages: beforeMeta.messages,
      updatedAt: 100,
      anchor: { futureAnchor: { keep: true } },
    });
    expect(await fs.readFile(f.aggregate, 'utf8')).toBe(markdown);
    expect(await fs.readFile(f.index, 'utf8')).toBe(index);
    expect(await fs.readFile(f.tracking)).toEqual(database);
    const tracked = await readTrackingDatabase(root);
    expect(Object.values(tracked.snapshot.pathMappings)).toContain(f.uuid);
  });

  it.each(['delete-thread', 'delete-range', 'mark-resolved', 'none'] as CommentCleanupMode[])(
    'applies original %s cleanup while preserving recoverable data and unrelated sections',
    async (mode) => {
      const f = await seed(format, true),
        originalIndex = await fs.readFile(f.index, 'utf8'),
        originalContent = await fs.readFile(f.content, 'utf8');
      await relinkDocumentComments(
        root,
        '正文.md',
        (threads) =>
          planCommentRelink(document('全文替换'), threads, { strict: true, cleanup: mode }, 100),
        assertCurrent,
      );
      const metadata = JSON.parse(await fs.readFile(f.meta, 'utf8')) as CommentMetadata;
      expect(metadata).toMatchObject({
        future: { keep: ['原字段'] },
        messages: [{ body: '手机记录的灵感' }],
      });
      expect(await fs.readFile(f.index, 'utf8')).toBe(originalIndex);
      expect(await fs.readFile(f.content, 'utf8')).toBe(originalContent);
      const loaded = await loadDocumentComments(root, '正文.md');
      if (mode === 'delete-thread') {
        expect(metadata.deleted).toBe(true);
        expect(loaded.threads).toEqual([]);
        expect(await fs.readFile(f.aggregate, 'utf8')).not.toContain(`## 注解线程 ${f.id}`);
      } else if (mode === 'delete-range') expect(metadata.anchor.ranges).toEqual([]);
      else if (mode === 'mark-resolved') expect(metadata.status).toBe('resolved');
      else expect(metadata.updatedAt).not.toBe(100);
      expect(
        (await fs.readFile(f.aggregate, 'utf8')).endsWith('\n## 自定义说明\n\n原始  **排版**\r\n'),
      ).toBe(true);
    },
  );

  it('uses the shared optional paragraph fallback and merges a queued reply into the latest anchor', async () => {
    const f = await seed(format, true);
    await Promise.all([
      relinkDocumentComments(
        root,
        '正文.md',
        (threads) =>
          planCommentRelink(document('新正文\n\n新段落'), threads, {
            strict: false,
            cleanup: 'delete-thread',
          }),
        assertCurrent,
      ),
      changeDocumentComment(root, f.uuid, f.id, { reply: '回家补充的回复' }),
    ]);
    const loaded = await loadDocumentComments(root, '正文.md');
    expect(loaded.threads[0]?.anchor.ranges.map((range) => range.start.line)).toEqual([0, 2]);
    expect(loaded.threads[0]?.messages.map((message) => message.body)).toEqual([
      '手机记录的灵感',
      '回家补充的回复',
    ]);
  });

  it('rolls back all anchor changes if the captured view expires during an actual write', async () => {
    const f = await seed(format),
      beforeMeta = await fs.readFile(f.meta, 'utf8'),
      beforeMd = await fs.readFile(f.aggregate, 'utf8'),
      beforeIndex = await fs.readFile(f.index, 'utf8');
    let current = true;
    const realWrite = Fs.writeText;
    vi.spyOn(Fs, 'writeText').mockImplementation(async (directory, name, text) => {
      const entry = await realWrite(directory, name, text);
      if (name === `${f.id}.json`) current = false;
      return entry;
    });
    await expect(
      relinkDocumentComments(
        root,
        '正文.md',
        (threads) =>
          planCommentRelink(document('新增\n安娜\r\n\r\n贝拉'), threads, {
            strict: true,
            cleanup: 'delete-thread',
          }),
        () => {
          if (!current) throw new Error('工作区已切换');
        },
      ),
    ).rejects.toThrow('工作区已切换');
    expect(await fs.readFile(f.meta, 'utf8')).toBe(beforeMeta);
    expect(await fs.readFile(f.aggregate, 'utf8')).toBe(beforeMd);
    expect(await fs.readFile(f.index, 'utf8')).toBe(beforeIndex);
  });

  it('rejects an externally modified metadata baseline and preserves the external edit', async () => {
    const f = await seed(format);
    await expect(
      relinkDocumentComments(
        root,
        '正文.md',
        (threads) => {
          const patches = planCommentRelink(document('新增\n安娜\r\n\r\n贝拉'), threads, {
            strict: true,
            cleanup: 'delete-thread',
          });
          writeFileSync(f.meta, JSON.stringify({ ...threads[0], future: { external: true } }));
          return patches;
        },
        assertCurrent,
      ),
    ).rejects.toThrow(/其他程序/);
    expect(JSON.parse(await fs.readFile(f.meta, 'utf8'))).toMatchObject({
      future: { external: true },
    });
  });
});
