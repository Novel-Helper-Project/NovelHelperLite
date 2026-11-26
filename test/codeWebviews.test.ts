// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type * as vscode from 'vscode';
import { JSDOM } from 'jsdom';
import { reactive } from 'vue';
const io = vi.hoisted(() => ({ read: vi.fn(), data: new Map<string, unknown>(), persisted: vi.fn() }));
vi.mock('monaco-editor', async () => ({ Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI }));
vi.mock('src/services/storage', () => ({ storage: {
  get: (key: string) => Promise.resolve(io.data.get(key) ?? null),
  set: (key: string, value: unknown) => { io.data.set(key, structuredClone(value)); return Promise.resolve(); },
} }));
vi.mock('src/services/workspaceState', () => ({ readWorkspaceState: () => Promise.resolve(null), saveWorkspaceState: io.persisted }));
vi.mock('src/services/fileTracking', () => ({ recordWritingEdit: vi.fn(), discardWritingEdits: vi.fn() }));
vi.mock('src/services/codeWorkspace', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { workspaceApi: { workspaceFolders: [{ uri: URI.file('/book') }], fs: { readFile: io.read } } };
});
import { Uri } from 'monaco-editor';
import { useWorkspaceStore } from '../src/stores/workspace';
import { CodeWebviewPanel, registerCodeWebviewResources, registerCodeWebviewPanelSerializer,
  restoreCodeWebviewPanels, setCodeWebviewCommandExecutor } from '../src/services/codeWebviews';
import { prepareWebviewHtml, prepareWebviewMessage } from '../src/services/codeWebviewHtml';
import { Disposable } from '@anh/compat-core';
import { registerCodeWebviewViewProvider, codeWebviewViews, requestedWebviewView, setCodeWebviewViewCommandRegistrar, type CodeWebviewViewRegistration } from '../src/services/codeWebviewViews';
const store = useWorkspaceStore();
const owned: { dispose(): unknown }[] = [];
const viewCommands = new Map<string, () => unknown>();
beforeEach(() => {
  setCodeWebviewViewCommandRegistrar((id, action) => { if (viewCommands.has(id)) throw new Error('command collision'); viewCommands.set(id, action); return new Disposable(() => viewCommands.delete(id)); });
  setActivePinia(createPinia()); io.read.mockReset(); io.persisted.mockReset();
  store.state.workspaceId = crypto.randomUUID(); store.state.rootEntry = { kind: 'directory', name: 'book', path: '/book' };
  store.state.openFiles = []; store.restoreEditorGroups();
});
afterEach(async () => {
  for (const value of owned.splice(0).reverse()) value.dispose();
  await Promise.resolve();
  expect(codeWebviewViews.value).toHaveLength(0); expect(viewCommands.size).toBe(0);
});
function panel(options: vscode.WebviewPanelOptions & vscode.WebviewOptions = {}) {
  const value = new CodeWebviewPanel('reader', '原预览', 1, options); owned.push(value); return value;
}
describe('standard WebviewPanel documents', () => {
  it('resolves images embedded in original inline JSON before dynamic HTML rendering', async () => {
    const view = panel({ enableScripts: true, localResourceRoots: [Uri.parse('anh-extension://guide/images')] });
    const read = vi.fn((uri: vscode.Uri) => {
      expect(uri.path).toBe('/images/logo.svg');
      return Promise.resolve({ bytes: new TextEncoder().encode('<svg/>'), mime: 'image/svg+xml' });
    });
    owned.push(registerCodeWebviewResources('anh-extension', read, 'guide'));
    const image = view.webview.asWebviewUri(Uri.parse('anh-extension://guide/images/logo.svg')).toString();
    const blocked = view.webview.asWebviewUri(Uri.parse('anh-extension://guide/private.txt')).toString();
    view.webview.html = `<head><script>window.docs=${JSON.stringify({ html: `<img src="${image}"><img src="${blocked}">` })};</script></head><body><main></main><script>document.querySelector('main').innerHTML=window.docs.html;</script></body>`;
    const html = await prepareWebviewHtml(view, 'inline-images');
    expect(html).not.toContain('anh-webview-resource:');
    const frame = new JSDOM(html, { runScripts: 'dangerously' }); owned.push({ dispose: () => frame.window.close() });
    const images = frame.window.document.querySelectorAll('main img');
    expect(images[0]!.getAttribute('src')).toBe(`data:image/svg+xml;base64,${btoa('<svg/>')}`);
    expect(images[1]!.getAttribute('src')).toBe('about:blank');
    expect(read).toHaveBeenCalledTimes(1); expect(read.mock.calls[0]![0].path).toBe('/images/logo.svg');
  });
  it('routes external document links through the host instead of navigating the iframe', async () => {
    const view = panel({ enableScripts: true }), sent: { kind: string; value: unknown }[] = [];
    view.webview.html = '<a href="https://wiki.sirrus.cc/">文档</a><a href="#local">页内</a>';
    const frame = new JSDOM(await prepareWebviewHtml(view, 'external-links'), { runScripts: 'dangerously', beforeParse(window) {
      window.postMessage = value => sent.push(value as { kind: string; value: unknown });
    } }); owned.push({ dispose: () => frame.window.close() });
    const link = frame.window.document.querySelector('a')!;
    const click = new frame.window.MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click); expect(click.defaultPrevented).toBe(true);
    expect(sent).toContainEqual(expect.objectContaining({ kind: 'link', value: 'https://wiki.sirrus.cc/' }));
  });
  it('serializes reactive extension state and provides isolated temporary session storage', async () => {
    const view = panel({ enableScripts: true }), sent: { kind: string; value: unknown }[] = [];
    const html = await prepareWebviewHtml(view, 'proxy-state');
    const frame = new JSDOM(html, { runScripts: 'dangerously', beforeParse(window) {
      window.postMessage = value => { structuredClone(value); sent.push(value as { kind: string; value: unknown }); };
    } });
    owned.push({ dispose: () => frame.window.close() });
    const api = (frame.window as unknown as { acquireVsCodeApi(): { setState(value: unknown): void; postMessage(value: unknown): void; getState(): unknown } }).acquireVsCodeApi();
    const state = reactive({ page: 2, nested: { note: '手机灵感' } });
    api.setState(state); api.postMessage(state); state.page = 3;
    expect(api.getState()).toEqual({ page: 2, nested: { note: '手机灵感' } });
    expect(sent.filter(message => message.kind === 'state' || message.kind === 'message').map(message => message.value)).toEqual([
      { page: 2, nested: { note: '手机灵感' } }, { page: 2, nested: { note: '手机灵感' } },
    ]);
    const temporary = frame.window.sessionStorage;
    temporary.setItem('reader', '2'); expect(temporary.getItem('reader')).toBe('2'); expect(temporary.length).toBe(1);
    temporary.removeItem('reader'); expect(temporary.length).toBe(0);
    temporary.setItem('reader', '3'); temporary.clear(); expect(temporary.getItem('reader')).toBeNull();
    expect(sent.some(message => message.kind === 'storage')).toBe(false);
  });
  it('uses one real movable panel tab, preserves text files and excludes panels from project persistence', async () => {
    store.upsertAndFocus({ path: '/book/a.md', name: 'a.md', content: '原文' });
    const view = panel();
    expect(view.active).toBe(true);
    view.title = '我的预览'; expect(store.state.currentFile?.name).toBe('我的预览');
    const original = store.state.editorGroups.activeGroupId;
    const right = store.splitEditorGroup(original, 'right')!;
    expect(store.getGroupFiles(original).some(file => file.webviewId)).toBe(false);
    expect(view.viewColumn).toBe(2);
    store.moveEditorTab(store.state.currentFile!.uid, right, original, true);
    expect(Object.values(store.state.editorGroups.groups).flatMap(group => store.getGroupFiles(group.id)).filter(file => file.webviewId)).toHaveLength(1);
    expect(store.state.openFiles.find(file => file.name === 'a.md')?.content).toBe('原文');
    await store.switchWorkspace('');
    const saved = io.persisted.mock.calls.at(-1)?.[1];
    expect(JSON.stringify(saved)).not.toContain('webview-panel:');
  });
  it('queues initialization, clones messages and reports disposal or hidden frame delivery correctly', async () => {
    const view = panel(), delivered: unknown[] = [], received: unknown[] = [];
    view.attach(value => delivered.push(value)); view.webview.onDidReceiveMessage(value => received.push(value));
    const value = { text: '开始' }; expect(await view.webview.postMessage(value)).toBe(true); value.text = '变动';
    view.receive({ kind: 'ready' }); expect(delivered).toEqual([{ text: '开始' }]);
    view.receive({ kind: 'message', value: { text: '响应' } }); expect(received).toEqual([{ text: '响应' }]);
    store.upsertAndFocus({ path: '/book/other.md', name: 'other.md', content: '' });
    expect(await view.webview.postMessage('hidden')).toBe(false);
    const disposed = vi.fn(); view.onDidDispose(disposed); view.dispose(); view.dispose();
    expect(disposed).toHaveBeenCalledOnce(); expect(await view.webview.postMessage('late')).toBe(false);
  });
  it('restricts local resources to the owning panel and allowed roots, never reads outside them', async () => {
    const view = panel({ localResourceRoots: [Uri.file('/book/images')] }), other = panel();
    io.read.mockResolvedValue(new Uint8Array([1, 2]));
    const uri = view.webview.asWebviewUri(Uri.file('/book/images/a.png')).toString();
    expect(await view.readResource(uri)).toMatchObject({ mime: 'image/png' });
    await expect(other.readResource(uri)).rejects.toThrow('owner');
    await expect(view.readResource(view.webview.asWebviewUri(Uri.file('/book/private.txt')).toString())).rejects.toThrow('localResourceRoots');
    expect(io.read).toHaveBeenCalledOnce();
    view.webview.options = { localResourceRoots: [] };
    await expect(view.readResource(uri)).rejects.toThrow('localResourceRoots');
  });
  it('keeps resource options isolated and rejects traversal even inside an allowed prefix', async () => {
    const roots = [Uri.file('/book/images')], view = panel({ localResourceRoots: roots });
    roots.push(Uri.file('/outside'));
    const exposed = view.webview.options.localResourceRoots as vscode.Uri[]; exposed.push(Uri.file('/outside'));
    await expect(view.readResource(view.webview.asWebviewUri(Uri.file('/outside/a')).toString())).rejects.toThrow('localResourceRoots');
    await expect(view.readResource(view.webview.asWebviewUri(Uri.file('/book/images/../private.txt')).toString())).rejects.toThrow('localResourceRoots');
    expect(io.read).not.toHaveBeenCalled();
  });
  it('maps dynamically inserted images without changing text or the original message', async () => {
    const view = panel(); io.read.mockResolvedValue(new Uint8Array([1, 2]));
    const uri = view.webview.asWebviewUri(Uri.file('/book/a.png')).toString();
    const original = { type: 'docPatch', html: `<img src="${uri}"><p>$& 原文</p>` };
    expect(await prepareWebviewMessage(view, original)).toEqual({ type: 'docPatch', html: '<img src="data:image/png;base64,AQI="><p>$& 原文</p>' });
    expect(original.html).toContain('anh-webview-resource:');
    expect(io.read).toHaveBeenCalledOnce();
  });
  it('replaces authorized assets, preserves CSP and injects a Code bridge before extension scripts', async () => {
    const view = panel({ enableScripts: true, localResourceRoots: [Uri.parse('anh-extension://anh/media')] });
    owned.push(registerCodeWebviewResources('anh-extension', () => Promise.resolve({ bytes: new TextEncoder().encode('console.log("原脚本")'), mime: 'text/javascript' })));
    view.webview.html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src ${view.webview.cspSource}"><script src="${view.webview.asWebviewUri(Uri.parse('anh-extension://anh/media/preview.js')).toString()}"></script><p>原文 $&</p>`;
    const html = await prepareWebviewHtml(view, 'token');
    expect(html).toContain('data:text/javascript;base64,'); expect(html).not.toContain('src="anh-webview-resource:');
    expect(html.indexOf('acquireVsCodeApi')).toBeLessThan(html.indexOf('Content-Security-Policy'));
    expect(html).toContain('原文 $&'); expect(html).toContain('event.source!==parentWindow');
  });
  it('rejects asset reads arriving after workspace retirement', async () => {
    const view = panel(); let resolve!: (bytes: Uint8Array) => void;
    io.read.mockReturnValue(new Promise<Uint8Array>(done => { resolve = done; }));
    const read = view.readResource(view.webview.asWebviewUri(Uri.file('/book/image.png')).toString());
    store.state.workspaceId = 'different'; resolve(new Uint8Array([1]));
    await expect(read).rejects.toThrow('disposed'); expect(view.current()).toBe(false);
  });
  it('executes only explicitly allowed command links and ignores stale panels', async () => {
    const run = vi.fn(() => Promise.resolve()); setCodeWebviewCommandExecutor(run);
    const view = panel({ enableCommandUris: ['role.open'] });
    view.receive({ kind: 'link', value: 'command:erase' });
    view.receive({ kind: 'link', value: 'command:role.open?%5B%22anna%22%5D' });
    await Promise.resolve(); expect(run).toHaveBeenCalledExactlyOnceWith('role.open', 'anna');
    view.dispose(); view.receive({ kind: 'link', value: 'command:role.open' }); expect(run).toHaveBeenCalledOnce();
  });
  it('restores device-local panel state through its registered serializer', async () => {
    const id = store.state.workspaceId;
    io.data.set(`editor.webviews.${encodeURIComponent(id)}`, [{ id: 'old', viewType: 'restore', title: '上次阅读', column: 1, state: { scrollRatio: 0.5 }, storage: { anhReaderPresets: 'original settings' }, options: { enableScripts: true } }]);
    const restored = vi.fn((view: vscode.WebviewPanel, state: unknown) => {
      owned.push(view); view.webview.html = `<p>${JSON.stringify(state)}</p>`; return Promise.resolve();
    });
    owned.push(registerCodeWebviewPanelSerializer('restore', { deserializeWebviewPanel: restored }));
    await restoreCodeWebviewPanels('restore');
    await vi.waitFor(() => expect(restored).toHaveBeenCalledOnce());
    expect(restored.mock.calls[0]?.[1]).toEqual({ scrollRatio: 0.5 });
    const tab = store.state.openFiles.find(file => file.webviewType === 'restore')!;
    const view = restored.mock.calls[0]![0] as CodeWebviewPanel;
    expect(tab).toBeDefined();
    expect(view.snapshotStorage()).toEqual({ anhReaderPresets: 'original settings' });
    const html = await prepareWebviewHtml(view, 'restore-token');
    expect(html).toContain('original settings');
    expect(html).toContain("Object.defineProperty(window,'localStorage'");
  });
});


describe('Code webview host theme inheritance', () => {
  it('copies actual workbench theme variables and standard classes into the isolated document', async () => {
    const oldRoot = document.documentElement.getAttribute('style'), oldBody = document.body.getAttribute('style'), oldClass = document.body.className;
    try {
      document.documentElement.style.setProperty('--vscode-foreground', '#eeeeee');
      document.documentElement.style.setProperty('--vscode-focusBorder', '#55aaff');
      document.body.style.setProperty('--vscode-foreground', '#223344'); document.body.classList.add('theme-light');
      const view = panel(); view.webview.html = '<body class="extension-panel"><p>原界面</p></body>';
      const frame = new JSDOM(await prepareWebviewHtml(view, 'theme-token')); owned.push({ dispose: () => frame.window.close() });
      expect(frame.window.document.documentElement.style.getPropertyValue('--vscode-foreground')).toBe('#223344');
      expect(frame.window.document.documentElement.style.getPropertyValue('--vscode-textLink-foreground')).toBe('#55aaff');
      expect(frame.window.document.body.classList.contains('extension-panel')).toBe(true);
      expect(frame.window.document.body.classList.contains('vscode-light')).toBe(true);
      expect(frame.window.document.body.dataset.vscodeThemeKind).toBe('vscode-light');
    } finally {
      for (const [element, value] of [[document.documentElement, oldRoot], [document.body, oldBody]] as const) {
        if (value === null) element.removeAttribute('style'); else element.setAttribute('style', value);
      }
      document.body.className = oldClass;
    }
  });
  it('updates theme without reloading state or leaking internal theme messages to extension scripts', async () => {
    const view = panel({ enableScripts: true }); view.webview.html = '<body><input id="draft" value="未保存灵感"></body>';
    const frame = new JSDOM(await prepareWebviewHtml(view, 'theme-token'), { runScripts: 'dangerously' }); owned.push({ dispose: () => frame.window.close() });
    const target = frame.window, api = (target as unknown as { acquireVsCodeApi(): { setState(value: unknown): void; getState(): unknown } }).acquireVsCodeApi();
    api.setState({ page: 3 }); const draft = target.document.querySelector('input')!, listener = vi.fn(); target.addEventListener('message', listener);
    const message = (token: string, color: string) => target.dispatchEvent(new target.MessageEvent('message', { source: target as unknown as Window,
      data: { anhWebview: token, kind: 'theme', value: { kind: 'vscode-light', styles: { '--vscode-foreground': color } } } }));
    message('wrong-token', '#ffffff'); expect(target.document.documentElement.style.getPropertyValue('--vscode-foreground')).not.toBe('#ffffff'); listener.mockClear();
    message('theme-token', '#123456');
    expect(target.document.documentElement.style.getPropertyValue('--vscode-foreground')).toBe('#123456');
    expect(target.document.body.classList.contains('vscode-light')).toBe(true); expect(target.document.querySelector('input')).toBe(draft);
    expect(draft.value).toBe('未保存灵感'); expect(api.getState()).toEqual({ page: 3 }); expect(listener).not.toHaveBeenCalled();
  });
});

describe('standard sidebar WebviewView providers', () => {
  const register = (provider: vscode.WebviewViewProvider, retain = false) => {
    const entry = registerCodeWebviewViewProvider('test.sidebar', provider, { webviewOptions: { retainContextWhenHidden: retain } }) as CodeWebviewViewRegistration;
    owned.push(entry); return entry;
  };
  function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
  it('resolves lazily without a tab and shares the panel bridge, visibility, title, badge and focus contract', async () => {
    const incoming: unknown[] = [], visibility: boolean[] = [];
    const resolve = vi.fn((view: vscode.WebviewView) => {
      view.title = '批注总览'; view.description = '原Code视图'; view.badge = { value: 2, tooltip: '两个灵感' };
      view.webview.options = { enableScripts: true };
      view.webview.html = '<main>原侧栏</main><script>acquireVsCodeApi().postMessage({ready:true})</script>';
      view.webview.onDidReceiveMessage(value => incoming.push(value)); view.onDidChangeVisibility(() => visibility.push(view.visible));
    });
    const before = store.state.openFiles.length, entry = register({ resolveWebviewView: resolve }); expect(resolve).not.toHaveBeenCalled();
    entry.setVisible(true); await entry.resolve(); const view = entry.view!;
    expect(store.state.openFiles).toHaveLength(before); expect(resolve).toHaveBeenCalledOnce(); expect(view.visible).toBe(true); expect(view.title).toBe('批注总览'); expect(view.badge?.value).toBe(2);
    const sent: unknown[] = []; view.attach(value => sent.push(value)); view.receive({ kind: 'ready' });
    expect(await view.webview.postMessage({ count: 2 })).toBe(true); expect(sent).toEqual([{ count: 2 }]); view.receive({ kind: 'message', value: { ready: true } }); expect(incoming).toEqual([{ ready: true }]);
    entry.setVisible(false); expect(visibility.at(-1)).toBe(false); expect(await view.webview.postMessage('hidden')).toBe(false);
    entry.setVisible(true); await entry.resolve(); expect(resolve).toHaveBeenCalledOnce(); expect(visibility.at(-1)).toBe(true);
    view.show(true); expect(requestedWebviewView.value).toMatchObject({ id: 'test.sidebar', focus: false });
    await viewCommands.get('test.sidebar.focus')!(); expect(requestedWebviewView.value?.focus).toBe(true);
    const html = await prepareWebviewHtml(view, 'sidebar-token'); expect(html).toContain('原侧栏'); expect(html).toContain('sidebar-token');
    expect(() => registerCodeWebviewViewProvider('test.sidebar', { resolveWebviewView() {} })).toThrow('already registered');
  });
  it('cancels a pending provider on workspace roundtrip and refuses all late writes and resource reads', async () => {
    const wait = deferred(), firstStarted = deferred(); let old: vscode.WebviewView | undefined, cancelled = 0, disposed = 0, calls = 0;
    const entry = register({ async resolveWebviewView(view, _context, token) {
      calls++; if (calls !== 1) { view.webview.html = '<p>新工作区</p>'; return; }
      old = view; view.onDidDispose(() => disposed++); token.onCancellationRequested(() => cancelled++); firstStarted.resolve(); await wait.promise;
      expect(() => { view.webview.html = '<p>迟到</p>'; }).toThrow('disposed');
    } });
    entry.setVisible(true); const first = entry.resolve(); await firstStarted.promise;
    const root = store.state.rootEntry; store.state.rootEntry = null; store.state.rootEntry = root;
    await entry.resolve(); expect(cancelled).toBe(1); expect(disposed).toBe(1); expect(old).not.toBe(entry.view); expect(entry.view?.webview.html).toContain('新工作区');
    wait.resolve(); await first; expect(await old!.webview.postMessage('late')).toBe(false);
    await expect((old as unknown as { readResource(value: string): Promise<unknown> }).readResource('anh-webview-resource://old/file')).rejects.toThrow('disposed');
  });
  it('restores device-local state and localStorage for each workspace and passes original resolve context', async () => {
    const contexts: unknown[] = [];
    const provider: vscode.WebviewViewProvider = { resolveWebviewView(view, context) { contexts.push(context.state); view.webview.html = '<p>状态</p>'; } };
    const entry = register(provider); entry.setVisible(true); await entry.resolve();
    entry.view!.receive({ kind: 'state', value: { filter: '灵感', collapsed: ['doc'] } }); entry.view!.receive({ kind: 'storage', value: { setting: 'dark' } });
    const workspaceId = store.state.workspaceId; entry.dispose();
    const restored = register(provider); restored.setVisible(true); await restored.resolve(); expect(contexts.at(-1)).toEqual({ filter: '灵感', collapsed: ['doc'] }); expect(restored.view!.snapshotStorage()).toEqual({ setting: 'dark' });
    store.state.workspaceId = 'another-workspace'; await restored.resolve(); expect(contexts.at(-1)).toBeUndefined();
    store.state.workspaceId = workspaceId; await restored.resolve(); expect(contexts.at(-1)).toEqual({ filter: '灵感', collapsed: ['doc'] });
  });
  it('keeps hidden retained transports and enforces resource roots and opaque owner IDs', async () => {
    const entry = register({ resolveWebviewView(view) { view.webview.options = { localResourceRoots: [Uri.parse('extension://test/media')] }; view.webview.html = '<p>retain</p>'; } }, true);
    entry.setVisible(true); await entry.resolve(); const view = entry.view!, sent: unknown[] = [];
    view.attach(value => sent.push(value)); view.receive({ kind: 'ready' }); entry.setVisible(false); expect(await view.webview.postMessage('retained')).toBe(true); expect(sent).toEqual(['retained']);
    owned.push(registerCodeWebviewResources('extension', () => Promise.resolve({ bytes: new TextEncoder().encode('svg'), mime: 'image/svg+xml' }), 'test'));
    const allowed = view.webview.asWebviewUri(Uri.parse('extension://test/media/a.svg')).toString(); expect(new TextDecoder().decode((await view.readResource(allowed)).bytes)).toBe('svg');
    await expect(view.readResource(view.webview.asWebviewUri(Uri.parse('extension://test/private.txt')).toString())).rejects.toThrow('outside');
    await expect(view.readResource(allowed.replace(view.id, 'other-owner'))).rejects.toThrow('owner');
  });
  it('allows failed resolution to retry and rolls back a focus-command registration conflict', async () => {
    const provider = { resolveWebviewView: vi.fn().mockRejectedValueOnce(new Error('provider failed')).mockImplementationOnce((view: vscode.WebviewView) => { view.webview.html = '<p>retry</p>'; }) };
    const entry = register(provider); entry.setVisible(true); await entry.resolve(); expect(entry.error).toBe('provider failed'); expect(entry.view).toBeUndefined();
    await entry.resolve(); expect(entry.error).toBe(''); expect(entry.view?.webview.html).toContain('retry'); entry.dispose();
    viewCommands.set('test.sidebar.focus', () => {});
    expect(() => registerCodeWebviewViewProvider('test.sidebar', provider)).toThrow('command collision'); expect(codeWebviewViews.value).toHaveLength(0); viewCommands.delete('test.sidebar.focus');
  });
});
