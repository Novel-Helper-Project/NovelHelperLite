/* Test hosts keep the asynchronous API even for constant responses. */
/* eslint-disable @typescript-eslint/require-await */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as vscode from 'vscode';
import {
  scanWordCountResources,
  detectExternalResourceMarker,
  type WordCountResourceResult,
} from '@anh/compat-core';
const state = vi.hoisted(() => ({
  root: '',
  changeRoot: () => {},
  messages: [] as string[],
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const changes = new EventEmitter<void>();
  state.changeRoot = () => changes.fire();
  return {
    Uri: URI,
    Disposable,
    FileType: { File: 1, Directory: 2 },
    workspace: {
      get workspaceFolders() {
        return [{ uri: URI.file(state.root) }];
      },
      onDidChangeWorkspaceFolders: changes.event,
      fs: {
        stat: async (uri: vscode.Uri) => ({
          type: (await fs.stat(uri.fsPath)).isDirectory() ? 2 : 1,
        }),
      },
    },
    commands: {
      registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
        state.handlers.set(id, handler);
        return new Disposable(() => state.handlers.delete(id));
      },
    },
    window: {
      showInformationMessage: async (message: string) => {
        state.messages.push(message);
      },
      showWarningMessage: async (message: string) => {
        state.messages.push(message);
      },
      showErrorMessage: async (message: string) => {
        state.messages.push(message);
      },
    },
  };
});
import { Uri } from 'vscode';
// Native transport executes under the vscode mock; its Node-only dependency graph is not part of the browser type program.
const nativeSource = '../../andrea-novel-helper/src/commands/nativeWordCountRescan.ts';
const { registerNativeWordCountRescan } = (await import(nativeSource)) as {
  registerNativeWordCountRescan(
    this: void,
    context: vscode.ExtensionContext,
    provider: {
      rescanResourceFilesInFolder(
        directory: string,
        check: () => void,
      ): Promise<WordCountResourceResult>;
      refresh(): void;
    },
    reload: (check: () => void) => Promise<void>,
  ): void;
};
let root: string, context: vscode.ExtensionContext;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-native-rescan-'));
  state.root = root;
  state.handlers.clear();
  state.messages.length = 0;
  context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
  await fs.mkdir(path.join(root, '资料'));
  await fs.writeFile(path.join(root, '资料/人物.ojson5'), '[]');
  await fs.writeFile(path.join(root, '正文.txt'), '正文');
});
afterEach(async () => {
  context.subscriptions
    .slice()
    .reverse()
    .forEach((disposable) => disposable.dispose());
  await fs.rm(root, { recursive: true, force: true });
});
function register() {
  const sequence: string[] = [];
  const provider = {
    rescanResourceFilesInFolder: vi.fn(async (directory: string, check: () => void) => {
      sequence.push('scan');
      return scanWordCountResources({
        root: directory,
        join: (directory, name) => path.join(directory, name),
        check,
        isMarker: (name) => detectExternalResourceMarker(name),
        readDirectory: (directory) => fs.readdir(directory, { withFileTypes: true }),
      });
    }),
    refresh: vi.fn(() => {
      sequence.push('refresh');
    }),
  };
  const reload = vi.fn(async (check: () => void) => {
    check();
    sequence.push('reload');
  });
  registerNativeWordCountRescan(context, provider, reload);
  return { provider, reload, sequence };
}
const invoke = (target?: vscode.Uri) =>
  state.handlers.get('AndreaNovelHelper.wordCount.rescanResourceFilesInFolder')!(target);
it('uses the original scan-refresh-load order and selected folder on the native adapter', async () => {
  const { provider, sequence } = register();
  await invoke(Uri.file(path.join(root, '资料')));
  expect(sequence).toEqual(['scan', 'refresh', 'reload']);
  expect(provider.rescanResourceFilesInFolder).toHaveBeenCalledWith(
    Uri.file(path.join(root, '资料')).fsPath,
    expect.any(Function),
  );
  expect(state.messages).toEqual(['资源文件重扫完成：资料 命中 1 个资源文件，示例: 人物.ojson5']);
});
it('retains original workspace fallback for file targets', async () => {
  const { provider } = register();
  await invoke(Uri.file(path.join(root, '正文.txt')));
  expect(provider.rescanResourceFilesInFolder).toHaveBeenCalledWith(
    Uri.file(root).fsPath,
    expect.any(Function),
  );
});
it('rejects symbolic selected directories before scanning or triggering native role loading', async () => {
  await fs.symlink(
    path.join(root, '资料'),
    path.join(root, '链接'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const { provider, reload } = register();
  await invoke(Uri.file(path.join(root, '链接')));
  expect(provider.rescanResourceFilesInFolder).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
  expect(state.messages).toEqual([expect.stringContaining('资源重扫不跟随符号链接')]);
});
it('does not reload or publish after the native workspace root changes', async () => {
  const { provider, reload } = register();
  provider.rescanResourceFilesInFolder.mockImplementationOnce(async () => {
    state.root = path.join(root, '资料');
    state.changeRoot();
    state.root = root;
    state.changeRoot();
    return { scannedFiles: 0, markerFiles: [], resourceFolders: new Set<string>() };
  });
  await invoke();
  expect(reload).not.toHaveBeenCalled();
  expect(state.messages).toEqual([]);
});
