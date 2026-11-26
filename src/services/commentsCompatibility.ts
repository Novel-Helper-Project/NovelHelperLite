import {
  EventEmitter,
  PortableMdCommentStorage,
  jsonRecord,
  trackingId,
  removeCommentThreadSections,
  appendCommentThreadSection,
  flattenCommentThread,
  normalizeCommentManagerTags,
  type FlatCommentThread,
  type CommentAnchor,
  type CommentMetadata,
  type CommentMessage,
  type JsonRecord,
} from '@anh/compat-core';
import type { FsEntry } from './filesystem';
import Fs from './filesystem';
import { resolveProjectEntry } from './projectCompatibility';
import { ProjectTextTransaction } from './projectFileTransaction';
import { readTrackingDatabase } from './trackingDatabase';
import { trackDocument } from './fileTracking';
import { withWorkspaceMutation } from './workspaceMutation';
import type { CommentRelinkChange } from '../../../andrea-novel-helper/src/comments/portableCommentRelink';
import { createTrackingWorkspacePathResolver, findWorkspaceDocumentIdentity } from './trackingWorkspacePaths';
import type { CommentsExportRow } from '@anh/compat-core/comments-export';
import { prepareCommentTransfer } from '@anh/compat-core/comments-transfer';

const commentChanges = new EventEmitter<void>();
export const onDidChangeDocumentComments = commentChanges.event;

const BASE = 'novel-helper/comments';
type Metadata = CommentMetadata & JsonRecord;
export interface DocumentComments {
  docUuid: string | null;
  threads: Metadata[];
}
const aggregatePath = (uuid: string) => `${BASE}/content/${trackingId(uuid)}.md`;
const metadataPath = (id: string) => `${BASE}/data/${trackingId(id)}.json`;
const indexPath = (uuid: string) => `${BASE}/${trackingId(uuid)}.json`;

async function readDocument(
  tx: ProjectTextTransaction,
  uuid: string,
): Promise<{ threads: Metadata[]; markdown: string | null; index: JsonRecord }> {
  const rawIndex = await tx.read(indexPath(uuid));
  const index =
    rawIndex === null
      ? { version: '2.0', docUuid: uuid, threadIds: [] }
      : jsonRecord(JSON.parse(rawIndex));
  if (
    index.docUuid !== uuid ||
    !Array.isArray(index.threadIds) ||
    !index.threadIds.every((id) => typeof id === 'string')
  )
    throw new Error('批注文档索引无效');
  const markdown = await tx.read(aggregatePath(uuid));
  const parsed = markdown === null ? null : PortableMdCommentStorage.parseMdContent(markdown);
  const ids = parsed ? parsed.threads.map((thread) => thread.threadId) : index.threadIds;
  const threads: Metadata[] = [];
  for (const id of ids) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) && !index.threadIds.includes(id)) continue;
    const raw = await tx.read(metadataPath(id));
    if (raw === null) {
      if (index.threadIds.includes(id)) throw new Error(`批注元数据缺失：${id}`);
      continue; // Code permits unrelated H2 sections; leave their original bytes untouched.
    }
    const meta = jsonRecord(JSON.parse(raw)) as Metadata;
    if (meta.id !== id || meta.docUuid !== uuid || !Array.isArray(meta.messages))
      throw new Error(`批注元数据无效：${id}`);
    if (meta.deleted) continue;
    const mdThread = parsed?.threads.find((thread) => thread.threadId === id);
    if (mdThread)
      meta.messages = mdThread.messages.map((message) => ({
        ...meta.messages.find((old) => old.id === message.id),
        id: message.id,
        author: message.author,
        createdAt: message.createdAt,
        body: message.content,
      }));
    threads.push(meta);
  }
  return { threads, markdown, index };
}

export function loadDocumentComments(root: FsEntry, path: string): Promise<DocumentComments> {
  return withWorkspaceMutation(async (token) => {
    const { snapshot } = await readTrackingDatabase(root, token);
    const uuid = (await findWorkspaceDocumentIdentity(root, snapshot, path))?.uuid;
    if (!uuid) return { docUuid: null, threads: [] };
    const document = await readDocument(new ProjectTextTransaction(root), uuid);
    return { docUuid: uuid, threads: document.threads };
  });
}

/** Scan Code's original comment indexes without publishing tracking or comment changes. */
export function loadWorkspaceComments(root: FsEntry, assertCurrent: () => void): Promise<FlatCommentThread[]> {
  return readWorkspaceCommentRows(root, assertCurrent, (thread, path, relative) => flattenCommentThread(thread, path, relative));
}

/** Export the canonical records, not the overview's deliberately lossy projection. */
export function loadWorkspaceCommentExportRows(root: FsEntry, assertCurrent: () => void): Promise<CommentsExportRow[]> {
  return readWorkspaceCommentRows(root, assertCurrent, (thread, path, relative) => ({
    fileInfo: { docUuid: thread.docUuid }, threadId: thread.id, thread: { ...thread, tags: normalizeCommentManagerTags(thread.tags) }, filePath: relative,
    absolutePath: path && root.path ? `${root.path.replace(/\\/g, '/').replace(/\/$/, '')}/${path}` : '',
  }));
}

function readWorkspaceCommentRows<T>(root: FsEntry, assertCurrent: () => void, project: (thread: Metadata, path: string, relative: string) => T): Promise<T[]> {
  return withWorkspaceMutation(async token => {
    assertCurrent();
    const directory = await resolveProjectEntry(root, BASE); assertCurrent();
    if (!directory) return [];
    const { snapshot } = await readTrackingDatabase(root, token); assertCurrent();
    const recover = createTrackingWorkspacePathResolver(root, assertCurrent);
    const tx = new ProjectTextTransaction(root, assertCurrent), rows: T[] = [];
    const paths = new Map<string, string>();
    const mappings = new Map<string, string>();
    for (const [path, uuid] of Object.entries(snapshot.pathMappings)) if (!mappings.has(uuid)) mappings.set(uuid, path);
    for (const entry of await Fs.list(directory)) {
      assertCurrent();
      if (entry.kind !== 'file' || entry.symbolicLink || !entry.name.endsWith('.json')) continue;
      const uuid = trackingId(entry.name.slice(0, -5));
      const document = await readDocument(tx, uuid); assertCurrent();
      const metadata = snapshot.files[uuid];
      const raw = mappings.get(uuid);
      const path = metadata || raw ? await recover(raw ?? metadata!.filePath, metadata) : undefined;
      assertCurrent();
      if (path && paths.has(path) && paths.get(path) !== uuid) throw new Error(`多个文档身份指向同一文件：${path}`);
      if (path) paths.set(path, uuid);
      rows.push(...document.threads.map(thread => project(thread, path ?? '', path ?? uuid)));
    }
    await tx.check(); assertCurrent();
    return rows;
  });
}

/** Whole-document migration uses the same Code plan, preserving both original v2 indexes and Markdown. */
export function transferWorkspaceComments(root: FsEntry, oldUuid: string, targetPath: string, expected: readonly FlatCommentThread[], assertCurrent: () => void) {
  return withWorkspaceMutation(async token => {
    assertCurrent();
    const { snapshot } = await readTrackingDatabase(root, token); assertCurrent();
    const identity = await findWorkspaceDocumentIdentity(root, snapshot, targetPath, assertCurrent);
    const uuid = identity?.uuid ?? await trackDocument(root, targetPath, [], token, assertCurrent); assertCurrent();
    if (uuid === oldUuid) return { moved: 0, same: true, paths: [] as string[] };
    if (!uuid) throw new Error('无法为目标文档取得 UUID');
    const transaction = new ProjectTextTransaction(root, assertCurrent);
    const plan = await prepareCommentTransfer(oldUuid, uuid, path => transaction.read(path), assertCurrent, expected);
    await transaction.commit(plan.changes); assertCurrent();
    commentChanges.fire(); return { moved: plan.moved, paths: [...plan.changes.keys()] };
  });
}

/** Scan only on explicit trash reads, including tombstones omitted by older indexes. */
export function loadDeletedDocumentComments(
  root: FsEntry,
  path: string,
): Promise<DocumentComments> {
  return withWorkspaceMutation(async (token) => {
    const { snapshot } = await readTrackingDatabase(root, token);
    const uuid = (await findWorkspaceDocumentIdentity(root, snapshot, path))?.uuid;
    if (!uuid) return { docUuid: null, threads: [] };
    const directory = await resolveProjectEntry(root, `${BASE}/data`),
      threads: Metadata[] = [];
    if (!directory) return { docUuid: uuid, threads };
    const tx = new ProjectTextTransaction(root);
    for (const entry of await Fs.list(directory)) {
      if (entry.kind !== 'file' || !/^[a-zA-Z0-9_-]{1,128}\.json$/.test(entry.name)) continue;
      const raw = await tx.read(`${BASE}/data/${entry.name}`);
      if (raw === null) continue;
      const meta = jsonRecord(JSON.parse(raw)) as Metadata;
      if (
        meta.docUuid === uuid &&
        meta.deleted &&
        Array.isArray(meta.messages) &&
        entry.name === `${meta.id}.json`
      )
        threads.push(meta);
    }
    return { docUuid: uuid, threads };
  });
}

export function restoreDocumentComment(
  root: FsEntry,
  path: string,
  id: string,
  assertCurrent: () => void,
): Promise<boolean> {
  return withWorkspaceMutation(async (token) => {
    assertCurrent();
    const { snapshot } = await readTrackingDatabase(root, token);
    assertCurrent();
    const uuid = (await findWorkspaceDocumentIdentity(root, snapshot, path, assertCurrent))?.uuid;
    if (!uuid) throw new Error('文档身份已变化，请刷新');
    const tx = new ProjectTextTransaction(root, assertCurrent),
      raw = await tx.read(metadataPath(id));
    if (raw === null) throw new Error('批注已不存在，请刷新');
    const meta = jsonRecord(JSON.parse(raw)) as Metadata;
    if (meta.docUuid !== uuid || meta.id !== id || !Array.isArray(meta.messages))
      throw new Error('批注不属于当前文档');
    if (!meta.deleted) return false;
    const document = await readDocument(tx, uuid);
    assertCurrent();
    meta.deleted = false;
    meta.updatedAt = Date.now();
    const changes = new Map<string, string>([
      [metadataPath(id), JSON.stringify(meta, null, 2)],
      [
        aggregatePath(uuid),
        appendCommentThreadSection(document.markdown ?? '# 注解\n\n', {
          threadId: id,
          messages: meta.messages.map((message) => ({
            id: message.id,
            author: message.author,
            createdAt: message.createdAt,
            content: message.body,
          })),
        }),
      ],
    ]);
    if (!(document.index.threadIds as string[]).includes(id))
      changes.set(
        indexPath(uuid),
        JSON.stringify(
          { ...document.index, threadIds: [...(document.index.threadIds as string[]), id] },
          null,
          2,
        ),
      );
    await tx.commit(changes);
    commentChanges.fire();
    return true;
  });
}

function message(body: string, author: string): CommentMessage {
  if (!body.trim()) throw new Error('请填写批注内容');
  // These headings delimit records in Code's Markdown format.
  if (/^#{2,3} /m.test(body))
    throw new Error(
      '批注内的二、三级 Markdown 标题会被 Code 识别为记录分隔符，请改用正文或四级标题',
    );
  if (/[\r\n]/.test(author)) throw new Error('作者名不能换行');
  return {
    id: crypto.randomUUID(),
    body: body.trim(),
    author: author.trim() || '作者',
    createdAt: Date.now(),
  };
}
function mdMessage(value: CommentMessage): string {
  return `### 消息 ${value.id} - ${value.author} (${value.createdAt})\n\n${value.body}\n\n`;
}
function appendMessage(
  markdown: string,
  threadId: string,
  value: CommentMessage,
  create: boolean,
): string {
  if (create) return `${markdown.trimEnd()}\n\n## 注解线程 ${threadId}\n\n${mdMessage(value)}`;
  const lines = markdown.split(/(?=^## )/m);
  const index = lines.findIndex((section) => {
    const title = /^## (.+)\r?$/m
      .exec(section)?.[1]
      ?.trim()
      .replace(/^注解线程\s+/, '');
    return title === threadId;
  });
  if (index < 0) throw new Error('批注线程已变化，请刷新');
  lines[index] = `${lines[index]!.trimEnd()}\n\n${mdMessage(value)}`;
  return lines.join('');
}

export function addDocumentComment(
  root: FsEntry,
  path: string,
  anchor: CommentAnchor,
  body: string,
  author = '作者',
  assertCurrent: () => void = () => {},
): Promise<string> {
  const value = message(body, author);
  return withWorkspaceMutation(async (token) => {
    assertCurrent();
    const uuid = await trackDocument(root, path, [], token);
    assertCurrent();
    const tx = new ProjectTextTransaction(root, assertCurrent);
    const document = await readDocument(tx, uuid);
    const id = crypto.randomUUID();
    const metadata: Metadata = {
      version: '2.0',
      id,
      docUuid: uuid,
      status: 'open',
      createdAt: value.createdAt,
      updatedAt: value.createdAt,
      anchor,
      tags: [],
      contentFile: `${id}.md`,
      messages: [value],
    };
    const markdown =
      document.markdown ??
      PortableMdCommentStorage.generateMdContent(
        '# 注解',
        document.threads.map((thread) => ({
          threadId: thread.id,
          messages: thread.messages.map((m) => ({
            id: m.id,
            author: m.author,
            createdAt: m.createdAt,
            content: m.body,
          })),
        })),
      );
    await tx.commit(
      new Map([
        [metadataPath(id), JSON.stringify(metadata, null, 2)],
        [`${BASE}/content/${id}.md`, value.body],
        [aggregatePath(uuid), appendMessage(markdown, id, value, true)],
        [
          indexPath(uuid),
          JSON.stringify(
            {
              ...document.index,
              threadIds: [...new Set([...(document.index.threadIds as string[]), id])],
            },
            null,
            2,
          ),
        ],
      ]),
    );
    commentChanges.fire();
    return id;
  });
}

export function changeDocumentComment(
  root: FsEntry,
  uuid: string,
  id: string,
  change: { reply?: string; author?: string; status?: 'open' | 'resolved'; deleted?: boolean; tags?: string[]; expectedUpdatedAt?: number },
  assertCurrent: () => void = () => {},
): Promise<void> {
  const reply =
    change.reply === undefined ? undefined : message(change.reply, change.author ?? '作者');
  return withWorkspaceMutation(async () => {
    assertCurrent();
    const tx = new ProjectTextTransaction(root, assertCurrent);
    const document = await readDocument(tx, uuid);
    const thread = document.threads.find((thread) => thread.id === id);
    if (!thread) throw new Error('批注已不存在，请刷新');
    // Preserve the stored message snapshots and unknown fields for metadata-only actions.
    const meta = jsonRecord(JSON.parse((await tx.read(metadataPath(id)))!)) as Metadata;
    const beforeUpdatedAt = Number(meta.updatedAt) || Number(meta.createdAt) || 0;
    if (change.expectedUpdatedAt !== undefined && beforeUpdatedAt !== change.expectedUpdatedAt)
      throw new Error('批注已变化，请刷新后重试');
    if (reply) meta.messages = thread.messages;
    if (change.status) meta.status = change.status;
    if (change.deleted !== undefined) meta.deleted = change.deleted;
    if (change.tags) meta.tags = normalizeCommentManagerTags(change.tags);
    meta.updatedAt = Math.max(Date.now(), beforeUpdatedAt + 1);
    const changes = new Map<string, string>();
    if (reply) {
      const markdown =
        document.markdown ??
        PortableMdCommentStorage.generateMdContent(
          '# 注解',
          document.threads.map((thread) => ({
            threadId: thread.id,
            messages: thread.messages.map((m) => ({
              id: m.id,
              author: m.author,
              createdAt: m.createdAt,
              content: m.body,
            })),
          })),
        );
      meta.messages.push(reply);
      changes.set(aggregatePath(uuid), appendMessage(markdown, id, reply, false));
    }
    if (change.deleted) {
      if (document.markdown !== null)
        changes.set(
          aggregatePath(uuid),
          removeCommentThreadSections(document.markdown, new Set([id])),
        );
      // Code retains tombstones in the document index for later restoration/collection.
    }
    changes.set(metadataPath(id), JSON.stringify(meta, null, 2));
    await tx.commit(changes);
    commentChanges.fire();
  });
}

/** Re-read under the workspace mutation gate; never save a stale controller cache. */
export function relinkDocumentComments(
  root: FsEntry,
  path: string,
  plan: (threads: readonly Metadata[]) => readonly CommentRelinkChange[],
  assertCurrent: () => void,
): Promise<readonly Metadata[]> {
  return withWorkspaceMutation(async (token) => {
    assertCurrent();
    const { snapshot } = await readTrackingDatabase(root, token);
    assertCurrent();
    const uuid = (await findWorkspaceDocumentIdentity(root, snapshot, path, assertCurrent))?.uuid;
    if (!uuid) return [];
    const tx = new ProjectTextTransaction(root, assertCurrent),
      document = await readDocument(tx, uuid);
    assertCurrent();
    const patches = plan(document.threads);
    assertCurrent();
    if (!patches.length) return document.threads;
    const changes = new Map<string, string>();
    for (const patch of patches) {
      if (!document.threads.some((thread) => thread.id === patch.id))
        throw new Error('批注已变化，请刷新');
      // Preserve metadata message snapshots and all unknown properties verbatim as values.
      const meta = jsonRecord(JSON.parse((await tx.read(metadataPath(patch.id)))!));
      changes.set(metadataPath(patch.id), JSON.stringify({ ...meta, ...patch }, null, 2));
    }
    const deleted = new Set(patches.filter((patch) => patch.deleted).map((patch) => patch.id));
    if (deleted.size && document.markdown !== null)
      changes.set(aggregatePath(uuid), removeCommentThreadSections(document.markdown, deleted));
    await tx.commit(changes);
    commentChanges.fire();
    return document.threads
      .filter((thread) => !deleted.has(thread.id))
      .map((thread) => {
        const patch = patches.find((patch) => patch.id === thread.id);
        return patch ? { ...thread, ...patch } : thread;
      });
  });
}
