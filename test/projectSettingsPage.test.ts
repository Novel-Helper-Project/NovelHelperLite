import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import JSON5 from 'json5';
import { JSDOM } from 'jsdom';
import { parseProjectMarkdown } from '../../andrea-novel-helper/src/compat-core/projectMarkdown';
import { parseProjectJson5Text } from '../../andrea-novel-helper/src/compat-core/projectJson5';
import { loadProjectSettingsSnapshot, prepareProjectSettingsSave, type ProjectSettingsData } from '../../andrea-novel-helper/src/compat-core/projectSettings';
import type * as NativeProjectFiles from '../../andrea-novel-helper/src/wizard/nativeProjectInitialization';

type Message = { command: string; data?: ProjectSettingsData; message?: string };
const state = vi.hoisted(() => ({ root: '', documents: [] as vscode.TextDocument[],
  commands: new Map<string, () => Promise<void>>(), listeners: new Set<() => void>(),
  receive: undefined as undefined | ((message: unknown) => Promise<void>), serializer: undefined as vscode.WebviewPanelSerializer | undefined,
  panel: undefined as vscode.WebviewPanel | undefined, sent: [] as Message[], deliver: undefined as undefined | ((value: Message) => void),
  failFile: '', holdWrite: undefined as undefined | (() => Promise<void>), info: vi.fn(), error: vi.fn(), refresh: vi.fn(), opened: vi.fn(),
  holdRead: undefined as undefined | (() => Promise<void>),
}));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable } = await import('@anh/compat-core');
  const { CancellationTokenSource } = await import('../src/services/codeRuntimePrimitives');
  return {
    Uri: URI, Disposable, CancellationTokenSource, ViewColumn: { Active: -1 },
    workspace: {
      get workspaceFolders() { return state.root ? [{ name: '原工程', uri: URI.file(state.root) }] : []; },
      get textDocuments() { return state.documents; },
      onDidChangeWorkspaceFolders: (listener: () => void) => { state.listeners.add(listener); return new Disposable(() => state.listeners.delete(listener)); },
      openTextDocument: (uri: vscode.Uri) => { state.opened(uri); return Promise.resolve({ uri }); },
    },
    commands: {
      registerCommand: (id: string, command: () => Promise<void>) => { state.commands.set(id, command); return new Disposable(() => state.commands.delete(id)); },
      executeCommand: state.refresh,
    },
    window: {
      showInformationMessage: state.info, showErrorMessage: state.error, showWarningMessage: vi.fn(), showTextDocument: vi.fn(),
      registerWebviewPanelSerializer: (_id: string, serializer: vscode.WebviewPanelSerializer) => { state.serializer = serializer; return new Disposable(() => {}); },
      createWebviewPanel: () => {
        let close: (() => void) | undefined;
        const panel = { reveal: vi.fn(), webview: { html: '', cspSource: 'test:',
          postMessage: (value: Message) => { state.sent.push(value); state.deliver?.(value); return Promise.resolve(true); },
          onDidReceiveMessage: (listener: (value: unknown) => Promise<void>) => { state.receive = listener; return new Disposable(() => {}); },
        }, onDidDispose: (listener: () => void) => { close = listener; return new Disposable(() => {}); },
        dispose: () => { const listener = close; close = undefined; listener?.(); },
        } as unknown as vscode.WebviewPanel;
        state.panel = panel; return panel;
      },
    },
  };
});
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon() {} }));
vi.mock('../../andrea-novel-helper/src/projectConfig/projectKeywordConfig', () => ({ clearAllProjectConfigCaches: vi.fn() }));
vi.mock('../../andrea-novel-helper/src/wizard/nativeProjectInitialization', async importOriginal => {
  const original = await importOriginal<typeof NativeProjectFiles>();
  return { createNativeProjectInitializationFiles: (...args: Parameters<typeof original.createNativeProjectInitializationFiles>) => {
    const files = original.createNativeProjectInitializationFiles(...args);
    return { ...files, async read(file: string) { await state.holdRead?.(); return files.read(file); }, async write(file: string, content: string) {
      await state.holdWrite?.();
      if (file === state.failFile) { state.failFile = ''; throw new Error('disk full'); }
      await files.write(file, content);
    } };
  } };
});
import { registerProjectSettingsPage } from '../../andrea-novel-helper/src/Provider/view/projectSettingsPage';
import { Uri } from 'vscode';
let registration: vscode.Disposable, frame: JSDOM | undefined;
const now = new Date('2026-11-21T00:00:00Z');
const markdown = '# 自定义标题\r\n\r\n## name\r\n原小说\r\n\r\n## uuid\r\nkeep-uuid\r\n\r\n## 创建时间\r\n2020-01-01T00:00:00.000Z\r\n\r\n## 自定义章节\r\n保留全部格式。  \r\n';
const json5 = "{ // keep comment\n rolesFile: '设定/原角色.ojson5', defaultRoleLookupKeys:['日文,英语','refkeys_author'], extendedLookupKeyPrefixes:['refkeys'],\n resourceDiscovery:'explicit', includes:[{path:'设定',kind:'roles',recursive:false,future:9}], excludes:['草稿/**'], future:{ value:0xFF },\n}\n";
const send = (command: string, data?: unknown) => state.receive!({ command, data });
const latest = () => state.sent.filter(value => value.command === 'data').at(-1)!.data!;
const host = () => ({ name: '原工程', path: state.root, now, createUuid: () => 'new-uuid', filePath: (relative: string) => path.join(state.root, relative),
  read: async (relative: string) => { try { return await fs.readFile(path.join(state.root, relative), 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; } },
});
beforeEach(async () => {
  vi.clearAllMocks(); state.sent = []; state.documents = []; state.deliver = undefined; state.failFile = ''; state.holdWrite = undefined; state.holdRead = undefined;
  state.root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-settings-'));
  await fs.writeFile(path.join(state.root, 'anhproject.md'), markdown); await fs.writeFile(path.join(state.root, 'project-config.json5'), json5);
  registration = registerProjectSettingsPage({ extensionPath: path.resolve('../andrea-novel-helper'), subscriptions: [] } as unknown as vscode.ExtensionContext);
  await state.commands.get('andrea.openProjectSettings')!(); await send('ready');
});
afterEach(async () => { registration.dispose(); frame?.window.close(); frame = undefined; await fs.rm(state.root, { recursive: true, force: true }); });

describe('original project settings workflow shared by Code and Lite', () => {
  it('runs the original form script and saves through the native adapter while retaining unknown syntax and identity', async () => {
    frame = new JSDOM(state.panel!.webview.html, { runScripts: 'outside-only' });
    const view = frame.window, jobs: Promise<void>[] = [];
    Object.assign(view, { acquireVsCodeApi: () => ({ postMessage: (value: unknown) => jobs.push(state.receive!(value)) }) });
    state.deliver = value => view.dispatchEvent(new view.MessageEvent('message', { data: value }));
    for (const script of view.document.querySelectorAll('script')) view.eval(script.textContent ?? '');
    await Promise.all(jobs.splice(0));
    (view.document.getElementById('name') as HTMLInputElement).value = '手机灵感，回家续写';
    (view.document.getElementById('rolesFile') as HTMLInputElement).value = "设定/O'Brien.json5";
    view.document.getElementById('save')!.click(); await Promise.all(jobs.splice(0));
    expect(state.sent.filter(value => value.command === 'error')).toEqual([]);
    const saved = await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8');
    const project = parseProjectMarkdown(saved, { createUuid: () => 'unexpected' });
    expect(project).toMatchObject({ name: '手机灵感，回家续写', uuid: 'keep-uuid', createdAt: new Date('2020-01-01T00:00:00Z') });
    expect(saved).toContain('## 自定义章节\r\n保留全部格式。  \r\n');
    expect(saved).toContain('# 自定义标题\r\n');
    const config = await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8');
    expect(config).toContain('// keep comment'); expect(config).toContain('value:0xFF'); expect(config).toContain('recursive:false,future:9');
    expect(JSON5.parse(config)).toMatchObject({ rolesFile: "设定/O'Brien.json5", defaultRoleLookupKeys: ['日文,英语','refkeys_author'] });
    expect(state.info).toHaveBeenCalledWith('项目设置已保存');
  });

  it('saves original project settings with escaped keys and JSON5-only strings without rewriting unknown tokens', async () => {
    const source = '\uFEFF// 📝 原工程\r\n{ro\\u006cesFile:\'设定/安"娜.json5\',future:{raw:"\\v\\0",hex:0x0F,decimal:.5},default:\'保留"双引号\'}\r\n';
    await fs.writeFile(path.join(state.root, 'project-config.json5'), source);
    await send('reload');
    expect(latest().json5.rolesFile).toBe('设定/安"娜.json5');
    const data = structuredClone(latest()); data.json5.rolesFile = '设定/手机"灵感.ojson5';
    await send('save', data);
    expect(state.sent.filter(value => value.command === 'error')).toEqual([]);
    const saved = await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8');
    expect(JSON5.parse(saved).rolesFile).toBe('设定/手机"灵感.ojson5');
    expect(saved).toContain('ro\\u006cesFile:');
    expect(saved).toContain('future:{raw:"\\v\\0",hex:0x0F,decimal:.5}');
    expect(saved).toContain('default:\'保留"双引号\'');
    expect(saved.startsWith('\uFEFF// 📝 原工程\r\n')).toBe(true);
    expect(saved.endsWith('\r\n')).toBe(true);
    const metadata = structuredClone(latest()); metadata.project.description = '继续写作';
    await send('save', metadata);
    expect(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8')).toBe(saved);
  });
  it('leaves untouched JSON5 byte-identical when editing only project metadata', async () => {
    const data = structuredClone(latest()); data.project.description = '新描述'; await send('save', data);
    expect(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8')).toBe(json5);
  });

  it('preserves invalid files and blocks the whole save until the source is fixed and reloaded', async () => {
    await fs.writeFile(path.join(state.root, 'project-config.json5'), '{ broken:'); await send('reload');
    expect(latest().json5ParseError).toBeTruthy(); await send('save', latest());
    expect(state.sent.at(-1)?.message).toContain('修正原文件');
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(markdown);
    expect(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8')).toBe('{ broken:');
  });

  it('rejects dirty configuration buffers before writing either file', async () => {
    state.documents = [{ uri: Uri.file(path.join(state.root, 'project-config.json5')), isDirty: true } as vscode.TextDocument];
    const data = structuredClone(latest()); data.project.name = '不要覆盖'; await send('save', data);
    expect(state.sent.at(-1)?.message).toContain('未保存'); expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(markdown);
  });

  it('rejects external changes in either consumed file', async () => {
    await fs.writeFile(path.join(state.root, 'project-config.json5'), '{future:2}');
    const data = structuredClone(latest()); data.project.name = '过期表单'; await send('save', data);
    expect(state.sent.at(-1)?.message).toContain('已被修改'); expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(markdown);
  });

  it('restores the first file when writing the second one fails', async () => {
    state.failFile = 'project-config.json5';
    const data = structuredClone(latest()); data.project.name = 'rollback'; data.json5.rolesFile = 'new.json5'; await send('save', data);
    expect(state.sent.at(-1)?.message).toContain('disk full');
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(markdown);
    expect(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8')).toBe(json5);
  });

  it('retires a view on leave-and-return and ignores its old messages', async () => {
    const receive = state.receive!; for (const listener of [...state.listeners]) listener();
    await receive({ command: 'save', data: latest() });
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(markdown); expect(state.info).not.toHaveBeenCalled();
  });

  it('does not reload an already open form and restores a serialized view with a fresh baseline', async () => {
    const first = state.panel; const count = state.sent.length;
    await state.commands.get('andrea.openProjectSettings')!(); expect(state.panel).toBe(first); expect(state.sent.length).toBe(count);
    first!.dispose(); const api = await import('vscode');
    const restored = api.window.createWebviewPanel('andrea.projectSettings', 'restored', -1);
    await state.serializer!.deserializeWebviewPanel(restored, {}); await send('ready');
    expect(restored.webview.html).toContain('defaultRoleLookupKeys'); expect(latest().project.uuid).toBe('keep-uuid');
  });

  it('opens the captured original configuration file through standard document APIs', async () => {
    await state.receive!({ command: 'openFile', file: 'json5' });
    expect(state.opened).toHaveBeenCalledWith(Uri.file(path.join(state.root, 'project-config.json5')));
  });

  it('rejects overlapping saves while a native write is live', async () => {
    let release!: () => void;
    state.holdWrite = () => new Promise<void>(resolve => { release = resolve; });
    const data = structuredClone(latest()); data.project.name = '第一次保存'; const first = send('save', data);
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); await send('save', data);
    expect(state.sent.at(-1)?.message).toContain('正在保存'); state.holdWrite = undefined; release(); await first;
    expect(parseProjectMarkdown(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8'), { createUuid: () => '' }).name).toBe('第一次保存');
  });

  it('creates missing original files with stable loaded identity and the original initial layout', async () => {
    await fs.rm(path.join(state.root, 'anhproject.md')); await fs.rm(path.join(state.root, 'project-config.json5')); await send('reload');
    const uuid = latest().project.uuid; await send('save', latest());
    expect(latest().project.uuid).toBe(uuid); expect(latest().files.markdownExists).toBe(true); expect(latest().files.json5Exists).toBe(true);
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toContain('# 原工程');
  });

  it.each(['', '\n## uuid\n\n## created\n\n'])('persists a generated identity when existing metadata has missing or empty identity sections: %s', async suffix => {
    await fs.writeFile(path.join(state.root, 'anhproject.md'), '# 草稿\n## name\n小说\n' + suffix);
    const snapshot = await loadProjectSettingsSnapshot(host()); const plan = prepareProjectSettingsSave(snapshot.data, snapshot, host());
    expect(parseProjectMarkdown(plan.changes.get('anhproject.md')!, { createUuid: () => 'wrong' }).uuid).toBe('new-uuid');
    expect(parseProjectMarkdown(plan.changes.get('anhproject.md')!, { createUuid: () => 'wrong' }).createdAt).toEqual(now);
  });

  it('updates all duplicate metadata aliases so clearing a value takes effect without deleting custom sections', async () => {
    await fs.writeFile(path.join(state.root, 'anhproject.md'), markdown + '\r\n## description\r\n旧值\r\n## 项目描述\r\n最后值\r\n');
    const snapshot = await loadProjectSettingsSnapshot(host()); snapshot.data.project.description = '';
    // The baseline must be immutable from the submitted form.
    const baseline = await loadProjectSettingsSnapshot(host()); const plan = prepareProjectSettingsSave(snapshot.data, baseline, host());
    const saved = plan.changes.get('anhproject.md')!;
    expect(parseProjectMarkdown(saved, { createUuid: () => '' }).description).toBe(''); expect(saved).toContain('保留全部格式。  ');
  });

  it('round-trips extended default fields, legacy discovery and manifest data through the native runtime parser', async () => {
    const data = structuredClone(latest()); data.json5.defaultRoleLookupKeys = ['拼音','refkeys_author']; await send('save', data);
    const result = parseProjectJson5Text(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8'));
    expect(result.defaultRoleLookupKeys).toEqual(['lookupKeys_pinyin','refkeys_author']); expect(result.resourceDiscovery).toBe('explicit');
    expect(result.extra).toEqual({future:{value:255}});
  });

  it('discards a pending reload when the page closes', async () => {
    let release!: () => void; state.holdRead = () => new Promise<void>(resolve => { release = resolve; });
    const count = state.sent.length, pending = send('reload');
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); state.panel!.dispose();
    state.holdRead = undefined; release(); await pending;
    expect(state.sent).toHaveLength(count); expect(state.error).not.toHaveBeenCalled();
  });

  it('recovers an in-flight native write on page cancellation and publishes no success', async () => {
    let release!: () => void; state.holdWrite = () => new Promise<void>(resolve => { release = resolve; });
    const data = structuredClone(latest()); data.project.name = '已关闭'; const pending = send('save', data);
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); state.panel!.dispose();
    state.holdWrite = undefined; release(); await pending;
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(markdown);
    expect(state.info).not.toHaveBeenCalled(); expect(state.error).not.toHaveBeenCalled();
  });

  it('keeps explicit nonrecursive manifests in newly created JSON5 files', async () => {
    await fs.rm(path.join(state.root, 'project-config.json5'));
    const snapshot = await loadProjectSettingsSnapshot(host()), data = structuredClone(snapshot.data);
    data.json5.includes = [{ path:'设定',kind:'auto',recursive:false }];
    const plan = prepareProjectSettingsSave(data, snapshot, host());
    expect(parseProjectJson5Text(plan.changes.get('project-config.json5')!).includes).toEqual(data.json5.includes);
  });
});
