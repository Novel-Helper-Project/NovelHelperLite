import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { CODE_EDITOR_CONTRIBUTIONS, CODE_SNIPPET_FILES, normalizeCodeSnippets, matchCodeSnippetPrefix, Position, Selection } from '@anh/compat-core';
import { CodeSnippetRegistry, codeSnippetRegistry, registerExtensionSnippets } from '../src/services/codeSnippetRegistry';
import { executeCodeInsertSnippet } from '../src/services/codeSnippetCommands';
import { registerCodeSnippetCompletions } from '../src/services/codeSnippetCompletions';

const disposables: { dispose(): unknown }[] = [];
afterEach(() => { disposables.splice(0).reverse().forEach(item => item.dispose()); });
const file = (body = '${1:名字}和$1', extra = {}) => ({ path: '.vscode/writing.code-snippets', text: JSON.stringify({ 灵感: { prefix: ['lh', '灵感'], body, scope: 'markdown, plaintext', ...extra } }) });
function editorFixture() {
  const state = { version: 1, path: 'file:///book/正文.md', language: 'markdown', selections: [new Selection(0, 0, 0, 0)] };
  const document = { get uri() { return { toString: () => state.path }; }, get version() { return state.version; }, get languageId() { return state.language; }, isClosed: false,
    lineAt: () => ({ text: 'lh' }) } as unknown as vscode.TextDocument;
  const insert = vi.fn(() => Promise.resolve(true));
  const editor = { document, get selections() { return state.selections; }, insertSnippet: insert } as unknown as vscode.TextEditor;
  return { state, document, editor, insert };
}
function install(read = () => Promise.resolve([file()])) {
  const source = codeSnippetRegistry.register({ id: 'test:workspace', label: 'Code 工程', priority: 20, read }); disposables.push(source); return source;
}

describe('Code snippet files and declarative source lifecycle', () => {
  it('packages the exact original manifest declarations and file bytes with six definitions per language', async () => {
    const sourceManifest = JSON.parse(readFileSync(new URL('../../andrea-novel-helper/package.json', import.meta.url), 'utf8')) as { contributes: { snippets: unknown[] } };
    expect(CODE_EDITOR_CONTRIBUTIONS.snippets).toEqual(sourceManifest.contributes.snippets);
    for (const item of CODE_EDITOR_CONTRIBUTIONS.snippets!) {
      const path = item.path.replace(/^\.\//, '');
      expect(CODE_SNIPPET_FILES[path]).toBe(readFileSync(new URL('../../andrea-novel-helper/' + path, import.meta.url), 'utf8'));
    }
    disposables.push(registerExtensionSnippets('original.anh', { displayName: 'ANH', contributes: CODE_EDITOR_CONTRIBUTIONS }, path => Promise.resolve(CODE_SNIPPET_FILES[path]!)));
    const markdown = await codeSnippetRegistry.list('markdown'), plaintext = await codeSnippetRegistry.list('plaintext');
    expect(markdown).toHaveLength(6); expect(plaintext).toHaveLength(6); expect(await codeSnippetRegistry.list('typescript')).toEqual([]);
    expect(markdown.find(item => item.name === 'Def Title')?.body).toBe('&Def Title = ${1:主标题}');
    expect(plaintext.find(item => item.name === 'Def 分类')?.body).toBe('&Def 分类 = ${1:分类}');
  });
  it('normalizes nested definitions, string/array prefix/body/description, scope and prefixless templates', () => {
    const entries = normalizeCodeSnippets({ 分类: { 多行: { prefix: ['a', 'b', 'a'], body: ['${1:甲}', '$1$0'], description: ['一', '二'], scope: 'markdown, plaintext' } },
      无前缀: { body: '', isFileTemplate: true }, 无效: { body: 1 } });
    expect(entries).toEqual([{ name: '多行', prefixes: ['a', 'b'], body: '${1:甲}\n$1$0', description: '一\n二', scopes: ['markdown', 'plaintext'], isFileTemplate: false },
      { name: '无前缀', prefixes: [''], body: '', description: '', scopes: [], isFileTemplate: true }]);
    expect(normalizeCodeSnippets({ A: { body: 'x', scope: 'javascript' } }, 'markdown')[0]?.scopes).toEqual(['markdown']);
  });
  it('accepts JSONC/BOM/trailing commas, reports malformed files and keeps other definitions available', async () => {
    const registry = new CodeSnippetRegistry(), report = vi.fn();
    registry.register({ id: 'workspace', label: '工程', priority: 20, report, read: () => Promise.resolve([
      { path: 'good.code-snippets', text: '\ufeff{ // 注释\n "正文": {"prefix":"z", "body":["甲", "${1:乙}"],},}' },
      { path: 'bad.code-snippets', text: '{ invalid' },
    ]) });
    expect((await registry.list('markdown'))[0]?.body).toBe('甲\n${1:乙}'); expect(report).toHaveBeenCalledOnce();
  });
  it('prefers workspace over extension snippets and invalidates edited/deleted files without reviving old picker objects', async () => {
    const registry = new CodeSnippetRegistry(); let files = [file()];
    registry.register({ id: 'extension:a', label: 'ANH', priority: 30, read: () => Promise.resolve([file('extension')]) });
    const source = registry.register({ id: 'workspace:a', label: '工程', priority: 20, read: () => Promise.resolve(files) });
    const old = (await registry.list('markdown'))[0]!; expect(old.body).toBe('${1:名字}和$1'); expect(registry.has(old)).toBe(true);
    files = [file('new')]; source.invalidate(); expect(registry.has(old)).toBe(false);
    expect((await registry.list('markdown'))[0]?.body).toBe('new');
    files = []; source.invalidate(); expect((await registry.list('markdown')).map(item => item.body)).toEqual(['extension']);
    source.dispose(); registry.register({ id: 'workspace:a', label: 'new project', priority: 20, read: () => Promise.resolve([file()]) });
    source.dispose(); expect((await registry.list('markdown'))[0]?.sourceLabel).toBe('new project');
    expect(registry.has(old)).toBe(false);
  });
  it('retires a delayed load on disposal and coalesces cache reads while admitting the latest invalidation', async () => {
    const registry = new CodeSnippetRegistry(); let finish!: (files: ReturnType<typeof file>[]) => void;
    const read = vi.fn(() => new Promise<ReturnType<typeof file>[]>(resolve => { finish = resolve; }));
    const source = registry.register({ id: 'workspace', label: '工程', priority: 20, read });
    const a = registry.list('markdown'), b = registry.list('markdown'); expect(read).toHaveBeenCalledOnce();
    source.dispose(); finish([file()]); expect(await a).toEqual([]); expect(await b).toEqual([]);
    let n = 0, release!: (files: ReturnType<typeof file>[]) => void;
    const newer = registry.register({ id: 'workspace', label: '工程2', priority: 20, read: () => ++n === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve([file('latest')]) });
    const loading = registry.list('markdown'); newer.invalidate(); release([file('stale')]);
    expect((await loading)[0]?.body).toBe('latest');
  });
  it('rejects extension paths outside its package and oversized definitions without reading external resources', async () => {
    const read = vi.fn(() => Promise.resolve('{}')), warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    disposables.push(registerExtensionSnippets('bad.extension', { contributes: { snippets: [{ path: '../secret' }] } }, read));
    expect(await codeSnippetRegistry.list('markdown')).toEqual([]); expect(read).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledOnce(); warning.mockRestore();
    const registry = new CodeSnippetRegistry(), report = vi.fn();
    registry.register({ id: 'large', label: 'large', priority: 20, report, read: () => Promise.resolve([{ path: 'large', text: ' '.repeat(1024 * 1024 + 1) }]) });
    expect(await registry.list('markdown')).toEqual([]); expect(report).toHaveBeenCalledOnce();
  });
});

describe('named Code snippet command and completions', () => {
  it('inserts by exact name, language, source order or explicit body using the standard engine', async () => {
    install(); const f = editorFixture(), pick = vi.fn();
    expect(await executeCodeInsertSnippet(f.editor, { name: '灵感' }, () => true, pick)).toBe(true);
    expect(f.insert).toHaveBeenCalledWith(expect.objectContaining({ value: '${1:名字}和$1' }));
    expect(await executeCodeInsertSnippet(f.editor, { name: '灵感', langId: 'javascript' }, () => true, pick)).toBe(false);
    expect(await executeCodeInsertSnippet(f.editor, { snippet: '${1:直接}', name: 'missing' }, () => true, pick)).toBe(true);
    expect(pick).not.toHaveBeenCalled();
  });
  it('offers a no-argument picker with source/description and leaves the document unchanged on cancellation', async () => {
    install(); const f = editorFixture();
    const pick = vi.fn(items => Promise.resolve(items[0]));
    expect(await executeCodeInsertSnippet(f.editor, undefined, () => true, pick)).toBe(true);
    expect(pick.mock.calls[0]?.[0][0]).toMatchObject({ label: '灵感', description: 'Code 工程' });
    expect(await executeCodeInsertSnippet(f.editor, {}, () => true, () => Promise.resolve(undefined))).toBe(false);
    expect(f.insert).toHaveBeenCalledOnce();
  });
  it.each(['revision', 'selection', 'rename', 'workspace', 'source'] as const)('rejects delayed picker insertion after %s changes', async change => {
    const source = install(), f = editorFixture(); let valid = true;
    const pick = vi.fn(items => {
      if (change === 'revision') f.state.version++;
      if (change === 'selection') f.state.selections = [new Selection(0, 1, 0, 1)];
      if (change === 'rename') f.state.path = 'file:///book/moved.md';
      if (change === 'workspace') valid = false;
      if (change === 'source') source.invalidate();
      return Promise.resolve(items[0]);
    });
    expect(await executeCodeInsertSnippet(f.editor, undefined, () => valid, pick)).toBe(false); expect(f.insert).not.toHaveBeenCalled();
  });
  it('matches multiword and punctuation prefixes, cursor suffixes, Chinese and whitespace without eating unrelated text', () => {
    expect(matchCodeSnippetPrefix('&Def Title', '&Def ')).toEqual({ start: 0, end: 5 });
    expect(matchCodeSnippetPrefix('&Def Title', '  &Def Ti', 'tle')).toEqual({ start: 2, end: 12 });
    expect(matchCodeSnippetPrefix('灵感', '灵')).toEqual({ start: 0, end: 1 });
    expect(matchCodeSnippetPrefix('foo', 'notfoo')).toBeUndefined();
    expect(matchCodeSnippetPrefix('foo', '  ')).toEqual({ start: 2, end: 2 });
    expect(matchCodeSnippetPrefix('', '')).toBeUndefined();
  });
  it('offers snippet completion metadata and real SnippetString ranges, without prefixless/file-template or cancelled results', async () => {
    install(() => Promise.resolve([file(), file('template', { isFileTemplate: true })].map((entry, i) => ({ ...entry, path: `${i}.code-snippets` }))));
    let provider!: vscode.CompletionItemProvider;
    const dispose = registerCodeSnippetCompletions({ registerCompletionItemProvider: (_selector, value) => { provider = value; return { dispose() {} }; } });
    const f = editorFixture();
    const result = await provider.provideCompletionItems(f.document, new Position(0, 2), { isCancellationRequested: false } as vscode.CancellationToken, {} as vscode.CompletionContext) as vscode.CompletionItem[];
    expect(result).toHaveLength(1); expect(result[0]).toMatchObject({ label: 'lh', insertText: { value: '${1:名字}和$1' }, range: { start: { character: 0 }, end: { character: 2 } } });
    expect(await provider.provideCompletionItems(f.document, new Position(0, 2), { isCancellationRequested: true } as vscode.CancellationToken, {} as vscode.CompletionContext)).toBeUndefined();
    dispose.dispose();
  });
});
