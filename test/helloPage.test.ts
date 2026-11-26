import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { EventEmitter as NodeEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { JSDOM } from 'jsdom';
import type { ProjectGitState } from '@anh/compat-core';
interface HelloState {
  workspace: { name: string; path: string };
  git: ProjectGitState;
  config: { firstHelloPromptNeeded: boolean };
}
const state = vi.hoisted(() => ({
  root: '', commands: new Map<string, (...args: unknown[]) => unknown>(), values: new Map<string, unknown>(),
  config: new Map<string, unknown>(), listeners: new Set<() => void>(), watchers: new Set<object>(),
  panels: [] as vscode.WebviewPanel[], sent: [] as { command: string; data?: HelloState; message?: string }[],
  receive: undefined as undefined | ((message: unknown) => Promise<void>),
  serializer: undefined as vscode.WebviewPanelSerializer | undefined,
  deliver: undefined as undefined | ((message: unknown) => void),
  picked: undefined as vscode.Uri[] | undefined, warning: '打开', textTabs: false,
  git: [] as string[][], hold: false, resume: undefined as undefined | (() => void),
}));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable } = await import('@anh/compat-core');
  class TabInputText {}
  return {
    Uri: URI, Disposable, TabInputText, ViewColumn: { Active: -1 }, ConfigurationTarget: { Global: 1, Workspace: 2 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    RelativePattern: class {},
    env: { language: 'zh-cn', openExternal: vi.fn() }, extensions: { getExtension: () => undefined },
    workspace: {
      get workspaceFolders() { return state.root ? [{ uri: URI.file(state.root), name: path.basename(state.root) }] : []; },
      onDidChangeWorkspaceFolders: (listener: () => void) => { state.listeners.add(listener); return new Disposable(() => state.listeners.delete(listener)); },
      onDidChangeConfiguration: () => new Disposable(() => {}),
      getConfiguration: () => ({
        get: (key: string, fallback: unknown) => state.config.get(key) ?? fallback,
        inspect: () => undefined,
        update: (key: string, value: unknown) => { state.config.set(key, value); return Promise.resolve(); },
      }),
      createFileSystemWatcher: () => {
        const watcher = { onDidCreate() {}, onDidChange() {}, onDidDelete() {}, dispose() { state.watchers.delete(watcher); } };
        state.watchers.add(watcher); return watcher;
      }, fs: { createDirectory: (uri: vscode.Uri) => fs.mkdir(uri.fsPath, { recursive: true }) },
    },
    commands: {
      registerCommand: (id: string, command: (...args: unknown[]) => unknown) => { state.commands.set(id, command); return new Disposable(() => state.commands.delete(id)); },
      executeCommand: vi.fn((id: string, ...args: unknown[]) => state.commands.get(id)?.(...args)),
    },
    window: {
      activeColorTheme: { kind: 2 }, onDidChangeActiveColorTheme: () => new Disposable(() => {}),
      get tabGroups() { return { all: [{ tabs: state.textTabs ? [{ input: new TabInputText() }] : [] }] }; },
      showInformationMessage: vi.fn(), showErrorMessage: vi.fn(), showWarningMessage: () => Promise.resolve(state.warning),
      showQuickPick: vi.fn(), showOpenDialog: () => Promise.resolve(state.picked),
      registerWebviewPanelSerializer: (_type: string, serializer: vscode.WebviewPanelSerializer) => { state.serializer = serializer; return new Disposable(() => {}); },
      createWebviewPanel: () => {
        let close: (() => void) | undefined;
        const panel = { title: '', webview: {
          html: '', cspSource: 'test:', asWebviewUri: (uri: vscode.Uri) => uri,
          postMessage: (value: { command: string }) => { state.sent.push(value); state.deliver?.(value); return Promise.resolve(true); },
          onDidReceiveMessage: (listener: (message: unknown) => Promise<void>) => { state.receive = listener; return new Disposable(() => {}); },
        }, onDidDispose: (listener: () => void) => { close = listener; return new Disposable(() => {}); },
        dispose() { const callback = close; close = undefined; callback?.(); }, reveal() {},
        } as unknown as vscode.WebviewPanel;
        state.panels.push(panel); return panel;
      },
    },
  };
});
vi.mock('child_process', () => ({ default: { spawn: (_file: string, args: string[]) => {
  state.git.push(args);
  const child = Object.assign(new NodeEmitter(), { stdout: new NodeEmitter(), stderr: new NodeEmitter() });
  const finish = () => { child.stdout.emit('data', args[0] === '--version' ? 'git version 2' : ''); child.emit('close', 0); };
  if (state.hold) state.resume = finish; else queueMicrotask(finish);
  return child;
} } }));
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon() {} }));
vi.mock('../../andrea-novel-helper/src/wizard/workspaceInitCheck', () => ({ getProjectInitStatus: () => ({ initialized: false, missing: ['anhproject.md'] }) }));
import { registerHelloPage, maybeShowHelloPage } from '../../andrea-novel-helper/src/hello/helloPage';
import { commands, Uri, window as codeWindow } from 'vscode';
let context: vscode.ExtensionContext, directory = '', frame: JSDOM | undefined;
const message = (value: unknown) => state.receive!(value);
const latest = () => state.sent.filter(value => value.command === 'state').at(-1)!.data!;
beforeEach(async () => {
  vi.clearAllMocks();
  state.values.clear(); state.config.clear(); state.commands.clear(); state.panels.length = 0; state.sent.length = 0;
  state.git.length = 0; state.picked = undefined; state.warning = '打开'; state.hold = false; state.resume = undefined;
  state.deliver = undefined; state.textTabs = false;
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-hello-page-')); state.root = directory;
  context = { extensionPath: path.resolve('../andrea-novel-helper'), extensionUri: Uri.file(path.resolve('../andrea-novel-helper')), subscriptions: [],
    globalState: { get: (key: string, fallback: unknown) => state.values.get(key) ?? fallback,
      update: (key: string, value: unknown) => { state.values.set(key, value); return Promise.resolve(); } },
  } as unknown as vscode.ExtensionContext;
  registerHelloPage(context);
});
afterEach(async () => {
  for (const disposable of context.subscriptions.reverse()) disposable.dispose();
  frame?.window.close(); frame = undefined;
  expect(state.watchers.size).toBe(0); expect(state.listeners.size).toBe(0);
  await fs.rm(directory, { recursive: true, force: true });
});
describe('original Code Hello page shared controller', () => {
  it('runs original HTML/JS and saves first setup choices through the original message protocol', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    const panel = state.panels[0]!;
    frame = new JSDOM(panel.webview.html, { runScripts: 'outside-only' });
    const view = frame.window, jobs: Promise<void>[] = [];
    Object.assign(view, { acquireVsCodeApi: () => ({ postMessage: (value: unknown) => jobs.push(message(value)) }) });
    const inline = view.document.querySelector('script:not([src])');
    if (inline?.textContent) view.eval(inline.textContent);
    state.deliver = value => view.dispatchEvent(new view.MessageEvent('message', { data: value }));
    view.eval(await fs.readFile(path.resolve('../andrea-novel-helper/media/hello.js'), 'utf8'));
    await Promise.all(jobs.splice(0));
    expect(latest().workspace.path).toBe(Uri.file(directory).fsPath); expect(latest().git.version).toBe('git version 2');
    expect(view.document.getElementById('workspaceName')?.textContent).toContain(path.basename(directory));
    (view.document.getElementById('firstSetupStartupHello') as HTMLInputElement).checked = false;
    (view.document.querySelector('[data-action="submitFirstSetup"]') as HTMLButtonElement).click();
    await Promise.all(jobs.splice(0));
    expect(state.config.get('hello.enabled')).toBe(false);
    expect(state.values.get('andrea.hello.dismissed.v1')).toBe(true);
    expect(latest().config.firstHelloPromptNeeded).toBe(false);
    view.dispatchEvent(new view.MessageEvent('message', { data: { command: 'state', data: {
      ...latest(), git: { ...latest().git, globalScopeLabel: '此设备的 ANH Lite' },
    } } }));
    expect(view.document.querySelector('#gitScope option[value="global"]')?.textContent).toBe('此设备的 ANH Lite');
    expect(state.sent.filter(value => value.command === 'error')).toEqual([]);
  });
  it('creates a workspace with the original initialization marker and opens the selected real directory', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    const target = path.join(directory, '新工作区'); await fs.mkdir(target); state.picked = [Uri.file(target)];
    await message({ command: 'createWorkspace' });
    expect(state.values.get('andrea.projectInit.autoOpenAfterCreate')).toBe(path.resolve(Uri.file(target).fsPath));
    expect(commands.executeCommand).toHaveBeenCalledWith('vscode.openFolder', Uri.file(Uri.file(target).fsPath), false);
    expect((state.values.get('andrea.hello.recentWorkspaces.v1') as { path: string }[]).some(item => item.path === path.resolve(Uri.file(target).fsPath))).toBe(true);
  });
  it('cancels opening a nonempty creation folder without setting the auto-initialization marker', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    await fs.writeFile(path.join(directory, '已有小说.md'), 'preserve'); state.picked = [Uri.file(directory)]; state.warning = '取消';
    await message({ command: 'createWorkspace' });
    expect(state.values.get('andrea.projectInit.autoOpenAfterCreate')).toBeUndefined();
    expect(await fs.readFile(path.join(directory, '已有小说.md'), 'utf8')).toBe('preserve');
    expect(commands.executeCommand).not.toHaveBeenCalledWith('vscode.openFolder', expect.anything(), false);
  });
  it('clears the auto-initialization marker when the selected workspace cannot be opened', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    const target = path.join(directory, '无法打开的新工程'); await fs.mkdir(target); state.picked = [Uri.file(target)];
    state.commands.set('vscode.openFolder', () => { throw new Error('目录权限已撤销'); });
    await message({ command: 'createWorkspace' });
    expect(state.sent.some(value => value.command === 'error' && value.message?.includes('权限'))).toBe(true);
    expect(state.values.get('andrea.projectInit.autoOpenAfterCreate')).toBeUndefined();
    expect(await fs.readdir(target)).toEqual([]);
  });
  it('coalesces repeated refreshes while Git is pending and publishes only the latest state', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    state.hold = true;
    const first = message({ command: 'refresh' });
    await vi.waitFor(() => expect(state.resume).toBeTypeOf('function'));
    const pending = Array.from({ length: 30 }, () => message({ command: 'refresh' }));
    expect(state.git.filter(args => args[0] === '--version')).toHaveLength(1);
    state.hold = false; state.resume!();
    await Promise.all([first, ...pending]);
    expect(state.git.filter(args => args[0] === '--version')).toHaveLength(2);
    expect(state.sent.filter(value => value.command === 'state')).toHaveLength(1);
    expect(state.sent.filter(value => value.command === 'error')).toEqual([]);
  });
  it('drops queued refreshes when the Hello panel closes during a Git query', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    state.hold = true;
    const first = message({ command: 'refresh' });
    await vi.waitFor(() => expect(state.resume).toBeTypeOf('function'));
    const next = message({ command: 'refresh' });
    state.panels[0]!.dispose(); state.hold = false; state.resume!();
    await Promise.all([first, next]);
    expect(state.git.filter(args => args[0] === '--version')).toHaveLength(1);
    expect(state.sent).toEqual([]);
    expect(state.watchers.size).toBe(0);
  });
  it('keeps local Git scope literal and rejects local identity before repository initialization', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    await message({ command: 'configureGitUser', data: { scope: 'local', name: 'Writer', email: 'writer@example.com' } });
    expect(state.sent.some(value => value.command === 'error' && value.message?.includes('初始化'))).toBe(true);
    expect(state.git.some(args => args[0] === 'config' && args.length === 4)).toBe(false);
    await fs.mkdir(path.join(directory, '.git'));
    await message({ command: 'configureGitUser', data: { scope: 'local', name: "O'Brien & Writer", email: 'writer@example.com' } });
    expect(state.git).toContainEqual(['config', '--local', 'user.name', "O'Brien & Writer"]);
  });
  it('rejects old Git work after a workspace leave-and-return and does not leak file watchers', async () => {
    await commands.executeCommand('AndreaNovelHelper.openHello');
    state.hold = true;
    const pending = message({ command: 'configureGitUser', data: { scope: 'global', name: 'Writer', email: 'writer@example.com' } });
    await vi.waitFor(() => expect(state.resume).toBeTypeOf('function'));
    for (const listener of [...state.listeners]) listener();
    for (const listener of [...state.listeners]) listener();
    state.hold = false; state.resume!(); await pending;
    expect(state.git.some(args => args[0] === 'config' && args.length === 4)).toBe(false);
    expect(state.watchers.size).toBe(3);
  });
  it('honors startup dismissal/text tabs and restores the original webview type without duplicating panels', async () => {
    state.textTabs = true; await maybeShowHelloPage(context); expect(state.panels).toHaveLength(0);
    state.textTabs = false; state.values.set('andrea.hello.dismissed.v1', true); await maybeShowHelloPage(context); expect(state.panels).toHaveLength(0);
    await commands.executeCommand('AndreaNovelHelper.openHello'); await commands.executeCommand('AndreaNovelHelper.openHello');
    expect(state.panels).toHaveLength(1);
    state.panels[0]!.dispose();
    const restored = codeWindow.createWebviewPanel('andrea.hello', 'restored', -1);
    await state.serializer!.deserializeWebviewPanel(restored, {});
    expect(restored.webview.html).toContain('firstSetupModal');
    expect(restored.webview.html).not.toContain('__I18N_JSON__');
    expect(restored.webview.html).not.toContain('__HOST_JSON__');
  });
  it('adapts branding and hides VS Code-only controls when configured for a standalone host like ANH Lite', async () => {
    const { registerPortableHelloPage } = await import('../../andrea-novel-helper/src/hello/portableHelloPage');
    for (const disposable of context.subscriptions.splice(0).reverse()) disposable.dispose();
    registerPortableHelloPage(context, {
      readText: relative => fs.readFile(path.join(path.resolve('../andrea-novel-helper'), relative), 'utf8'),
      currentWorkspace: () => Promise.resolve({ name: path.basename(directory), path: directory }),
      pickWorkspace: () => Promise.resolve(undefined),
      normalizePath: value => path.resolve(value),
      workspaceName: value => path.basename(value),
      ensureWorkspace: () => Promise.resolve(false),
      workspaceAvailable: () => Promise.resolve(true),
      openWorkspace: () => Promise.resolve(true),
      projectStatus: () => Promise.resolve({ initialized: false, missing: ['anhproject.md'] }),
      captureGit: () => ({
        state: () => Promise.resolve({ installed: true, hasRepo: false, version: 'isomorphic-git', globalName: '', globalEmail: '', localName: '', localEmail: '' }),
        configureIdentity: () => Promise.resolve(),
        init: () => Promise.resolve(),
        initialCommit: () => Promise.resolve(),
      }),
      profile: {
        isStandaloneHost: true,
        badgeText: 'Lite',
        settingsPageLabel: '编辑器设置页',
        settingsPageDescription: '查看和搜索全部 ANH 配置项',
      },
    });
    await commands.executeCommand('AndreaNovelHelper.openHello');
    const panel = state.panels[0]!;
    frame = new JSDOM(panel.webview.html, { runScripts: 'outside-only' });
    const view = frame.window, jobs: Promise<void>[] = [];
    Object.assign(view, { acquireVsCodeApi: () => ({ postMessage: (value: unknown) => jobs.push(message(value)) }) });
    const inline = view.document.querySelector('script:not([src])');
    if (inline?.textContent) view.eval(inline.textContent);
    state.deliver = value => view.dispatchEvent(new view.MessageEvent('message', { data: value }));
    view.eval(await fs.readFile(path.resolve('../andrea-novel-helper/media/hello.js'), 'utf8'));
    await Promise.all(jobs.splice(0));
    expect(view.document.querySelector('[data-i18n="withVsCode"]')?.textContent).toBe('Lite');
    expect(view.document.getElementById('extensionDetails')?.hidden).toBe(true);
    expect(view.document.querySelector<HTMLElement>('[data-action="enableManagedMode"]')?.hidden).toBe(true);
    expect((view.document.getElementById('forceManaged')?.closest('.toggle-row') as HTMLElement | null)?.hidden).toBe(true);
    expect(view.document.querySelector<HTMLElement>('[data-cmd="workbench.action.configureLocale"]')?.hidden).toBe(true);
    expect(view.document.getElementById('statusRow')?.textContent).not.toContain('VS Code');
  });
});
