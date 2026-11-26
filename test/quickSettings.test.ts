import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { EventEmitter, CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import { PortableSettingsProvider } from '../../andrea-novel-helper/src/Provider/view/portableSettingsProvider';
import { registerPortableSettingsPages } from '../../andrea-novel-helper/src/Provider/view/portableQuickSettingsPage';
import { buildModelsUrl, fetchLlmModelsFromApi } from '../../andrea-novel-helper/src/Provider/view/settingsModels';
import { SettingsWebviewProvider } from '../../andrea-novel-helper/src/Provider/view/settingView';
import { PortableSettingsWebviewProvider, registerPortableSettingsView } from '../../andrea-novel-helper/src/Provider/view/portableSettingsView';

vi.mock('../../andrea-novel-helper/src/Provider/utils/html-builder', () => ({ buildHtml: (_view: unknown, options: { route: string }) => `<main>${options.route}</main>` }));
vi.mock('../../andrea-novel-helper/src/utils/i18n', () => ({ getTranslation: (_key: string, fallback: string) => fallback }));

const control = vi.hoisted(() => ({
  folders: new Set<() => void>(), commands: new Map<string, () => unknown>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(),
  inspect: vi.fn(), update: vi.fn(), execute: vi.fn(), create: vi.fn(), info: vi.fn(), registerView: vi.fn(), hasWorkspace: true,
}));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    Disposable, Uri: URI, ConfigurationTarget: { Global: 1, Workspace: 2 }, ViewColumn: { Active: -1 }, env: { language: 'zh-cn' },
    commands: { executeCommand: control.execute, registerCommand(id: string, run: () => unknown) { control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    window: { showInformationMessage: control.info, createWebviewPanel: control.create, registerWebviewViewProvider: control.registerView, registerWebviewPanelSerializer(id: string, value: vscode.WebviewPanelSerializer) { control.serializers.set(id, value); return new Disposable(() => control.serializers.delete(id)); } },
    workspace: { get workspaceFolders() { return control.hasWorkspace ? [{ name: 'book', uri: '/book', index: 0 }] : undefined; },
      getConfiguration: () => ({ inspect: control.inspect, update: control.update }),
      onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); } },
  };
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Original heterogeneous Webview messages at the test boundary.
type Message = Record<string, any>;
const cleanup: { dispose(): void }[] = [], frames: JSDOM[] = [];
function makeContext(versionHandled = true) {
  const state = new Map<string, unknown>(versionHandled ? [['andrea.quickSettings.settingsWizardHandled.v2.test', true]] : []);
  const context = { extensionUri: URI.parse('anh-extension://settings/'), subscriptions: [], extension: { packageJSON: { version: 'test', contributes: CODE_CONFIGURATION_CONTRIBUTIONS } },
    globalState: { get: (key: string) => state.get(key), update: (key: string, value: unknown) => { state.set(key, value); return Promise.resolve(); } },
  } as unknown as vscode.ExtensionContext;
  return { context, state };
}
function makePanel() {
  const messages = new EventEmitter<unknown>(), closed = new EventEmitter<void>(), sent: Message[] = [];
  let disposed = false;
  return { title: '', reveal: vi.fn(), get disposed() { return disposed; }, sent,
    webview: { html: '', options: {}, asWebviewUri: (uri: vscode.Uri) => uri, onDidReceiveMessage: messages.event, postMessage: (message: Message) => { sent.push(message); return Promise.resolve(true); } },
    onDidDispose: closed.event, emit: (message: unknown) => messages.fire(message),
    dispose() { if (disposed) return; disposed = true; closed.fire(); messages.dispose(); closed.dispose(); },
  };
}
function manager(versionHandled = true) {
  const { context, state } = makeContext(versionHandled);
  const instance = registerPortableSettingsPages(context, { buildHtml: () => '', buildPageHtml: (_view, page) => `<main>${page}</main>` }); cleanup.push(instance);
  return { instance, state };
}
function provider(transport?: typeof fetch, modelTimeoutMs?: number) {
  const sent: Message[] = [];
  const instance = new PortableSettingsProvider(makeContext().context, { buildHtml: () => '', ...(transport ? { fetch: transport } : {}), ...(modelTimeoutMs ? { modelTimeoutMs } : {}) });
  instance.setExternalWebview({ postMessage: (message: Message) => { sent.push(message); return Promise.resolve(true); } } as unknown as vscode.Webview); cleanup.push(instance);
  return { instance, sent };
}
beforeEach(() => { control.hasWorkspace = true; control.registerView.mockReset().mockReturnValue({ dispose: vi.fn() }); control.inspect.mockReset(); control.update.mockReset().mockResolvedValue(undefined); control.execute.mockReset().mockResolvedValue(undefined); control.info.mockReset().mockResolvedValue(undefined); control.create.mockReset().mockImplementation(makePanel); });
afterEach(() => { for (const item of cleanup.splice(0).reverse()) item.dispose(); for (const frame of frames.splice(0)) frame.window.close(); expect(control.folders.size).toBe(0); });

describe('shared Code settings and first-use wizard', () => {
  it('registers the original retained settings view and cleans a failed registration after resolution', () => {
    const context = makeContext().context;
    const registration = registerPortableSettingsView(context, { buildHtml: () => '<main>原设置侧栏</main>' }); cleanup.push(registration);
    expect(control.registerView).toHaveBeenCalledWith('andrea.settingsView', expect.any(PortableSettingsWebviewProvider), { webviewOptions: { retainContextWhenHidden: true } });
    const view = makePanel();
    (control.registerView.mock.calls[0]![1] as PortableSettingsWebviewProvider).resolveWebviewView(view as unknown as vscode.WebviewView);
    expect(view.webview.html).toContain('原设置侧栏'); registration.dispose(); expect(control.folders.size).toBe(0);
    control.registerView.mockImplementationOnce((_id: string, provider: PortableSettingsWebviewProvider) => {
      provider.resolveWebviewView(makePanel() as unknown as vscode.WebviewView); throw new Error('注册失败');
    });
    expect(() => registerPortableSettingsView(context, { buildHtml: () => '' })).toThrow('注册失败');
    expect(control.folders.size).toBe(0);
  });
  it('cancels sidebar model discovery and rejects later messages when resolution is cancelled', async () => {
    let aborted = false, cancelled = false;
    const cancellation = new EventEmitter<void>(); cleanup.push(cancellation);
    const transport = vi.fn<typeof fetch>().mockImplementation((_url, options) => new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('取消')); }, { once: true });
    }));
    const provider = new PortableSettingsWebviewProvider(makeContext().context, { buildHtml: () => '', fetch: transport }); cleanup.push(provider);
    const view = makePanel();
    provider.resolveWebviewView(view as unknown as vscode.WebviewView, undefined, { get isCancellationRequested() { return cancelled; }, onCancellationRequested: cancellation.event });
    view.emit({ command: 'fetchLlmModels', itemId: 'AndreaNovelHelper.typo.clientLLM.model', requestId: 'models', apiBase: 'https://example.invalid/v1' });
    await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce());
    cancelled = true; cancellation.fire(); await vi.waitFor(() => expect(aborted).toBe(true));
    view.emit({ command: 'saveSettings', settings: { 'editor.fontSize': 22 } });
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(control.update).not.toHaveBeenCalled(); expect(view.sent).toEqual([]); expect(control.folders.size).toBe(0);
  });
  it('rejects an HTML build that retires its host before publication and releases all listeners', () => {
    let retired = false;
    const provider = new PortableSettingsWebviewProvider(makeContext().context, {
      assertCurrent() { if (retired) throw new Error('工程已退休'); }, buildHtml() { retired = true; return '<main>过期页面</main>'; },
    }); cleanup.push(provider);
    const view = makePanel(); expect(() => provider.resolveWebviewView(view as unknown as vscode.WebviewView)).toThrow('工程已退休');
    expect(view.webview.html).toBe(''); expect(control.folders.size).toBe(0);
  });
  it('retires a native sidebar session before attaching another view and rejects its queued writes', async () => {
    const sidebar = new SettingsWebviewProvider(makeContext().context); cleanup.push(sidebar);
    const first = makePanel(), second = makePanel();
    sidebar.resolveWebviewView(first as unknown as vscode.WebviewView);
    let release!: () => void;
    control.update.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    first.emit({ command: 'saveSettings', requestId: 1, settings: { 'editor.fontSize': 20 } });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    first.emit({ command: 'saveSettings', requestId: 2, settings: { 'editor.fontSize': 24 } });
    sidebar.resolveWebviewView(second as unknown as vscode.WebviewView);
    release(); await new Promise<void>(resolve => setImmediate(resolve));
    expect(control.update).toHaveBeenCalledTimes(1); expect(first.sent).toHaveLength(0); expect(second.sent).toHaveLength(0);
    second.emit({ command: 'saveSettings', requestId: 3, settings: { 'editor.fontSize': 26 } });
    await vi.waitFor(() => expect(second.sent.some(message => message.command === 'settingsSaved' && message.requestId === 3)).toBe(true));
    sidebar.dispose(); expect(control.folders.size).toBe(0);
  });
  it('retains original advanced quick settings, source metadata and nested values', async () => {
    control.inspect.mockImplementation((key: string) => key === 'andrea.typeset.pairs' ? { globalValue: [['「', '」']] } : undefined);
    const f = provider(); await f.instance.refresh();
    const items = f.sent.at(-1)!.data.configItems as Message[];
    expect(items.find(item => item.id === 'andrea.typeset.pairs')).toMatchObject({ quickSetting: true, value: [['「', '」']], valueSource: 'global', hasWorkspaceValue: false });
    expect(items.find(item => item.id === 'AndreaNovelHelper.completion.triggerMode')?.quickSetting).toBe(true);
    expect(items.find(item => item.id === 'AndreaNovelHelper.docRoles.typeOrder')?.quickSetting).toBe(true);
    await f.instance.processMessage({ command: 'saveSettings', requestId: 1, settings: { 'andrea.typeset.pairs': [['「', '」']] } });
    expect(control.update).toHaveBeenCalledWith('andrea.typeset.pairs', [['「', '」']], 2);
  });
  it('opens singleton quick/full pages and restores both original page surfaces', async () => {
    manager(); control.commands.get('andrea.openGraphicalQuickSettings')!(); control.commands.get('andrea.openGraphicalQuickSettings')!(); control.commands.get('andrea.openFullSettings')!();
    expect(control.create).toHaveBeenCalledTimes(2);
    const first = control.create.mock.results[0]!.value as ReturnType<typeof makePanel>; expect(first.reveal).toHaveBeenCalled(); expect(first.webview.html).toContain('quick-settings');
    const restored = makePanel(); await control.serializers.get('quickSettings')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, {});
    expect(first.disposed).toBe(true); expect(restored.title).toBe('图形化快速设置');
    for (const callback of [...control.folders]) callback(); expect(restored.disposed).toBe(true);
  });
  it('opens a requested wizard after settings are ready and persists the original handled keys on closing', async () => {
    const f = manager(); control.info.mockResolvedValueOnce('全局设置');
    await control.commands.get('andrea.openSettingsWizard')!(); const view = control.create.mock.results[0]!.value as ReturnType<typeof makePanel>;
    expect(view.sent).toHaveLength(0); view.emit({ command: 'getSettings' });
    await vi.waitFor(() => expect(view.sent.some(message => message.command === 'openSettingsWizard' && message.scope === 'global')).toBe(true));
    expect(view.sent[0]!.command).toBe('settingsData');
    view.emit({ command: 'settingsWizardHandled', reason: 'close' });
    await vi.waitFor(() => expect(f.state.get('andrea.settingsWizard.firstUseHandled.v2')).toBe(true));
    expect(f.state.get('andrea.quickSettings.settingsWizardHandled.v2.test')).toBe(true); expect(control.update).not.toHaveBeenCalled();
  });
  it('runs first-use onboarding once at a time and supports global-only projects', async () => {
    const f = manager(false); control.hasWorkspace = false; control.info.mockResolvedValueOnce('全局设置').mockResolvedValueOnce('打开向导');
    await Promise.all([f.instance.maybePromptFirstUse(), f.instance.maybePromptFirstUse()]); expect(control.info).toHaveBeenCalledTimes(2);
    expect(control.info.mock.calls[0]![0]).toContain('只能写入全局设置');
    const view = control.create.mock.results[0]!.value as ReturnType<typeof makePanel>; view.emit({ command: 'getSettings' });
    await vi.waitFor(() => expect(view.sent.some(message => message.command === 'openSettingsWizard' && message.scope === 'global')).toBe(true));
    expect(control.info).toHaveBeenCalledTimes(2); expect(control.update).not.toHaveBeenCalled();
  });
  it('cancels pending onboarding after a workspace roundtrip without marking another workspace handled', async () => {
    const f = manager(false); let release!: (choice: string) => void;
    control.info.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const task = f.instance.maybePromptFirstUse(); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    for (const callback of [...control.folders]) { callback(); callback(); }
    release('项目设置'); await task;
    expect(control.create).not.toHaveBeenCalled(); expect(f.state.size).toBe(0);
  });
  it('suppresses repeated version prompts after declining and refuses unrelated commands', async () => {
    const f = manager(false); control.commands.get('andrea.openGraphicalQuickSettings')!();
    const view = control.create.mock.results[0]!.value as ReturnType<typeof makePanel>; view.emit({ command: 'getSettings' });
    await vi.waitFor(() => expect(f.state.get('andrea.settingsWizard.firstUseHandled.v2')).toBe(true));
    view.emit({ command: 'getSettings' }); await Promise.resolve(); expect(control.info).toHaveBeenCalledTimes(1);
    view.emit({ command: 'runCommand', commandId: 'vscode.openFolder' });
    await vi.waitFor(() => expect(view.sent.some(message => message.command === 'error')).toBe(true)); expect(control.execute).not.toHaveBeenCalled();
  });
});

describe('Code settings model discovery', () => {
  it('preserves query parameters and uses the correct OpenAI/Gemini authentication', async () => {
    expect(buildModelsUrl('https://example.test/v1?region=local', 'demo')).toBe('https://example.test/v1/models?region=local');
    expect(buildModelsUrl('https://generativelanguage.googleapis.com/v1beta/models?pageSize=5', 'demo')).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=5&key=demo');
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: ['model2', { id: 'model1' }, 'model2', '', null] })));
    expect(await fetchLlmModelsFromApi('https://example.test/v1', 'demo', transport)).toEqual([{ id: 'model1', label: 'model1' }, { id: 'model2', label: 'model2' }]);
    expect(transport.mock.calls[0]![1]?.headers).toMatchObject({ Authorization: 'Bearer demo' });
    transport.mockResolvedValue(new Response(JSON.stringify({ models: [{ name: 'models/gemini', displayName: 'Gemini' }] })));
    expect(await fetchLlmModelsFromApi('https://generativelanguage.googleapis.com/v1beta', 'demo', transport)).toEqual([{ id: 'gemini', label: 'gemini - Gemini' }]);
    expect(transport.mock.calls[1]![1]?.headers).not.toHaveProperty('Authorization');
    expect(() => buildModelsUrl('file:///models', '')).toThrow('HTTP');
  });
  it('does not let superseded or retired model responses overwrite the current selector', async () => {
    let release!: (response: Response) => void;
    const transport = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise(resolve => { release = resolve; })).mockResolvedValueOnce(new Response(JSON.stringify({ data: ['new'] })));
    const f = provider(transport), message = { command: 'fetchLlmModels', itemId: 'AndreaNovelHelper.typo.clientLLM.model', apiBase: 'https://example.test/v1' };
    const old = f.instance.processMessage({ ...message, requestId: 'old' });
    await f.instance.processMessage({ ...message, requestId: 'new' }); release(new Response(JSON.stringify({ data: ['old'] }))); await old;
    expect(f.sent.filter(message => message.command === 'llmModelsFetched').map(message => message.requestId)).toEqual(['new']);
    transport.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const retired = f.instance.processMessage({ ...message, requestId: 'retired' });
    for (const callback of [...control.folders]) callback(); release(new Response(JSON.stringify({ data: ['retired'] }))); await retired;
    expect(f.sent.filter(message => message.command === 'llmModelsFetched').map(message => message.requestId)).toEqual(['new']);
  });
  it('times out pending requests and rejects unknown selectors without calling the network', async () => {
    const transport = vi.fn<typeof fetch>().mockImplementation((_url, options) => new Promise((_resolve, reject) => { options?.signal?.addEventListener('abort', () => reject(new Error('timed out')), { once: true }); }));
    const f = provider(transport, 5);
    await f.instance.processMessage({ command: 'fetchLlmModels', itemId: 'AndreaNovelHelper.typo.clientLLM.model', requestId: 'timeout', apiBase: 'https://example.test/v1' });
    expect(f.sent.at(-1)).toMatchObject({ command: 'llmModelsFetchFailed', requestId: 'timeout' });
    await f.instance.processMessage({ command: 'fetchLlmModels', itemId: 'unrelated.setting', apiBase: 'https://example.test/v1' }); expect(transport).toHaveBeenCalledTimes(1);
  });
});

async function render(page: 'quick-settings' | 'settings' = 'quick-settings') {
  const f = provider(); await f.instance.refresh(); const snapshot = f.sent.at(-1)!;
  const script = await readFile('../andrea-novel-helper/src/compat-core/dist/settings-pages/settings-pages.js', 'utf8');
  const frame = new JSDOM('<!doctype html><iframe></iframe>', { runScripts: 'dangerously', pretendToBeVisual: true }); frames.push(frame);
  const win = frame.window.document.querySelector('iframe')!.contentWindow! as unknown as typeof frame.window;
  win.document.body.dataset.page = page; win.document.body.innerHTML = '<div id="q-app"></div>';
  const sent: Message[] = [], alert = vi.fn();
  const post = (message: Message) => win.dispatchEvent(new win.MessageEvent('message', { data: message }));
  Object.assign(win, { alert, acquireVsCodeApi: () => ({ postMessage(message: Message) { sent.push(message); if (message.command === 'getSettings') post({ ...structuredClone(snapshot), requestId: message.requestId }); }, getState: () => ({}), setState() {} }) });
  // Shadow dynamic Function constructors in the actual bundle: preview translations must work under its no-unsafe-eval CSP.
  win.eval(`(function(Function) { ${script}\n})(function() { throw new Error('Dynamic code compilation is blocked'); });`);
  await vi.waitFor(() => expect(win.document.querySelector(page === 'settings' ? '.config-section' : '.setting-card')).toBeTruthy());
  const button = (text: string, selector = 'button') => [...win.document.querySelectorAll<HTMLButtonElement>(selector)].find(button => button.textContent?.trim() === text)!;
  const openWizard = async () => { post({ command: 'openSettingsWizard', scope: 'workspace' }); await vi.waitFor(() => expect(win.document.querySelector('.wizard-panel')).toBeTruthy()); };
  const review = async () => { const steps = win.document.querySelectorAll<HTMLButtonElement>('.wizard-step'); steps[steps.length - 1]!.click(); await Promise.resolve(); };
  return { win, sent, post, alert, button, openWizard, review };
}
describe('original Code quick settings and wizard build', () => {
  it('mounts the real page with all previews, advanced arrays and the standard iframe bridge', async () => {
    const page = await render(); expect(page.win.parent).not.toBe(page.win); expect(page.sent[0]?.command).toBe('getSettings');
    expect(page.win.document.querySelector('.graphical-array-editor')).toBeTruthy(); expect(page.win.document.querySelector('.role-list-preview')).toBeTruthy();
    expect(page.win.document.querySelector('.role-list-preview')?.textContent).not.toContain('quickSettings.');
    page.button('完整设置').click(); expect(page.sent.at(-1)?.command).toBe('openFullSettings');
    const array = page.win.document.querySelector('.pair-preset') as HTMLButtonElement; array.click(); await Promise.resolve();
    expect(page.sent.some(message => message.command === 'updateSetting' && message.key === 'andrea.typeset.pairs' && Array.isArray(message.value))).toBe(true);
  });
  it('stages original wizard presets without writing and discards staged values without creating overrides', async () => {
    const page = await render(); await page.openWizard(); await page.review(); page.button('暂存', '.wizard-footer button').click(); await Promise.resolve();
    expect(page.win.document.querySelector('.wizard-panel')).toBeNull();
    expect(page.sent.some(message => message.command === 'saveSettings' || message.command === 'updateSetting')).toBe(false);
    expect(page.win.document.querySelector('.btn-reset')).toBeTruthy(); (page.win.document.querySelector('.btn-reset') as HTMLButtonElement).click(); await Promise.resolve();
    expect(page.sent.some(message => message.command === 'updateSetting')).toBe(false); expect(page.win.document.querySelector('.btn-reset')).toBeNull();
  });
  it('saves wizard presets only on explicit save and keeps failed saves dirty', async () => {
    const page = await render(); await page.openWizard(); await page.review(); page.button('保存', '.wizard-footer button').click(); await Promise.resolve();
    const save = page.sent.find(message => message.command === 'saveSettings')!; expect(save.scope).toBe('workspace'); expect(save.settings['editor.wordWrap']).toBe('on');
    page.post({ command: 'error', requestId: save.requestId, message: 'dirty settings file' }); await Promise.resolve();
    expect(page.win.document.querySelector('.btn-reset')).toBeTruthy(); expect(page.win.document.querySelector('.status-message')?.textContent).toContain('dirty settings file');
    page.button('保存', '.header-actions button').click(); const retry = page.sent.filter(message => message.command === 'saveSettings').at(-1)!;
    page.post({ command: 'settingsSaved', requestId: save.requestId, scope: 'workspace' }); await Promise.resolve();
    expect(page.win.document.querySelector('.btn-save')?.textContent).toContain('保存中');
    page.post({ command: 'settingsSaved', requestId: retry.requestId, scope: 'workspace' }); await Promise.resolve();
    expect(page.win.document.querySelector('.btn-reset')).toBeNull();
    page.win.dispatchEvent(new page.win.Event('pagehide')); expect(page.win.document.querySelector('#q-app')?.children).toHaveLength(0);
  });
  it('opens the original full settings page and confirms saves before clearing dirty state', async () => {
    const page = await render('settings');
    const input = page.win.document.querySelector('.config-section input[type="number"]') as HTMLInputElement; input.value = '2'; input.dispatchEvent(new page.win.Event('input', { bubbles: true })); await Promise.resolve();
    const saveButton = page.win.document.querySelector('.btn-save') as HTMLButtonElement; saveButton.click(); const save = page.sent.find(message => message.command === 'saveSettings')!; expect(save).toBeTruthy();
    page.post({ command: 'error', requestId: save.requestId, message: 'failed' }); await Promise.resolve(); expect(saveButton.disabled).toBe(false);
    page.win.dispatchEvent(new page.win.Event('pagehide')); expect(page.win.document.querySelector('#q-app')?.children).toHaveLength(0);
  });
});
