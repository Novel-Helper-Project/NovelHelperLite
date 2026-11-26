/* eslint-disable @typescript-eslint/unbound-method -- Assertions inspect mock editor methods. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { Position, Range } from '@anh/compat-core';
import { ProjectConfigLinter } from '../../andrea-novel-helper/src/projectConfig/projectConfigLinter';
import { ProjectConfigDecorator } from '../../andrea-novel-helper/src/projectConfig/projectConfigDecorator';
import { ProjectConfigCompletionProvider } from '../../andrea-novel-helper/src/projectConfig/projectConfigCompletionProvider';
import { ProjectKeywordConfigJson5Linter, ProjectKeywordConfigJson5CompletionProvider } from '../../andrea-novel-helper/src/projectConfig/projectKeywordConfigJson5';
import { CancellationTokenSource } from '../src/services/codeRuntimePrimitives';

const state = vi.hoisted(() => ({
  root: '/book', documents: [] as vscode.TextDocument[], editors: [] as vscode.TextEditor[],
  events: new Map<string, { event: vscode.Event<unknown>; fire(value: unknown): void }>(),
  collections: new Map<string, { values: Map<string, readonly vscode.Diagnostic[]>; disposed: boolean }>(),
  decorations: [] as { options: vscode.DecorationRenderOptions; disposed: boolean }[],
  stat: vi.fn<(uri: vscode.Uri) => Promise<vscode.FileStat>>(),
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const primitives = await import('../src/services/codeRuntimePrimitives');
  class Uri {
    readonly scheme = 'file'; readonly authority = '';
    constructor(readonly path: string) {}
    get fsPath() { return this.path; }
    toString() { return `file://${this.path}`; }
    static file(path: string) { return new Uri(path); }
    static parse(path: string) { return new Uri(path.replace(/^file:\/\//, '')); }
    static joinPath(uri: Uri, path: string) { return new Uri(`${uri.path}/${path}`); }
  }
  const event = (name: string) => (listener: (event: unknown) => void) => {
    let emitter = state.events.get(name);
    if (!emitter) { emitter = new core.EventEmitter<unknown>(); state.events.set(name, emitter); }
    return emitter.event(listener);
  };
  class FileSystemError extends Error { constructor(readonly code: string) { super(code); } static FileNotFound() { return new FileSystemError('FileNotFound'); } }
  return {
    ...core, ...primitives, Uri, FileType: { File: 1, Directory: 2 }, FileSystemError,
    workspace: {
      get workspaceFolders() { return state.root ? [{ uri: Uri.file(state.root) }] : []; },
      get textDocuments() { return state.documents; },
      getWorkspaceFolder: (uri: Uri) => state.root && uri.path.startsWith(state.root + '/') ? { uri: Uri.file(state.root) } : undefined,
      fs: { stat: state.stat },
      onDidOpenTextDocument: event('open'), onDidChangeTextDocument: event('change'), onDidCloseTextDocument: event('close'), onDidChangeWorkspaceFolders: event('workspace'),
    },
    window: {
      get visibleTextEditors() { return state.editors; },
      onDidChangeActiveTextEditor: event('active'), onDidChangeVisibleTextEditors: event('visible'),
      createTextEditorDecorationType: (options: vscode.DecorationRenderOptions) => {
        const value = { options, disposed: false, dispose() { value.disposed = true; } }; state.decorations.push(value); return value;
      },
    },
    languages: { createDiagnosticCollection: (name: string) => {
      const value = { values: new Map<string, readonly vscode.Diagnostic[]>(), disposed: false }; state.collections.set(name, value);
      return { name, set: (uri: Uri, diagnostics: vscode.Diagnostic[]) => { if (!value.disposed) value.values.set(uri.toString(), diagnostics); },
        delete: (uri: Uri) => value.values.delete(uri.toString()), clear: () => value.values.clear(), dispose: () => { value.disposed = true; value.values.clear(); } };
    } },
  };
});
let subscriptions: vscode.Disposable[];
const context = () => ({ subscriptions } as vscode.ExtensionContext);
const fire = (name: string, value?: unknown) => state.events.get(name)?.fire(value);
const diagnostics = (document: vscode.TextDocument, name = 'anhproject') => state.collections.get(name)?.values.get(document.uri.toString()) ?? [];
const valid = (cover = 'cover.png') => `# 原工程\r\n\r\n## 项目名称\r\n我的小说\r\n## 项目描述\r\n手机与桌面接续\r\n## 作者\r\n作者\r\n## 项目UUID\r\n12345678-1234-4123-8123-123456789012\r\n## 标签\r\n// 注释\r\n奇幻, 冒险\r\n## 封面\r\n![封面](${cover})\r\n`;
function fixture(initial: string, path = '/book/anhproject.md') {
  let text = initial, version = 1, closed = false;
  const lines = () => text.split(/\r?\n/);
  const position = (offset: number) => { const before = text.slice(0, Math.max(0, Math.min(offset, text.length))).split('\n'); return new Position(before.length - 1, before.at(-1)!.replace(/\r$/, '').length); };
  const validatePosition = (p: vscode.Position) => { const line = Math.max(0, Math.min(p.line, lines().length - 1)); return new Position(line, Math.min(p.character, lines()[line]!.length)); };
  const doc = { uri: { path, scheme: 'file', toString: () => `file://${path}` }, fileName: path, languageId: path.endsWith('.md') ? 'markdown' : 'json5',
    get version() { return version; }, get isClosed() { return closed; }, get lineCount() { return lines().length; },
    getText: () => text, lineAt: (p: number | vscode.Position) => ({ text: lines()[typeof p === 'number' ? p : p.line] }), positionAt: position,
    validateRange: (range: vscode.Range) => new Range(validatePosition(range.start), validatePosition(range.end)),
  } as unknown as vscode.TextDocument;
  state.documents.push(doc);
  return { doc, change: (value: string) => { text = value; version++; fire('change', { document: doc }); }, close: () => { closed = true; state.documents.splice(state.documents.indexOf(doc), 1); fire('close', doc); } };
}
const deferred = <T>() => { let resolve!: (value: T) => void; return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) }; };
beforeEach(() => {
  subscriptions = []; state.root = '/book'; state.documents = []; state.editors = []; state.events.clear(); state.collections.clear(); state.decorations = [];
  state.stat.mockReset().mockResolvedValue({ type: 1, ctime: 0, mtime: 0, size: 2 });
});
afterEach(() => { for (const value of [...subscriptions].reverse()) value.dispose(); vi.useRealTimers(); });

describe('Code project Markdown validation and heading decorations', () => {
  it('reads the original CRLF format, keyword aliases and comment tags without rewriting anything', async () => {
    const source = valid() + '\r\n## 术语文件关键词\r\n魔法；装备\r\n', { doc } = fixture(source);
    const linter = new ProjectConfigLinter(context());
    const result = await linter.validateDocument(doc);
    expect(result?.isValid).toBe(true); expect(result?.sectionStatus.get('术语文件关键词')).toBe(true);
    expect(diagnostics(doc)).toEqual([]); expect(doc.getText()).toBe(source);
    expect(state.stat).toHaveBeenCalledWith(expect.objectContaining({ path: '/book/cover.png' }));
  });
  it('reports original required sections, UUID, tags and unknown sections with valid document ranges', async () => {
    const { doc } = fixture('## 项目UUID\n错误\n## 标签\n// 只有注释\n## 作者自定义\n保留内容');
    const linter = new ProjectConfigLinter(context()); await linter.validateDocument(doc);
    expect(diagnostics(doc).map(item => item.code)).toEqual(expect.arrayContaining(['missing-required-section', 'invalid-uuid-format', 'invalid-tags-format', 'unknown-section']));
    expect(diagnostics(doc).every(item => item.range.end.line < doc.lineCount)).toBe(true);
  });
  it('distinguishes missing cover files from unavailable resources and skips remote cover requests', async () => {
    const vscode = await import('vscode');
    const document = fixture(valid()).doc, linter = new ProjectConfigLinter(context());
    state.stat.mockRejectedValue(vscode.FileSystemError.FileNotFound()); await linter.validateDocument(document);
    expect(diagnostics(document)).toContainEqual(expect.objectContaining({ code: 'cover-file-not-found', severity: 0 }));
    state.stat.mockRejectedValue(new Error('permission')); await linter.validateDocument(document);
    expect(diagnostics(document)).toContainEqual(expect.objectContaining({ code: 'cover-file-check-error', severity: 1 }));
    const remote = fixture(valid('https://example.com/cover.jpg')).doc; state.stat.mockClear();
    expect((await linter.validateDocument(remote))?.isValid).toBe(true); expect(state.stat).not.toHaveBeenCalled();
  });
  it.each(['edit', 'close', 'workspace', 'dispose'])('cannot publish a pending cover result after %s', async reason => {
    const pending = deferred<vscode.FileStat>(); state.stat.mockReturnValue(pending.promise);
    const source = fixture(valid()), linter = new ProjectConfigLinter(context());
    const result = linter.validateDocument(source.doc);
    await vi.waitFor(() => expect(state.stat).toHaveBeenCalled());
    if (reason === 'edit') source.change('## 项目名称\n新内容');
    if (reason === 'close') source.close();
    if (reason === 'workspace') { state.root = '/other'; fire('workspace'); state.root = '/book'; fire('workspace'); }
    if (reason === 'dispose') linter.dispose();
    pending.resolve({ type: 1, ctime: 0, mtime: 0, size: 2 });
    expect(await result).toBeUndefined();
    if (reason !== 'workspace') expect(diagnostics(source.doc)).toEqual([]);
  });
  it('debounces per document, updates every visible split, and clears stale heading marks immediately', async () => {
    vi.useFakeTimers(); const source = fixture(valid()), linter = new ProjectConfigLinter(context());
    const first = { document: source.doc, setDecorations: vi.fn() } as unknown as vscode.TextEditor;
    const second = { document: source.doc, setDecorations: vi.fn() } as unknown as vscode.TextEditor;
    state.editors = [first, second]; const decorator = new ProjectConfigDecorator(context(), linter);
    await linter.validateDocument(source.doc);
    expect(first.setDecorations).toHaveBeenCalledWith(state.decorations[0], expect.arrayContaining([new Range(2, 7, 2, 7)]));
    expect(second.setDecorations).toHaveBeenCalledWith(state.decorations[0], expect.any(Array));
    source.change('## 项目UUID\n错');
    expect(first.setDecorations).toHaveBeenLastCalledWith(state.decorations[1], []);
    await vi.advanceTimersByTimeAsync(500);
    expect(diagnostics(source.doc).some(item => item.code === 'invalid-uuid-format')).toBe(true);
    expect(first.setDecorations).toHaveBeenLastCalledWith(state.decorations[1], [new Range(0, 9, 0, 9)]);
    decorator.dispose(); linter.dispose();
    expect(state.decorations.every(item => item.disposed)).toBe(true);
    source.change(valid()); await vi.advanceTimersByTimeAsync(1000); expect(diagnostics(source.doc)).toEqual([]);
  });
  it('removes old diagnostics immediately while the edited document waits for validation', async () => {
    vi.useFakeTimers();
    const source = fixture('## 项目UUID\n错误'), linter = new ProjectConfigLinter(context());
    await linter.validateDocument(source.doc);
    expect(diagnostics(source.doc).length).toBeGreaterThan(0);
    source.change(valid());
    expect(diagnostics(source.doc)).toEqual([]);
    expect(linter.getResult(source.doc)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(500);
    expect(linter.getResult(source.doc)?.isValid).toBe(true);
  });
  it('keeps a reopened document at the same URI independent of a pending closed document', async () => {
    const pending = deferred<vscode.FileStat>(); state.stat.mockReturnValue(pending.promise);
    const previous = fixture(valid('old.png')), linter = new ProjectConfigLinter(context());
    const oldResult = linter.validateDocument(previous.doc);
    await vi.waitFor(() => expect(state.stat).toHaveBeenCalled());
    previous.close();
    const current = fixture(valid('https://example.com/new.png'));
    expect((await linter.validateDocument(current.doc))?.isValid).toBe(true);
    const vscode = await import('vscode');
    pending.resolve({ type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 });
    expect(await oldResult).toBeUndefined();
    expect(linter.getResult(current.doc)?.isValid).toBe(true);
    expect(diagnostics(current.doc)).toEqual([]);
  });
  it('ignores similarly named files and files outside the current workspace', async () => {
    const wrong = fixture('', '/book/myanhproject.md'), external = fixture('', '/other/anhproject.md');
    const linter = new ProjectConfigLinter(context());
    expect(await linter.validateDocument(wrong.doc)).toBeUndefined(); expect(await linter.validateDocument(external.doc)).toBeUndefined();
    expect(state.collections.get('anhproject')?.values.size).toBe(0);
  });
});

describe('Code JSON5 project definitions, resources and completion', () => {
  it('validates original includes and keywords, preserves unknown data, and shares original completion snippets', async () => {
    const text = '// Code comment\n{characterFileKeywords:"角色，人物", rolesFile:"roles.ojson5", includes:[{path:"资料/**/*.md",kind:"role",recursive:false}],future:{keep:true}}';
    const { doc } = fixture(text, '/book/project-config.json5'), linter = new ProjectKeywordConfigJson5Linter(context());
    const result = await linter.validateDocument(doc);
    expect(result).toEqual([expect.objectContaining({ message: '未知配置项: future', severity: 1 })]);
    expect(doc.getText()).toBe(text);
    const completions = new ProjectKeywordConfigJson5CompletionProvider().provideCompletionItems(doc) as vscode.CompletionItem[];
    expect(completions.map(item => item.label)).toEqual(expect.arrayContaining(['rolesFile', 'characterFileKeywords', 'includes', 'resourceDiscovery', 'extendedLookupKeyPrefixes']));
    expect((completions.find(item => item.label === 'includes')!.insertText as vscode.SnippetString).value).toContain("kind: 'role'");
  });
  it('reports malformed JSON5, root arrays, invalid extra field types and cross-platform include escapes', async () => {
    const source = fixture('{', '/book/project-config.json5'), linter = new ProjectKeywordConfigJson5Linter(context());
    expect((await linter.validateDocument(source.doc))?.[0]?.message).toContain('解析失败');
    source.change('[]'); expect((await linter.validateDocument(source.doc))?.[0]?.message).toContain('顶层必须是对象');
    source.change("{rolesFile:4,defaultRoleLookupKeys:[3],resourceDiscovery:'bad',includes:['C:/outside.md','../outside.md','.',{path:'ok',kind:'bad',recursive:3}],excludes:3,characterFileKeywords:['',3]}");
    const diagnostics = await linter.validateDocument(source.doc);
    expect(diagnostics?.map(item => item.message)).toEqual(expect.arrayContaining([
      'rolesFile 必须是字符串', 'defaultRoleLookupKeys 必须是字符串数组', 'resourceDiscovery 必须是 marker、explicit 或 all',
      'includes[0].path 必须是工作区内的相对路径', 'includes[1].path 必须是工作区内的相对路径', 'includes[2].path 不能直接包含工作区根目录',
      'includes[3].kind 类型无效', 'includes[3].recursive 必须是布尔值', 'characterFileKeywords[1] 必须是字符串',
    ]));
  });
  it('uses original Markdown section completion and replacement range', () => {
    const { doc } = fixture('##'), token = new CancellationTokenSource();
    const result = new ProjectConfigCompletionProvider().provideCompletionItems(doc, new Position(0, 2), token.token, { triggerKind: 0, triggerCharacter: undefined }) as vscode.CompletionList;
    expect(result.items.map(item => item.label)).toEqual(expect.arrayContaining(['项目UUID', '角色文件关键词', '正则文件关键词']));
    expect(result.items.find(item => item.label === '项目UUID')?.filterText).toBe('##项目UUID');
    expect(result.items[0]!.range).toEqual(new Range(0, 0, 0, 2)); token.dispose();
  });
  it('clears diagnostic ownership and does not revive on edits after disposal', async () => {
    const source = fixture('{', '/book/project-config.json5'), linter = new ProjectKeywordConfigJson5Linter(context());
    await linter.validateDocument(source.doc); expect(diagnostics(source.doc, 'anhproject-keyword-config').length).toBe(1);
    linter.dispose(); source.change('{rolesFile:4}'); await Promise.resolve();
    expect(diagnostics(source.doc, 'anhproject-keyword-config')).toEqual([]);
  });
});
