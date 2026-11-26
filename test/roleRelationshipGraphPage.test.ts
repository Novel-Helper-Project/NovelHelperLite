/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/require-await -- Async host boundaries and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { EventEmitter, RoleRelationshipGraphDataProvider, createRoleRelationshipGraphSession, type RoleRelationshipGraphSessionHost } from '@anh/compat-core';
import { registerPortableRoleRelationshipGraph, type RoleRelationshipGraphPageHost } from '../../andrea-novel-helper/src/Provider/view/portableRoleRelationshipGraph';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';

const control = vi.hoisted(() => ({ commands: new Map<string, () => unknown>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(), folders: new Set<() => void>(), create: vi.fn(), open: vi.fn(), show: vi.fn(), roles: [{ name: '安娜', uuid: 'anna', sourcePath: '/book/roles.ojson5', type: '主角' }] }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core'); const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Uri: URI, Disposable, ViewColumn: { Beside: -2 },
    commands: { registerCommand(id: string, run: () => unknown) { if (control.commands.has(id)) throw new Error('duplicate command'); control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    window: { createWebviewPanel: control.create, showTextDocument: control.show, registerWebviewPanelSerializer(id: string, serializer: vscode.WebviewPanelSerializer) { if (control.serializers.has(id)) throw new Error('duplicate serializer'); control.serializers.set(id, serializer); return new Disposable(() => control.serializers.delete(id)); } },
    workspace: { workspaceFolders: [{ uri: URI.file('/book') }], openTextDocument: control.open, onDidChangeWorkspaceFolders(run: () => void) { control.folders.add(run); return new Disposable(() => control.folders.delete(run)); } } };
});
vi.mock('../../andrea-novel-helper/src/activate', () => ({ roles: control.roles }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/html-builder', () => ({ buildHtml: () => '<html>original native graph route</html>' }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon() {} }));
const graph = () => new RoleRelationshipGraphDataProvider(control.roles).getGraphData();
const owned: vscode.Disposable[] = [], frames: JSDOM[] = [];
function deferred<T>() { let release!: (value: T) => void; const promise = new Promise<T>(resolve => { release = resolve; }); return { promise, release }; }
function session() {
  const sent: { command: string; requestId?: number; message?: string; data?: ReturnType<typeof graph> }[] = [];
  const host: RoleRelationshipGraphSessionHost = { assertCurrent: vi.fn(), readGraph: vi.fn(async () => ({ data: graph() })), openSource: vi.fn(async () => {}) };
  const controller = createRoleRelationshipGraphSession(host, value => sent.push(value as typeof sent[number])); owned.push(controller);
  return { host, sent, controller, send: (command = 'ready', rest = {}) => controller.receive({ command: `roleRelationshipGraph.${command}`, ...rest }) };
}
function panel() {
  const close = new EventEmitter<void>(), messages = new EventEmitter<unknown>(), sent: unknown[] = []; let closed = false;
  return { title: '', reveal: vi.fn(), sent, webview: { html: '', options: {}, cspSource: 'https:', asWebviewUri: (uri: vscode.Uri) => URI.parse(`https://asset.test${uri.path}`), postMessage: async (value: unknown) => { sent.push(value); return true; }, onDidReceiveMessage: messages.event },
    onDidDispose: close.event, receive: (value: unknown) => messages.fire(value), dispose() { if (closed) return; closed = true; close.fire(); close.dispose(); messages.dispose(); } };
}
function setup() {
  const panels: ReturnType<typeof panel>[] = [], contexts: { dispose: ReturnType<typeof vi.fn> }[] = [];
  control.create.mockImplementation(() => { const value = panel(); panels.push(value); return value; });
  const host: RoleRelationshipGraphPageHost = { buildHtml: () => '<html>original graph</html>', captureSession: check => {
    const current = { assertCurrent: check, readGraph: vi.fn(async () => ({ data: graph() })), openSource: vi.fn(async () => {}), dispose: vi.fn() }; contexts.push(current); return current;
  } };
  const context = { subscriptions: owned, extensionUri: URI.file('/extension'), extensionPath: '/extension' } as unknown as vscode.ExtensionContext;
  const registration = registerPortableRoleRelationshipGraph(context, host);
  return { context, registration, host, panels, contexts, open: () => control.commands.get('andrea.openRoleRelationshipGraph')!() };
}
beforeEach(() => { vi.clearAllMocks(); control.open.mockResolvedValue({ fileName: '/book/roles.ojson5' }); control.show.mockResolvedValue({}); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); frames.splice(0).forEach(frame => frame.window.close()); control.serializers.clear(); control.commands.clear(); control.folders.clear(); vi.restoreAllMocks(); });

describe('shared original role graph protocol', () => {
  it('returns original graph data with correlated requests and restricts source opens to published nodes', async () => {
    const f = session(); f.send('ready', { requestId: 7 }); await vi.waitFor(() => expect(f.sent).toHaveLength(1)); expect(f.sent[0]).toEqual({ command: 'roleRelationshipGraph.data', requestId: 7, data: graph() });
    f.send('openSource', { sourcePath: '/private/secret' }); expect(f.host.openSource).not.toHaveBeenCalled();
    f.send('openSource', { sourcePath: '/book/roles.ojson5' }); await vi.waitFor(() => expect(f.host.openSource).toHaveBeenCalledOnce());
  });
  it('coalesces slow reads and publishes only the newest request', async () => {
    const f = session(), first = deferred<{ data: ReturnType<typeof graph> }>(); vi.mocked(f.host.readGraph).mockReturnValueOnce(first.promise);
    f.send('ready', { requestId: 1 }); f.send('refresh', { requestId: 2 }); f.send('refresh', { requestId: 3 });
    expect(f.host.readGraph).toHaveBeenCalledOnce(); first.release({ data: graph() }); await vi.waitFor(() => expect(f.sent).toHaveLength(1));
    expect(f.host.readGraph).toHaveBeenCalledTimes(2); expect(f.sent[0]!.requestId).toBe(3);
  });
  it.each(['close', 'workspace'] as const)('discards a delayed read on %s', async mode => {
    const f = session(), pending = deferred<{ data: ReturnType<typeof graph> }>(); vi.mocked(f.host.readGraph).mockReturnValueOnce(pending.promise); f.send();
    if (mode === 'close') f.controller.dispose(); else vi.mocked(f.host.assertCurrent).mockImplementation(() => { throw new Error('retired'); });
    pending.release({ data: graph() }); await pending.promise; await Promise.resolve(); expect(f.sent).toEqual([]);
  });
  it('reports resource issues alongside usable data and retries actual read failures', async () => {
    const f = session(); vi.mocked(f.host.readGraph).mockRejectedValueOnce(new Error('read failed')); f.send();
    await vi.waitFor(() => expect(f.sent[0]?.message).toBe('read failed'));
    vi.mocked(f.host.readGraph).mockResolvedValueOnce({ data: graph(), issues: ['broken.rjson5'] }); f.send('refresh');
    await vi.waitFor(() => expect(f.sent).toHaveLength(3)); expect(f.sent[1]?.data).toEqual(graph()); expect(f.sent[2]?.message).toBe('broken.rjson5');
  });
  it('invalidates in-flight source navigation when a refresh changes the graph', async () => {
    const f = session(), release = deferred<void>(); let current!: () => void;
    vi.mocked(f.host.openSource).mockImplementationOnce(async (_source, check) => { current = check; await release.promise; check(); });
    f.send(); await vi.waitFor(() => expect(f.sent).toHaveLength(1)); f.send('openSource', { sourcePath: '/book/roles.ojson5' });
    f.send('refresh'); expect(() => current()).toThrow('刷新'); release.release(); await release.promise;
    await vi.waitFor(() => expect(f.sent).toHaveLength(2)); expect(f.sent.every(value => value.command.endsWith('.data'))).toBe(true);
  });
});
describe('original graph command and Webview lifecycle', () => {
  it('uses one standard tab, refreshes it, revives the original view type and disposes replaced owners', async () => {
    const f = setup(); f.open(); f.open(); expect(f.panels).toHaveLength(1); expect(f.panels[0]!.reveal).toHaveBeenCalledOnce();
    expect(f.panels[0]!.webview.html).toContain('original graph');
    const restored = panel(); await control.serializers.get('andrea.roleRelationshipGraph')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, {});
    expect(f.contexts[0]!.dispose).toHaveBeenCalledOnce(); restored.receive({ command: 'roleRelationshipGraph.ready' }); await vi.waitFor(() => expect(restored.sent).toHaveLength(1)); restored.dispose(); expect(f.contexts[1]!.dispose).toHaveBeenCalledOnce();
  });
  it('retires a graph read on a workspace roundtrip and cleans all registrations on unload', async () => {
    const f = setup(), pending = deferred<{ data: ReturnType<typeof graph> }>(); let host!: RoleRelationshipGraphSessionHost;
    f.host.captureSession = check => { host = { assertCurrent: check, readGraph: () => pending.promise, openSource: async () => {} }; return { ...host, dispose() {} }; };
    f.open(); const view = f.panels[0]!; view.receive({ command: 'roleRelationshipGraph.ready' });
    for (const callback of control.folders) { callback(); callback(); } pending.release({ data: graph() }); await pending.promise; await Promise.resolve(); expect(view.sent).toEqual([]);
    expect(() => host.assertCurrent()).toThrow('切换'); f.registration.dispose(); expect(control.commands.size).toBe(0); expect(control.serializers.size).toBe(0); expect(control.folders.size).toBe(0);
  });
  it('cleans an earlier command when serializer registration fails', () => {
    control.serializers.set('andrea.roleRelationshipGraph', {} as vscode.WebviewPanelSerializer); expect(setup).toThrow('duplicate serializer'); expect(control.commands.size).toBe(0);
  });
  it('closes a panel and its session if HTML construction fails', () => {
    const f = setup(); f.host.buildHtml = () => { throw new Error('asset missing'); }; expect(f.open).toThrow('asset missing'); expect(f.contexts[0]!.dispose).toHaveBeenCalledOnce();
  });
});
describe('native Code role graph adapter', () => {
  it('uses actual Code graph data and its source document adapter through the common controller', async () => {
    const f = setup(); f.registration.dispose();
    const nativeSource = '../../andrea-novel-helper/src/Provider/view/';
    const { registerRoleRelationshipGraphView } = await import(nativeSource + 'roleRelationshipGraphView') as { registerRoleRelationshipGraphView(context: vscode.ExtensionContext): vscode.Disposable };
    registerRoleRelationshipGraphView(f.context);
    f.open(); const view = f.panels[0]!; view.receive({ command: 'roleRelationshipGraph.ready' }); await vi.waitFor(() => expect(view.sent).toHaveLength(1));
    expect(view.webview.html).toContain('native graph route'); expect(view.sent[0]).toMatchObject({ data: { stats: { roleCount: 1 } } });
    view.receive({ command: 'roleRelationshipGraph.openSource', sourcePath: '/book/roles.ojson5' }); await vi.waitFor(() => expect(control.show).toHaveBeenCalledOnce());
    expect(control.open).toHaveBeenCalledWith(URI.file('/book/roles.ojson5')); expect(control.show).toHaveBeenCalledWith({ fileName: '/book/roles.ojson5' }, { preview: false });
  });
});
describe('built original Code graph page', () => {
  it('mounts the actual page, restores standard preferences and rejects stale errors without WebGL rendering', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="q-app"></div></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true }); frames.push(dom);
    const sent: { command: string; requestId: number }[] = [], saved: unknown[] = [];
    Object.assign(dom.window, { WebGLRenderingContext: class {}, WebGL2RenderingContext: class {}, acquireVsCodeApi: () => ({ getState: () => ({ 'anh-role-graph-sidebar-collapsed': '1', future: true }), setState: (value: unknown) => saved.push(value), postMessage: (value: typeof sent[number]) => sent.push(value) }), matchMedia: () => ({ matches: false, addListener() {}, removeListener() {} }) });
    dom.window.eval(await readFile(resolve('../andrea-novel-helper/src/compat-core/dist/role-relationship-graph/role-relationship-graph.js'), 'utf8'));
    await vi.waitFor(() => expect(sent).toHaveLength(1)); expect(sent[0]).toEqual({ command: 'roleRelationshipGraph.ready', requestId: 1 });
    expect(dom.window.document.querySelector('.sidebar-collapsed')).not.toBeNull();
    dom.window.document.querySelector<HTMLButtonElement>('[aria-label="展开设置"]')!.click();
    await vi.waitFor(() => expect(saved.length).toBeGreaterThan(0)); expect(saved.at(-1)).toMatchObject({ future: true, 'anh-role-graph-sidebar-collapsed': '0' });
    dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { command: 'roleRelationshipGraph.error', requestId: 0, message: 'stale' } }));
    await Promise.resolve(); expect(dom.window.document.body.textContent).not.toContain('stale');
    dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { command: 'roleRelationshipGraph.error', requestId: 1, message: 'retry load' } }));
    await vi.waitFor(() => expect(dom.window.document.body.textContent).toContain('retry load'));
    dom.window.dispatchEvent(new dom.window.Event('pagehide')); await vi.waitFor(() => expect(dom.window.document.querySelector('.role-graph-page')).toBeNull());
  });
});
