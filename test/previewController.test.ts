import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { EventEmitter, Disposable } from '@anh/compat-core';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
const host = vi.hoisted(() => ({ active: undefined as vscode.TextDocument | undefined, docs: [] as vscode.TextDocument[], create: vi.fn(), changed: undefined as unknown, activated: undefined as unknown }));
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const changed = new EventEmitter(), activated = new EventEmitter();
  host.changed = changed; host.activated = activated;
  return { EventEmitter, Disposable, Uri: URI, ViewColumn: { Beside: -2 },
    workspace: { get textDocuments() { return host.docs; }, workspaceFolders: [],
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
      onDidChangeTextDocument: changed.event },
    window: { get activeTextEditor() { return host.active ? { document: host.active } : undefined; },
      createWebviewPanel: host.create, onDidChangeTextEditorVisibleRanges: new EventEmitter().event,
      onDidChangeTextEditorSelection: new EventEmitter().event, onDidChangeActiveTextEditor: activated.event,
    },
  };
});
import { PreviewManager, type PreviewPlatform } from '@anh/compat-core/preview-controller';
import type { RoleUsageRangeResult } from '../../andrea-novel-helper/src/utils/portableRoleUsage';
const managers: PreviewManager[] = [];
const contexts: vscode.ExtensionContext[] = [];
function document(name: string, text: string) {
  return { uri: URI.file(`/book/${name}`), fileName: `/book/${name}`, languageId: 'markdown', version: 1, isClosed: false,
    getText: () => text, lineCount: text.split('\n').length,
  } as vscode.TextDocument;
}
function panel() {
  const disposed = new EventEmitter<void>(), changed = new EventEmitter<vscode.WebviewPanelOnDidChangeViewStateEvent>(), received = new EventEmitter<unknown>();
  let closed = false;
  const value = { active: false, title: '',
    webview: { html: '', options: {}, cspSource: 'data: blob:', postMessage: vi.fn(() => Promise.resolve(true)),
      asWebviewUri: (uri: vscode.Uri) => uri, onDidReceiveMessage: received.event },
    onDidDispose: disposed.event, onDidChangeViewState: changed.event,
    reveal: vi.fn(), dispose: () => { if (!closed) { closed = true; disposed.fire(); } },
  };
  return { value: value as unknown as vscode.WebviewPanel, disposed, changed, received, post: value.webview.postMessage };
}
function fixture() {
  const context = { extensionUri: URI.parse('anh-extension://test/'), subscriptions: [], workspaceState: { get: () => undefined, update: vi.fn(() => Promise.resolve()) } } as unknown as vscode.ExtensionContext;
  const platform: PreviewPlatform = { path: { basename: value => value.split('/').at(-1)!, dirname: () => '/book', isAbsolute: value => value.startsWith('/'), resolve: (...values) => values.join('/') },
    bindPreviewSource: vi.fn(() => new Disposable(() => {})), getFonts: vi.fn(() => Promise.resolve(['Font'])),
    readPreviewTemplate: () => '<html>__BODY__<script src="__SCRIPT_URI__"></script></html>', setPanelIcon: () => {}, buildHtml: () => '',
    collectRoleUsageRanges: vi.fn(() => Promise.resolve({ visualSegments: [] } as unknown as RoleUsageRangeResult)),
    emitExportHook: () => Promise.resolve(), renderPlainTextWithProcessor: (_doc, text) => Promise.resolve(text),
  };
  const manager = new PreviewManager(context, platform); managers.push(manager); contexts.push(context);
  return { manager, platform, context };
}
type Internal = { sendFontFamilies(doc: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void>;
  sendRoleHighlights(panel: vscode.WebviewPanel, doc: vscode.TextDocument): Promise<void>;
  panels: Map<string, vscode.WebviewPanel>; lastBlocks: Map<string, unknown>;
};
beforeEach(() => { host.active = undefined; host.docs = []; host.create.mockReset(); vi.useFakeTimers(); });
afterEach(() => { managers.splice(0).forEach(manager => manager.dispose()); contexts.splice(0).forEach(context => context.subscriptions.forEach(value => value.dispose())); vi.useRealTimers(); });
describe('Code original preview controller on portable host', () => {
  it('renders original Markdown, literal replacement tokens, images and bounded pagination fragments', async () => {
    const { manager } = fixture(), view = panel(); host.create.mockReturnValue(view.value);
    const doc = document('a.md', '# 标题\n安娜 $&\n\n' + '原段落'.repeat(100) + '\n\n- 甲\n- 乙\n\n![图](a.png)'); host.active = doc; host.docs = [doc];
    await manager.openPreviewForActiveEditor();
    const html = view.value.webview.html;
    expect(html).toContain('安娜 $&amp;'); expect(html).toContain('data-md-kind="list"'); expect(html).toContain('<img');
    expect(html.match(/data-md-offset=/g)!.length).toBeGreaterThan(2);
    expect(html).not.toContain('__BODY__');
  });
  it('follows a new source, closes every remapped identity and can reopen instead of returning a dead panel', async () => {
    const { manager } = fixture(), first = panel(), second = panel(), a = document('a.md', '第一章'), b = document('b.md', '第二章');
    host.docs = [a,b]; host.active = a; host.create.mockReturnValueOnce(first.value).mockReturnValueOnce(second.value);
    await manager.openPreviewForActiveEditor(); host.active = b;
    (host.activated as EventEmitter<vscode.TextEditor>).fire({ document: b } as vscode.TextEditor);
    expect(first.value.webview.html).toContain('第二章'); first.value.dispose();
    const internal = manager as unknown as Internal;
    expect(internal.panels.size).toBe(0); expect(internal.lastBlocks.size).toBe(0);
    await manager.openPreviewForActiveEditor(); expect(host.create).toHaveBeenCalledTimes(2);
  });
  it('discards late font and highlight results when a panel follows another document', async () => {
    const { manager, platform } = fixture(), view = panel(), a = document('a.md', '甲'), b = document('b.md', '乙');
    host.active = a; host.docs = [a,b]; host.create.mockReturnValue(view.value); await manager.openPreviewForActiveEditor();
    let fonts!: (value: string[]) => void, roles!: (value: RoleUsageRangeResult) => void;
    vi.spyOn(platform, 'getFonts').mockReturnValue(new Promise(resolve => { fonts = resolve; }));
    vi.spyOn(platform, 'collectRoleUsageRanges').mockReturnValue(new Promise(resolve => { roles = resolve; }));
    const internal = manager as unknown as Internal;
    const pending = [internal.sendFontFamilies(a, view.value), internal.sendRoleHighlights(view.value, a)];
    host.active = b; (host.activated as EventEmitter<vscode.TextEditor>).fire({ document: b } as vscode.TextEditor); view.post.mockClear();
    fonts(['Late']); roles({ visualSegments: [] } as unknown as RoleUsageRangeResult); await Promise.all(pending);
    expect(view.post).not.toHaveBeenCalled();
  });
  it('cancels document debounce and avoids reopening or delivering results after extension disposal', async () => {
    const { manager } = fixture(), view = panel(), doc = document('a.md', '原文'); host.active = doc; host.docs = [doc]; host.create.mockReturnValue(view.value);
    await manager.openPreviewForActiveEditor();
    (host.changed as EventEmitter<vscode.TextDocumentChangeEvent>).fire({ document: doc, reason: undefined, contentChanges: [{ range: { start: { line: 0 }, end: { line: 0 } }, text: '变化' }] } as unknown as vscode.TextDocumentChangeEvent);
    manager.dispose(); view.post.mockClear(); await vi.runAllTimersAsync(); await manager.openPreviewForActiveEditor();
    expect(view.post).not.toHaveBeenCalled(); expect(host.create).toHaveBeenCalledOnce();
  });
  it('runs the original Patchouli protocol, follows source ownership and releases the remapped cache', async () => {
    const { manager, platform } = fixture(), view = panel(), next = panel(), a = document('a.md', '第一章 $&'), b = document('b.md', '第二章');
    const bindSource = vi.spyOn(platform, 'bindPreviewSource');
    host.active = a; host.docs = [a,b]; host.create.mockReturnValueOnce(view.value).mockReturnValueOnce(next.value);
    vi.spyOn(platform, 'buildHtml').mockReturnValue('<html>Original Patchouli application</html>');
    manager.openPatchouliPreviewForActiveEditor();
    expect(host.create.mock.calls[0]![0]).toBe('myPreview.patchouli');
    expect(view.value.webview.html).toContain('Original Patchouli');
    view.received.fire({ type: 'patchouliPreviewReady' });
    expect(view.post).toHaveBeenCalledWith(expect.objectContaining({ type: 'docRender', html: expect.stringContaining('第一章 $&amp;') }));
    Object.assign(view.value, { active: true }); view.changed.fire({ webviewPanel: view.value });
    expect(bindSource).toHaveBeenLastCalledWith(a.uri.toString());
    host.active = b; (host.activated as EventEmitter<vscode.TextEditor>).fire({ document: b } as vscode.TextEditor);
    expect(bindSource).toHaveBeenLastCalledWith(b.uri.toString());
    expect(view.post).toHaveBeenCalledWith(expect.objectContaining({ type: 'docRender', html: expect.stringContaining('第二章') }));
    view.value.dispose();
    expect((manager as unknown as Internal).lastBlocks.size).toBe(0);
    manager.openPatchouliPreviewForActiveEditor(); expect(host.create).toHaveBeenCalledTimes(2);
    manager.dispose(); next.post.mockClear(); await vi.runAllTimersAsync(); manager.openPatchouliPreviewForActiveEditor();
    expect(host.create).toHaveBeenCalledTimes(2); expect(next.post).not.toHaveBeenCalled();
  });
});
