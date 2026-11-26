/* eslint-disable @typescript-eslint/require-await -- Async editor mocks and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { registerPortableHeatmap, saveCirclePackingJson } from '../../andrea-novel-helper/src/heatmap/portableHeatmap';

const state = vi.hoisted(() => ({ commands: new Map<string, () => unknown>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(), changes: new Set<() => void>(), create: vi.fn(), save: vi.fn(), write: vi.fn(), info: vi.fn(), documents: [] as { uri: { toString(): string }; isDirty: boolean }[] }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core'); const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Disposable, Uri: URI, ViewColumn: { Beside: -2 }, commands: { registerCommand(id: string, run: () => unknown) { if (state.commands.has(id)) throw new Error('duplicate command'); state.commands.set(id, run); return new Disposable(() => { state.commands.delete(id); }); } },
    workspace: { workspaceFolders: [{ uri: URI.file('/book') }], get textDocuments() { return state.documents; }, fs: { writeFile: state.write }, onDidChangeWorkspaceFolders(listener: () => void) { state.changes.add(listener); return new Disposable(() => { state.changes.delete(listener); }); } },
    window: { activeTextEditor: { viewColumn: 2 }, createWebviewPanel: state.create, showSaveDialog: state.save, showInformationMessage: state.info, registerWebviewPanelSerializer(id: string, serializer: vscode.WebviewPanelSerializer) { if (state.serializers.has(id)) throw new Error('duplicate serializer'); state.serializers.set(id, serializer); return new Disposable(() => { state.serializers.delete(id); }); } },
  };
});
vi.mock('../../andrea-novel-helper/src/Provider/utils/html-builder', () => ({ buildHtml: () => '<html>native circle route</html>' }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon: vi.fn() }));

const owned: vscode.Disposable[] = [], frames: JSDOM[] = [];
const data = { roleReferences: { title: '角色引用分析', items: [{ id: 'uuid:hero', label: '安娜', count: 3, group: '主角', timeSeriesData: [{ timestamp: 0, value: 3, label: 'chapter.md' }] }] }, fileTimeline: { files: [], totalFiles: 0 } };
function panel() {
  const listeners = new Set<(message: unknown) => void>(), closed = new Set<() => void>(), sent: unknown[] = [];
  const value = { viewColumn: 2, title: '', webview: { options: {}, html: '', asWebviewUri: (uri: vscode.Uri) => uri, postMessage: vi.fn(async (message: unknown) => { sent.push(message); return true; }), onDidReceiveMessage(listener: (message: unknown) => void) { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; } },
    reveal: vi.fn(), onDidDispose(listener: () => void) { closed.add(listener); return { dispose() { closed.delete(listener); } }; }, dispose: vi.fn(() => { closed.forEach(listener => listener()); }), receive(message: unknown) { listeners.forEach(listener => listener(message)); }, sent };
  return value;
}
function fixture() {
  const panels: ReturnType<typeof panel>[] = [], cleanups: ReturnType<typeof vi.fn>[] = [];
  state.create.mockImplementation(() => { const result = panel(); panels.push(result); return result; });
  const context = { subscriptions: owned, extensionUri: URI.file('/extension'), extensionPath: '/extension' } as unknown as vscode.ExtensionContext;
  const provider = { getCompleteDataset: vi.fn(async () => data), getRoleReferenceDataset: vi.fn(async () => data.roleReferences), getFileTimelineData: vi.fn(async () => data.fileTimeline), exportToJson: vi.fn(async () => '{}') };
  const host = { buildHtml: () => '<html>original bubble page</html>', captureSession(check: () => void) { const dispose = vi.fn(); cleanups.push(dispose); return { assertCurrent: check, provider, saveJson: saveCirclePackingJson, dispose }; } };
  const registration = registerPortableHeatmap(context, host);
  return { context, registration, provider, host, panels, cleanups };
}
beforeEach(() => { vi.clearAllMocks(); state.documents = []; state.save.mockResolvedValue(URI.file('/book/export.json')); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); frames.splice(0).forEach(frame => frame.window.close()); state.commands.clear(); state.serializers.clear(); state.changes.clear(); vi.restoreAllMocks(); });

describe('shared standard heatmap tab', () => {
  it('opens the original view once, keeps a moved split, restores its protocol and disposes ownership', async () => {
    const f = fixture(); f.registration.show(); const view = f.panels[0]!; view.viewColumn = 5; f.registration.show(); expect(view.reveal).toHaveBeenCalledWith(5); expect(f.panels).toHaveLength(1);
    view.receive({ command: 'executeCommand', args: ['AndreaNovelHelper.circlePacking.getCompleteDataset'], requestId: 1 }); await vi.waitFor(() => expect(view.sent).toHaveLength(1)); expect(view.sent[0]).toMatchObject({ command: 'circlePackingData', requestId: 1, data });
    const restored = panel(); await state.serializers.get('roleHeatmap')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, {}); expect(view.dispose).toHaveBeenCalledOnce();
    restored.receive({ command: 'requestData' }); await vi.waitFor(() => expect(restored.sent).toHaveLength(1));
    f.registration.dispose(); expect(restored.dispose).toHaveBeenCalledOnce(); expect(state.commands.size).toBe(0); expect(state.serializers.size).toBe(0); expect(state.changes.size).toBe(0); expect(f.cleanups.every(dispose => dispose.mock.calls.length === 1)).toBe(true);
  });
  it('retires an in-flight view before closing it on workspace change', async () => {
    const f = fixture(); let release!: (value: typeof data) => void; f.provider.getCompleteDataset.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    f.registration.show(); const view = f.panels[0]!; view.receive({ command: 'requestData' }); state.changes.forEach(change => change()); release(data); await Promise.resolve(); await Promise.resolve(); expect(view.sent).toEqual([]); expect(view.dispose).toHaveBeenCalledOnce();
  });
  it('rolls back a duplicate serializer and cleans failed HTML sessions', () => {
    state.serializers.set('roleHeatmap', {} as vscode.WebviewPanelSerializer); expect(fixture).toThrow('duplicate serializer'); expect(state.commands.size).toBe(0); state.serializers.clear();
    const f = fixture(); f.host.buildHtml = () => { throw new Error('missing asset'); }; expect(f.registration.show).toThrow('missing asset'); expect(f.cleanups[0]).toHaveBeenCalledOnce(); expect(f.panels[0]!.dispose).toHaveBeenCalledOnce();
  });
});

describe('original heatmap save-as behavior', () => {
  it('writes UTF-8 through standard APIs and treats cancellation as no IO', async () => {
    expect(await saveCirclePackingJson('{"角色":"安娜"}', () => {})).toBe(true); expect(new TextDecoder().decode(state.write.mock.calls[0]![1] as Uint8Array)).toBe('{"角色":"安娜"}');
    state.write.mockClear(); state.save.mockResolvedValueOnce(undefined); expect(await saveCirclePackingJson('{}', () => {})).toBe(false); expect(state.write).not.toHaveBeenCalled();
  });
  it('rejects dirty outputs and a save dialog retired before resolution', async () => {
    state.documents = [{ uri: URI.file('/book/export.json'), isDirty: true }]; await expect(saveCirclePackingJson('{}', () => {})).rejects.toThrow('未保存'); expect(state.write).not.toHaveBeenCalled();
    state.documents = []; let retired = false; state.save.mockImplementationOnce(async () => { retired = true; return URI.file('/book/export.json'); });
    await expect(saveCirclePackingJson('{}', () => { if (retired) throw new Error('retired'); })).rejects.toThrow('retired'); expect(state.write).not.toHaveBeenCalled();
  });
});

describe('native heatmap adapter', () => {
  it('uses the shared standard tab and original native assets', async () => {
    const f = fixture(); f.registration.dispose(); const nativePath = '../../andrea-novel-helper/src/heatmap/heatmapProvider';
    const native = await import(nativePath) as { activateHeatmap(context: vscode.ExtensionContext, provider: typeof f.provider): void; deactivateHeatmap(): void };
    native.activateHeatmap(f.context, f.provider); state.commands.get('AndreaNovelHelper.openRoleHeatmap')!(); const view = f.panels[0]!;
    view.receive({ command: 'requestData' }); await vi.waitFor(() => expect(view.sent).toHaveLength(1)); expect(view.webview.html).toContain('native circle route'); native.deactivateHeatmap(); expect(state.commands.size).toBe(0);
  });
});

describe('built original bubble page', () => {
  it('recovers from a correlated load error, ignores late data and imports validated legacy preferences', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="q-app"></div></body></html>', { url: 'https://webview.example/', runScripts: 'outside-only', pretendToBeVisual: true }); frames.push(dom);
    const requests: { args: string[]; requestId: number }[] = [];
    let saved: Record<string, unknown> = { future: true, circlePackingSettings: { chartHeight: 9000, pageSize: -4, bubblePadding: Number.NaN, futureSetting: 7 } };
    dom.window.localStorage.setItem('circlePackingSettings', JSON.stringify({ showTimeSeriesCharts: false, filterSensitiveRoles: false, minReferenceCount: 0 }));
    Object.assign(dom.window, { scrollTo() {}, ResizeObserver: class { observe() {} disconnect() {} }, matchMedia: () => ({ matches: false, addListener() {}, removeListener() {} }), acquireVsCodeApi: () => ({ getState: () => saved, setState: (value: Record<string, unknown>) => { saved = value; }, postMessage: (request: typeof requests[number]) => { requests.push(request); return true; } }) });
    const receive = (message: unknown) => dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: message }));
    dom.window.eval(await readFile(resolve('../andrea-novel-helper/src/compat-core/dist/circle-packing/circle-packing.js'), 'utf8'));
    await vi.waitFor(() => expect(dom.window.document.querySelector('.loading-overlay')).not.toBeNull());
    receive({ command: 'commandError', requestId: 0, error: 'stale' }); expect(dom.window.document.querySelector('.loading-overlay')).not.toBeNull();
    receive({ command: 'commandError', requestId: 1, error: 'retry load' }); await vi.waitFor(() => expect(dom.window.document.querySelector('.loading-overlay')).toBeNull());
    await vi.waitFor(() => expect(saved).toMatchObject({ future: true, circlePackingSettings: { chartHeight: 400, pageSize: 0, bubblePadding: 3, filterSensitiveRoles: false, futureSetting: 7 } }));
    dom.window.document.querySelector<HTMLButtonElement>('.fixed-settings-btn')!.click(); await vi.waitFor(() => expect(dom.window.document.body.textContent).toContain('刷新数据'));
    Array.from(dom.window.document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('刷新数据'))!.click();
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    receive({ command: 'circlePackingData', requestId: 1, data }); expect(dom.window.document.querySelector('.loading-overlay')).not.toBeNull();
    receive({ command: 'circlePackingData', requestId: 2, data }); await vi.waitFor(() => expect(dom.window.document.querySelector('.cp-svg')?.textContent).toContain('安娜'));
    Array.from(dom.window.document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('导出数据到 JSON'))!.click(); await vi.waitFor(() => expect(requests).toHaveLength(3));
    receive({ command: 'circlePackingExported', requestId: 3, saved: false });
    Array.from(dom.window.document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('导出数据到 JSON'))!.click(); await vi.waitFor(() => expect(requests).toHaveLength(4));
    dom.window.dispatchEvent(new dom.window.Event('pagehide'));
  });
  it('receives a synchronous first reply, draws real SVG bubbles, saves tab preferences and removes listeners on unmount', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="q-app"></div></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true }); frames.push(dom);
    const requests: { command: string; args: string[]; requestId: number }[] = []; let saved: Record<string, unknown> = { future: true, circlePackingSettings: { showTimeSeriesCharts: false, currentPage: 99, futureSetting: 7 } };
    Object.assign(dom.window, { scrollTo() {}, ResizeObserver: class { observe() {} disconnect() {} }, matchMedia: () => ({ matches: false, addListener() {}, removeListener() {} }), acquireVsCodeApi: () => ({ getState: () => saved, setState: (value: Record<string, unknown>) => { saved = value; }, postMessage: (request: typeof requests[number]) => {
      requests.push(request); if (request.args[0]!.endsWith('getCompleteDataset')) dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { command: 'circlePackingData', data, requestId: request.requestId } })); return true;
    } }) });
    dom.window.eval(await readFile(resolve('../andrea-novel-helper/src/compat-core/dist/circle-packing/circle-packing.js'), 'utf8'));
    await vi.waitFor(() => expect(dom.window.document.querySelector('svg.cp-svg')?.textContent).toContain('安娜')); expect(requests).toHaveLength(1); expect(dom.window.document.querySelector('.loading-overlay')).toBeNull();
    expect(dom.window.document.querySelector('svg.cp-svg')!.textContent).toContain('安娜'); expect(dom.window.document.querySelectorAll('.chart-container')).toHaveLength(0);
    dom.window.document.querySelector<HTMLButtonElement>('.fixed-settings-btn')!.click();
    await vi.waitFor(() => expect(dom.window.document.body.textContent).toContain('重置'));
    dom.window.document.querySelector<HTMLElement>('.q-toggle')!.click();
    await vi.waitFor(() => expect(saved).toMatchObject({ future: true, circlePackingSettings: { futureSetting: 7, filterSensitiveRoles: false, currentPage: 1 } }));
    dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { command: 'commandError', requestId: 0, error: 'stale failure' } })); expect(dom.window.document.body.textContent).not.toContain('stale failure');
    dom.window.dispatchEvent(new dom.window.Event('pagehide')); await vi.waitFor(() => expect(dom.window.document.querySelector('.circle-packing-layout')).toBeNull());
  });
});
