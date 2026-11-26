import { mkdtemp, mkdir, readFile, readdir, stat, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';

const control = vi.hoisted(() => ({
  root: '', live: true, subs: [] as vscode.Disposable[], commands: new Map<string, () => Promise<void>>(),
  panels: [] as { messages: Record<string, unknown>[]; receive: (message: unknown) => Promise<void>; dispose: () => void }[],
  documents: [] as vscode.TextDocument[], pick: vi.fn(), warning: vi.fn(), errors: [] as string[],
  beforeRead: undefined as ((path: string) => Promise<void>) | undefined,
}));
vi.mock('src/services/codeApi', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const found = async <T>(task: () => Promise<T>) => { try { return await task(); } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); throw error;
  } };
  return {
    Uri: URI, Disposable, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    commands: { registerCommand: (name: string, run: () => Promise<void>) => { control.commands.set(name, run); return new Disposable(() => control.commands.delete(name)); } },
    workspace: {
      get workspaceFolders() { return [{ uri: URI.file(control.root) }]; },
      get textDocuments() { return control.documents; },
      getConfiguration: () => ({ get: (_: string, fallback: unknown) => fallback }),
      onDidChangeWorkspaceFolders: new EventEmitter().event,
      createFileSystemWatcher: () => ({ dispose() {}, onDidCreate: new EventEmitter().event, onDidDelete: new EventEmitter().event }),
      fs: {
        stat: (uri: vscode.Uri) => found(async () => { const info = await stat(uri.fsPath); return { type: info.isDirectory() ? 2 : 1, size: info.size }; }),
        readDirectory: (uri: vscode.Uri) => found(async () => (await readdir(uri.fsPath, { withFileTypes: true })).map(item => [item.name, item.isDirectory() ? 2 : 1])),
        readFile: (uri: vscode.Uri) => found(async () => { await control.beforeRead?.(uri.fsPath); return readFile(uri.fsPath); }),
        createDirectory: (uri: vscode.Uri) => mkdir(uri.fsPath, { recursive: true }),
        writeFile: (uri: vscode.Uri, bytes: Uint8Array) => writeFile(uri.fsPath, bytes),
      },
    },
    window: {
      showWarningMessage: (...args: unknown[]) => control.warning(...args),
      showErrorMessage: (message: string) => { control.errors.push(message); }, showInformationMessage: vi.fn(),
      createOutputChannel: () => ({ dispose() {}, show() {}, appendLine() {} }),
      createWebviewPanel: () => {
        let receive: (message: unknown) => Promise<void> = () => Promise.resolve();
        const dispose = new EventEmitter<void>(), messages: Record<string, unknown>[] = [];
        const result = { messages, receive: (message: unknown) => receive(message), dispose: () => dispose.fire(),
          reveal() {}, onDidDispose: dispose.event,
          webview: { html: '', cspSource: 'test:', postMessage: (message: Record<string, unknown>) => { messages.push(message); return Promise.resolve(true); },
            onDidReceiveMessage: (run: typeof receive) => { receive = run; return new Disposable(() => { receive = () => Promise.resolve(); }); } },
        };
        control.panels.push(result); return result;
      },
    },
    ViewColumn: { Active: -1 },
  };
});
import { Uri } from '../src/services/codeApi';
import { registerPortableBatchExport, type BatchExportHost } from '@anh/compat-core/typst';
import { parseMarkdownDoc } from '@anh/compat-core/typst';

async function put(path: string, text: string) { const file = join(control.root, path); await mkdir(join(file, '..'), { recursive: true }); await writeFile(file, text); }
async function fixture(extra: Partial<BatchExportHost> = {}) {
  await mkdir(join(control.root, 'exports'), { recursive: true });
  control.pick.mockResolvedValue(Uri.file(join(control.root, 'exports')));
  const host: BatchExportHost = { isCurrent: () => control.live, html: () => Promise.resolve('<script nonce="__NONCE__"></script>'), formats: ['txt'], templates: () => [], pickDirectory: () => control.pick() as Promise<vscode.Uri | undefined>, ...extra };
  registerPortableBatchExport({ subscriptions: control.subs } as vscode.ExtensionContext, host);
  await control.commands.get('andrea.batchExport.open')!();
  const panel = control.panels.at(-1)!; await panel.receive({ command: 'batchExport.ready' });
  const run = (files: unknown[], extra: Record<string, unknown> = {}) => panel.receive({ command: 'batchExport.execute', files, format: 'txt', keepStructure: true, ...extra });
  return { panel, run };
}
beforeEach(async () => {
  control.root = Uri.file(await mkdtemp(join(tmpdir(), 'anh-batch-'))).fsPath; control.live = true; control.subs = []; control.panels = []; control.commands.clear();
  control.documents = []; control.errors = []; control.beforeRead = undefined; control.pick.mockReset(); control.warning.mockReset();
});
afterEach(async () => { control.subs.reverse().forEach(item => item.dispose()); await rm(control.root, { recursive: true, force: true }); });

describe('original Code batch exporter on portable filesystems', () => {
  it('uses original chapter sorting, internal-directory exclusions and exact TXT parser rules', async () => {
    const source = '&Def Title=标题\n# 第一章\n\n正文 [[角色|别名]]。\n\n> 引言\n\n- 原列表\n\n```ts\ncode\n```';
    await put('正文/第十章.md', source); await put('正文/第二章.md', '# 第二章\n\n手机记录'); await put('novel-helper/private.md', 'internal'); await put('.git/secret.txt', 'internal');
    const { panel, run } = await fixture();
    const tree = panel.messages.find(item => item.command === 'batchExport.fileTree')!.tree as { name: string; children: { name: string }[] }[];
    expect(tree.map(item => item.name)).toEqual(['正文']); expect(tree[0]!.children.map(item => item.name)).toEqual(['第二章.md', '第十章.md']);
    await run(['正文/第十章.md', '正文/第二章.md']);
    const expected = parseMarkdownDoc(source, { renderWikilinks: true, tagRenderMode: 'visible', renderEscapedTags: false, separatorRenderMode: 'preserve' }).blocks.map(block => 'text' in block ? block.text : '').filter(Boolean).join('\n\n');
    expect(await readFile(join(control.root, 'exports/正文/第十章.txt'), 'utf8')).toBe(expected);
    expect(await readFile(join(control.root, '正文/第十章.md'), 'utf8')).toBe(source);
    expect(panel.messages).toContainEqual({ command: 'batchExport.done', success: 2, failed: 0 }); expect(control.errors).toEqual([]);
  });
  it.each(['../outside.md', '/abs.md', 'C:\\outside.md', 'file:///outside.md', '正文//chapter.md', 'novel-helper/private.md'])(
    'rejects unlisted or escaping selection %s before writing', async path => {
      await put('正文.md', '原文'); const { run } = await fixture(); await run([path]);
      expect(await readdir(join(control.root, 'exports'))).toEqual([]); expect(control.errors).toHaveLength(1);
    });
  it('rejects flat-name collisions and selected source overwrites before any writes', async () => {
    await put('A/chapter.md', 'A'); await put('B/chapter.md', 'B');
    const { run } = await fixture(); await run(['A/chapter.md', 'B/chapter.md'], { keepStructure: false });
    expect(control.errors.at(-1)).toContain('输出重名'); expect(await readdir(join(control.root, 'exports'))).toEqual([]);
    await put('original.txt', '保留');
    control.pick.mockResolvedValueOnce(Uri.file(control.root));
    await control.panels[0]!.receive({ command: 'batchExport.ready' }); await run(['original.txt']);
    expect(control.errors.at(-1)).toContain('覆盖所选原章节'); expect(await readFile(join(control.root, 'original.txt'), 'utf8')).toBe('保留');
  });
  it('requires overwrite confirmation and rejects changes that arrive during confirmation', async () => {
    await put('chapter.md', '新正文'); await put('exports/chapter.txt', '原导出'); const { run, panel } = await fixture();
    await run(['chapter.md']); expect(await readFile(join(control.root, 'exports/chapter.txt'), 'utf8')).toBe('原导出');
    control.warning.mockImplementationOnce(async () => { await put('exports/chapter.txt', '外部新版本'); return '覆盖'; });
    await run(['chapter.md']); expect(await readFile(join(control.root, 'exports/chapter.txt'), 'utf8')).toBe('外部新版本');
    expect(panel.messages).toContainEqual({ command: 'batchExport.done', success: 0, failed: 1 });
    control.warning.mockResolvedValueOnce('覆盖'); await run(['chapter.md']);
    expect(await readFile(join(control.root, 'exports/chapter.txt'), 'utf8')).toBe('新正文');
  });
  it('protects dirty targets and reports per-file failure while continuing remaining chapters', async () => {
    await put('one.md', '一'); await put('two.md', '二'); await put('exports/one.txt', 'old');
    control.documents = [{ uri: Uri.file(join(control.root, 'exports/one.txt')), isDirty: true } as vscode.TextDocument]; control.warning.mockResolvedValue('覆盖');
    const { run, panel } = await fixture(); await run(['one.md', 'two.md']);
    expect(await readFile(join(control.root, 'exports/one.txt'), 'utf8')).toBe('old'); expect(await readFile(join(control.root, 'exports/two.txt'), 'utf8')).toBe('二');
    expect(panel.messages).toContainEqual({ command: 'batchExport.done', success: 1, failed: 1 });
  });
  it('exposes platform formats and rejects unavailable compilers or forged directory paths', async () => {
    await put('chapter.md', '正文'); const { run, panel } = await fixture();
    expect(panel.messages).toContainEqual({ command: 'batchExport.capabilities', formats: ['txt'] });
    await run(['chapter.md'], { format: 'pdf' }); await run(['chapter.md'], { outputDir: control.root });
    expect(control.errors).toHaveLength(2); expect(await readdir(join(control.root, 'exports'))).toEqual([]);
  });
  it('uses the same native compiler hook with original title and metadata', async () => {
    await put('chapter.md', '&Def Title=原标题\n# 章节\n\n正文'); const compile = vi.fn().mockResolvedValue(undefined);
    const { run } = await fixture({ formats: ['txt', 'pdf'], compile }); await run(['chapter.md'], { format: 'pdf', template: 'sample' });
    expect(compile).toHaveBeenCalledOnce(); const input = compile.mock.calls[0]![0] as { context: { meta: Record<string, unknown> }; output: vscode.Uri };
    expect(input.context.meta.filename).toBe('chapter'); expect(input.output.fsPath).toBe(join(control.root, 'exports/chapter.pdf'));
  });
  it.each(['unload', 'close'] as const)('does not write or emit success after %s during a delayed source read', async action => {
    await put('chapter.md', '正文'); const { run, panel } = await fixture();
    let release!: () => void, start!: () => void; const started = new Promise<void>(resolve => { start = resolve; });
    control.beforeRead = async file => { if (file === join(control.root, 'chapter.md')) { start(); await new Promise<void>(resolve => { release = resolve; }); } };
    const pending = run(['chapter.md']); await started;
    if (action === 'unload') control.subs.reverse().forEach(item => item.dispose());
    else {
      panel.dispose(); await control.commands.get('andrea.batchExport.open')!();
      await control.panels.at(-1)!.receive({ command: 'batchExport.ready' });
    }
    release(); await pending; expect(await readdir(join(control.root, 'exports'))).toEqual([]);
    expect(panel.messages.some(item => item.command === 'batchExport.done')).toBe(false);
    expect(control.errors).toEqual([]);
    expect(control.panels.at(-1)!.messages.some(item => item.command === 'batchExport.error')).toBe(false);
  });
  it('ignores duplicate execution while a batch is awaiting I/O', async () => {
    await put('chapter.md', '正文'); const { run, panel } = await fixture();
    let release!: () => void, start!: () => void; const started = new Promise<void>(resolve => { start = resolve; });
    control.beforeRead = async file => { if (file === join(control.root, 'chapter.md')) { start(); await new Promise<void>(resolve => { release = resolve; }); } };
    const pending = run(['chapter.md']); await started; await run(['chapter.md']); release(); await pending;
    expect(panel.messages.filter(item => item.command === 'batchExport.done')).toHaveLength(1);
  });
  it('checks the host byte and file-count limits', async () => {
    await put('chapter.md', '超过字节限制'); const { run, panel } = await fixture({ maxFileBytes: 2 }); await run(['chapter.md']);
    expect(panel.messages).toContainEqual({ command: 'batchExport.done', success: 0, failed: 1 });
    expect(await readdir(join(control.root, 'exports'))).toEqual([]);
  });
});
