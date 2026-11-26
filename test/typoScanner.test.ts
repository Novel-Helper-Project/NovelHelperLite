/* eslint-disable @typescript-eslint/require-await -- Async Code test host and inspection of mock members. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, mkdir, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as vscode from 'vscode';
const state = vi.hoisted(() => ({
  root: '', config: {} as Record<string, unknown>, live: true, subs: [] as vscode.Disposable[], commands: new Map<string, (...args: unknown[]) => unknown>(),
  docs: [] as vscode.TextDocument[], editor: undefined as vscode.TextEditor | undefined, editors: [] as vscode.TextEditor[], diagnostics: new Map<string, readonly vscode.Diagnostic[]>(),
  changed: new Set<(event: vscode.TextDocumentChangeEvent) => void>(), closed: new Set<(doc: vscode.TextDocument) => void>(), opened: new Set<(doc: vscode.TextDocument) => void>(),
  configs: new Set<(event: vscode.ConfigurationChangeEvent) => void>(), roots: new Set<() => void>(), visible: new Set<() => void>(), active: new Set<() => void>(),
  errors: [] as string[], decorations: [] as { ranges: readonly vscode.Range[]; view: number }[],
}));
vi.mock('../src/services/codeApi', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Position, Range } = await import('@anh/compat-core');
  const event = <T>(listeners: Set<(value: T) => void>, listener: (value: T) => void) => { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; };
  const found = async <T>(task: () => Promise<T>) => { try { return await task(); } catch (error) { if ((error as { code?: string }).code === 'ENOENT') throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); throw error; } };
  return {
    Position, Range, Uri: URI, Disposable: class { constructor(public dispose: () => void) {} },
    Diagnostic: class { constructor(public range: vscode.Range, public message: string, public severity: number) {} }, DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    StatusBarAlignment: { Left: 1 }, OverviewRulerLane: { Right: 4 },
    commands: { registerCommand: (name: string, run: (...args: unknown[]) => unknown) => { state.commands.set(name, run); return { dispose() { state.commands.delete(name); } }; } },
    languages: { createDiagnosticCollection: () => ({ set: (uri: vscode.Uri, diagnostics: readonly vscode.Diagnostic[]) => state.diagnostics.set(uri.toString(), diagnostics), delete: (uri: vscode.Uri) => state.diagnostics.delete(uri.toString()), clear: () => state.diagnostics.clear(), dispose: () => state.diagnostics.clear() }) },
    workspace: {
      get textDocuments() { return state.docs; },
      getWorkspaceFolder: () => ({ uri: URI.file(state.root) }),
      getConfiguration: (section: string) => ({ get: (key: string, fallback: unknown) => state.config[section === 'AndreaNovelHelper.timeStats' ? `timeStats.${key}` : key] ?? fallback }),
      onDidOpenTextDocument: (run: (value: vscode.TextDocument) => void) => event(state.opened, run), onDidCloseTextDocument: (run: (value: vscode.TextDocument) => void) => event(state.closed, run),
      onDidChangeTextDocument: (run: (value: vscode.TextDocumentChangeEvent) => void) => event(state.changed, run), onDidChangeConfiguration: (run: (value: vscode.ConfigurationChangeEvent) => void) => event(state.configs, run),
      onDidChangeWorkspaceFolders: (run: () => void) => event(state.roots, run),
      fs: { readFile: (uri: vscode.Uri) => found(() => readFile(uri.fsPath)), stat: (uri: vscode.Uri) => found(async () => ({ mtime: (await stat(uri.fsPath)).mtimeMs })),
        createDirectory: (uri: vscode.Uri) => mkdir(uri.fsPath, { recursive: true }), writeFile: (uri: vscode.Uri, bytes: Uint8Array) => writeFile(uri.fsPath, bytes),
      },
    },
    window: {
      get activeTextEditor() { return state.editor; }, get visibleTextEditors() { return state.editors; },
      showInformationMessage: vi.fn(), showErrorMessage: (message: string) => state.errors.push(message),
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }), createTextEditorDecorationType: () => ({ dispose() {} }),
      onDidChangeActiveTextEditor: (run: () => void) => event(state.active, run), onDidChangeVisibleTextEditors: (run: () => void) => event(state.visible, run),
    },
  };
});
import { Position, Range } from '@anh/compat-core';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { registerPortableTypoService, createPortableTypoStores, splitIntoParagraphs, computeBestOffset, paragraphResults, diagnosticForTypo, type TypoServiceHost, type TypoRoleOccurrences, type TypoApiResult, type TypoDocumentData } from '@anh/compat-core/client-llm';
function document(text: string) {
  const model = { text, version: 1, isClosed: false, uri: URI.file(join(state.root, '正文.md')), languageId: 'markdown',
    getText(range?: vscode.Range) { return range ? model.text.slice(offset(range.start), offset(range.end)) : model.text; },
    positionAt(value: number) { const before = model.text.slice(0, value).split('\n'); return new Position(before.length - 1, before.at(-1)!.length); },
  };
  const offset = (position: vscode.Position) => model.text.split('\n').slice(0, position.line).reduce((size, line) => size + line.length + 1, 0) + position.character;
  const source = model as unknown as vscode.TextDocument; state.docs = [source];
  const view = (index: number) => ({ document: source, setDecorations: (_kind: unknown, ranges: readonly vscode.Range[]) => { state.decorations.push({ view: index, ranges }); } }) as unknown as vscode.TextEditor;
  state.editor = view(1); state.editors = [state.editor]; return { model, source, view };
}
function setup(text = '附进。\r\n\r\n下一段。', extra: Partial<TypoServiceHost> = {}) {
  const fixture = document(text), stores = createPortableTypoStores({ getUuid: async () => 'code-original-uuid', isCurrent: () => state.live });
  const detect = vi.fn<TypoServiceHost['detect']>().mockImplementation(async texts => texts.map((source, index) => ({ index, source, target: source.replace('附进', '附近'), errors: source.includes('附进') ? [['附进', '附近', source.indexOf('附进')]] : [] })));
  const host: TypoServiceHost = { isCurrent: () => state.live, detect, roles: async () => undefined, getUuid: async () => 'code-original-uuid', openStore: source => stores.open(source), ...extra };
  const service = registerPortableTypoService({ subscriptions: state.subs } as vscode.ExtensionContext, host);
  return { ...fixture, service, detect, stores, path: join(state.root, 'novel-helper/typo/data/code-original-uuid.json') };
}
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const tick = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
beforeEach(async () => {
  state.root = URI.file(await mkdtemp(join(tmpdir(), 'anh-typo-'))).fsPath; state.live = true; state.config = { 'typo.enabled': true, 'typo.autoIdentifyOnOpen': false, 'typo.autoScanOnChange': false, 'typo.persistence.enabled': true, 'typo.persistence.autoCleanup': false };
  state.errors = []; state.decorations = []; state.subs = [];
});
afterEach(async () => {
  state.subs.reverse().forEach(item => item.dispose()); await rm(state.root, { recursive: true, force: true });
  expect(state.commands.size).toBe(0); expect(state.changed.size).toBe(0); expect(state.visible.size).toBe(0); expect(state.configs.size).toBe(0);
});

describe('original Code typo rules and real portable scan/cache lifecycle', () => {
  it('keeps original LF/CRLF paragraph boundaries, UTF-16 positions and exact offset hints', () => {
    for (const eol of ['\n', '\r\n']) {
      const text = `🌙附进。${eol}仍在同段。${eol}${eol}附进。`, pieces = splitIntoParagraphs(text);
      expect(pieces).toHaveLength(2); expect(pieces[0]!.text).toBe(`🌙附进。${eol}仍在同段。${eol}`); expect(text.slice(pieces[1]!.startOffset)).toBe('附进。');
      const result = paragraphResults(pieces, [{ index: 0, source: '🌙附进。', target: '🌙附近。', errors: [['附进', '附近', 2]] }]); expect(result.get(pieces[0]!.hash)!.errors[0]!.offset).toBe(2);
    }
    expect(computeBestOffset('附进附进', '附进', '附近', undefined, 2)).toBe(2); expect(computeBestOffset('原文', '', 'x')).toBeNull();
  });
  it('rejects approximate substitutions, invalid tuples and duplicate partial corrections', () => {
    const group = splitIntoParagraphs('附进。'); const value = { index: 0, source: '附进。', target: '附近。', errors: [['附进', '附近', 0], ['附进', '附近', 0], ['错误', '正确', 0]] } as TypoApiResult;
    expect(paragraphResults(group, [value]).get(group[0]!.hash)!.errors).toHaveLength(1);
  });
  it.each(['roleNameExact', 'regexContain', 'nonSensitiveIntersect'] as const)('preserves original %s suppression and LLM override', mode => {
    const { source } = document('附进。'), p = splitIntoParagraphs(source.getText())[0]!, error = { wrong: '附进', correct: '附近', offset: 0, length: 2 };
    const roles: TypoRoleOccurrences = new Map([[{ name: '附进', type: mode === 'regexContain' ? '正则表达式' : '角色' }, [new Range(0, 0, 0, 3)]]]);
    state.config['typo.suppressRolesMode'] = mode;
    expect(diagnosticForTypo(source, p, error, roles)).toBeUndefined();
    state.config['typo.mode'] = 'llm';
    expect(diagnosticForTypo(source, p, error, roles)).toMatchObject({ message: '错别字: 附进 → 附近' });
  });
  it('awaits original manual command, applies actual diagnostics and writes original UUID JSON format', async () => {
    const { source, path, detect } = setup(); await state.commands.get('andrea.typo.scanDocument')!();
    const diagnostic = state.diagnostics.get(source.uri.toString())![0]! as vscode.Diagnostic & { anhFixs: string[]; anhSensitiveWord: string };
    expect(diagnostic).toMatchObject({ message: '错别字: 附进 → 附近', anhFixs: ['附近'], anhSensitiveWord: '附进', source: 'AndreaNovelHelper Typo' });
    expect(diagnostic.range).toEqual(new Range(0, 0, 0, 2));
    const stored = JSON.parse(await readFile(path, 'utf8')) as TypoDocumentData; expect(stored).toMatchObject({ version: '1.0', docUuid: 'code-original-uuid' }); expect(Object.keys(stored.paragraphResults)).toHaveLength(2);
    expect(detect.mock.calls[0]![1]).toMatchObject({ docUuid: 'code-original-uuid', signal: expect.any(AbortSignal) as unknown });
  });
  it('caches clean paragraphs as well as corrections and forced rescan removes corrected errors', async () => {
    const { source, detect, path } = setup(); await state.commands.get('andrea.typo.scanDocument')!(); expect(detect).toHaveBeenCalledOnce(); await state.commands.get('andrea.typo.scanDocument')!(); expect(detect).toHaveBeenCalledOnce();
    detect.mockResolvedValue([]); await state.commands.get('andrea.typo.rescanCurrentFile')!(); expect(detect).toHaveBeenCalledTimes(2); expect(state.diagnostics.get(source.uri.toString())).toEqual([]);
    const data = JSON.parse(await readFile(path, 'utf8')) as TypoDocumentData; expect(Object.values(data.paragraphResults).every(result => result.errors.length === 0)).toBe(true);
  });
  it('reopens the original cache without another request and preserves source snapshots', async () => {
    const first = setup(); await first.service.scan(first.source); state.subs.reverse().forEach(item => item.dispose()); state.subs = [];
    const second = setup(); await second.service.scan(second.source); expect(second.detect).not.toHaveBeenCalled(); expect(state.diagnostics.get(second.source.uri.toString())).toHaveLength(1);
  });
  it.each(['edit', 'close', 'stop', 'workspace', 'unload'] as const)('never publishes a late response after %s', async kind => {
    const gate = deferred<(TypoApiResult | null)[]>(), entered = deferred<void>(); let signal: AbortSignal | undefined;
    const fixture = setup('附进。', { detect: async (_texts, ctx) => { signal = ctx.signal; entered.resolve(); return gate.promise; } });
    const operation = fixture.service.scan(fixture.source); await entered.promise;
    if (kind === 'edit') { fixture.model.text = '手机新灵感'; fixture.model.version++; state.changed.forEach(listener => listener({ document: fixture.source } as vscode.TextDocumentChangeEvent)); }
    else if (kind === 'close') { fixture.model.isClosed = true; state.closed.forEach(listener => listener(fixture.source)); }
    else if (kind === 'stop') fixture.service.abortAll();
    else if (kind === 'workspace') { state.live = false; fixture.service.abortAll(); }
    else state.subs.forEach(item => item.dispose());
    gate.resolve([{ source: '附进。', target: '附近。', errors: [['附进', '附近', 0]] }]); await operation;
    expect(signal!.aborted).toBe(true); expect(state.diagnostics.get(fixture.source.uri.toString()) ?? []).toEqual([]); await expect(readFile(fixture.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('attaches the existing Code UUID when tracking becomes available after the first scan', async () => {
    const tracking = { uuid: undefined as string | undefined };
    const stores = createPortableTypoStores({ getUuid: async () => tracking.uuid });
    const fixture = setup('附进。', { getUuid: async () => tracking.uuid, openStore: doc => stores.open(doc) });
    await fixture.service.scan(fixture.source); await expect(readFile(fixture.path)).rejects.toMatchObject({ code: 'ENOENT' });
    tracking.uuid = 'code-original-uuid'; await fixture.service.scan(fixture.source); expect(fixture.detect).toHaveBeenCalledOnce();
    expect(JSON.parse(await readFile(fixture.path, 'utf8'))).toMatchObject({ docUuid: tracking.uuid });
  });
  it('repaints the same diagnostics on a newly split visible editor', async () => {
    const fixture = setup(); await fixture.service.scan(fixture.source); state.editors.push(fixture.view(2)); state.visible.forEach(listener => listener()); expect(state.decorations.at(-1)).toMatchObject({ view: 2, ranges: [new Range(0, 0, 0, 2)] });
  });
  it('reapplies role suppression from cache in manual mode without issuing a new request', async () => {
    let changed!: () => void;
    const roles = new Map<{ name: string; type: string }, vscode.Range[]>();
    const fixture = setup('附进。', { roles: async () => roles, onDidChangeRoles: listener => { changed = () => listener(undefined); return { dispose() {} }; } });
    await fixture.service.scan(fixture.source); expect(state.diagnostics.get(fixture.source.uri.toString())).toHaveLength(1);
    roles.set({ name: '附进', type: '角色' }, [new Range(0, 0, 0, 2)]); changed(); await tick();
    expect(state.diagnostics.get(fixture.source.uri.toString())).toEqual([]); expect(fixture.detect).toHaveBeenCalledOnce();
    roles.clear(); changed(); await tick(); expect(state.diagnostics.get(fixture.source.uri.toString())).toHaveLength(1); expect(fixture.detect).toHaveBeenCalledOnce();
  });
  it('keeps malformed, future-version, mismatched-UUID and externally updated cache bytes intact', async () => {
    for (const text of ['{broken', '{"version":"2.0","docUuid":"code-original-uuid","paragraphResults":{}}', '{"version":"1.0","docUuid":"other","paragraphResults":{}}']) {
      const fixture = setup(); await mkdir(join(fixture.path, '..'), { recursive: true }); await writeFile(fixture.path, text); await expect(fixture.service.scan(fixture.source)).rejects.toThrow(); expect(await readFile(fixture.path, 'utf8')).toBe(text); expect(fixture.detect).not.toHaveBeenCalled();
      state.subs.reverse().forEach(item => item.dispose()); state.subs = [];
    }
  });
  it('does not overwrite a cache changed by another device during the network request', async () => {
    const gate = deferred<(TypoApiResult | null)[]>(), entered = deferred<void>(); const fixture = setup('附进。', { detect: async () => { entered.resolve(); return gate.promise; } });
    const operation = fixture.service.scan(fixture.source); const rejected = expect(operation).rejects.toThrow('其他设备'); await entered.promise;
    await mkdir(join(fixture.path, '..'), { recursive: true }); await writeFile(fixture.path, 'external future data'); gate.resolve([]); await rejected; expect(await readFile(fixture.path, 'utf8')).toBe('external future data');
  });
  it('discards partial visuals after transport failure without saving a clean scan', async () => {
    const fixture = setup('附进。', { detect: async (_texts, ctx) => { ctx.onPartial?.([{ index: 0, source: '附进。', target: '附近。', errors: [['附进', '附近', 0]] }]); throw new Error('HTTP 503'); } });
    state.config['typo.applyPartialDecorationsImmediately'] = true; await expect(fixture.service.scan(fixture.source)).rejects.toThrow('HTTP 503'); expect(state.diagnostics.get(fixture.source.uri.toString()) ?? []).toEqual([]); await expect(readFile(fixture.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('expires original persisted caches using mtime and original maxAgeDays settings', async () => {
    const first = setup(); await first.service.scan(first.source); await utimes(first.path, new Date(0), new Date(0)); state.subs.reverse().forEach(item => item.dispose()); state.subs = [];
    state.config['typo.persistence.autoCleanup'] = true; const second = setup(); await second.service.scan(second.source); expect(second.detect).toHaveBeenCalledOnce();
  });
  it('honors document group size and bounded concurrency without losing paragraphs', async () => {
    state.config['typo.docGroupSize'] = 1; state.config['typo.docConcurrency'] = 2; let active = 0, max = 0;
    const fixture = setup('一。\n\n二。\n\n三。\n\n四。', { detect: async () => { max = Math.max(max, ++active); await tick(); active--; return []; } }); await fixture.service.scan(fixture.source); expect(max).toBe(2);
    const data = JSON.parse(await readFile(fixture.path, 'utf8')) as TypoDocumentData; expect(Object.keys(data.paragraphResults)).toHaveLength(4);
  });
});
