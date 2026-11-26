import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { EventEmitter as NodeEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { JSDOM } from 'jsdom';

const state = vi.hoisted(() => ({
  root: '', running: false, documents: [] as vscode.TextDocument[],
  command: undefined as undefined | (() => Promise<void>),
  message: undefined as undefined | ((message: unknown) => Promise<void>),
  close: undefined as undefined | (() => void),
  workspaceChanged: undefined as undefined | (() => void),
  panel: undefined as vscode.WebviewPanel | undefined,
  serializer: undefined as vscode.WebviewPanelSerializer | undefined,
  deliver: undefined as undefined | ((message: unknown) => void),
  sent: [] as { command: string; message?: string }[],
  git: [] as { args: string[]; options: { shell: boolean; windowsHide: boolean; cwd: string } }[],
  update: vi.fn(), info: vi.fn(), error: vi.fn(), execute: vi.fn(),
  holdGit: false, resume: undefined as undefined | (() => void),
}));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable } = await import('@anh/compat-core');
  const { CancellationTokenSource } = await import('../src/services/codeRuntimePrimitives');
  return {
    Uri: URI, Disposable, CancellationTokenSource, ViewColumn: { Active: -1 }, ConfigurationTarget: { Workspace: 2 },
    workspace: {
      get workspaceFolders() { return state.root ? [{ uri: URI.file(state.root) }] : []; },
      get textDocuments() { return state.documents; },
      getConfiguration: () => ({ update: state.update }),
      onDidChangeWorkspaceFolders: (listener: () => void) => { state.workspaceChanged = listener; return new Disposable(() => {}); },
    },
    commands: { executeCommand: state.execute, registerCommand: (_id: string, callback: () => Promise<void>) => { state.command = callback; return new Disposable(() => {}); } },
    window: {
      showErrorMessage: state.error, showInformationMessage: state.info,
      registerWebviewPanelSerializer: (_type: string, serializer: vscode.WebviewPanelSerializer) => { state.serializer = serializer; return new Disposable(() => {}); },
      createWebviewPanel: () => {
        let closed: (() => void) | undefined;
        const panel = {
        webview: {
          html: '', cspSource: 'test:', asWebviewUri: (uri: vscode.Uri) => uri,
          onDidReceiveMessage: (callback: (message: unknown) => Promise<void>) => { state.message = callback; return new Disposable(() => {}); },
          postMessage: (value: { command: string; message?: string }) => { state.sent.push(value); state.deliver?.(value); return Promise.resolve(true); },
        },
        onDidDispose: (callback: () => void) => { closed = callback; state.close = callback; return new Disposable(() => {}); },
        reveal() {}, dispose: () => closed?.(),
      };
      state.panel = panel as unknown as vscode.WebviewPanel;
      return panel;
      },
    },
  };
});
vi.mock('child_process', () => ({ default: {
  spawn: (_file: string, args: string[], options: { shell: boolean; windowsHide: boolean; cwd: string }) => {
    state.git.push({ args, options });
    const child = Object.assign(new NodeEmitter(), { stdout: new NodeEmitter(), stderr: new NodeEmitter() });
    const finish = () => { child.stdout.emit('data', args[0] === '--version' ? 'git version 2.0' : ''); child.emit('close', 0); };
    if (state.holdGit) state.resume = finish;
    else queueMicrotask(finish);
    return child;
  },
} }));
vi.mock('../../andrea-novel-helper/src/projectConfig/projectKeywordConfig', () => ({ clearAllProjectConfigCaches: () => {} }));
vi.mock('../../andrea-novel-helper/src/wizard/projectInitWizard', () => ({
  get projectInitWizardRunning() { return state.running; },
  setProjectInitWizardRunning: (value: boolean) => { state.running = value; },
}));
vi.mock('../../andrea-novel-helper/src/Provider/utils/webviewPanelIcon', () => ({ setWebviewPanelIcon: () => {} }));
vi.mock('../../andrea-novel-helper/src/wizard/workspaceInitCheck', () => ({ getProjectInitStatus: () => ({ initialized: false }) }));
import { registerGraphicalProjectInitWizard } from '../../andrea-novel-helper/src/wizard/projectInitWizardPage';
let root = '';
let registration: vscode.Disposable;
let frame: JSDOM | undefined;
beforeEach(async () => {
  vi.clearAllMocks(); state.sent.length = 0; state.git.length = 0; state.documents = []; state.running = false; state.holdGit = false; state.resume = undefined;
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-real-wizard-'));
  state.root = root;
  state.deliver = undefined;
  registration = registerGraphicalProjectInitWizard({ extensionPath: path.resolve('../andrea-novel-helper'), subscriptions: [] } as unknown as vscode.ExtensionContext);
  await state.command!();
});
afterEach(async () => { registration.dispose(); frame?.window.close(); frame = undefined; await fs.rm(root, { recursive: true, force: true }); });
const run = (data: unknown) => state.message!({ command: 'run', data });

describe('original Code graphical wizard integration', () => {
  it('executes original HTML and JavaScript, round-trips its form payload and displays completion', async () => {
    frame = new JSDOM(state.panel!.webview.html, { runScripts: 'outside-only' });
    const view = frame.window;
    const jobs: Promise<void>[] = [];
    Object.assign(view, { acquireVsCodeApi: () => ({ postMessage: (message: unknown) => { jobs.push(state.message!(message)); } }) });
    state.deliver = message => view.dispatchEvent(new view.MessageEvent('message', { data: message }));
    view.eval(await fs.readFile(path.resolve('../andrea-novel-helper/media/wizard.js'), 'utf8'));
    await Promise.all(jobs.splice(0));
    const input = (id: string) => view.document.getElementById(id) as HTMLInputElement;
    input('projectName').value = '原始页面填写的小说';
    input('projectAuthor').value = '原始页面作者';
    input('rolesFile').value = "资料/O'Brien角色.ojson5";
    for (const id of ['initGitRepo', 'configureGitUser', 'initialCommit']) input(id).checked = false;
    view.document.getElementById('run')!.click();
    await Promise.all(jobs.splice(0));
    expect(state.sent.filter(message => message.command === 'error')).toEqual([]);
    expect(await fs.readFile(path.join(root, 'anhproject.md'), 'utf8')).toContain('原始页面填写的小说');
    expect(await fs.readFile(path.join(root, "资料/O'Brien角色.md"), 'utf8')).toContain('主角人物');
    expect(view.document.querySelector('.wizard-step.active')?.getAttribute('data-step')).toBe('7');
    expect(view.document.getElementById('log')?.textContent).toContain('保留已有文件');
    view.dispatchEvent(new view.MessageEvent('message', { data: { command: 'state', data: {
      workspaceName: '小说', workspaceRoot: root, git: { installed: true, hasRepo: true, globalScopeLabel: '当前浏览器的 ANH Lite' },
    } } }));
    expect(view.document.querySelector('#gitUserScope option[value="global"]')?.textContent).toBe('当前浏览器的 ANH Lite');
  });
  it('restores the original wizard view and captures a fresh workspace session', async () => {
    state.close?.();
    const api = await import('vscode');
    const restored = api.window.createWebviewPanel('andrea.projectInitWizard', 'restored', -1);
    await state.serializer!.deserializeWebviewPanel(restored, {});
    expect(restored.webview.html).toContain('wizard-step');
    await run({ projectName: '恢复的向导', createStructure: false });
    expect(await fs.readFile(path.join(root, 'anhproject.md'), 'utf8')).toContain('恢复的向导');
  });
  it('rejects an old workspace view after a leave-and-return cycle', async () => {
    state.workspaceChanged?.(); state.workspaceChanged?.();
    await run({ projectName: '不可发布', initGitRepo: true });
    expect(await fs.readdir(root)).toEqual([]);
    expect(state.git.length).toBe(0);
    expect(state.sent.some(message => message.command === 'done')).toBe(false);
  });
  it('runs the shared plan and completes with the original view protocol', async () => {
    await run({ projectName: '小说', rolesFile: '资料/角色.ojson5', createStructure: true });
    expect(await fs.readFile(path.join(root, '资料/角色.md'), 'utf8')).toContain('主角人物');
    expect(await fs.readFile(path.join(root, 'anhproject.md'), 'utf8')).toContain('## 项目名称\n小说');
    expect(state.sent.some(message => message.command === 'done')).toBe(true);
    expect(state.update).toHaveBeenCalledWith('AndreaNovelHelper.workspaceDisabled', false, 2);
    expect(state.running).toBe(false);
  });

  it('repairs a Code workspace without rewriting existing metadata or custom JSON5', async () => {
    const markdown = '# 旧项目\r\n## uuid\r\n固定身份\r\n## 未知段落\r\n保留\r\n';
    const config = "{rolesFile: '自定义/原角色.json5', future: true} // 保留注释\n";
    await fs.writeFile(path.join(root, 'anhproject.md'), markdown);
    await fs.writeFile(path.join(root, 'project-config.json5'), config);
    await run({ projectName: '不能覆盖', createStructure: true });
    expect(await fs.readFile(path.join(root, 'anhproject.md'), 'utf8')).toBe(markdown);
    expect(await fs.readFile(path.join(root, 'project-config.json5'), 'utf8')).toBe(config);
    expect(await fs.readFile(path.join(root, '自定义/原角色.md'), 'utf8')).toContain('主角人物');
  });

  it('blocks initialization before Git mutation when a consumed project document is dirty', async () => {
    state.documents = [{ uri: URI.file(path.join(root, 'anhproject.md')), isDirty: true } as vscode.TextDocument];
    await run({ initGitRepo: true });
    expect(state.sent.some(message => message.command === 'error' && message.message?.includes('未保存'))).toBe(true);
    expect(state.git.length).toBe(0);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('rejects invalid resource paths before reading Git state or writing files', async () => {
    await run({ rolesFile: '../outside.json5', initGitRepo: true });
    expect(state.sent.some(message => message.command === 'error' && message.message?.includes('相对路径'))).toBe(true);
    expect(state.git.length).toBe(0);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('passes user identity as literal arguments to native Git without invoking a shell', async () => {
    await fs.mkdir(path.join(root, '.git'));
    const name = 'Writer $(do-not-run) & literal';
    await run({ createStructure: false, configureGitUser: true, gitUserName: name, gitUserEmail: 'writer@example.com', gitUserScope: 'local' });
    const command = state.git.find(item => item.args.includes('user.name') && item.args.includes(name));
    expect(command?.args).toEqual(['config', '--local', 'user.name', name]);
    expect(command?.options).toMatchObject({ shell: false, windowsHide: true, cwd: URI.file(root).fsPath });
    expect(state.sent.some(message => message.command === 'done')).toBe(true);
  });

  it('rejects duplicate runs and stops when the original panel closes during Git probing', async () => {
    state.holdGit = true;
    const pending = run({ createStructure: false });
    await vi.waitFor(() => expect(state.resume).toBeTypeOf('function'));
    await run({ createStructure: false });
    expect(state.sent.some(message => message.command === 'error' && message.message?.includes('正在执行'))).toBe(true);
    state.close?.(); state.holdGit = false; state.resume!();
    await pending;
    expect(await fs.readdir(root)).toEqual([]);
    expect(state.running).toBe(false);
  });
  it('does not silently turn a requested local identity into global Git configuration', async () => {
    await run({ configureGitUser: true, gitUserScope: 'local', gitUserName: 'Writer', gitUserEmail: 'writer@example.com' });
    expect(state.sent.some(message => message.command === 'error' && message.message?.includes('先初始化 Git 仓库'))).toBe(true);
    expect(state.git.some(item => item.args[0] === 'config' && item.args.length === 4)).toBe(false);
    expect(await fs.readdir(root)).toEqual([]);
  });
});
