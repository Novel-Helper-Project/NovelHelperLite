import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { JSDOM } from 'jsdom';
import { readFile, readdir, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Disposable, EventEmitter } from '@anh/compat-core';
type Panel = ReturnType<typeof panel>;
const control = vi.hoisted(() => ({ commands: new Map<string, (...args: unknown[]) => unknown>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(),
  execute: vi.fn(), create: vi.fn(), external: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn(), config: vi.fn(),
  folders: [] as vscode.WorkspaceFolder[], documents: [] as vscode.TextDocument[], disposedThemes: 0,
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const fs = await import('node:fs/promises');
  return {
    Uri: URI, Disposable: core.Disposable, ViewColumn: { Active: -1 }, env: { openExternal: control.external },
    commands: { registerCommand: (id: string, callback: (...args: unknown[]) => unknown) => {
      control.commands.set(id, callback); return new core.Disposable(() => control.commands.delete(id));
    }, executeCommand: control.execute },
    window: { createWebviewPanel: control.create, showErrorMessage: control.error, showInformationMessage: control.info, showWarningMessage: control.warning,
      registerWebviewPanelSerializer: (id: string, serializer: vscode.WebviewPanelSerializer) => {
        control.serializers.set(id, serializer); return new core.Disposable(() => control.serializers.delete(id));
      } },
    workspace: { get workspaceFolders() { return control.folders; }, get textDocuments() { return control.documents; },
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
      onDidChangeConfiguration: control.config,
      fs: { createDirectory: (uri: vscode.Uri) => fs.mkdir(uri.fsPath, { recursive: true }).then(() => undefined),
        writeFile: (uri: vscode.Uri, bytes: Uint8Array) => fs.writeFile(uri.fsPath, bytes) },
    },
  };
});
import { registerPortableGuidePage, registerPortableDocViewerPage, type GuidePageHost } from '../../andrea-novel-helper/src/guide/portableGuidePages';
const code = join(process.cwd(), '../andrea-novel-helper');
let owned: { dispose(): unknown }[] = [], frames: JSDOM[] = [], temporary: string[] = [], views: Panel[] = [];
function panel(type: string) {
  const received = new EventEmitter<unknown>(), disposed = new EventEmitter<void>(), sent: unknown[] = [];
  let stopped = false;
  return { type, title: '', reveal: vi.fn(), get stopped() { return stopped; },
    webview: { html: '', options: {}, cspSource: 'https:',
      asWebviewUri: (uri: vscode.Uri) => URI.parse(`resource://frame/${encodeURIComponent(uri.toString())}`),
      onDidReceiveMessage: received.event, postMessage: (value: unknown) => { sent.push(value); return Promise.resolve(true); },
    }, sent, onDidDispose: disposed.event, emit: (message: unknown) => received.fire(message),
    dispose() { if (!stopped) { stopped = true; disposed.fire(); received.dispose(); disposed.dispose(); } },
  };
}
function context() {
  const subscriptions: vscode.Disposable[] = [];
  const value = { extensionUri: URI.file(code), subscriptions } as unknown as vscode.ExtensionContext;
  owned.push({ dispose: () => { for (const item of [...subscriptions].reverse()) item.dispose(); } }); return value;
}
function host(): GuidePageHost {
  return { readText: path => readFile(join(code, path), 'utf8'), readFile: path => readFile(join(code, path)),
    async listFiles(directory) {
      const items: string[] = [];
      const visit = async (path: string) => { for (const entry of await readdir(join(code, path), { withFileTypes: true })) {
        const child = `${path}/${entry.name}`;
        if (entry.isDirectory()) await visit(child); else if (entry.isFile()) items.push(child);
      } };
      await visit(directory); return items;
    },
  };
}
async function frame(view: Panel, script: string) {
  const dom = new JSDOM(view.webview.html, { runScripts: 'outside-only' }); frames.push(dom);
  Object.assign(dom.window, { acquireVsCodeApi: () => ({ postMessage: (value: unknown) => view.emit(value), getState: () => undefined, setState: vi.fn() }) });
  if (script === 'doc-viewer.js') {
    for (const inline of dom.window.document.querySelectorAll('script:not([src])')) dom.window.eval(inline.textContent ?? '');
  }
  dom.window.eval(await readFile(join(code, 'media', script), 'utf8')); return dom.window;
}
beforeEach(() => {
  vi.clearAllMocks(); control.commands.clear(); control.serializers.clear(); control.documents = []; control.folders = []; control.disposedThemes = 0;
  control.config.mockImplementation(() => new Disposable(() => { control.disposedThemes++; }));
  control.execute.mockImplementation((id, ...args) => Promise.resolve(control.commands.get(id)?.(...args)));
  control.external.mockResolvedValue(true); control.warning.mockResolvedValue('取消');
  control.create.mockImplementation(type => { const view = panel(type); views.push(view); return view; });
});
afterEach(async () => {
  for (const item of owned.reverse()) item.dispose(); owned = [];
  for (const item of views) item.dispose(); views = [];
  for (const dom of frames) dom.window.close(); frames = [];
  for (const path of temporary) await rm(path, { recursive: true, force: true }); temporary = [];
});
describe('Code-owned guide and complete documentation controllers', () => {
  it('runs the original guide script, opens docs/settings/wiki and reuses its panel', async () => {
    const ctx = context(); registerPortableGuidePage(ctx, host()); registerPortableDocViewerPage(ctx, host());
    await control.commands.get('AndreaNovelHelper.showGuide')!(); const view = views[0]!;
    const win = await frame(view, 'guide.js');
    win.document.getElementById('wikiBtn')!.click();
    win.document.querySelector<HTMLElement>('[data-cmd="openAnhSettings"]')!.click();
    win.document.querySelector<HTMLElement>('[data-doc-id="hello-world"]')!.click();
    await vi.waitFor(() => expect(views).toHaveLength(2));
    await vi.waitFor(() => expect(views[1]!.webview.html).toContain('window.__DOCS_DATA__'));
    expect(control.external).toHaveBeenCalled();
    expect(control.execute).toHaveBeenCalledWith('workbench.action.openSettings', '@ext:AndreaFrederica.andrea-novel-helper');
    expect(view.webview.html).not.toContain('__IMAGES_URI__');
    await control.commands.get('AndreaNovelHelper.showGuide')!(); expect(views).toHaveLength(2); expect(view.reveal).toHaveBeenCalled();
  });
  it('runs the original documentation script with all categories and complete mapped image URIs', async () => {
    registerPortableDocViewerPage(context(), host()); await control.commands.get('AndreaNovelHelper.showGuideDoc')!('role-management');
    const view = views[0]!, win = await frame(view, 'doc-viewer.js');
    const data = (win as unknown as { __DOCS_DATA__: Record<string, { html: string }> }).__DOCS_DATA__;
    const originalDocs = (await host().listFiles('media/docs')).filter(path => path.endsWith('.html')).map(path => path.slice('media/docs/'.length, -5));
    expect(Object.keys(data).sort()).toEqual(originalDocs.sort());
    expect(Object.values(data).every(doc => !doc.html.includes('文档内容缺失'))).toBe(true);
    expect(data['hello-world']!.html).toContain(view.webview.asWebviewUri(URI.joinPath(URI.file(code), 'images/anh_logo_dark.svg') as unknown as vscode.Uri).toString());
    expect(win.document.body.textContent).toContain('角色');
    await control.commands.get('AndreaNovelHelper.showGuideDoc')!('word-count'); expect(view.sent).toContainEqual({ command: 'loadDoc', docId: 'word-count' });
    expect(view.sent.some((value: unknown) => (value as { command: string }).command === 'themeColors')).toBe(true);
    view.dispose(); expect(control.disposedThemes).toBe(1);
  });
  it('copies original docs and binary images into the original workspace directory', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'anh-guide-')); temporary.push(directory);
    control.folders = [{ uri: URI.file(directory) as unknown as vscode.Uri, index: 0, name: 'book' }];
    control.warning.mockResolvedValue('释放'); registerPortableDocViewerPage(context(), host());
    await control.commands.get('AndreaNovelHelper.showGuideDoc')!('hello-world'); views[0]!.emit({ command: 'releaseDocs', docId: 'hello-world' });
    await vi.waitFor(() => expect(control.info).toHaveBeenCalled(), { timeout: 15000 });
    expect(await readFile(join(directory, 'novel-helper/docs/hello-world.html'), 'utf8')).toBe(await readFile(join(code, 'media/docs/hello-world.html'), 'utf8'));
    expect(await readFile(join(directory, 'novel-helper/docs/images/anh_logo_dark.svg'))).toEqual(await readFile(join(code, 'images/anh_logo_dark.svg')));
    expect(await readFile(join(directory, 'novel-helper/docs/images/docs/anh/anh-hello.png'))).toEqual(await readFile(join(code, 'images/docs/anh/anh-hello.png')));
  });
  it('does not start writing after a workspace switch during confirmation', async () => {
    const first = URI.file('/first') as unknown as vscode.Uri; control.folders = [{ uri: first, index: 0, name: 'first' }];
    let answer!: (value: string) => void; control.warning.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    const source = host(), list = vi.spyOn(source, 'listFiles'); registerPortableDocViewerPage(context(), source);
    await control.commands.get('AndreaNovelHelper.showGuideDoc')!(); views[0]!.emit({ command: 'releaseDocs', docId: 'hello-world' });
    control.folders = [{ uri: URI.file('/second') as unknown as vscode.Uri, index: 0, name: 'second' }]; answer('释放');
    await vi.waitFor(() => expect(control.error).toHaveBeenCalled()); expect(list).not.toHaveBeenCalled();
  });
  it('retains an unsaved document edited while its source asset is being read', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'anh-guide-dirty-')); temporary.push(directory);
    control.folders = [{ uri: URI.file(directory) as unknown as vscode.Uri, index: 0, name: 'book' }]; control.warning.mockResolvedValue('释放');
    const path = join(directory, 'novel-helper/docs/hello-world.html'); await mkdir(join(directory, 'novel-helper/docs'), { recursive: true }); await writeFile(path, 'original');
    const source = host(); source.listFiles = directory => Promise.resolve(directory === 'media/docs' ? ['media/docs/hello-world.html'] : []);
    source.readFile = () => { control.documents = [{ uri: URI.file(path), isDirty: true } as unknown as vscode.TextDocument]; return Promise.resolve(new TextEncoder().encode('new')); };
    registerPortableDocViewerPage(context(), source); await control.commands.get('AndreaNovelHelper.showGuideDoc')!(); views[0]!.emit({ command: 'releaseDocs', docId: 'hello-world' });
    await vi.waitFor(() => expect(control.error).toHaveBeenCalled()); expect(await readFile(path, 'utf8')).toBe('original'); expect(control.info).not.toHaveBeenCalled();
  });
  it('retires pending HTML work and removes commands, serializers and panels on unload', async () => {
    const ctx = context(), source = host(); let release!: (text: string) => void;
    source.readText = () => new Promise(resolve => { release = resolve; }); registerPortableGuidePage(ctx, source);
    const opening = control.commands.get('AndreaNovelHelper.showGuide')!(); const view = views[0]!;
    for (const item of [...ctx.subscriptions].reverse()) item.dispose(); release('<p>late</p>'); await opening;
    expect(view.stopped).toBe(true); expect(view.webview.html).toBe(''); expect(control.commands.size).toBe(0); expect(control.serializers.size).toBe(0);
  });
  it('restores original doc state through the standard serializer', async () => {
    registerPortableDocViewerPage(context(), host()); const restored = panel('andrea.guideDoc'); views.push(restored);
    await control.serializers.get('andrea.guideDoc')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, { currentDocId: 'typeset' });
    expect(restored.webview.html).toContain('window.__INITIAL_DOC_ID__ = "typeset"');
  });
});
