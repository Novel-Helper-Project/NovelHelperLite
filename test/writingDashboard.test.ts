/* eslint-disable @typescript-eslint/no-explicit-any -- Original heterogeneous dashboard messages. */
/* eslint-disable @typescript-eslint/require-await -- Memory host mocks preserve asynchronous API contracts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import type * as vscode from 'vscode';
import JSON5 from 'json5';
import { EventEmitter } from '@anh/compat-core';
import { createDashboardModel, createDashboardFileSession, type DashboardModelHost } from '../../andrea-novel-helper/src/Provider/view/portableWritingDashboardModel';
import { registerPortableWritingDashboard, widgetTitles } from '../../andrea-novel-helper/src/Provider/view/portableWritingDashboardPage';
import { createWhatsNewDataSource } from '../../andrea-novel-helper/src/whatsnew/portableWhatsNewData';

const control = vi.hoisted(() => ({ commands: new Map<string, (...args: any[]) => any>(), serializers: new Map<string, vscode.WebviewPanelSerializer>(), folders: new Set<() => void>(), create: vi.fn(), execute: vi.fn(), show: vi.fn(), open: vi.fn() }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    Disposable, Uri: URI, ViewColumn: { Active: -1, Beside: -2 },
    commands: { executeCommand: control.execute, registerCommand(id: string, run: (...args: any[]) => any) { control.commands.set(id, run); return new Disposable(() => control.commands.delete(id)); } },
    window: { createWebviewPanel: control.create, showTextDocument: control.show, registerWebviewPanelSerializer(id: string, serializer: vscode.WebviewPanelSerializer) { control.serializers.set(id, serializer); return new Disposable(() => control.serializers.delete(id)); } },
    workspace: { workspaceFolders: [{ uri: URI.file('/book') }], getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }), openTextDocument: control.open,
      onDidChangeWorkspaceFolders(run: () => void) { control.folders.add(run); return new Disposable(() => control.folders.delete(run)); } },
  };
});
const root = 'novel-helper/dashboard', layout = `${root}/layout.json`, tasks = `${root}/tasks.json5`, plan = `${root}/plan/plan.md`;
const cleanup: { dispose(): void }[] = [], frames: JSDOM[] = [];
function memory(initial: Record<string, string> = {}) {
  const contents = new Map(Object.entries(initial)); let retired = false;
  const check = () => { if (retired) throw new Error('retired'); };
  const host: DashboardModelHost = {
    hasWorkspace: true, workspaceName: '原版工作区', assertCurrent: check,
    displayPath: value => `/book/${value}`, relativeLabel: value => value.replace('/book/', ''), roleCount: () => 2,
    readProjectConfig: async () => ({ name: '跨平台小说', author: '作者' }), resolveCover: async () => ({}),
    trackedFiles: async () => [{ wordCountStats: { total: 1200 } }], trackingStats: async () => ({ totalFiles: 1 }),
    summary: async () => ({ ready: true, summary: { heatmap: { [new Date(2026, 10, 20).getTime()]: 100 } } }), overview: async () => ({}), writingStats: async () => [],
    async run(action) {
      check(); const session = createDashboardFileSession({
        read: async value => contents.get(value) ?? null,
        exists: async value => contents.has(value) || [...contents.keys()].some(key => key.startsWith(value + '/')),
        list: async value => [...contents.keys()].filter(key => key.startsWith(value + '/') && !key.slice(value.length + 1).includes('/')).map(key => ({ name: key.slice(value.length + 1), isFile: () => true })),
      }, check);
      const result = await action(session.files); check();
      for (const [path, text] of session.changes) contents.set(path, text);
      return result;
    },
  };
  return { contents, host, retire() { retired = true; } };
}
function panel() {
  const received = new EventEmitter<any>(), closed = new EventEmitter<void>(), sent: any[] = []; let disposed = false;
  return { title: '', reveal: vi.fn(), sent, get disposed() { return disposed; },
    webview: { html: '', options: {}, asWebviewUri: (uri: vscode.Uri) => uri, onDidReceiveMessage: received.event, postMessage(message: any) { sent.push(message); return Promise.resolve(true); } },
    emit: (message: any) => received.fire(message), onDidDispose: closed.event,
    dispose() { if (disposed) return; disposed = true; closed.fire(); received.dispose(); closed.dispose(); },
  };
}
function register(f = memory()) {
  const context = { extensionUri: { toString: () => 'anh-extension://dashboard/' }, subscriptions: [] } as unknown as vscode.ExtensionContext;
  cleanup.push(registerPortableWritingDashboard(context, { createModel: guard => ({ ...f.host, assertCurrent() { guard(); f.host.assertCurrent(); } }), buildHtml: (_view, widget) => `<main>${widget ?? 'dashboard'}</main>`, whatsNew: async () => ({ currentVersion: 'test', versions: [], data: null }) }));
  return f;
}
beforeEach(() => { control.create.mockReset().mockImplementation(panel); control.execute.mockReset(); control.show.mockReset().mockResolvedValue(undefined); control.open.mockReset().mockResolvedValue({}); });
afterEach(() => { for (const item of cleanup.splice(0).reverse()) item.dispose(); for (const frame of frames.splice(0)) frame.window.close(); expect(control.folders.size).toBe(0); });

describe('shared original Code dashboard model', () => {
  it('loads legacy tasks and plan using the original file layout and realtime projections', async () => {
    const f = memory({ [layout]: JSON.stringify({ future: 1, dailyTasks: [{ id: 'old', title: '灵感', note: '手机记录' }] }), [`${root}/plan.md`]: '# 旧计划\r\n原始内容' });
    const state = await createDashboardModel(f.host).load();
    expect(state.tasks).toMatchObject([{ id: 'old', title: '灵感', description: '手机记录' }]); expect(state.profile).toMatchObject({ name: '跨平台小说', roleCount: 2, wordCount: 1200 });
    expect(state.planMarkdown).toBe('# 旧计划\r\n原始内容'); expect(f.contents.get(plan)).toBe(state.planMarkdown); expect(state.heatmapData).toEqual([['2026-11-20', 100]]);
    expect(f.contents.get(`${root}/plan.md`)).toBe('# 旧计划\r\n原始内容');
  });
  it('patches JSON5 tasks without removing comments, BOM, subtasks or future fields', async () => {
    const original = '\uFEFF// 共用任务\r\n[{id:"a",title:"原稿",future:0xF,subtasks:[{id:"s",title:"步骤",custom:true}]}]\r\n';
    const f = memory({ [tasks]: original, [layout]: '{"future":{"keep":true}}' }), model = createDashboardModel(f.host), state = await model.load();
    await model.save({ ...state, tasks: (state.tasks as any[]).map(item => ({ ...item, title: '手机灵感' })) }, ['tasks']);
    expect(f.contents.get(tasks)).toContain('// 共用任务'); expect(f.contents.get(tasks)).toContain('0xF'); expect(f.contents.get(tasks)?.startsWith('\uFEFF')).toBe(true);
    expect(JSON5.parse(f.contents.get(tasks)!)[0]).toMatchObject({ title: '手机灵感', future: 15, subtasks: [{ custom: true }] }); expect(f.contents.get(layout)).toBe('{"future":{"keep":true}}');
    const fresh = await model.load(); await model.save({ ...fresh, windows: [] }, ['windows']); expect(JSON.parse(f.contents.get(layout)!)).toEqual({ future: { keep: true }, windows: [] });
  });
  it('refuses stale changes from another editor instead of overwriting source', async () => {
    const f = memory({ [tasks]: '[{id:"a",title:"原稿"}]', [layout]: '{}' }), model = createDashboardModel(f.host), state = await model.load();
    const external = '[{id:"a",title:"电脑修改"}]'; f.contents.set(tasks, external);
    await expect(model.save({ ...state, tasks: [] }, ['tasks'])).rejects.toThrow('其他编辑器'); expect(f.contents.get(tasks)).toBe(external);
    await model.load(); await model.save({ tasks: [] }, ['tasks']); expect(JSON5.parse(f.contents.get(tasks)!)).toEqual([]);
  });
  it('preserves original JSON5 literals and inline comments when tasks are reordered and edited', async () => {
    const f = memory({ [tasks]: '[/* retained */{id:"a",title:"A",future:0xF},{id:"b",title:"B",future:0xE}]' }), model = createDashboardModel(f.host), state = await model.load();
    const [a, b] = state.tasks as Record<string, unknown>[];
    await model.save({ ...state, tasks: [{ ...b, title: 'changed' }, a] }, ['tasks']);
    const text = f.contents.get(tasks)!; expect(text).toContain('/* retained */'); expect(text).toContain('0xE'); expect(text).toContain('0xF'); expect(JSON5.parse(text).map((task: Record<string, unknown>) => task.id)).toEqual(['b', 'a']);
    await expect(model.save({ ...state, tasks: {} }, ['tasks'])).rejects.toThrow('必须是数组'); expect(f.contents.get(tasks)).toBe(text);
  });
  it.each([[layout, '[]'], [tasks, '{}'], [`${root}/year-plan/2026.json`, '[]']] as const)('rejects malformed source %s without staging migrations', async (path, text) => {
    const f = memory({ [path]: text }), before = [...f.contents]; await expect(createDashboardModel(f.host).load()).rejects.toThrow('解析失败'); expect([...f.contents]).toEqual(before);
  });
  it('creates unique original plan filenames and preserves layout extensions across year/plan changes', async () => {
    const f = memory({ [layout]: '{"future":42}' }), model = createDashboardModel(f.host); await model.load();
    expect(await model.createPlan('../手机:灵感')).toBe('手机-灵感.md'); expect(await model.createPlan('手机-灵感')).toBe('手机-灵感-2.md');
    await model.selectYear(2027); expect(JSON.parse(f.contents.get(layout)!)).toMatchObject({ future: 42, selectedYearPlanYear: 2027 });
    expect(await model.preparePlan()).toBe(`${root}/plan/手机-灵感-2.md`);
  });
  it('rejects queued work after retirement and restricts staged paths to dashboard files', async () => {
    const f = memory(), model = createDashboardModel(f.host); await model.load(); f.retire(); await expect(model.createPlan('late')).rejects.toThrow('retired');
    const fresh = memory(); await expect(fresh.host.run(io => io.write(`${root}/../roles.json5`, 'bad'))).rejects.toThrow('路径'); expect(fresh.contents.size).toBe(0);
  });
});

describe('original dashboard command and Webview lifecycle', () => {
  it('registers original main/13 widget serializers and singleton commands', async () => {
    register(); control.commands.get('andrea.openWritingDashboard')!(); control.commands.get('andrea.openWritingDashboard')!();
    expect(control.create).toHaveBeenCalledTimes(1); expect(control.serializers.size).toBe(14);
    for (const widget of Object.keys(widgetTitles)) await control.commands.get('andrea.openWritingDashboardWidget')!(widget);
    expect(control.create).toHaveBeenCalledTimes(14); const first = control.create.mock.results[0]!.value as ReturnType<typeof panel>;
    const restored = panel(); await control.serializers.get('andrea.writingDashboard')!.deserializeWebviewPanel(restored as unknown as vscode.WebviewPanel, {}); expect(first.disposed).toBe(true);
    for (const run of control.folders) run(); expect(restored.disposed).toBe(true);
  });
  it('correlates errors and never posts false successful data after a failed save', async () => {
    const f = register(memory({ [tasks]: '[{id:"a",title:"original"}]' })); control.commands.get('andrea.openWritingDashboard')!();
    const page = control.create.mock.results[0]!.value as ReturnType<typeof panel>; page.emit({ command: 'dashboard.ready', requestId: 1 });
    await vi.waitFor(() => expect(page.sent.some(item => item.requestId === 1)).toBe(true)); const state = page.sent[0].data;
    f.contents.set(tasks, '[]'); page.emit({ command: 'dashboard.save', requestId: 2, data: { ...state, tasks: [{ title: 'late' }] }, changedKeys: ['tasks'] });
    await vi.waitFor(() => expect(page.sent.some(item => item.command === 'dashboard.error' && item.requestId === 2)).toBe(true)); expect(page.sent.some(item => item.command === 'dashboard.data' && item.requestId === 2)).toBe(false);
    page.emit({ command: 'dashboard.openCommand', commandId: 'vscode.openFolder', requestId: 3 }); await vi.waitFor(() => expect(page.sent.some(item => item.requestId === 3)).toBe(true)); expect(control.execute).not.toHaveBeenCalled();
  });
});

async function render(widget = 'plan', width = 390) {
  const source = await readFile('../andrea-novel-helper/src/compat-core/dist/writing-dashboard/writing-dashboard.js', 'utf8');
  const frame = new JSDOM('<!doctype html><iframe></iframe>', { runScripts: 'dangerously', pretendToBeVisual: true }); frames.push(frame);
  const win = frame.window.document.querySelector('iframe')!.contentWindow! as unknown as typeof frame.window;
  win.document.body.dataset.widget = widget; win.document.body.innerHTML = '<div id="q-app"></div>';
  Object.defineProperty(win, 'innerWidth', { value: width, configurable: true });
  const sent: any[] = []; let acquired = 0;
  Object.assign(win, { ResizeObserver: class { observe() {} disconnect() {} unobserve() {} }, matchMedia: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }),
    acquireVsCodeApi: () => { if (++acquired > 1) throw new Error('API acquired twice'); return { postMessage: (message: any) => sent.push(message), getState: () => ({}), setState() {} }; } });
  const script = win.document.createElement('script'); script.textContent = source; win.document.body.append(script);
  await vi.waitFor(() => expect(sent.some(item => item.command === 'dashboard.ready')).toBe(true));
  const model = createDashboardModel(memory({ [tasks]: '[]', [plan]: '电脑原稿', [layout]: '{"windows":[{"id":"plan1","type":"plan","title":"计划","x":800,"y":300,"w":700,"h":500,"z":1},{"id":"news1","type":"whatsNew","title":"更新","x":10,"y":10,"w":400,"h":400,"z":2}]}' }).host);
  const initial = await model.load();
  const post = (message: any) => win.dispatchEvent(new win.MessageEvent('message', { data: message }));
  post({ command: 'dashboard.data', requestId: sent.find(item => item.command === 'dashboard.ready').requestId, data: initial });
  await vi.waitFor(() => expect(win.document.querySelector('textarea')).toBeTruthy());
  const type = async (text: string) => { const input = win.document.querySelector('textarea')!; input.value = text; input.dispatchEvent(new win.Event('input', { bubbles: true })); await Promise.resolve(); };
  return { win, sent, post, type, initial, acquired: () => acquired };
}
describe('actual original dashboard page bundle', () => {
  it('queues plan creation after a pending save using the latest draft and a correlated reply', async () => {
    const page = await render(); await page.type('draft A'); await page.type('draft B');
    const first = page.sent.find(item => item.command === 'dashboard.save');
    (page.win.document.querySelector('.plan-toolbar > button') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(page.win.document.querySelector('.create-plan-body input')).toBeTruthy());
    const input = page.win.document.querySelector('.create-plan-body input') as HTMLInputElement; input.value = '手机.md'; input.dispatchEvent(new page.win.Event('input', { bubbles: true })); await Promise.resolve();
    [...page.win.document.querySelectorAll<HTMLButtonElement>('.window-modal-footer button')].find(button => button.textContent?.includes('创建'))!.click(); await Promise.resolve();
    expect(page.sent.some(item => item.command === 'dashboard.createPlanFile')).toBe(false);
    page.post({ command: 'dashboard.data', requestId: first.requestId, data: { ...page.initial, planMarkdown: 'draft A' } }); await Promise.resolve();
    const create = page.sent.find(item => item.command === 'dashboard.createPlanFile'); expect(create).toMatchObject({ fileName: '手机.md', currentState: { planMarkdown: 'draft B' }, changedKeys: ['planMarkdown'] }); expect(create.requestId).toBeGreaterThan(first.requestId);
    page.post({ command: 'dashboard.data', requestId: create.requestId, data: { ...page.initial, selectedPlanFile: '手机.md', planMarkdown: 'new plan' } });
    await vi.waitFor(() => expect(page.win.document.querySelector('textarea')?.value).toBe('new plan'));
  });
  it('coalesces saves while preserving newer input, ignores stale replies, retries without losing drafts', async () => {
    const page = await render(); await page.type('手机 A'); await page.type('手机 B'); await page.type('手机 C');
    const first = page.sent.find(item => item.command === 'dashboard.save'); expect(first.changedKeys).toEqual(['planMarkdown']); expect(page.sent.filter(item => item.command === 'dashboard.save')).toHaveLength(1);
    page.post({ command: 'dashboard.data', requestId: first.requestId, data: { ...page.initial, planMarkdown: '手机 A' } }); await Promise.resolve();
    expect(page.win.document.querySelector('textarea')!.value).toBe('手机 C'); const second = page.sent.filter(item => item.command === 'dashboard.save').at(-1)!; expect(second.data.planMarkdown).toBe('手机 C');
    page.post({ command: 'dashboard.data', requestId: first.requestId, data: page.initial }); await Promise.resolve(); expect(page.win.document.querySelector('textarea')!.value).toBe('手机 C');
    page.post({ command: 'dashboard.error', requestId: second.requestId, message: '外部文件修改' }); await Promise.resolve(); expect(page.win.document.querySelector('[role="alert"]')?.textContent).toContain('外部文件修改');
    await page.type('手机 D'); expect(page.sent.filter(item => item.command === 'dashboard.save')).toHaveLength(2);
    const retry = [...page.win.document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.includes('重试保存'))!; retry.click();
    const third = page.sent.filter(item => item.command === 'dashboard.save').at(-1)!; expect(third.data.planMarkdown).toBe('手机 D');
    page.post({ command: 'dashboard.data', requestId: third.requestId, data: { ...page.initial, planMarkdown: '手机 D' } }); await Promise.resolve(); expect(page.win.document.querySelector('[role="alert"]')).toBeNull();
    page.win.dispatchEvent(new page.win.Event('pagehide')); expect(page.win.document.querySelector('#q-app')?.children).toHaveLength(0);
  });
  it('uses one API for the dashboard and embedded news and preserves desktop geometry on mobile resize', async () => {
    const page = await render(''); expect(page.acquired()).toBe(1); expect(page.win.document.querySelector('.dashboard-page.compact')).toBeTruthy();
    page.win.dispatchEvent(new page.win.Event('resize')); await Promise.resolve(); expect(page.sent.filter(item => item.command === 'dashboard.save')).toHaveLength(0);
    expect(page.win.document.querySelector('.dashboard-window')).toBeTruthy(); expect(page.win.document.querySelector('.dashboard-window')?.getAttribute('style') ?? '').not.toContain('translate'); expect(page.sent.some(item => item.command === 'whatsnewReady')).toBe(true);
  });
});

it('shares the actual Code manual/changelog parser and previous-version fallback', async () => {
  const base = '../andrea-novel-helper/', resources = new Map<string, string>();
  resources.set('CHANGELOG.md', await readFile(base + 'CHANGELOG.md', 'utf8'));
  for (const name of await readdir(base + 'whatsnew')) if (name.endsWith('.md')) resources.set('whatsnew/' + name, await readFile(base + 'whatsnew/' + name, 'utf8'));
  const source = createWhatsNewDataSource({ exists: path => path === 'whatsnew' || resources.has(path), list: path => [...resources.keys()].filter(key => key.startsWith(path + '/')).map(key => key.slice(path.length + 1)), read: path => resources.get(path)! });
  const versions = source.getAllWhatsNewVersions(); expect(versions.length).toBeGreaterThan(5); expect(versions.some(item => item.source === 'manual')).toBe(true);
  for (const item of versions.slice(0, 5)) expect(source.getWhatsNewData(item.version)).toMatchObject({ version: item.version, source: item.source });
  expect(source.getWhatsNewData('999.999.999')?.version).toBe(versions[0]!.version);
});
