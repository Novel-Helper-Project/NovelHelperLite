import { describe, expect, it, vi } from 'vitest';
import { createTrackedMetadata, emptyTrackingSnapshot, resolveTrackingDocumentIdentity, planTrackingIdentityPathAdoption } from '@anh/compat-core';
import type { FsEntry } from '../src/services/filesystem';
vi.mock('../src/services/filesystem', () => ({ default: { list: (entry: FsEntry) => Promise.resolve(children.get(entry) ?? []) } }));
import { createTrackingWorkspacePathResolver, findWorkspaceDocumentIdentity, adoptWorkspaceTrackingPaths } from '../src/services/trackingWorkspacePaths';
const children = new Map<FsEntry, FsEntry[]>();
function tree(path?: string) {
  children.clear();
  const root: FsEntry = { name: 'Book', kind: 'directory', ...(path ? { path } : {}) };
  const chapter: FsEntry = { name: 'Chapter', kind: 'directory' }, file: FsEntry = { name: '灵感%#Idea.md', kind: 'file' };
  children.set(root, [chapter]); children.set(chapter, [file]); return { root, chapter, file };
}
describe('Code workspace path recovery for comment navigation', () => {
  it.each([undefined, '/storage/emulated/0/Book', 'D:/Books/Book'])('recovers foreign absolute paths and actual letter case with root %s', async path => {
    const f = tree(path), recover = createTrackingWorkspacePathResolver(f.root, () => {});
    const meta = createTrackedMetadata({ uuid: 'doc', filePath: 'C:/Desktop/旧工程/Chapter/灵感%#Idea.md', hash: '', size: 0, mtime: 1 });
    expect(await recover('c:/desktop/旧工程/chapter/灵感%#idea.md', meta)).toBe('Chapter/灵感%#Idea.md');
    expect(await recover('chapter/灵感%#idea.md')).toBe('Chapter/灵感%#Idea.md');
  });
  it('refuses ambiguous case matches, traversal and symbolic links', async () => {
    const f = tree(); children.set(f.root, [f.chapter, { name: 'chapter', kind: 'directory' }]);
    const recover = createTrackingWorkspacePathResolver(f.root, () => {});
    await expect(recover('CHAPTER/灵感%#Idea.md')).rejects.toThrow('大小写');
    await expect(recover('../outside.md')).rejects.toThrow();
    f.chapter.symbolicLink = true; expect(await recover('Chapter/灵感%#Idea.md')).toBeUndefined();
  });
  it('checks the captured workspace after asynchronous filesystem reads', async () => {
    const f = tree(); let count = 0;
    const recover = createTrackingWorkspacePathResolver(f.root, () => { if (++count > 1) throw new Error('retired'); });
    await expect(recover('Chapter/灵感%#Idea.md')).rejects.toThrow('retired');
  });
});

describe('Code-owned file-operation identity preparation', () => {
  it.each([undefined, '/storage/emulated/0/Book', 'D:/Books/Book', '//Server/Books/Book'])('plans actual-case directories and files without changing the source snapshot at root %s', async path => {
    const f = tree(path), snapshot = emptyTrackingSnapshot(), file = 'Chapter/灵感%#Idea.md';
    snapshot.files.doc = { ...createTrackedMetadata({ uuid: 'doc', filePath: `C:/Old/${file}`, hash: '', size: 1, mtime: 1 }), future: { keep: true } };
    snapshot.files.dir = { ...createTrackedMetadata({ uuid: 'dir', filePath: 'C:/Old/Chapter', hash: '', size: 0, mtime: 1, isDirectory: true }) };
    snapshot.pathMappings = { 'c:/old/chapter/灵感%#idea.md': 'doc', [file]: 'doc', 'C:/Old/Chapter': 'dir', 'unrelated-missing.md': 'unrelated' };
    snapshot.index = { futureRoot: 7, entries: [
      { p: 'c:/old/chapter/灵感%#idea.md', u: 'doc', d: 0, futureA: 1, equalField: { a: 1, b: 2 } },
      { p: file, u: 'doc', d: 0, futureB: ['独立'], equalField: { b: 2, a: 1 } },
      { p: 'C:/Old/Chapter', u: 'dir', d: 1, futureDirectory: true },
      'legacy-placeholder',
    ] };
    const before = JSON.stringify(snapshot), resolve = createTrackingWorkspacePathResolver(f.root, () => {}, 'entry');
    const plan = await planTrackingIdentityPathAdoption(snapshot, ['Chapter'], { resolve });
    expect(plan.pathMappings).toEqual({ [file]: 'doc', Chapter: 'dir', 'unrelated-missing.md': 'unrelated' });
    expect(plan.index).toMatchObject({ futureRoot: 7, entries: [
      { p: file, u: 'doc', futureA: 1, futureB: ['独立'], equalField: { a: 1, b: 2 } },
      { p: 'Chapter', u: 'dir', futureDirectory: true }, 'legacy-placeholder',
    ] });
    expect(JSON.stringify(snapshot)).toBe(before);
  });
  it('does not publish partial adoption for contradictory aliases, duplicate identities or missing metadata', async () => {
    const f = tree(), snapshot = emptyTrackingSnapshot(), file = 'Chapter/灵感%#Idea.md';
    snapshot.files.doc = { ...createTrackedMetadata({ uuid: 'doc', filePath: file, hash: '', size: 0, mtime: 1 }) };
    snapshot.pathMappings = { [file]: 'doc', [`C:/Old/${file}`]: 'doc' };
    snapshot.index.files = [{ p: file, u: 'doc', future: 1 }, { p: `C:/Old/${file}`, u: 'doc', future: 2 }];
    const before = JSON.stringify(snapshot);
    await expect(adoptWorkspaceTrackingPaths(f.root, snapshot, ['Chapter'])).rejects.toThrow('索引扩展字段冲突');
    expect(JSON.stringify(snapshot)).toBe(before);
    delete snapshot.index.files;
    snapshot.files.other = { ...snapshot.files.doc, uuid: 'other' };
    snapshot.pathMappings[`D:/Other/${file}`] = 'other';
    await expect(adoptWorkspaceTrackingPaths(f.root, snapshot, ['Chapter'])).rejects.toThrow('多个文档身份');
    delete snapshot.pathMappings[`D:/Other/${file}`]; delete snapshot.files.doc;
    await expect(adoptWorkspaceTrackingPaths(f.root, snapshot, ['Chapter'])).rejects.toThrow('元数据缺失');
  });
  it('rejects a single identity claiming two files and propagates I/O or retirement', async () => {
    const f = tree(), snapshot = emptyTrackingSnapshot(), file = 'Chapter/灵感%#Idea.md';
    children.set(f.root, [f.chapter, { name: 'Other.md', kind: 'file' }]);
    snapshot.files.doc = { ...createTrackedMetadata({ uuid: 'doc', filePath: 'Other.md', hash: '', size: 0, mtime: 1 }) };
    snapshot.pathMappings[file] = 'doc';
    await expect(adoptWorkspaceTrackingPaths(f.root, snapshot, ['Chapter'])).rejects.toThrow('同一文档身份');
    await expect(planTrackingIdentityPathAdoption(snapshot, ['Chapter'], { resolve: () => Promise.reject(new Error('unavailable')) })).rejects.toThrow('unavailable');
    let current = true;
    await expect(planTrackingIdentityPathAdoption(snapshot, ['Chapter'], { resolve: input => { current = false; return Promise.resolve(input); }, check: () => { if (!current) throw new Error('retired'); } })).rejects.toThrow('retired');
  });
});

describe('Code-owned moved document identity matching', () => {
  it.each([undefined, '/storage/emulated/0/Book', 'D:/Books/Book'])('keeps original IDs without mutating stored aliases at root %s', async path => {
    const f = tree(path), snapshot = emptyTrackingSnapshot();
    snapshot.files.doc = { ...createTrackedMetadata({ uuid: 'doc', filePath: 'C:/Old/Chapter/灵感%#Idea.md', hash: '', size: 0, mtime: 1 }), future: 7 };
    snapshot.pathMappings['c:/old/chapter/灵感%#idea.md'] = 'doc';
    snapshot.pathMappings['Chapter/灵感%#Idea.md'] = 'doc';
    const before = JSON.stringify(snapshot);
    expect(await findWorkspaceDocumentIdentity(f.root, snapshot, 'Chapter/灵感%#Idea.md')).toEqual({ uuid: 'doc', path: 'Chapter/灵感%#Idea.md', keys: Object.keys(snapshot.pathMappings) });
    expect(JSON.stringify(snapshot)).toBe(before);
  });
  it('rejects one ID claiming two existing files, metadata/key disagreement and missing shards', async () => {
    const f = tree(), snapshot = emptyTrackingSnapshot(), first = 'Chapter/灵感%#Idea.md', second = 'Other.md';
    children.set(f.root, [f.chapter, { name: second, kind: 'file' }]);
    snapshot.files.doc = { ...createTrackedMetadata({ uuid: 'doc', filePath: first, hash: '', size: 0, mtime: 1 }) };
    snapshot.pathMappings[first] = 'doc'; snapshot.pathMappings[second] = 'doc';
    await expect(findWorkspaceDocumentIdentity(f.root, snapshot, first)).rejects.toThrow('同一文档身份');
    delete snapshot.pathMappings[second]; snapshot.files.doc.filePath = second;
    await expect(findWorkspaceDocumentIdentity(f.root, snapshot, first)).rejects.toThrow('同一文档身份');
    delete snapshot.files.doc;
    await expect(findWorkspaceDocumentIdentity(f.root, snapshot, first)).rejects.toThrow('元数据缺失');
  });
  it('does not bind another case-sensitive file or recover through a symbolic link', async () => {
    const f = tree(), snapshot = emptyTrackingSnapshot(), name = 'Chapter/灵感%#Idea.md';
    children.set(f.chapter, [f.file, { name: '灵感%#idea.md', kind: 'file' }]);
    snapshot.pathMappings[name] = 'doc';
    snapshot.files.doc = { ...createTrackedMetadata({ uuid: 'doc', filePath: name, hash: '', size: 0, mtime: 1 }) };
    await expect(findWorkspaceDocumentIdentity(f.root, snapshot, 'Chapter/灵感%#idea.md')).rejects.toThrow('大小写');
    const other = 'Chapter/灵感%#idea.md';
    snapshot.pathMappings[other] = 'other';
    snapshot.files.other = { ...createTrackedMetadata({ uuid: 'other', filePath: other, hash: '', size: 0, mtime: 1 }) };
    expect((await findWorkspaceDocumentIdentity(f.root, snapshot, name))?.uuid).toBe('doc');
    expect((await findWorkspaceDocumentIdentity(f.root, snapshot, other))?.uuid).toBe('other');
    f.chapter.symbolicLink = true;
    expect(await findWorkspaceDocumentIdentity(f.root, snapshot, name)).toBeUndefined();
  });
  it('propagates I/O and retirement failures instead of returning a new identity', async () => {
    const snapshot = emptyTrackingSnapshot();
    await expect(resolveTrackingDocumentIdentity(snapshot, 'Doc.md', { resolve: () => Promise.reject(new Error('disk unavailable')) })).rejects.toThrow('disk unavailable');
    let current = true;
    await expect(resolveTrackingDocumentIdentity(snapshot, 'Doc.md', { resolve: value => { current = false; return Promise.resolve(value); }, check: () => { if (!current) throw new Error('retired'); } })).rejects.toThrow('retired');
  });
});
