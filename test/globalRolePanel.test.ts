import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Disposable, EventEmitter, type Role } from '@anh/compat-core';
import { registerPortableGlobalRolePanel, globalRoleSnapshot, type GlobalRolePanelHost, type GlobalRolePanelSession } from '../../andrea-novel-helper/src/Provider/view/portableGlobalRolePanel';

const control = vi.hoisted(() => ({
  commands: new Map<string, () => unknown>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(),
  folders: new Set<() => void>(), configurations: new Set<(event: { affectsConfiguration(key: string): boolean }) => void>(), create: vi.fn(),
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    Uri: URI, Disposable: core.Disposable, ViewColumn: { Active: -1 }, env: { language: 'zh-cn' },
    commands: { registerCommand: (id: string, action: () => unknown) => { control.commands.set(id, action); return new core.Disposable(() => control.commands.delete(id)); } },
    window: { createWebviewPanel: control.create, registerWebviewPanelSerializer: (id: string, serializer: vscode.WebviewPanelSerializer) => {
      control.serializers.set(id, serializer); return new core.Disposable(() => control.serializers.delete(id));
    } },
    workspace: { workspaceFolders: [{ uri: URI.file('/book'), name: 'book', index: 0 }],
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
      onDidChangeWorkspaceFolders: (listener: () => void) => { control.folders.add(listener); return new core.Disposable(() => control.folders.delete(listener)); },
      onDidChangeConfiguration: (listener: (event: { affectsConfiguration(key: string): boolean }) => void) => {
        control.configurations.add(listener); return new core.Disposable(() => control.configurations.delete(listener));
      },
    },
  };
});
type Message = { command: string; sourcePath?: string; content?: string; requestId?: number; error?: string; allRoles?: Role[]; modified?: Role[]; added?: Role[]; removed?: { name: string }[] };
function makeView() {
  const received = new EventEmitter<unknown>(), disposed = new EventEmitter<void>(), sent: Message[] = [];
  let closed = false;
  const view = { sent, reveal: vi.fn(), get closed() { return closed; }, deliver: undefined as undefined | ((message: Message) => void),
    webview: { html: '', options: {}, cspSource: 'test:',
      postMessage(message: Message) { sent.push(message); view.deliver?.(message); return Promise.resolve(true); },
      onDidReceiveMessage: received.event,
    },
    onDidDispose: disposed.event,
    emit(message: unknown) { received.fire(message); },
    dispose() { if (closed) return; closed = true; disposed.fire(); received.dispose(); disposed.dispose(); },
  };
  return view;
}
type View = ReturnType<typeof makeView>;
let registrations: vscode.Disposable[] = [], views: View[] = [], frames: JSDOM[] = [];
function memoryHost() {
  const changed = new EventEmitter<void>(), watchers = new Map<string, Set<() => void>>();
  const state = {
    roles: [{ name: '安娜', type: '主角', sourcePath: '/book/roles.json5', avatar: 'anna.png', future: { nested: [1, true] } }] as Role[],
    files: new Map([['/book/roles.json5', '{Anna:{name:"安娜"}}'], ['/book/other.json5', '{Other:{name:"乙"}}']]),
    readHook: undefined as undefined | ((path: string) => Promise<void>), writeHook: undefined as undefined | (() => Promise<void>),
    read: vi.fn(), write: vi.fn(), opened: vi.fn(), dispose: vi.fn(), getRoles: vi.fn(), resolve: vi.fn(),
  };
  const notify = (path: string) => { for (const listener of watchers.get(path) ?? []) listener(); };
  const host: GlobalRolePanelHost = {
    buildHtml: () => '<div>original page</div>',
    captureSession(guard): GlobalRolePanelSession {
      return {
        assertCurrent: guard, sourceKey: path => path, dirname: path => path.slice(0, path.lastIndexOf('/')),
        getRoles() { state.getRoles(); return Promise.resolve(state.roles); }, onDidChangeRoles: changed.event,
        resolveImage(raw) { state.resolve(raw); return Promise.resolve(raw.startsWith('https:') ? raw : `image:${raw}`); },
        openSource(path) { guard(); state.opened(path); return Promise.resolve(); },
        async readSource(path) { state.read(path); const content = state.files.get(path); await state.readHook?.(path); guard(); if (content === undefined) throw new Error('源文件不存在'); return content; },
        async writeSource(path, content, expected, check) {
          state.write(path, content, expected); await state.writeHook?.(); check();
          if (state.files.get(path) !== expected) throw new Error('源文件已被修改');
          state.files.set(path, content); notify(path);
        },
        watchSource(path, listener) {
          const listeners = watchers.get(path) ?? new Set(); watchers.set(path, listeners); listeners.add(listener);
          return new Disposable(() => listeners.delete(listener));
        },
        dispose() { state.dispose(); changed.dispose(); },
      };
    },
  };
  return { host, state, notify, changed, watchers };
}
function open(host: GlobalRolePanelHost) {
  const context = { extensionUri: URI.parse('anh-extension://roles/'), subscriptions: [] } as unknown as vscode.ExtensionContext;
  const registration = registerPortableGlobalRolePanel(context, host); registrations.push(registration);
  control.commands.get('andrea.openGlobalRolePanel')!(); return views.at(-1)!;
}
async function ready(view: View) {
  view.emit({ command: 'globalRolePanel.ready' });
  await vi.waitFor(() => expect(view.sent.some(message => message.command === 'globalRolePanel.data')).toBe(true));
}
async function loadRaw(view: View, path = '/book/roles.json5', requestId?: number) {
  const before = view.sent.length;
  view.emit({ command: 'globalRolePanel.requestRaw', sourcePath: path, requestId });
  await vi.waitFor(() => expect(view.sent.slice(before).some(message => message.command === 'globalRolePanel.rawData')).toBe(true));
}
async function saveRaw(view: View, content: string, baseContent: string, requestId?: number) {
  const before = view.sent.length;
  view.emit({ command: 'globalRolePanel.saveRaw', sourcePath: '/book/roles.json5', content, baseContent, requestId });
  await vi.waitFor(() => expect(view.sent.slice(before).some(message => ['globalRolePanel.rawSaved', 'globalRolePanel.rawError'].includes(message.command))).toBe(true));
}
beforeEach(() => {
  registrations = []; views = []; frames = [];
  control.create.mockImplementation(() => { const view = makeView(); views.push(view); return view; });
});
afterEach(() => {
  for (const registration of registrations.reverse()) registration.dispose();
  for (const frame of frames) frame.window.close();
  for (const view of views) view.dispose();
  control.commands.clear(); control.serializers.clear(); control.folders.clear(); control.configurations.clear(); vi.restoreAllMocks();
});

describe('shared Code global role panel protocol', () => {
  it('preserves custom data and resolves avatars, illustrations and Markdown image titles', async () => {
    const role: Role = { name: '安娜', type: '主角', priority: 0, wordSegmentFilter: false, avatar: 'anna.png', illustrations: ['art.png'],
      description: '![说明](<art one.png> "标题")', custom: '![注](other.png)', future: { nested: [1, true] }, skipped: () => {} };
    const snapshot = await globalRoleSnapshot(role, raw => Promise.resolve(`https://img/${raw.replace(/ /g, '%20')}`));
    expect(snapshot).toMatchObject({ name: '安娜', priority: 0, wordSegmentFilter: false, avatar: 'https://img/anna.png', illustrations: ['https://img/art.png'],
      description: '![说明](https://img/art%20one.png "标题")', custom: '![注](https://img/other.png)', future: { nested: [1, true] } });
    expect(snapshot).not.toHaveProperty('skipped'); expect(role.avatar).toBe('anna.png');
    const literal = { name: '![角色](name.png)', type: '主角', sourcePath: '/book/![角色](source.json5)', regex: '![匹配](pattern.png)' };
    expect(await globalRoleSnapshot(literal, () => Promise.resolve('must not replace identity'))).toEqual(literal);
  });
  it('opens one original command panel and restores it with the original serializer', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view);
    control.commands.get('andrea.openGlobalRolePanel')!(); expect(views).toHaveLength(1); expect(view.reveal).toHaveBeenCalled();
    expect(view.sent[0]).toMatchObject({ command: 'globalRolePanel.data', allRoles: [{ name: '安娜', avatar: 'image:anna.png' }], roleEditorSettings: { localizedKeyLabels: true, displayLanguage: 'zh-cn' } });
    const restored = makeView(); views.push(restored);
    await control.serializers.get('andrea.globalRolePanel')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, { favoriteNames: ['安娜'] });
    expect(view.closed).toBe(true); await ready(restored); expect(restored.webview.html).toContain('original page');
  });
  it('publishes complete modified snapshots so removed custom fields disappear', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view);
    book.state.roles = [{ name: '安娜', type: '主角', sourcePath: '/book/roles.json5' }, { name: '乙', type: '配角' }]; book.changed.fire();
    await vi.waitFor(() => expect(view.sent.at(-1)?.command).toBe('globalRolePanel.sync'));
    const sync = view.sent.at(-1)!; expect(sync.modified?.[0]).not.toHaveProperty('future'); expect(sync.added?.map(role => role.name)).toEqual(['乙']);
    book.state.roles = []; book.changed.fire();
    await vi.waitFor(() => expect(view.sent.at(-1)?.removed?.map(role => role.name)).toEqual(['安娜', '乙']));
  });
  it('does not publish an older snapshot after images finish loading out of order', async () => {
    const book = memoryHost(), capture = book.host.captureSession.bind(book.host);
    let release!: () => void, hold = true;
    book.host.captureSession = guard => {
      const session = capture(guard), resolve = session.resolveImage.bind(session);
      session.resolveImage = async (...args) => { if (hold) await new Promise<void>(resolve => { release = resolve; }); return resolve(...args); };
      return session;
    };
    const view = open(book.host); view.emit({ command: 'globalRolePanel.ready' });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    hold = false; book.state.roles = [{ name: '最新角色', type: '主角' }]; book.changed.fire();
    await vi.waitFor(() => expect(view.sent.at(-1)?.allRoles?.[0]?.name).toBe('最新角色'));
    release(); await Promise.resolve(); await Promise.resolve();
    expect(view.sent.filter(message => message.command === 'globalRolePanel.data')).toHaveLength(1);
  });
  it('opens only role source files, their directories and resolved pictures', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view);
    view.emit({ command: 'globalRolePanel.openSource', sourcePath: '/book/private.txt' });
    await vi.waitFor(() => expect(view.sent.at(-1)?.error).toContain('不属于'));
    expect(book.state.opened).not.toHaveBeenCalled();
    view.emit({ command: 'globalRolePanel.openSource', sourcePath: '/book' });
    view.emit({ command: 'globalRolePanel.openSource', sourcePath: 'image:anna.png' });
    expect(book.state.opened.mock.calls).toEqual([['/book'], ['image:anna.png']]);
  });
  it('rejects arbitrary raw paths and saves before an authorized load', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view);
    view.emit({ command: 'globalRolePanel.requestRaw', sourcePath: '/book/private.txt' });
    await vi.waitFor(() => expect(view.sent.at(-1)?.error).toContain('不属于'));
    await saveRaw(view, 'forged', ''); expect(book.state.read).not.toHaveBeenCalled(); expect(book.state.write).not.toHaveBeenCalled();
  });
  it('blocks a loaded raw source that has since been removed from the role library', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    const before = book.state.files.get('/book/roles.json5')!; book.state.roles = []; book.changed.fire();
    await vi.waitFor(() => expect(view.sent.at(-1)?.removed?.[0]?.name).toBe('安娜'));
    await saveRaw(view, 'orphaned draft', before); expect(book.state.write).not.toHaveBeenCalled();
    expect(book.state.files.get('/book/roles.json5')).toBe(before);
  });
  it('writes the original source with its exact baseline and does not echo its own save as an external change', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    const before = book.state.files.get('/book/roles.json5')!; await saveRaw(view, '\uFEFF// keep CRLF\r\n{Anna:{name:"安娜"}}\r\n', before);
    expect(book.state.write).toHaveBeenCalledWith('/book/roles.json5', expect.stringContaining('\r\n'), before);
    expect(view.sent.filter(message => message.command === 'globalRolePanel.rawSaved')).toHaveLength(1);
    expect(view.sent.filter(message => message.command === 'globalRolePanel.rawExternalUpdate')).toHaveLength(0);
  });
  it('rejects stale drafts both before and after a watcher delivers an external update', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    const before = book.state.files.get('/book/roles.json5')!;
    book.state.files.set('/book/roles.json5', 'changed elsewhere');
    await saveRaw(view, 'stale draft', before); expect(view.sent.at(-1)?.command).toBe('globalRolePanel.rawError');
    expect(book.state.files.get('/book/roles.json5')).toBe('changed elsewhere');
    book.notify('/book/roles.json5');
    await vi.waitFor(() => expect(view.sent.some(message => message.command === 'globalRolePanel.rawExternalUpdate')).toBe(true));
    book.state.write.mockClear(); await saveRaw(view, 'still stale', before); expect(book.state.write).not.toHaveBeenCalled();
  });
  it('accepts the automatically refreshed clean baseline', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    book.state.files.set('/book/roles.json5', 'external'); book.notify('/book/roles.json5');
    await vi.waitFor(() => expect(view.sent.at(-1)?.content).toBe('external'));
    await saveRaw(view, 'phone edit', 'external'); expect(book.state.files.get('/book/roles.json5')).toBe('phone edit');
  });
  it('reports deletion and recreation without replacing a previously loaded draft', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    book.state.files.delete('/book/roles.json5'); book.notify('/book/roles.json5');
    await vi.waitFor(() => expect(view.sent.at(-1)?.command).toBe('globalRolePanel.rawError'));
    book.state.files.set('/book/roles.json5', 'recreated'); book.notify('/book/roles.json5');
    await vi.waitFor(() => expect(view.sent.at(-1)).toMatchObject({ command: 'globalRolePanel.rawExternalUpdate', content: 'recreated' }));
    expect(view.sent.filter(message => message.command === 'globalRolePanel.rawData')).toHaveLength(1);
  });
  it('discards a late read when the raw window is closed or reloaded on the same path', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view);
    let release!: () => void;
    book.state.readHook = () => new Promise(resolve => { release = resolve; });
    view.emit({ command: 'globalRolePanel.requestRaw', sourcePath: '/book/roles.json5', requestId: 1 });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    book.state.readHook = undefined; book.state.files.set('/book/roles.json5', 'new baseline'); await loadRaw(view, '/book/roles.json5', 2);
    release(); await Promise.resolve();
    expect(view.sent.filter(message => message.command === 'globalRolePanel.rawData').map(message => message.requestId)).toEqual([2]);
    expect(book.watchers.get('/book/roles.json5')?.size).toBe(1);
    view.emit({ command: 'globalRolePanel.closeRaw' }); expect(book.watchers.get('/book/roles.json5')?.size).toBe(0);
    await saveRaw(view, 'closed', 'new baseline', 2); expect(book.state.write).not.toHaveBeenCalled();
  });
  it('serializes saves and catches external changes that happen during a save', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    const before = book.state.files.get('/book/roles.json5')!; let release!: () => void;
    book.state.writeHook = () => new Promise(resolve => { release = resolve; });
    view.emit({ command: 'globalRolePanel.saveRaw', sourcePath: '/book/roles.json5', content: 'first', baseContent: before });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await saveRaw(view, 'second', before); expect(book.state.write).toHaveBeenCalledTimes(1);
    book.state.files.set('/book/roles.json5', 'external during save'); book.notify('/book/roles.json5'); release();
    await vi.waitFor(() => expect(view.sent.some(message => message.command === 'globalRolePanel.rawExternalUpdate' && message.content === 'external during save')).toBe(true));
    expect(view.sent.filter(message => message.command === 'globalRolePanel.rawSaved')).toHaveLength(0);
  });
  it('retires pending writes on a workspace roundtrip and removes all registrations on unload', async () => {
    const book = memoryHost(), view = open(book.host); await ready(view); await loadRaw(view);
    const before = book.state.files.get('/book/roles.json5')!; let release!: () => void;
    book.state.writeHook = () => new Promise(resolve => { release = resolve; });
    view.emit({ command: 'globalRolePanel.saveRaw', sourcePath: '/book/roles.json5', content: 'late', baseContent: before });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    for (const callback of [...control.folders]) callback(); for (const callback of [...control.folders]) callback(); release();
    await Promise.resolve(); await Promise.resolve();
    expect(view.closed).toBe(true); expect(book.state.files.get('/book/roles.json5')).toBe(before); expect(book.state.dispose).toHaveBeenCalledTimes(1);
    registrations[0]!.dispose(); expect(control.commands.size).toBe(0); expect(control.serializers.size).toBe(0); expect(control.configurations.size).toBe(0);
  });
});

async function renderPage(initialState: Record<string, unknown> = {}) {
  const script = await readFile('../andrea-novel-helper/src/compat-core/dist/global-role-panel/global-role-panel.js', 'utf8');
  const frame = new JSDOM('<!doctype html><html><head></head><body><div id="q-app"></div></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://roles.test/' });
  frames.push(frame); const win = frame.window, sent: Record<string, unknown>[] = [], saved: unknown[] = [];
  Object.assign(win, {
    TextEncoder, TextDecoder, scrollTo() {},
    acquireVsCodeApi: () => ({ postMessage: (message: Record<string, unknown>) => sent.push(message), getState: () => ({ favoriteNames: ['安娜'], ...initialState }), setState: (value: unknown) => saved.push(value) }),
    matchMedia: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    confirm: vi.fn(() => true),
  });
  win.eval(script);
  const post = (message: Message) => win.dispatchEvent(new win.MessageEvent('message', { data: message }));
  const data: Role[] = [{ name: '安娜', type: '主角', sourcePath: '/book/roles.json5', affiliation: '**组织**', future: '要移除的字段',
    illustrations: ['data:image/png;base64,aGVsbG8='] }, { name: '乙', type: '配角' }];
  post({ command: 'globalRolePanel.data', allRoles: data });
  await vi.waitFor(() => expect(win.document.body.textContent).toContain('安娜'));
  const click = (selector: string) => (win.document.querySelector(selector) as HTMLElement).click();
  const button = (text: string) => [...win.document.querySelectorAll('button')].find(node => node.textContent?.includes(text))!;
  return { win, sent, saved, post, click, button };
}
describe('original Code global role panel page built for Lite', () => {
  it('renders, searches and persists favorites using the original page', async () => {
    const page = await renderPage(); expect(page.sent[0]).toMatchObject({ command: 'globalRolePanel.ready' });
    const input = page.win.document.querySelector('.search-input input') as HTMLInputElement;
    input.value = '安娜'; input.dispatchEvent(new page.win.Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(page.win.document.querySelectorAll('.role-item')).toHaveLength(1));
    page.click('.role-item'); await vi.waitFor(() => expect(page.win.document.querySelector('.detail-name')?.textContent).toContain('安娜'));
    await vi.waitFor(() => expect(page.win.document.querySelector('.markdown-renderer strong')?.textContent).toBe('组织'));
    const favorite = page.win.document.querySelector('.detail-name button') as HTMLElement; favorite.click();
    await vi.waitFor(() => expect(page.saved.at(-1)).toMatchObject({ favoriteNames: [] }));
  });
  it('removes deleted fields from the selected detail on a full modified snapshot', async () => {
    const page = await renderPage(); page.click('.role-item');
    await vi.waitFor(() => expect(page.win.document.querySelector('.role-detail')?.textContent).toContain('要移除的字段'));
    page.post({ command: 'globalRolePanel.sync', modified: [{ name: '安娜', type: '主角', sourcePath: '/book/roles.json5' }] });
    await vi.waitFor(() => expect(page.win.document.querySelector('.role-detail')?.textContent).not.toContain('要移除的字段'));
  });
  it('clears the original multiple type filter without leaving a null value or losing the preference', async () => {
    const page = await renderPage({ filterTypes: ['主角'] });
    expect(page.win.document.querySelectorAll('.role-item')).toHaveLength(1);
    const filter = [...page.win.document.querySelectorAll('.toolbar button')].find(button => button.textContent?.includes('filter_alt')) as HTMLElement;
    filter.click();
    await vi.waitFor(() => expect(page.win.document.querySelector('.filter-dialog .q-field__focusable-action')).toBeTruthy());
    page.click('.filter-dialog .q-field__focusable-action');
    await vi.waitFor(() => expect(page.win.document.querySelectorAll('.role-item')).toHaveLength(2));
    expect(page.saved.at(-1)).toMatchObject({ filterTypes: [] });
  });
  it('collapses the list when selecting on a phone and previews embedded pictures in the original page', async () => {
    const page = await renderPage();
    page.win.matchMedia = (() => ({ matches: true, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })) as unknown as typeof page.win.matchMedia;
    page.click('.role-item');
    await vi.waitFor(() => expect(page.win.document.querySelector('.role-list')?.classList.contains('collapsed')).toBe(true));
    expect(page.win.document.querySelectorAll('.role-item.q-item--active')).toHaveLength(1);
    page.click('.illustration-card');
    await vi.waitFor(() => expect(page.win.document.querySelector('.image-preview')?.getAttribute('src')).toBe('data:image/png;base64,aGVsbG8='));
  });
  it('sends the loaded raw baseline, preserves later edits on save and blocks stale drafts after external updates', async () => {
    const page = await renderPage(); page.click('.role-item');
    await vi.waitFor(() => expect(page.button('Raw')).toBeDefined()); page.button('Raw').click();
    await vi.waitFor(() => expect(page.sent.some(message => message.command === 'globalRolePanel.requestRaw')).toBe(true));
    const request = page.sent.find(message => message.command === 'globalRolePanel.requestRaw')!;
    page.post({ command: 'globalRolePanel.rawData', sourcePath: '/book/roles.json5', requestId: request.requestId as number, content: 'baseline' });
    await vi.waitFor(() => expect(page.win.document.querySelector('textarea')).toBeTruthy());
    const input = page.win.document.querySelector('textarea')!; input.value = 'phone draft'; input.dispatchEvent(new page.win.Event('input', { bubbles: true }));
    await Promise.resolve();
    expect(input.value).toBe('phone draft'); page.button('保存').click();
    await vi.waitFor(() => expect(page.sent.at(-1)).toMatchObject({ command: 'globalRolePanel.saveRaw', content: 'phone draft', baseContent: 'baseline', requestId: request.requestId }));
    input.value = 'newer draft'; input.dispatchEvent(new page.win.Event('input', { bubbles: true }));
    page.post({ command: 'globalRolePanel.rawSaved', sourcePath: '/book/roles.json5', requestId: request.requestId as number, content: 'phone draft' });
    await Promise.resolve(); expect(input.value).toBe('newer draft');
    page.post({ command: 'globalRolePanel.rawExternalUpdate', sourcePath: '/book/roles.json5', requestId: request.requestId as number, content: 'external' });
    await vi.waitFor(() => expect(page.win.document.body.textContent).toContain('外部'));
    expect(input.value).toBe('newer draft'); expect(page.button('保存').disabled).toBe(true);
    page.win.dispatchEvent(new page.win.Event('pagehide'));
    page.post({ command: 'globalRolePanel.data', allRoles: [{ name: 'should not remount', type: '主角' }] });
    expect(page.win.document.querySelector('#q-app')?.children).toHaveLength(0);
  });
});
