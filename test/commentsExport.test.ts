/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Async platform fixtures and mock assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { mergeCommentsExportThread, registerPortableCommentsExport, serializeCommentsExport, type CommentsExportHost, type CommentsExportRow } from '@anh/compat-core/comments-export';
import { createNativeCommentsExportHost } from '../../andrea-novel-helper/src/commands/nativeCommentsExport';

const control = vi.hoisted(() => ({ commands: new Map<string, () => Promise<unknown>>(), folders: new Set<() => void>(),
  pick: vi.fn(), save: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), open: vi.fn(), execute: vi.fn(), documents: [] as vscode.TextDocument[], root: '/book',
}));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Disposable, Uri: URI,
    commands: {
      registerCommand(id: string, run: () => Promise<unknown>) { if (control.commands.has(id)) throw new Error('command collision'); control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); },
      executeCommand: control.execute,
    },
    workspace: { get workspaceFolders() { return [{ uri: URI.file(control.root) }]; }, get textDocuments() { return control.documents; },
      onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); } },
    window: { showQuickPick: control.pick, showSaveDialog: control.save, showInformationMessage: control.info, showWarningMessage: control.warn, showErrorMessage: control.error, showTextDocument: control.open },
  };
});
const owned: vscode.Disposable[] = [], directories: string[] = [];
const anchor = { ranges: [{ start: { line: 4, ch: 2 }, end: { line: 5, ch: 6 } }, { start: { line: 8, ch: 1 }, end: { line: 8, ch: 9 } }], selTexts: ['正文', '伏笔'], contexts: [] };
function record(): CommentsExportRow {
  return { fileInfo: { docUuid: 'doc' }, filePath: '章节/原稿.md', absolutePath: '/book/章节/原稿.md', threadId: 'thread',
    thread: { id: 'thread', status: 'resolved', createdAt: 1000, anchor, messages: [{ id: 'm', author: '作者', createdAt: 1000, body: '手机灵感\n**明天写**' }], ...{ futureMetadata: { keep: true } } },
  };
}
function fixture() {
  const writes: string[] = [], rows = [record()];
  let current = true;
  const write = vi.fn(async (text: string, check: () => void) => { check(); writes.push(text); });
  const host: CommentsExportHost = { assertCurrent() { if (!current) throw new Error('retired'); },
    read: vi.fn(async check => { check(); return rows; }), defaultUri: name => URI.file('/book/' + name),
    prepare: vi.fn(async () => ({ write })), reveal: vi.fn(async () => {}),
  };
  const capture = vi.fn(() => host);
  const context = { subscriptions: owned } as unknown as vscode.ExtensionContext;
  const registration = registerPortableCommentsExport(context, capture);
  return { rows, writes, write, host, capture, registration, retire() { current = false; },
    run: (id = 'exportComments') => control.commands.get('andrea.commentsExplorer.' + id)!(),
  };
}
beforeEach(() => { vi.clearAllMocks(); control.root = '/book'; control.documents = []; control.pick.mockResolvedValue({ value: 'markdown' }); control.save.mockResolvedValue(URI.file('/book/report.md')); control.info.mockResolvedValue(undefined); });
afterEach(async () => { owned.splice(0).reverse().forEach(item => item.dispose()); vi.restoreAllMocks(); control.commands.clear(); expect(control.folders.size).toBe(0); await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });

describe('original Code comments reports', () => {
  it('merges native canonical message bodies without losing stored future metadata or mutating the source', () => {
    const thread = record().thread, metadata = { ...thread, future: 7, messages: [{ ...thread.messages![0]!, body: '旧快照', futureMessage: true }] };
    const result = mergeCommentsExportThread(thread, metadata);
    expect(result).toMatchObject({ future: 7, messages: [{ body: '手机灵感\n**明天写**', futureMessage: true }] });
    expect(metadata.messages[0]!.body).toBe('旧快照');
  });
  it('preserves the original JSON envelope, canonical status, all anchor ranges, messages and future metadata', () => {
    const rows = [record()], before = JSON.stringify(rows), now = new Date('2026-11-21T12:00:00Z');
    const result = JSON.parse(serializeCommentsExport(rows, 'json', now));
    expect(result.exportInfo).toEqual({ timestamp: now.toISOString(), totalComments: 1, exportedBy: 'Andrea Novel Helper' });
    expect(result.comments[0]).toEqual({ file: { relativePath: rows[0]!.filePath, absolutePath: rows[0]!.absolutePath, docUuid: 'doc' },
      thread: { ...rows[0]!.thread, id: 'thread', isResolved: true, range: anchor.ranges[0] } });
    expect(JSON.stringify(rows)).toBe(before);
  });
  it.each(['markdown', 'txt'] as const)('keeps the original %s grouping, reply bodies and one-based positions for canonical and legacy data', format => {
    const legacy = { ...record(), threadId: 'old', thread: { createdAt: 1000, isResolved: true, range: { start: { line: 0, ch: 0 }, end: { line: 0, ch: 1 } } } };
    const text = serializeCommentsExport([record(), legacy, { ...record(), filePath: '第二篇.md', thread: { ...record().thread, status: 'open' } }], format);
    expect(text).toContain('总批注数'); expect(text).toContain('手机灵感\n**明天写**'); expect(text).toContain('第 5 行'); expect(text).toContain('第 1 行');
    expect(text).toContain('批注 #2'); expect(text).toContain('第二篇.md'); expect(text).toContain('已解决'); expect(text).toContain('待处理');
    expect(text.match(format === 'markdown' ? /## 📁 章节\/原稿.md/g : /文件: 章节\/原稿.md/g)).toHaveLength(1);
  });
});

describe('shared original export commands', () => {
  it.each([['exportComments', 'txt', 'txt'], ['exportToMarkdown', 'markdown', 'md'], ['exportToJson', 'json', 'json']] as const)('runs %s with the original format and target extension', async (command, format, extension) => {
    const f = fixture(); control.pick.mockResolvedValue({ value: format });
    await f.run(command); expect(f.writes).toHaveLength(1); expect(control.pick).toHaveBeenCalledTimes(command === 'exportComments' ? 1 : 0);
    expect(control.save.mock.calls[0]![0].defaultUri.path).toMatch(new RegExp(`批注导出_\\d{4}-\\d{2}-\\d{2}\\.${extension}$`));
    expect(control.save.mock.calls[0]![0].filters).toEqual({ [format.toUpperCase()]: [extension] });
    if (format === 'json') expect(JSON.parse(f.writes[0]!).comments[0].thread.isResolved).toBe(true);
    else expect(f.writes[0]).toContain('已解决');
  });
  it('cancels both prompts without creating a target and reports empty data without a save prompt', async () => {
    const f = fixture(); control.pick.mockResolvedValueOnce(undefined); await f.run(); expect(f.host.read).not.toHaveBeenCalled();
    control.save.mockResolvedValueOnce(undefined); await f.run('exportToMarkdown'); expect(f.host.prepare).not.toHaveBeenCalled();
    f.rows.length = 0; await f.run('exportToMarkdown'); expect(control.warn).toHaveBeenCalledWith('没有找到批注数据'); expect(control.save).toHaveBeenCalledOnce(); expect(f.write).not.toHaveBeenCalled();
  });
  it('captures the workspace before prompting, suppresses duplicates, and allows retry after write failure', async () => {
    const f = fixture(); let release!: (value: { value: string }) => void;
    control.pick.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); const pending = f.run(); await f.run();
    expect(f.capture).toHaveBeenCalledOnce(); release({ value: 'json' }); await pending;
    f.write.mockRejectedValueOnce(new Error('offline')); await f.run('exportToMarkdown'); expect(control.error).toHaveBeenCalledWith('导出失败: offline');
    await f.run('exportToMarkdown'); expect(f.writes).toHaveLength(2);
  });
  it.each(['roundtrip', 'dispose', 'host'] as const)('retires an open save prompt after %s without writing or publishing success', async state => {
    const f = fixture(); let release!: (value: vscode.Uri) => void;
    control.save.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); const pending = f.run('exportToJson');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    if (state === 'roundtrip') { control.folders.forEach(listener => { listener(); listener(); }); }
    else if (state === 'dispose') f.registration.dispose(); else f.retire();
    release(URI.file('/book/late.json')); await pending; expect(f.write).not.toHaveBeenCalled(); expect(control.info).not.toHaveBeenCalled(); expect(control.error).not.toHaveBeenCalled();
  });
  it('passes a live guard into the queued target write and rejects it after workspace retirement', async () => {
    const f = fixture(); let release!: () => void;
    f.write.mockImplementationOnce(async (_text, guard) => { await new Promise<void>(resolve => { release = resolve; }); guard(); });
    const pending = f.run('exportToJson'); await vi.waitFor(() => expect(release).toBeTypeOf('function')); control.folders.forEach(listener => listener()); release(); await pending;
    expect(f.writes).toEqual([]); expect(control.info).not.toHaveBeenCalled(); expect(control.error).not.toHaveBeenCalled();
  });
  it.each(['打开文件', '显示在文件夹中'])('performs the original %s follow-up only after saving', async action => {
    const f = fixture(); control.info.mockResolvedValueOnce(action); await f.run('exportToJson');
    const call = vi.mocked(action === '打开文件' ? control.open : f.host.reveal).mock.calls[0]!;
    expect((call[0] as vscode.Uri).toString()).toBe(URI.file('/book/report.md').toString());
    expect(f.writes).toHaveLength(1);
  });
  it('removes partially registered commands and listeners on a command conflict', () => {
    control.commands.set('andrea.commentsExplorer.exportToMarkdown', async () => 'external');
    expect(fixture).toThrow('collision'); expect([...control.commands.keys()]).toEqual(['andrea.commentsExplorer.exportToMarkdown']); expect(control.folders.size).toBe(0);
  });
});

describe('native Code report files', () => {
  async function native() {
    const directory = await mkdtemp(join(tmpdir(), 'anh-comments-export-')); directories.push(directory); control.root = directory;
    const host = createNativeCommentsExportHost(async () => [record()], () => {}), uri = URI.file(join(directory, 'report.json'));
    return { directory, host, uri };
  }
  it('uses the actual native transaction, preserves an existing target until commit and rejects changed or dirty targets', async () => {
    const f = await native(); await writeFile(f.uri.fsPath, 'before');
    const target = await f.host.prepare(f.uri, [], () => {}); await writeFile(f.uri.fsPath, 'external');
    await expect(target.write('report', () => {})).rejects.toThrow('修改'); expect(await readFile(f.uri.fsPath, 'utf8')).toBe('external');
    control.documents = [{ uri: f.uri, isDirty: true } as vscode.TextDocument];
    await expect(f.host.prepare(f.uri, [], () => {})).rejects.toThrow('未保存'); control.documents = [];
    const next = await f.host.prepare(f.uri, [], () => {}); await next.write('report', () => {}); expect(await readFile(f.uri.fsPath, 'utf8')).toBe('report');
  });
  it('rejects source files, internal metadata and retired writes', async () => {
    const f = await native();
    await expect(f.host.prepare(f.uri, [{ ...record(), absolutePath: f.uri.fsPath }], () => {})).rejects.toThrow('源文件');
    await expect(f.host.prepare(URI.file(join(f.directory, 'novel-helper/comments/source.json')), [], () => {})).rejects.toThrow('源文件');
    await writeFile(f.uri.fsPath, 'before'); const target = await f.host.prepare(f.uri, [], () => {});
    await expect(target.write('late', () => { throw new Error('retired'); })).rejects.toThrow('retired'); expect(await readFile(f.uri.fsPath, 'utf8')).toBe('before');
  });
  it('restores a target when the native write reports an error after changing its bytes', async () => {
    const f = await native(); await writeFile(f.uri.fsPath, 'before'); const target = await f.host.prepare(f.uri, [], () => {});
    const original = fs.promises.writeFile;
    const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementationOnce(async (...args) => { await original(...args); throw new Error('interrupted'); });
    await expect(target.write('report', () => {})).rejects.toThrow('interrupted'); spy.mockRestore(); expect(await readFile(f.uri.fsPath, 'utf8')).toBe('before');
  });
  it('refuses native metadata drafts before reading a report snapshot', async () => {
    const f = await native(); control.documents = [{ uri: URI.file(join(f.directory, 'novel-helper/comments/data/thread.json')), isDirty: true } as vscode.TextDocument];
    await expect(f.host.read(() => {})).rejects.toThrow('批注源文件有未保存');
    await expect(f.host.prepare(f.uri, [], () => {})).rejects.toThrow('批注源文件有未保存');
  });
});
