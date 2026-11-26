import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { EventEmitter } from '@anh/compat-core';
import { PortableEditorSettingsProvider, registerPortableEditorSettingsPage } from '../../andrea-novel-helper/src/Provider/view/portableEditorSettingsProvider';

const control = vi.hoisted(() => ({
  folders: new Set<() => void>(), commands: new Map<string, () => unknown>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(),
  inspect: vi.fn(), update: vi.fn(), execute: vi.fn(), create: vi.fn(),
}));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  return {
    Disposable, ConfigurationTarget: { Global: 1, Workspace: 2 }, ViewColumn: { Active: -1 }, env: { language: 'zh-cn' },
    commands: { executeCommand: control.execute, registerCommand(id: string, run: () => unknown) { control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    window: { createWebviewPanel: control.create, registerWebviewPanelSerializer(id: string, value: vscode.WebviewPanelSerializer) { control.serializers.set(id, value); return new Disposable(() => control.serializers.delete(id)); } },
    workspace: { getConfiguration: () => ({ inspect: control.inspect, update: control.update }),
      onDidChangeWorkspaceFolders(listener: () => void) { control.folders.add(listener); return new Disposable(() => control.folders.delete(listener)); } },
  };
});
const schema = {
  'andrea.typeset.enableSmartEnter': { type: 'boolean', default: true, description: '%smart%' },
  'AndreaNovelHelper.custom.count': { type: 'integer', default: 1, minimum: 0, maximum: 10 },
  'AndreaNovelHelper.custom.nullable': { type: ['null', 'string'], default: null },
};
function context(configuration: unknown = [{ properties: schema }]) {
  return { extensionUri: URI.parse('anh-extension://test/'), subscriptions: [], extension: { packageJSON: { contributes: { configuration } } } } as unknown as vscode.ExtensionContext;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Captures the heterogeneous original Webview protocol at its test boundary.
type Message = Record<string, any>;
const cleanup: { dispose(): void }[] = [], frames: JSDOM[] = [];
function provider(configuration?: unknown) {
  const sent: Message[] = [];
  const instance = new PortableEditorSettingsProvider(context(configuration), { buildHtml: () => '', translate: (key, fallback) => key === 'smart' ? '智慧切段' : fallback });
  instance.setExternalWebview({ postMessage: (message: Message) => { sent.push(message); return Promise.resolve(true); } } as unknown as vscode.Webview);
  cleanup.push(instance);
  return { instance, sent };
}
function panel() {
  const messages = new EventEmitter<unknown>(), closed = new EventEmitter<void>();
  let disposed = false;
  const view = { title: '', reveal: vi.fn(), get disposed() { return disposed; },
    webview: { html: '', options: {}, onDidReceiveMessage: messages.event, postMessage: vi.fn(() => Promise.resolve(true)) },
    onDidDispose: closed.event, emit: (message: unknown) => messages.fire(message),
    dispose() { if (disposed) return; disposed = true; closed.fire(); messages.dispose(); closed.dispose(); },
  };
  return view;
}
beforeEach(() => {
  control.inspect.mockReset().mockImplementation(() => undefined);
  control.update.mockReset().mockResolvedValue(undefined);
  control.create.mockReset().mockImplementation(panel);
  control.execute.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  for (const item of cleanup.splice(0).reverse()) item.dispose();
  for (const frame of frames.splice(0)) frame.window.close();
  expect(control.folders.size).toBe(0);
});
describe('shared Code enhanced editor settings provider', () => {
  it('uses the actual extension manifest, original labels, quick keys and built-in editor schemas', async () => {
    const { instance, sent } = provider(); await instance.refresh();
    const data = sent.at(-1)!.data;
    expect(data.configItems.find((item: Message) => item.id === 'andrea.typeset.enableSmartEnter')).toMatchObject({ value: true, description: '智慧切段', quickSetting: true });
    expect(data.configItems.find((item: Message) => item.id === 'editor.fontSize')).toMatchObject({ value: 14, minimum: 6, maximum: 80 });
    expect(data.sections.find((item: Message) => item.id === 'andrea.typeset').name).toBe('排版设置');
    expect(data.configItems.filter((item: Message) => item.id === 'editor.fontSize')).toHaveLength(1);
  });
  it('supports an object configuration contribution and retains false, zero and null', async () => {
    control.inspect.mockImplementation((key: string) => ({ globalValue: key.endsWith('count') ? 0 : key.endsWith('nullable') ? null : false }));
    const { instance, sent } = provider({ properties: schema }); await instance.refresh();
    const items = sent.at(-1)!.data.configItems;
    expect(items.find((item: Message) => item.id.endsWith('enableSmartEnter')).value).toBe(false);
    expect(items.find((item: Message) => item.id.endsWith('count')).value).toBe(0);
    expect(items.find((item: Message) => item.id.endsWith('nullable')).value).toBeNull();
  });
  it('inherits global settings in workspace scope and excludes workspace overrides in global scope', async () => {
    control.inspect.mockReturnValue({ defaultValue: 14, globalValue: 20, workspaceValue: 25 });
    const { instance, sent } = provider(); await instance.refresh();
    expect(sent.at(-1)!.data.configItems.find((item: Message) => item.id === 'editor.fontSize').value).toBe(25);
    await instance.processMessage({ command: 'setScope', scope: 'global' });
    expect(sent.at(-1)!.data.configItems.find((item: Message) => item.id === 'editor.fontSize').value).toBe(20);
    control.inspect.mockReturnValue({ defaultValue: 14, globalValue: 20 });
    await instance.processMessage({ command: 'setScope', scope: 'workspace' });
    expect(sent.at(-1)!.data.configItems.find((item: Message) => item.id === 'editor.fontSize').value).toBe(20);
  });
  it.each([
    { 'editor.fontSize': 200 }, { 'editor.fontSize': Number.NaN }, { 'editor.wordWrap': 'unknown' },
    { 'andrea.typeset.enableSmartEnter': 'true' }, { 'AndreaNovelHelper.custom.count': 0.5 }, { 'unrelated.future': true },
  ])('validates the whole batch before any write: %j', async invalid => {
    const { instance, sent } = provider();
    await instance.processMessage({ command: 'saveSettings', requestId: 1, settings: { 'editor.fontFamily': 'Safe', ...invalid } });
    expect(control.update).not.toHaveBeenCalled(); expect(sent.at(-1)).toMatchObject({ command: 'error', requestId: 1 });
  });
  it('serializes edits and preserves their requested scope when later scope messages arrive', async () => {
    let release!: () => void;
    control.update.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const { instance, sent } = provider();
    const one = instance.processMessage({ command: 'updateSetting', key: 'editor.fontSize', value: 20 });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const two = instance.processMessage({ command: 'saveSettings', requestId: 2, settings: { 'editor.fontFamily': 'Phone' } });
    const scope = instance.processMessage({ command: 'setScope', scope: 'global' });
    expect(control.update).toHaveBeenCalledTimes(1);
    release(); await Promise.all([one, two, scope]);
    expect(control.update.mock.calls).toEqual([['editor.fontSize', 20, 2], ['editor.fontFamily', 'Phone', 2]]);
    expect(sent.some(message => message.command === 'settingsSaved' && message.requestId === 2 && message.scope === 'workspace')).toBe(true);
    expect(sent.at(-1)!.data.currentScope).toBe('global');
  });
  it('reports a failed write without acknowledging success and still accepts a retry', async () => {
    control.update.mockRejectedValueOnce(new Error('dirty settings document'));
    const { instance, sent } = provider();
    const message = { command: 'saveSettings', settings: { 'editor.fontSize': 18 }, requestId: 3, scope: 'global' };
    await instance.processMessage(message);
    expect(sent.at(-1)).toMatchObject({ command: 'error', requestId: 3, message: 'dirty settings document' });
    await instance.processMessage({ ...message, requestId: 4 });
    expect(sent.at(-1)).toMatchObject({ command: 'settingsSaved', scope: 'global', requestId: 4 });
    expect(control.update).toHaveBeenLastCalledWith('editor.fontSize', 18, 1);
  });
  it('retires queued requests on a workspace roundtrip and rejects stale page sessions', async () => {
    let release!: () => void;
    control.update.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const { instance, sent } = provider();
    const one = instance.processMessage({ command: 'updateSetting', key: 'editor.fontSize', value: 20 });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const two = instance.processMessage({ command: 'updateSetting', key: 'editor.fontSize', value: 21 });
    for (const listener of [...control.folders]) { listener(); listener(); }
    release(); await Promise.all([one, two]); await instance.refresh();
    expect(control.update).toHaveBeenCalledTimes(1);
    expect(sent.at(-1)).toMatchObject({ command: 'settingsData', sessionId: 2 });
    await instance.processMessage({ command: 'updateSetting', sessionId: 0, key: 'editor.fontSize', value: 30 });
    expect(control.update).toHaveBeenCalledTimes(1);
  });
  it('opens a singleton tab, restores through the original serializer and closes on workspace changes/unload', async () => {
    const registration = registerPortableEditorSettingsPage(context(), { buildHtml: () => '<main>original Code page</main>' }); cleanup.push(registration);
    control.commands.get('andrea.openEditorSettingsEnhanced')!(); control.commands.get('andrea.openEditorSettingsEnhanced')!();
    expect(control.create).toHaveBeenCalledTimes(1);
    const first = control.create.mock.results[0]!.value as ReturnType<typeof panel>;
    expect(first.reveal).toHaveBeenCalled(); expect(first.webview.html).toContain('original Code page');
    for (const listener of [...control.folders]) listener(); expect(first.disposed).toBe(true);
    const restored = panel(); await control.serializers.get('editorSettingsEnhanced')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, {});
    expect(restored.title).toBe('编辑器设置'); registration.dispose(); expect(restored.disposed).toBe(true);
    expect(control.commands.size).toBe(0); expect(control.serializers.size).toBe(0);
  });
});

async function renderPage() {
  const script = await readFile('../andrea-novel-helper/src/compat-core/dist/editor-settings-enhanced/editor-settings-enhanced.js', 'utf8');
  const outer = new JSDOM('<!doctype html><iframe></iframe>', { runScripts: 'dangerously', pretendToBeVisual: true }); frames.push(outer);
  const win = outer.window.document.querySelector('iframe')!.contentWindow! as unknown as typeof outer.window;
  win.document.body.innerHTML = '<div id="q-app"></div>';
  const sent: Message[] = [], alert = vi.fn();
  const data = { command: 'settingsData', sessionId: 7, data: { currentScope: 'workspace', sections: [{ id: 'editor', name: '编辑器' }], configItems: [
    { id: 'editor.fontFamily', type: 'string', section: 'editor', name: '字体 <img src=x onerror=evil()>', description: '正文 <script>evil()</script>', value: 'Old', defaultValue: 'Default' },
  ] } };
  const post = (message: Message) => win.dispatchEvent(new win.MessageEvent('message', { data: message }));
  Object.assign(win, { alert, acquireVsCodeApi: () => ({ postMessage(message: Message) { sent.push(message); if (message.command === 'getSettings') post(data); }, getState: () => ({}), setState() {} }) });
  win.eval(script);
  await vi.waitFor(() => expect(win.document.querySelector('input.config-input')).toBeTruthy());
  const edit = async (value: string) => {
    const input = win.document.querySelector('input.config-input') as HTMLInputElement;
    input.value = value; input.dispatchEvent(new win.Event('input', { bubbles: true }));
    await Promise.resolve();
  };
  const save = () => (win.document.querySelector('.btn-save') as HTMLButtonElement).click();
  return { win, sent, alert, post, edit, save, data };
}
describe('actual original Code enhanced settings Vue page', () => {
  it('uses the standard Code API inside an iframe and registers its listener before the initial request', async () => {
    const page = await renderPage(); expect(page.win.parent).not.toBe(page.win);
    expect(page.sent[0]).toMatchObject({ command: 'getSettings' });
    await page.edit('Phone');
    expect(page.sent.at(-1)).toMatchObject({ command: 'updateSetting', key: 'editor.fontFamily', value: 'Phone', scope: 'workspace', sessionId: 7 });
    expect(page.win.document.querySelector('.config-title img')).toBeNull();
    expect(page.win.document.querySelector('.config-description script')).toBeNull();
  });
  it('ignores stale scope replies, waits for the selected scope and toggles the settings categories', async () => {
    const page = await renderPage();
    expect(page.win.document.querySelector('.settings-content')?.hasAttribute('inert')).toBe(false);
    const toggle = page.win.document.querySelector('.sidebar-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false'); toggle.click(); await Promise.resolve();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const buttons = page.win.document.querySelectorAll<HTMLButtonElement>('.scope-btn');
    buttons[0]!.click(); await Promise.resolve(); const global = page.sent.at(-1)!;
    buttons[1]!.click(); await Promise.resolve(); const workspace = page.sent.at(-1)!;
    expect(page.win.document.querySelector('.settings-content')?.hasAttribute('inert')).toBe(true);
    page.post({ ...page.data, requestId: global.requestId, data: { ...page.data.data, currentScope: 'global' } }); await Promise.resolve();
    expect(page.win.document.querySelector('.settings-content')?.hasAttribute('inert')).toBe(true);
    page.post({ ...page.data, requestId: workspace.requestId }); await Promise.resolve();
    expect(page.win.document.querySelector('.settings-content')?.hasAttribute('inert')).toBe(false);
    await page.edit('Workspace font'); expect(page.sent.at(-1)).toMatchObject({ command: 'updateSetting', scope: 'workspace' });
  });
  it('keeps failed saves dirty, ignores stale acks, and preserves edits typed while saving', async () => {
    const page = await renderPage(); await page.edit('Phone'); page.save();
    const first = page.sent.at(-1)!; expect(first.command).toBe('saveSettings');
    page.post({ command: 'error', requestId: first.requestId, message: 'failed' }); await Promise.resolve();
    expect(page.win.document.querySelector('.btn-reset')?.textContent).toContain('1');
    page.save(); const second = page.sent.at(-1)!;
    page.post({ command: 'settingsSaved', scope: 'workspace', requestId: first.requestId }); await Promise.resolve();
    expect((page.win.document.querySelector('.btn-save') as HTMLButtonElement).disabled).toBe(true);
    await page.edit('Newer');
    page.post({ command: 'settingsSaved', scope: 'workspace', requestId: second.requestId }); await Promise.resolve();
    expect((page.win.document.querySelector('input.config-input') as HTMLInputElement).value).toBe('Newer');
    expect(page.win.document.querySelector('.btn-reset')?.textContent).toContain('1');
    page.win.dispatchEvent(new page.win.Event('pagehide'));
    expect(page.win.document.querySelector('#q-app')?.children).toHaveLength(0);
  });
});
