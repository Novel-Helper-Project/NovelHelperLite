/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/require-await -- Webview mocks preserve async host boundaries. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { Disposable, EventEmitter, buildEmptyWritingProjectSummary } from '@anh/compat-core';
import { buildTimeStatsData, type TimeStatsInput } from '../../andrea-novel-helper/src/compat-core/timeStatsData';
import { registerPortableTimeStatsPage, type TimeStatsPageHost } from '../../andrea-novel-helper/src/Provider/view/portableTimeStatsPage';

const control = vi.hoisted(() => ({ commands: new Map<string, () => Promise<void>>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(), folders: new Set<() => void>(), create: vi.fn() }));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable } = await import('@anh/compat-core');
  return { Uri: URI, Disposable, ViewColumn: { Beside: -2 },
    window: { createWebviewPanel: control.create, registerWebviewPanelSerializer(id: string, serializer: vscode.WebviewPanelSerializer) {
      if (control.serializers.has(id)) throw new Error('duplicate serializer');
      control.serializers.set(id, serializer); return new Disposable(() => control.serializers.delete(id));
    } },
    commands: { registerCommand(id: string, run: () => Promise<void>) { control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    workspace: { onDidChangeWorkspaceFolders(run: () => void) { control.folders.add(run); return new Disposable(() => control.folders.delete(run)); } },
  };
});
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
const code = join(process.cwd(), '../andrea-novel-helper');
const day = new Date(2026, 10, 21).getTime(), minute = 60000;
const input = (): TimeStatsInput => ({ timestamp: day + 12 * 60 * minute, bucketSizeMs: minute,
  runtime: { filePath: '/book/章.md', sessionStart: day + 12 * 60 * minute - 30000, isIdle: false },
  current: { totalMillis: minute, charsAdded: 60, sessions: [{ start: day, end: day + minute }], buckets: [{ start: day, end: day + minute, charsAdded: 60 }] } });
const owned: vscode.Disposable[] = [], frames: JSDOM[] = [];
function panel() {
  const message = new EventEmitter<unknown>(), close = new EventEmitter<void>(), change = new EventEmitter<vscode.WebviewPanelOnDidChangeViewStateEvent>();
  const sent: Record<string, unknown>[] = [];
  let closed = false;
  const result = { active: true, visible: true, title: '', reveal: vi.fn(), sent,
    webview: { html: '', options: {}, cspSource: 'https:', asWebviewUri: (uri: vscode.Uri) => URI.parse(`https://resource.test${uri.path}`), onDidReceiveMessage: message.event,
      postMessage(value: Record<string, unknown>) { sent.push(value); return Promise.resolve(true); } },
    onDidDispose: close.event, onDidChangeViewState: change.event,
    receive: (value: unknown) => message.fire(value),
    focus(active: boolean) { result.active = active; change.fire({ webviewPanel: result as unknown as vscode.WebviewPanel }); },
    dispose() { if (closed) return; closed = true; close.fire(); message.dispose(); close.dispose(); change.dispose(); },
  };
  return result;
}
function setup() {
  const views: ReturnType<typeof panel>[] = [];
  control.create.mockImplementation(() => { const view = panel(); views.push(view); return view; });
  const source = vi.fn(() => new Disposable(() => {}));
  const host: TimeStatsPageHost = { read: vi.fn(async () => input()), readTemplate: () => readFile(join(code, 'media/time-stats.html'), 'utf8'), sourceUri: () => 'file:///book/章.md', bindSource: source };
  const context = { subscriptions: [] as vscode.Disposable[], extensionUri: URI.file('/extension') } as unknown as vscode.ExtensionContext;
  owned.push(registerPortableTimeStatsPage(context, host));
  return { host, views, context, source, open: () => control.commands.get('AndreaNovelHelper.openTimeStats')!() };
}
beforeEach(() => { control.commands.clear(); control.serializers.clear(); control.folders.clear(); vi.clearAllMocks(); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); frames.splice(0).forEach(frame => frame.window.close()); vi.restoreAllMocks(); });

describe('original Code time-stats projection', () => {
  it('keeps current-file speed, session intersections and active overlay without mutating its input', () => {
    const source = input(), before = JSON.stringify(source), result = buildTimeStatsData(source);
    expect(result).toMatchObject({ supportsGlobal: false, totalMillisAll: 90000, today: { millis: 90000, chars: 60, avgCPM: 40, peakCPM: 60 }, perFileLine: [{ t: day, cpm: 60 }], heatmap: { [day]: 60 } });
    expect(result.today.hourly[0]).toBe(60); expect(result.today.quarterHourly[0]).toBe(60); expect(JSON.stringify(source)).toBe(before);
  });
  it.each([{ isIdle: true }, { ignored: true }, { filePath: undefined }])('suppresses the live overlay when the runtime is %j', state => {
    const source = input(); Object.assign(source.runtime, state);
    expect(buildTimeStatsData(source)).toMatchObject({ totalMillisAll: 60000, today: { millis: 60000, avgCPM: 60 } });
  });
  it('prefers the exact project summary and copies its maps while preserving per-file speed', () => {
    const source = input(), summary = buildEmptyWritingProjectSummary(minute, day);
    summary.totalMillisAll = 600000; summary.today = { ...summary.today, millis: 120000, chars: 300, peakCPM: 200 }; summary.heatmap[day] = 300;
    source.summary = summary;
    const result = buildTimeStatsData(source);
    expect(result).toMatchObject({ supportsGlobal: true, totalMillisAll: 630000, today: { millis: 150000, chars: 300, avgCPM: 120, peakCPM: 200 }, heatmap: { [day]: 300 } });
    result.heatmap[day] = 0; expect(summary.heatmap[day]).toBe(300);
  });
  it('labels approximate overview data and keeps an empty workspace usable', () => {
    const source = input(); source.overview = { totalMillisAll: 300000, approximate: true, filesWithWritingStats: 2, lastActiveTime: day, updatedAt: day, source: 'file-summaries' };
    expect(buildTimeStatsData(source)).toMatchObject({ supportsGlobal: true, approximateGlobal: true, totalMillisAll: 330000, today: { millis: 30000, chars: 0 }, heatmap: {} });
    expect(buildTimeStatsData({ ...source, overview: undefined, current: undefined, runtime: { sessionStart: 0, isIdle: true } })).toMatchObject({ totalMillisAll: 0, perFileLine: [], today: { millis: 0 } });
  });
});

describe('shared Code time-stats page controller', () => {
  it('uses the original command, singleton, serializer and local HTML resources', async () => {
    const f = setup(); await f.open(); await f.open(); expect(f.views).toHaveLength(1); expect(f.views[0]!.reveal).toHaveBeenCalledOnce();
    const view = f.views[0]!;
    expect(view.webview.html).toContain('https://resource.test/extension/node_modules/chart.js/dist/chart.umd.js'); expect(view.webview.html).not.toContain('%SCRIPT_URI%');
    expect(f.source).toHaveBeenCalledOnce(); view.focus(true); expect(f.source).toHaveBeenCalledOnce();
    const restored = panel(); await control.serializers.get('timeStatsDashboard')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, {});
    expect(restored.webview.html).toContain('time-stats.js'); restored.dispose();
  });
  it('coalesces slow requests with one physical read and publishes only the latest request', async () => {
    const f = setup(); let release!: (value: TimeStatsInput) => void;
    vi.mocked(f.host.read).mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); await f.open(); const view = f.views[0]!;
    view.receive({ type: 'get-stats-data', requestId: 1 }); view.receive({ type: 'get-stats-data', requestId: 2 }); view.receive({ type: 'get-stats-data', requestId: 3 });
    expect(f.host.read).toHaveBeenCalledOnce(); release(input());
    await vi.waitFor(() => expect(view.sent).toHaveLength(1)); expect(view.sent[0]!.requestId).toBe(3); expect(f.host.read).toHaveBeenCalledTimes(2);
  });
  it('reports retryable errors and ignores foreign messages and hidden polls', async () => {
    const f = setup(); vi.mocked(f.host.read).mockRejectedValueOnce(new Error('database unavailable')); await f.open(); const view = f.views[0]!;
    view.receive({ type: 'get-stats-data', requestId: 1 }); await vi.waitFor(() => expect(view.sent[0]).toMatchObject({ type: 'time-stats-error', requestId: 1, message: 'database unavailable' }));
    view.receive({ type: 'get-stats-data', requestId: 2 }); await vi.waitFor(() => expect(view.sent[1]).toMatchObject({ type: 'time-stats-data', requestId: 2 }));
    view.receive({ type: 'write', path: 'anything' }); view.visible = false; view.receive({ type: 'get-stats-data', requestId: 3 }); expect(f.host.read).toHaveBeenCalledTimes(2);
  });
  it('retires in-flight reads and releases registrations on workspace change and unload', async () => {
    const f = setup(); let release!: (value: TimeStatsInput) => void; vi.mocked(f.host.read).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await f.open(); const view = f.views[0]!; view.receive({ type: 'get-stats-data', requestId: 1 });
    for (const run of control.folders) run(); release(input()); await new Promise<void>(resolve => setImmediate(resolve)); expect(view.sent).toEqual([]);
    owned.splice(0).forEach(item => item.dispose()); expect(control.commands.size).toBe(0); expect(control.serializers.size).toBe(0); expect(control.folders.size).toBe(0);
  });
  it('cleans up an earlier command if serializer registration fails', () => {
    control.serializers.set('timeStatsDashboard', {} as vscode.WebviewPanelSerializer);
    expect(setup).toThrow('duplicate serializer'); expect(control.commands.size).toBe(0);
  });
});

describe('actual original time-stats HTML and script', () => {
  async function frame() {
    const dom = new JSDOM(await readFile(join(code, 'media/time-stats.html'), 'utf8'), { runScripts: 'outside-only', pretendToBeVisual: true }); frames.push(dom);
    const sent: Record<string, unknown>[] = [], saved: unknown[] = [], charts: { destroy: ReturnType<typeof vi.fn> }[] = [];
    // Keep the opaque-origin sandbox: localStorage throws, as it can in Lite Webviews.
    Object.assign(dom.window, { acquireVsCodeApi: () => ({ getState: () => ({ sectionVisible: '{broken', sectionOrder: '{}' }), setState: (value: unknown) => saved.push(value), postMessage: (value: Record<string, unknown>) => sent.push(value) }),
      Chart: class { destroy = vi.fn(); constructor() { charts.push(this); } } });
    vi.spyOn(dom.window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    await new Promise<void>(resolve => dom.window.setTimeout(resolve, 0));
    dom.window.eval(await readFile(join(code, 'media/time-stats.js'), 'utf8')); dom.window.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    const send = (data: unknown) => dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data }));
    return { dom, sent, saved, charts, send };
  }
  it('renders original KPIs, ignores stale responses, saves preferences and reuses unchanged charts', async () => {
    const f = await frame(); expect(f.sent).toHaveLength(1); const requestId = f.sent[0]!.requestId;
    f.send({ ...buildTimeStatsData(input()), requestId: -1 }); expect(f.charts).toHaveLength(0);
    f.send({ ...buildTimeStatsData(input()), requestId }); expect(f.dom.window.document.querySelector('#k_total')!.textContent).toContain('2 分钟');
    expect(f.charts.length).toBeGreaterThan(0); const count = f.charts.length;
    f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange'));
    f.send({ ...buildTimeStatsData(input()), requestId: f.sent.at(-1)!.requestId }); expect(f.charts).toHaveLength(count);
    const checkbox = f.dom.window.document.querySelector<HTMLInputElement>('input[data-sec="secLine"]')!; checkbox.checked = false; checkbox.dispatchEvent(new f.dom.window.Event('change'));
    expect(f.saved.length).toBeGreaterThan(0);
    f.dom.window.document.querySelector<HTMLElement>('#weekBack7')!.click();
    expect(f.saved.at(-1)).toMatchObject({ weekOffsetDays: '-7' });
    f.dom.window.dispatchEvent(new f.dom.window.Event('pagehide')); expect(f.charts.every(chart => chart.destroy.mock.calls.length > 0)).toBe(true);
  });
  it('shows load errors, retries and stops requests while hidden or after pagehide', async () => {
    const f = await frame(); f.send({ type: 'time-stats-error', requestId: f.sent[0]!.requestId, message: '库文件暂不可用' });
    expect(f.dom.window.document.querySelector<HTMLElement>('#statsError')!.hidden).toBe(false);
    let hidden = true; Object.defineProperty(f.dom.window.document, 'hidden', { get: () => hidden });
    f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange')); expect(f.sent).toHaveLength(1);
    hidden = false; f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange')); expect(f.sent).toHaveLength(2);
    f.send({ ...buildTimeStatsData(input()), requestId: f.sent[1]!.requestId }); expect(f.dom.window.document.querySelector<HTMLElement>('#statsError')!.hidden).toBe(true);
    f.dom.window.dispatchEvent(new f.dom.window.Event('pagehide')); f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange')); expect(f.sent).toHaveLength(2);
  });
});
