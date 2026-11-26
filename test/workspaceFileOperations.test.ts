import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { DatabaseConfig, IDatabaseBackend, TrackedFile } from '@anh/compat-core';
import { createTrackedMetadata, buildEmptyWritingProjectSummary, buildWritingFileSummary, applyWritingStatsContributionToProjectSummary, PortableMdCommentStorage } from '@anh/compat-core';
import Fs, { type FsEntry } from '../src/services/filesystem';
import { performWorkspaceFileOperation, registerWorkspaceFileParticipant, type WorkspaceFileOperation } from '../src/services/workspaceFileOperations';
import { registerAnhFileOperations } from '../src/anh/fileOperations';
import { readTrackingDatabase, updateTrackingDatabase, TRACKING_DIR, TRACKING_DB } from '../src/services/trackingDatabase';
import { loadDocumentComments } from '../src/services/commentsCompatibility';
import { writeProjectText, resolveProjectEntry } from '../src/services/projectCompatibility';
import { shouldTrackNewDirectory } from '../src/anh/trackingIgnore';
import { codeConfiguration } from '../src/services/codeConfiguration';
import { isFileIgnored } from '../../andrea-novel-helper/src/utils/ignoreUtils';
import { CombinedIgnoreParser } from '../../andrea-novel-helper/src/utils/Parser/gitignoreParser';

vi.mock('monaco-editor', () => ({}));
vi.mock('src/services/storage', () => ({
  storage: { get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve() },
}));
const codeSource = '../../andrea-novel-helper/src/database/';
const { JSONShardedBackend } = await import(codeSource + 'JSONShardedBackend.ts') as { JSONShardedBackend: new (config: DatabaseConfig) => IDatabaseBackend };
const { SQLiteBackend } = await import(codeSource + 'SQLiteBackend.ts') as { SQLiteBackend: new (config: DatabaseConfig) => IDatabaseBackend };
let root: FsEntry;
let registration: { dispose(): void };
const recoveryPaths = new Set<string>();
const originalCopy = Fs.copy;
const uuid = 'ab123456-0000-4000-8000-123456789012';
const body = new Uint8Array([0, 239, 187, 191, 255, 13, 10, 65]);
beforeEach(async () => {
  root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'lite-fileops-test-')) };
  registration = registerAnhFileOperations();
  vi.spyOn(Fs, 'copy').mockImplementation((entry, target, options) => {
    if (target.name.startsWith('lite-editor-recovery-')) recoveryPaths.add(target.path!);
    return originalCopy(entry, target, options);
  });
});
afterEach(async () => {
  registration.dispose(); vi.restoreAllMocks();
  await fs.rm(root.path!, { recursive: true, force: true });
  for (const location of recoveryPaths) {
    if (path.resolve(location).startsWith(path.resolve(os.tmpdir()) + path.sep + 'lite-editor-recovery-')) await fs.rm(location, { recursive: true, force: true });
  }
  recoveryPaths.clear();
});
function backend(format: 'json' | 'sqlite') {
  const config = { backend: format, workspaceRoot: root.path!, sqlite: { enableWAL: false } };
  return format === 'json' ? new JSONShardedBackend(config) : new SQLiteBackend(config);
}
const run = (operation: Omit<WorkspaceFileOperation, 'root'>) => performWorkspaceFileOperation({ ...operation, root });
async function seed(format: 'json' | 'sqlite', oldRoot?: string) {
  await writeProjectText(root, '.vscode/settings.json', `{ // Code settings\n "AndreaNovelHelper.database.backend": "${format}", }`);
  await writeProjectText(root, 'Chapters/Start.md', '原稿');
  await fs.writeFile(path.join(root.path!, 'Chapters/asset.bin'), body);
  const now = Date.now(), stats = { totalMillis: 1000, charsAdded: 30, charsDeleted: 2, lastActiveTime: now, sessionsCount: 1, averageCPM: 1800,
    achievedMilestones: [20], sessions: [{ start: now - 1000, end: now }], buckets: [{ start: now, end: now + 60000, charsAdded: 30 }] };
  const metadata: TrackedFile = { ...createTrackedMetadata({ uuid, filePath: oldRoot ? `${oldRoot}/Chapters/Start.md` : path.join(root.path!, 'Chapters/Start.md'), size: 6, mtime: now, hash: 'original' }),
    writingStats: stats, futureField: { nested: [7, 8] } };
  const code = backend(format); await code.initialize();
  try {
    await code.saveFileMetadata(uuid, metadata);
    await code.savePathMapping(metadata.filePath, uuid);
    await code.saveWritingFileSummary(buildWritingFileSummary(uuid, metadata.filePath, stats));
    const project = buildEmptyWritingProjectSummary(); applyWritingStatsContributionToProjectSummary(project, stats, 1);
    await code.saveWritingProjectSummary({ ...project, futureSummary: true } as typeof project);
    await code.saveIndex({ version: '1.0.0+idx1', futureIndex: 'retained' });
  } finally { await code.close(); }
  if (format === 'json') {
    const index = path.join(root.path!, TRACKING_DIR, 'index.json');
    const data = JSON.parse(await fs.readFile(index, 'utf8')) as Record<string, unknown>;
    await fs.writeFile(index, JSON.stringify({ ...data, futureIndex: 'retained' }));
  }
  await writeProjectText(root, 'novel-helper/comments/original.json', '{"uuid":"kept"}');
  return metadata;
}
const foreignRoot = 'C:/CodeDesktop/OldBook';
async function seedForeign(format: 'json' | 'sqlite', version: 1 | 2 | 3 = 1) {
  const original = await seed(format, foreignRoot), code = backend(format);
  await code.initialize();
  try {
    for (const [id, name, directory] of [['old-directory', 'Chapters', true], ['old-asset', 'Chapters/asset.bin', false]] as const) {
      const filePath = `${foreignRoot}/${name}`;
      await code.saveFileMetadata(id, { ...createTrackedMetadata({ uuid: id, filePath, size: 8, mtime: 1, hash: '', isDirectory: directory }), future: { original: true } });
      await code.savePathMapping(filePath, id);
    }
    await code.saveIndex(await code.loadIndex());
  } finally { await code.close(); }
  const message = { id: 'original-message', author: '作者', body: '手机接续灵感', createdAt: 1 };
  await writeProjectText(root, `novel-helper/comments/${uuid}.json`, JSON.stringify({ version: '2.0', docUuid: uuid, threadIds: ['original-thread'] }));
  await writeProjectText(root, 'novel-helper/comments/data/original-thread.json', JSON.stringify({ id: 'original-thread', docUuid: uuid, status: 'open', tags: [], createdAt: 1, updatedAt: 1, messages: [message], anchor: { ranges: [] }, future: 7 }));
  await writeProjectText(root, `novel-helper/comments/content/${uuid}.md`, PortableMdCommentStorage.generateMdContent('# 批注', [{ threadId: 'original-thread', messages: [{ ...message, content: message.body }] }]));
  await writeProjectText(root, 'novel-helper/wordcount-order.json', JSON.stringify({ version,
    indexes: version === 1 ? { [`${foreignRoot}/Chapters/Start.md`]: 30, [`${foreignRoot}/Chapters`]: 10 } : { [`f:${uuid}`]: 30, [`dir:${foreignRoot}/Chapters`]: 10 },
    ...(version === 3 ? { workspaceRoot: foreignRoot } : {}),
    folderManual: { [foreignRoot]: true, [`${foreignRoot}/Chapters`]: true }, dirUuidMap: { [`${foreignRoot}/Chapters`]: 'order-directory' }, future: { keep: true } }));
  return original;
}

describe.each(['json', 'sqlite'] as const)('foreign-root Code %s file operations before the first save', format => {
  it.each([1, 2, 3] as const)('moves original identities, comments and order v%s before any document save', async version => {
    const original = await seedForeign(format, version);
    await run({ kind: 'rename', source: 'Chapters', target: 'Moved' });
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings).toEqual({ Moved: 'old-directory', 'Moved/Start.md': uuid, 'Moved/asset.bin': 'old-asset' });
    expect(snapshot.files[uuid]).toMatchObject({ filePath: 'Moved/Start.md', writingStats: original.writingStats, futureField: original.futureField });
    expect((await loadDocumentComments(root, 'Moved/Start.md')).threads[0]).toMatchObject({ id: 'original-thread', messages: [{ body: '手机接续灵感' }], future: 7 });
    const order = JSON.parse(await fs.readFile(path.join(root.path!, 'novel-helper/wordcount-order.json'), 'utf8')) as { indexes: Record<string, number>; future: unknown };
    expect(order.indexes[`f:${uuid}`]).toBe(30); expect(order.future).toEqual({ keep: true });
    const code = backend(format); await code.initialize();
    try { expect(await code.getUuidByPath(path.join(root.path!, 'Moved/Start.md'))).toBe(uuid); expect((await code.loadFileMetadata(uuid))?.writingStats).toEqual(original.writingStats); }
    finally { await code.close(); }
  });
  it('copies an explicitly tracked binary with a fresh identity and deletes every original identity', async () => {
    await seedForeign(format);
    await run({ kind: 'copy', source: 'Chapters', target: 'Copied' });
    const copied = (await readTrackingDatabase(root)).snapshot;
    expect(copied.pathMappings['Copied/asset.bin']).toBeTruthy(); expect(copied.pathMappings['Copied/asset.bin']).not.toBe('old-asset');
    expect(copied.files[copied.pathMappings['Copied/Start.md']!]!.writingStats).toBeUndefined();
    await run({ kind: 'delete', source: 'Chapters', recursive: true });
    const next = (await readTrackingDatabase(root)).snapshot;
    for (const id of [uuid, 'old-directory', 'old-asset']) expect(next.files[id]).toBeUndefined();
    expect(next.pathMappings['Copied/asset.bin']).toBe(copied.pathMappings['Copied/asset.bin']);
    expect(await fs.readFile(path.join(root.path!, 'Copied/asset.bin'))).toEqual(Buffer.from(body));
    expect(await fs.readFile(path.join(root.path!, 'novel-helper/comments/data/original-thread.json'), 'utf8')).toContain('手机接续灵感');
  });
  it('adopts an overwritten foreign target before removing its identity and order key', async () => {
    const original = await seedForeign(format);
    await writeProjectText(root, 'Existing.md', '被替换的独立文章');
    await updateTrackingDatabase(root, snapshot => {
      snapshot.pathMappings[`${foreignRoot}/Existing.md`] = 'replaced';
      snapshot.files.replaced = { ...createTrackedMetadata({ uuid: 'replaced', filePath: `${foreignRoot}/Existing.md`, size: 1, mtime: 1, hash: 'old' }) };
    });
    await run({ kind: 'rename', source: 'Chapters/Start.md', target: 'Existing.md', overwrite: true });
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings['Existing.md']).toBe(uuid); expect(snapshot.files.replaced).toBeUndefined();
    expect(Object.values(snapshot.pathMappings)).not.toContain('replaced');
    expect(snapshot.files[uuid]?.writingStats).toEqual(original.writingStats);
    expect((await loadDocumentComments(root, 'Existing.md')).docUuid).toBe(uuid);
  });
  it('merges complementary alias index extensions and refuses conflicting fields before moving', async () => {
    await seedForeign(format);
    const alias = 'D:/Mirror/Chapters/Start.md';
    await updateTrackingDatabase(root, snapshot => {
      snapshot.pathMappings[alias] = uuid;
      const primary = Object.keys(snapshot.pathMappings).find(key => snapshot.pathMappings[key] === uuid && key !== alias)!;
      snapshot.index.entries = Object.entries(snapshot.pathMappings).map(([p, u]) => ({ p, u, d: snapshot.files[u]?.isDirectory ? 1 : 0,
        ...(p === primary ? { futureA: { keep: 1 } } : p === alias ? { futureB: ['独立索引字段'] } : {}) }));
    });
    await run({ kind: 'rename', source: 'Chapters/Start.md', target: 'Moved.md' });
    let snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings['Moved.md']).toBe(uuid); expect(snapshot.pathMappings[alias]).toBeUndefined();
    expect(snapshot.index.entries).toEqual(expect.arrayContaining([expect.objectContaining({ u: uuid, futureA: { keep: 1 }, futureB: ['独立索引字段'] })]));
    await updateTrackingDatabase(root, snapshot => {
      snapshot.pathMappings[alias] = uuid;
      snapshot.index.entries = Object.entries(snapshot.pathMappings).map(([p, u]) => ({ p, u, d: 0, ...(u === uuid ? { conflicting: p === alias ? 1 : 2 } : {}) }));
    });
    snapshot = (await readTrackingDatabase(root)).snapshot;
    const move = vi.spyOn(Fs, 'move');
    await expect(run({ kind: 'rename', source: 'Moved.md', target: 'Again.md' })).rejects.toThrow('索引扩展字段冲突');
    expect(move).not.toHaveBeenCalled(); expect((await readTrackingDatabase(root)).snapshot).toEqual(snapshot);
    expect(await fs.readFile(path.join(root.path!, 'Moved.md'), 'utf8')).toBe('原稿');
  });
  it('restores old raw mappings, order bytes and physical files after publication failure', async () => {
    await seedForeign(format);
    const before = (await readTrackingDatabase(root)).snapshot;
    const orderPath = path.join(root.path!, 'novel-helper/wordcount-order.json'), order = await fs.readFile(orderPath);
    const dbPath = path.join(root.path!, format === 'json' ? `${TRACKING_DIR}/index.json` : TRACKING_DB), database = await fs.readFile(dbPath);
    const write = Fs.writeText.bind(Fs), binary = Fs.writeBinary.bind(Fs);
    if (format === 'json') vi.spyOn(Fs, 'writeText').mockImplementation((parent, name, text) => name === 'index.json' ? Promise.reject(new Error('foreign publish failed')) : write(parent, name, text));
    else vi.spyOn(Fs, 'writeBinary').mockImplementation((parent, name, bytes) => name === 'tracking.db' ? Promise.reject(new Error('foreign publish failed')) : binary(parent, name, bytes));
    await expect(run({ kind: 'rename', source: 'Chapters', target: 'Failed' })).rejects.toThrow('foreign publish failed');
    expect((await readTrackingDatabase(root)).snapshot).toEqual(before);
    expect(await fs.readFile(dbPath)).toEqual(database); expect(await fs.readFile(orderPath)).toEqual(order);
    expect(await fs.readFile(path.join(root.path!, 'Chapters/asset.bin'))).toEqual(Buffer.from(body));
    expect(await resolveProjectEntry(root, 'Failed')).toBeNull();
  });
});

describe.each(['json', 'sqlite'] as const)('native workspace transactions, Code %s backend', format => {
  it('discovers Code resource types and untracked copy subdirectories using the destination ignore rules', async () => {
    await seed(format);
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format,
      'AndreaNovelHelper.wordCount.referenceVisibleExtensions': ['tjson5'] }));
    await codeConfiguration.load(root, true);
    await writeProjectText(root, '.gitignore', '复制/缓存/\n');
    await writeProjectText(root, '.ftignore', '复制/私密/\n');
    await writeProjectText(root, '.wcignore', '复制/灵感/\n');
    for (const name of ['roles.json5', 'roles.ojson', 'roles.ojson5', 'roles.rjson', 'roles.rjson5', '参考.tjson5', '说明.markdown', '普通.json', '无扩展名', '正文.MD']) {
      await run({ kind: 'create', source: name, contents: new TextEncoder().encode('Code resource') });
      const track = !isFileIgnored(path.join(root.path!, name), { workspaceRoot: root.path!, respectWcignore: false,
        ignoreReferenceFiles: true, referenceExtensions: ['tjson5'] });
      expect(!!(await readTrackingDatabase(root)).snapshot.pathMappings[name], name).toBe(track);
    }
    // These entries are physically present but have never been observed by ANH.
    for (const name of ['缓存/正文.md', '私密/角色.json5', '灵感/角色.json5', '空目录/.keep'])
      await writeProjectText(root, '源目录/' + name, '源文件');
    await run({ kind: 'copy', source: '源目录', target: '复制' });
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    for (const name of ['复制', '复制/灵感', '复制/灵感/角色.json5', '复制/空目录', '复制/空目录/.keep']) expect(snapshot.pathMappings[name], name).toBeTruthy();
    for (const name of ['复制/缓存', '复制/缓存/正文.md', '复制/私密', '复制/私密/角色.json5']) expect(snapshot.pathMappings[name], name).toBeUndefined();
    expect(await fs.readFile(path.join(root.path!, '复制/缓存/正文.md'), 'utf8')).toBe('源文件');
    const code = backend(format); await code.initialize();
    try {
      expect(await code.getUuidByPath(path.join(root.path!, '复制/灵感/角色.json5'))).toBe(snapshot.pathMappings['复制/灵感/角色.json5']);
      expect((await code.loadFileMetadata(snapshot.pathMappings['正文.MD']!))?.fileExtension).toBe('.md');
    } finally { await code.close(); }
  });
  it('uses native Code ignore policy for new directory identities without blocking physical creation', async () => {
    await seed(format);
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format,
      'AndreaNovelHelper.wordCount.referenceVisibleExtensions': ['TXT'] }));
    await codeConfiguration.load(root, true);
    await writeProjectText(root, '.gitignore', '草稿缓存/\n');
    await writeProjectText(root, '.ftignore', '私密灵感/ # 不进入追踪\n');
    await writeProjectText(root, '.wcignore', '可接续灵感/\n');
    const parser = new CombinedIgnoreParser(root.path!);
    for (const name of ['.git', 'node_modules', '.idea', '草稿缓存', '私密灵感', '参考.txt', '目录.json', '可接续灵感', '手机.md', '.隐藏', '角色.json5']) {
      const expected = !isFileIgnored(path.join(root.path!, name), { workspaceRoot: root.path!, respectWcignore: false,
        respectGitignore: true, respectFileTrackingIgnore: true, ignoreReferenceFiles: true, referenceExtensions: ['txt'], ignoreParser: parser });
      expect(await shouldTrackNewDirectory(root, name), name).toBe(expected);
      await run({ kind: 'create', source: name, directory: true });
      expect((await resolveProjectEntry(root, name))?.kind, name).toBe('directory');
      expect(!!(await readTrackingDatabase(root)).snapshot.pathMappings[name], name).toBe(expected);
    }
    const snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings['私密灵感']).toBeUndefined();
    expect(snapshot.pathMappings['可接续灵感']).toBeTruthy();
    // Reload actual settings; ignore files are read fresh for each gesture.
    await writeProjectText(root, '.vscode/settings.json', JSON.stringify({ 'AndreaNovelHelper.database.backend': format,
      'AndreaNovelHelper.fileTracker.respectGitignore': false }));
    await codeConfiguration.load(root, true);
    expect(await shouldTrackNewDirectory(root, '草稿缓存')).toBe(true);
    expect(await shouldTrackNewDirectory(root, '私密灵感')).toBe(false);
    await writeProjectText(root, '.ftignore', '');
    expect(await shouldTrackNewDirectory(root, '私密灵感')).toBe(true);
    expect(await shouldTrackNewDirectory(root, '.git')).toBe(false);
    for (const name of ['正文/下一章.md', '正文/node_modules/资源', '正文/.git/资源', 'novel-helper/.anh-fsdb/ab', '正文/目录.json', '正文/.隐藏']) {
      expect(await shouldTrackNewDirectory(root, name), name).toBe(!isFileIgnored(path.join(root.path!, name), {
        workspaceRoot: root.path!, respectWcignore: false, respectGitignore: false, respectFileTrackingIgnore: true,
        ignoreReferenceFiles: true, ignoreParser: new CombinedIgnoreParser(root.path!) }));
    }
  });
  it('creates directories with Code metadata, retains their identity through rename, and copies/deletes the whole tree', async () => {
    await seed(format);
    const created = await run({ kind: 'create', source: '手机灵感.md', directory: true });
    expect(created?.kind).toBe('directory');
    let snapshot = (await readTrackingDatabase(root)).snapshot;
    const folderId = snapshot.pathMappings['手机灵感.md']!;
    expect(folderId).toBeTruthy();
    expect(snapshot.files[folderId]).toMatchObject({ isDirectory: true, fileName: '手机灵感.md', fileExtension: '', hash: '' });
    expect(snapshot.fileSummaries[folderId]).toBeUndefined();
    await run({ kind: 'create', source: '手机灵感.md/下一章.md', contents: new TextEncoder().encode('接续正文') });
    const bodyId = (await readTrackingDatabase(root)).snapshot.pathMappings['手机灵感.md/下一章.md']!;
    await run({ kind: 'rename', source: '手机灵感.md', target: '回家继续' });
    const code = backend(format); await code.initialize();
    try {
      expect(await code.getUuidByPath(path.join(root.path!, '回家继续'))).toBe(folderId);
      expect(await code.loadFileMetadata(folderId)).toMatchObject({ isDirectory: true, fileName: '回家继续', fileExtension: '', hash: '' });
      expect(await code.getUuidByPath(path.join(root.path!, '回家继续/下一章.md'))).toBe(bodyId);
    } finally { await code.close(); }
    await run({ kind: 'copy', source: '回家继续', target: '副本' });
    snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.pathMappings['副本']).toBeTruthy(); expect(snapshot.pathMappings['副本']).not.toBe(folderId);
    expect(snapshot.files[snapshot.pathMappings['副本']!]).toMatchObject({ isDirectory: true, hash: '' });
    await run({ kind: 'delete', source: '回家继续', recursive: true });
    snapshot = (await readTrackingDatabase(root)).snapshot;
    expect(snapshot.files[folderId]).toBeUndefined(); expect(snapshot.files[bodyId]).toBeUndefined();
    expect(snapshot.pathMappings['副本']).toBeTruthy();
    expect(await fs.readFile(path.join(root.path!, '副本/下一章.md'), 'utf8')).toBe('接续正文');
    expect(await fs.readFile(path.join(root.path!, 'novel-helper/comments/original.json'), 'utf8')).toBe('{"uuid":"kept"}');
  });
  it('removes a newly created empty directory when Code database publication fails', async () => {
    await seed(format); const before = (await readTrackingDatabase(root)).snapshot;
    const write = Fs.writeText.bind(Fs), binary = Fs.writeBinary.bind(Fs);
    if (format === 'json') vi.spyOn(Fs, 'writeText').mockImplementation(async (parent, name, text) => {
      if (name === 'index.json') throw new Error('folder publication failed'); return write(parent, name, text);
    });
    else vi.spyOn(Fs, 'writeBinary').mockImplementation(async (parent, name, bytes) => {
      if (name === 'tracking.db') throw new Error('folder publication failed'); return binary(parent, name, bytes);
    });
    await expect(run({ kind: 'create', source: '新目录', directory: true })).rejects.toThrow('folder publication failed');
    expect(await resolveProjectEntry(root, '新目录')).toBeNull(); expect((await readTrackingDatabase(root)).snapshot).toEqual(before);
  });
  it('reopens in Code with the same rename identity, independent copy history, exact binary bytes and deleted shards', async () => {
    const initial = await seed(format), settings = await fs.readFile(path.join(root.path!, '.vscode/settings.json'));
    await run({ kind: 'rename', source: 'Chapters', target: 'VolumeOne' });
    let code = backend(format); await code.initialize();
    try {
      expect(await code.getUuidByPath(path.join(root.path!, 'VolumeOne/Start.md'))).toBe(uuid);
      expect(await code.loadFileMetadata(uuid)).toMatchObject({ futureField: initial.futureField, writingStats: initial.writingStats, fileName: 'Start.md' });
      expect((await code.loadWritingFileSummary(uuid))?.path.replace(/\\/g, '/')).toContain('VolumeOne/Start.md');
    } finally { await code.close(); }
    await run({ kind: 'copy', source: 'VolumeOne', target: 'Copied' });
    const copied = (await readTrackingDatabase(root)).snapshot, newId = copied.pathMappings['Copied/Start.md']!;
    expect(newId).toBeTruthy(); expect(newId).not.toBe(uuid);
    expect(copied.files[newId]?.writingStats).toBeUndefined(); expect(copied.files[newId]?.futureField).toBeUndefined();
    expect(copied.fileSummaries[newId]).toBeUndefined();
    expect(copied.files[uuid]?.writingStats).toEqual(initial.writingStats);
    expect(await fs.readFile(path.join(root.path!, 'Copied/asset.bin'))).toEqual(Buffer.from(body));
    await run({ kind: 'delete', source: 'VolumeOne', recursive: true });
    code = backend(format); await code.initialize();
    try {
      expect(await code.loadFileMetadata(uuid)).toBeNull();
      expect(await code.loadWritingFileSummary(uuid)).toBeNull();
      expect([...(await code.getAllPathMappings()).keys()].some(path => /volumeone\/start\.md$/i.test(path))).toBe(false);
      expect(await code.getUuidByPath(path.join(root.path!, 'Copied/Start.md'))).toBe(newId);
      expect(await code.loadWritingProjectSummary()).toMatchObject({ totalMillisAll: 0, filesWithWritingStats: 0, futureSummary: true });
      expect(await code.loadIndex()).toMatchObject({ futureIndex: 'retained' });
    } finally { await code.close(); }
    expect(await fs.readFile(path.join(root.path!, 'novel-helper/comments/original.json'), 'utf8')).toBe('{"uuid":"kept"}');
    expect(await fs.readFile(path.join(root.path!, '.vscode/settings.json'))).toEqual(settings);
    expect((await fs.readdir(root.path!)).some(name => name.includes('recovery'))).toBe(false);
    for (const location of recoveryPaths) await expect(fs.stat(location)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('overwrites as a replacement, removing the target identity and preserving source history', async () => {
    await seed(format);
    await run({ kind: 'copy', source: 'Chapters/Start.md', target: 'Existing.md' });
    const replaced = (await readTrackingDatabase(root)).snapshot.pathMappings['Existing.md'];
    await expect(run({ kind: 'rename', source: 'Chapters/Start.md', target: 'Existing.md' })).rejects.toMatchObject({ code: 'FileExists' });
    await run({ kind: 'rename', source: 'Chapters/Start.md', target: 'Existing.md', overwrite: true });
    const current = (await readTrackingDatabase(root)).snapshot;
    expect(current.pathMappings['Existing.md']).toBe(uuid); expect(current.files[replaced!]).toBeUndefined();
    expect(current.files[uuid]?.writingStats?.achievedMilestones).toEqual([20]);
  });
  it('restores both disk trees and database if metadata publication fails', async () => {
    await seed(format);
    const prior = (await readTrackingDatabase(root)).snapshot;
    const write = Fs.writeText.bind(Fs), binary = Fs.writeBinary.bind(Fs);
    if (format === 'json') vi.spyOn(Fs, 'writeText').mockImplementation(async (parent, name, text) => {
      if (name === 'index.json') throw new Error('disk full');
      return write(parent, name, text);
    });
    else vi.spyOn(Fs, 'writeBinary').mockImplementation(async (parent, name, bytes) => {
      if (name === 'tracking.db') throw new Error('disk full');
      return binary(parent, name, bytes);
    });
    await expect(run({ kind: 'rename', source: 'Chapters', target: 'Moved' })).rejects.toThrow('disk full');
    expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('原稿');
    expect(await resolveProjectEntry(root, 'Moved')).toBeNull();
    expect((await readTrackingDatabase(root)).snapshot).toEqual(prior);
  });
});
it('does not overwrite existing entries and preserves a native directory created by a competing writer', async () => {
  await seed('json');
  await expect(run({ kind: 'create', source: 'Chapters', directory: true })).rejects.toMatchObject({ code: 'FileExists' });
  await expect(run({ kind: 'create', source: 'Chapters/Start.md', directory: true })).rejects.toMatchObject({ code: 'FileExists' });
  await expect(run({ kind: 'create', source: 'overwrite', directory: true, overwrite: true })).rejects.toMatchObject({ code: 'NoPermissions' });
  await expect(run({ kind: 'create', source: 'contents', directory: true, contents: new Uint8Array() })).rejects.toMatchObject({ code: 'NoPermissions' });
  const mkdir = Fs.mkdir.bind(Fs);
  vi.spyOn(Fs, 'mkdir').mockImplementation(async (parent, name, options) => {
    if (name === '竞争目录') { await fs.mkdir(path.join(parent.path!, name)); await fs.writeFile(path.join(parent.path!, name, 'outside.txt'), '外部稿件'); }
    return mkdir(parent, name, options);
  });
  await expect(run({ kind: 'create', source: '竞争目录', directory: true })).rejects.toMatchObject({ code: 'FileExists' });
  expect(await fs.readFile(path.join(root.path!, '竞争目录/outside.txt'), 'utf8')).toBe('外部稿件');
  expect((await readTrackingDatabase(root)).snapshot.pathMappings['竞争目录']).toBeUndefined();
});
it('retains external children and recovery evidence when an owned directory cannot safely be rolled back', async () => {
  await seed('json');
  const fail = registerWorkspaceFileParticipant(async (_operation, perform) => {
    await perform(); await fs.writeFile(path.join(root.path!, '新目录/outside.md'), '外部新增正文'); throw new Error('external conflict');
  });
  try { await expect(run({ kind: 'create', source: '新目录', directory: true })).rejects.toThrow('恢复副本保留在'); }
  finally { fail.dispose(); }
  expect(await fs.readFile(path.join(root.path!, '新目录/outside.md'), 'utf8')).toBe('外部新增正文');
  expect((await readTrackingDatabase(root)).snapshot.pathMappings['新目录']).toBeUndefined();
});
it('recovers partial native move/delete failure without publishing a new identity', async () => {
  await seed('json');
  vi.spyOn(Fs, 'move').mockImplementationOnce(async (entry, target, options) => {
    await originalCopy(entry, target, options);
    await fs.unlink(path.join(entry.path!, 'Start.md'));
    throw new Error('partial device failure');
  });
  await expect(run({ kind: 'rename', source: 'Chapters', target: 'Moved' })).rejects.toThrow('partial device failure');
  expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('原稿');
  expect(await resolveProjectEntry(root, 'Moved')).toBeNull();
  expect(Object.values((await readTrackingDatabase(root)).snapshot.pathMappings)).toContain(uuid);
});
it('retains external edits and the recovery backup when safe automatic restoration is impossible', async () => {
  await seed('json');
  const fail = registerWorkspaceFileParticipant(async (_operation, perform) => {
    await perform();
    await fs.writeFile(path.join(root.path!, 'Moved/Start.md'), '外部程序的新稿');
    throw new Error('external conflict');
  });
  try { await expect(run({ kind: 'rename', source: 'Chapters', target: 'Moved' })).rejects.toThrow(/恢复副本保留在/); }
  finally { fail.dispose(); }
  expect(await fs.readFile(path.join(root.path!, 'Moved/Start.md'), 'utf8')).toBe('外部程序的新稿');
  expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('原稿');
  expect(recoveryPaths.size).toBe(1);
  for (const location of recoveryPaths) expect(await fs.readFile(path.join(location, 'source/Start.md'), 'utf8')).toBe('原稿');
});
it('refuses nonrecursive directory delete, trash, root, traversal, self-descendants, missing parents and symlinks before writes', async () => {
  await seed('json');
  await expect(run({ kind: 'delete', source: 'Chapters' })).rejects.toMatchObject({ code: 'NoPermissions' });
  await expect(run({ kind: 'delete', source: 'Chapters', useTrash: true })).rejects.toMatchObject({ code: 'Unavailable' });
  for (const source of ['', '../other', 'Chapters/../other', 'C:/outside']) await expect(run({ kind: 'delete', source })).rejects.toMatchObject({ code: 'NoPermissions' });
  await expect(run({ kind: 'copy', source: 'Chapters', target: 'Chapters/sub' })).rejects.toMatchObject({ code: 'NoPermissions' });
  await expect(run({ kind: 'copy', source: 'Chapters', target: 'missing/sub' })).rejects.toMatchObject({ code: 'FileNotFound' });
  await expect(run({ kind: 'copy', source: 'Chapters', target: 'Chapters' })).rejects.toMatchObject({ code: 'FileExists' });
  await expect(run({ kind: 'delete', source: 'novel-helper', recursive: true })).rejects.toThrow(/数据库/);
  await fs.symlink(root.path!, path.join(root.path!, 'Chapters/link'), 'junction');
  await expect(run({ kind: 'delete', source: 'Chapters', recursive: true })).rejects.toMatchObject({ code: 'NoPermissions' });
  expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('原稿');
});
it('rolls back JSON shard deletion when index publication fails', async () => {
  await seed('json');
  const shard = path.join(root.path!, TRACKING_DIR, 'ab', uuid + '.json'), original = await fs.readFile(shard);
  const write = Fs.writeText.bind(Fs);
  vi.spyOn(Fs, 'writeText').mockImplementation(async (parent, name, text) => {
    if (name === 'index.json') throw new Error('index publication failed');
    return write(parent, name, text);
  });
  await expect(run({ kind: 'delete', source: 'Chapters', recursive: true })).rejects.toThrow('index publication failed');
  expect(await fs.readFile(shard)).toEqual(original);
  expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('原稿');
});
it('preserves identity through a case-only directory rename and restores its original casing on failure', async () => {
  await seed('json');
  await run({ kind: 'rename', source: 'Chapters', target: 'chapters', overwrite: true });
  expect((await readTrackingDatabase(root)).snapshot.pathMappings['chapters/Start.md']).toBe(uuid);
  const fail = registerWorkspaceFileParticipant(async (_operation, perform) => { await perform(); throw new Error('late failure'); });
  try { await expect(run({ kind: 'rename', source: 'chapters', target: 'CHAPTERS' })).rejects.toThrow('late failure'); }
  finally { fail.dispose(); }
  expect(await fs.readdir(root.path!)).toContain('chapters');
  expect(await fs.readdir(root.path!)).not.toContain('CHAPTERS');
  expect(await fs.readFile(path.join(root.path!, 'chapters/Start.md'), 'utf8')).toBe('原稿');
});
it('detects changes while staging recovery and leaves both source and new external bytes intact', async () => {
  await seed('json');
  vi.spyOn(Fs, 'copy').mockImplementationOnce(async (entry, target, options) => {
    const result = await originalCopy(entry, target, options);
    await fs.writeFile(path.join(root.path!, 'Chapters/Start.md'), '同时编辑');
    return result;
  });
  await expect(run({ kind: 'delete', source: 'Chapters', recursive: true })).rejects.toThrow(/其他程序/);
  expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('同时编辑');
  expect(Object.values((await readTrackingDatabase(root)).snapshot.pathMappings)).toContain(uuid);
});
it('works as a generic Lite Editor filesystem when no ANH participant is installed', async () => {
  registration.dispose();
  await writeProjectText(root, 'source.txt', 'standalone editor');
  await run({ kind: 'copy', source: 'source.txt', target: 'copy.txt' });
  await run({ kind: 'rename', source: 'copy.txt', target: 'moved.txt' });
  await run({ kind: 'delete', source: 'moved.txt' });
  expect(await fs.readdir(root.path!)).toEqual(['source.txt']);
});


describe.each(['json', 'sqlite'] as const)('tracked resource creation, Code %s backend', format => {
  it('creates fresh identities and replaces tracked non-prose without retaining old history', async () => {
    await seed(format);
    await run({ kind: 'create', source: 'New.md', contents: new TextEncoder().encode('手机灵感') });
    const newId = (await readTrackingDatabase(root)).snapshot.pathMappings['New.md']!;
    expect(newId).toBeTruthy(); expect(newId).not.toBe(uuid);
    let code = backend(format); await code.initialize();
    try {
      const asset = { ...createTrackedMetadata({ uuid: 'cd123456-0000-4000-8000-123456789012', filePath: path.join(root.path!, 'Chapters/asset.bin'), size: body.length, mtime: 1, hash: 'asset' }), custom: 'old' };
      await code.saveFileMetadata(asset.uuid, asset); await code.savePathMapping(asset.filePath, asset.uuid);
      await code.saveIndex({});
      expect(await code.getUuidByPath(path.join(root.path!, 'New.md'))).toBe(newId);
    } finally { await code.close(); }
    await run({ kind: 'create', source: 'Chapters/asset.bin', overwrite: true, contents: new Uint8Array([1, 2, 255]) });
    code = backend(format); await code.initialize();
    try {
      const replacement = await code.getUuidByPath(path.join(root.path!, 'Chapters/asset.bin'));
      expect(replacement).toBeTruthy(); expect(replacement).not.toBe('cd123456-0000-4000-8000-123456789012');
      expect(await code.loadFileMetadata('cd123456-0000-4000-8000-123456789012')).toBeNull(); expect((await code.loadFileMetadata(replacement!))?.custom).toBeUndefined();
      expect(await code.loadFileMetadata(uuid)).toBeTruthy();
    } finally { await code.close(); }
    expect([...await fs.readFile(path.join(root.path!, 'Chapters/asset.bin'))]).toEqual([1, 2, 255]);
  });
  it('restores overwritten bytes, identity and writing history when creation fails after writing', async () => {
    await seed(format); const before = (await readTrackingDatabase(root)).snapshot;
    const write = Fs.writeBinary.bind(Fs);
    vi.spyOn(Fs, 'writeBinary').mockImplementationOnce(async (...args) => { await write(...args); throw new Error('creation failure'); });
    await expect(run({ kind: 'create', source: 'Chapters/Start.md', overwrite: true, contents: new TextEncoder().encode('replacement') })).rejects.toThrow('creation failure');
    expect(await fs.readFile(path.join(root.path!, 'Chapters/Start.md'), 'utf8')).toBe('原稿');
    const after = (await readTrackingDatabase(root)).snapshot;
    expect(after.pathMappings).toEqual(before.pathMappings); expect(after.files[uuid]).toEqual(before.files[uuid]); expect(after.fileSummaries).toEqual(before.fileSummaries);
    const code = backend(format); await code.initialize();
    try { expect(await code.getUuidByPath(path.join(root.path!, 'Chapters/Start.md'))).toBe(uuid); }
    finally { await code.close(); }
  });
});
