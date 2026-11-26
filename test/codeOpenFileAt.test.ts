/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Async editor hosts and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const host = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  active: undefined as vscode.TextEditor | undefined,
  changed: new Set<() => void>(),
  open: vi.fn<(uri: vscode.Uri) => Promise<vscode.TextDocument>>(),
  show: vi.fn<(doc: vscode.TextDocument, options: vscode.TextDocumentShowOptions) => Promise<vscode.TextEditor>>(),
  error: vi.fn(),
  getCommands: vi.fn<() => Promise<string[]>>(),
  execute: vi.fn<(id: string, ...args: unknown[]) => Promise<unknown>>(),
  manager: false,
  threshold: 50 * 1024,
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const runtime = await import('../src/services/codeRuntimePrimitives');
  const { URI: Uri } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    ...core, ...runtime, Uri,
    commands: {
      getCommands: host.getCommands,
      executeCommand: host.execute,
      registerCommand: (id: string, run: (...args: unknown[]) => unknown) => {
        host.commands.set(id, run);
        return new core.Disposable(() => host.commands.delete(id));
      },
    },
    window: { get activeTextEditor() { return host.active; }, showTextDocument: host.show, showErrorMessage: host.error },
    workspace: { openTextDocument: host.open,
      getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === 'roleJson5.openWithRoleManager' ? host.manager : key === 'hugeFile.thresholdBytes' ? host.threshold : fallback }),
      onDidChangeWorkspaceFolders: (listener: () => void) => {
      host.changed.add(listener); return new core.Disposable(() => host.changed.delete(listener));
    } },
  };
});
import { URI as Uri } from 'monaco-editor/esm/vs/base/common/uri.js';
import { Position, Range, Selection } from '@anh/compat-core';
import { Location } from '../src/services/codeRuntimePrimitives';
import { ensureRegisterOpenFileAt, parseOpenFileAtArgs, type OpenFileAtSourceResolver } from '../../andrea-novel-helper/src/commands/openFileAt';
import { registerOpenRoleSource, registerRoleTreeSourceCommand } from '../../andrea-novel-helper/src/commands/openRoleSource';

let subscriptions: vscode.Disposable[];
function document(path = '/Book/角色 %2F.json5', text = '// {name:"安娜"}\n[{description:"安娜",name:"安娜",future:7}]') {
  return { uri: Uri.file(path), version: 1, isClosed: false,
    getText: () => text,
    positionAt: (offset: number) => {
      const lines = text.slice(0, offset).split('\n'); return new Position(lines.length - 1, lines.at(-1)!.length);
    },
    validatePosition: (at: vscode.Position) => new Position(Math.min(at.line, 2), Math.min(at.character, 8)),
  } as vscode.TextDocument;
}
function editor(doc: vscode.TextDocument) {
  return { document: doc, selection: new Selection(0, 1, 0, 1), revealRange: vi.fn() } as unknown as vscode.TextEditor;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function register(resolver?: OpenFileAtSourceResolver) {
  await ensureRegisterOpenFileAt({ subscriptions } as vscode.ExtensionContext, resolver);
  return host.commands.get('andrea.openFileAt')!;
}
beforeEach(() => {
  subscriptions = []; host.commands.clear(); host.changed.clear(); host.active = undefined;
  vi.resetAllMocks(); host.getCommands.mockImplementation(async () => [...host.commands.keys()]);
  host.manager = false; host.threshold = 50 * 1024;
  const doc = document(); host.open.mockResolvedValue(doc); host.show.mockResolvedValue(editor(doc));
});

describe('shared Code role source commands', () => {
  function register(tree = false, id?: string) {
    const context = { subscriptions } as vscode.ExtensionContext;
    if (tree) registerRoleTreeSourceCommand(context, id);
    else registerOpenRoleSource(context);
    return host.commands.get(tree ? id ?? 'AndreaNovelHelper.openRoleSource' : 'andrea.openRoleSource')!;
  }
  const target = { name: '安娜', sourcePath: '/Book/角色 %2F.json5' };
  it.each([
    ['安娜', '/Book/角色 %2F.json5'],
    [['安娜', '/Book/角色 %2F.json5']],
    [{ name: '安娜', fsPath: '/Book/角色 %2F.json5' }],
    [{ roleName: '安娜', path: '/Book/角色 %2F.json5' }],
    [JSON.stringify(['安娜', '/Book/角色 %2F.json5'])],
    [JSON.stringify({ roleName: '安娜', path: '/Book/角色 %2F.json5' })],
  ])('retains original legacy link arguments and locates the name field rather than a comment %#', async (...args) => {
    await register()(...args);
    expect(host.open.mock.calls[0]![0].path).toBe(target.sourcePath);
    const doc = await host.open.mock.results[0]!.value;
    expect((await host.show.mock.results[0]!.value).selection.active).toEqual(doc.positionAt(doc.getText().lastIndexOf('安娜')));
    expect(host.show.mock.calls[0]![1]).toEqual({ preview: false });
  });
  it.each(['AndreaNovelHelper.openRoleSource', 'AndreaNovelHelper.openDocRoleDefinition'])(
    'uses the same preview / definition workflow for %s', async id => {
      await register(true, id)(target);
      const doc = await host.open.mock.results[0]!.value;
      expect((await host.show.mock.results[0]!.value).selection.active).toEqual(doc.positionAt(doc.getText().lastIndexOf('安娜')));
      expect(host.show.mock.calls[0]![1]).toEqual({ preview: true });
    },
  );
  it.each([
    ['安娜', '// 📝\r\n[{na\\u006de:"安娜",future:.5}]'],
    ['安"娜', '// 📝\r\n[{name:\'安"娜\',future:1.}]'],
    ['安\u2028娜', '// 📝\r\n[{name:"安\\u2028娜"}]'],
  ])('locates full JSON5 literals through the portable source command: %s', async (name, source) => {
    const doc = document(target.sourcePath, source); host.open.mockResolvedValue(doc);
    await register()(name, target.sourcePath);
    expect((await host.show.mock.results[0]!.value).selection.active).toEqual(doc.positionAt(source.indexOf('安')));
  });
  it('preserves the tree selection for an incomplete structural prefix and still locates the full explicit source', async () => {
    host.threshold = 1;
    const source = '[{name:"安娜",future:"' + 'x'.repeat(9000) + '"}]';
    const doc = document(target.sourcePath, source); host.open.mockResolvedValue(doc);
    await register(true)(target);
    const shown = await host.show.mock.results[0]!.value;
    expect(shown.revealRange).not.toHaveBeenCalled();
    expect(shown.selection.active).toEqual(new Position(0, 1));
    await register()('安娜', target.sourcePath);
    expect((await host.show.mock.results[1]!.value).selection.active).toEqual(doc.positionAt(source.indexOf('安娜')));
  });
  it.each([{}, null, [], { name: 42, path: '/Book/a.json5' }, { name: '安娜', path: 42 }, { name: '', path: '/Book/a.json5' }, { name: '安娜', path: 'a\0b' }])(
    'rejects malformed legacy targets without opening a document %#', async value => {
      await register()(value); expect(host.open).not.toHaveBeenCalled(); expect(host.error).toHaveBeenCalledOnce();
    },
  );
  it('follows the native JSON5 role-manager preference and passes the original target object', async () => {
    host.manager = true;
    await register(true)(target);
    expect(host.execute).toHaveBeenCalledWith('andrea.roleJson5Editor.def', { name: target.name, path: Uri.file(target.sourcePath).fsPath });
    expect(host.open).not.toHaveBeenCalled(); expect(host.show).not.toHaveBeenCalled();
  });
  it('keeps the legacy source command in text mode even when the tree prefers role cards', async () => {
    host.manager = true; await register()('安娜', target.sourcePath);
    expect(host.execute).not.toHaveBeenCalled(); expect(host.show).toHaveBeenCalledOnce();
  });
  it('falls back to text if the graphical editor fails', async () => {
    host.manager = true; host.execute.mockRejectedValueOnce(new Error('provider missing'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { await register(true)(target); expect(host.show).toHaveBeenCalledOnce(); }
    finally { warning.mockRestore(); }
  });
  it('does not fall back to text after an old graphical request rejects in another workspace', async () => {
    host.manager = true; const gate = deferred<unknown>(); host.execute.mockReturnValueOnce(gate.promise);
    const pending = register(true)(target); host.changed.forEach(listener => listener());
    gate.reject(new Error('old provider retired')); await pending;
    expect(host.open).not.toHaveBeenCalled(); expect(host.error).not.toHaveBeenCalled();
  });
  it.each(['workspace', 'unload', 'newer'] as const)('rejects a delayed source read after %s', async action => {
    const gate = deferred<vscode.TextDocument>(); host.open.mockReturnValueOnce(gate.promise);
    const run = register(); const pending = run('安娜', target.sourcePath);
    if (action === 'workspace') host.changed.forEach(listener => listener());
    if (action === 'unload') subscriptions.forEach(item => item.dispose());
    if (action === 'newer') await run('安娜', '/Book/new.json5');
    gate.resolve(document()); await pending;
    expect(host.show).toHaveBeenCalledTimes(action === 'newer' ? 1 : 0); expect(host.changed.size).toBe(0);
  });
  it('does not reposition a document edited while its view is mounting', async () => {
    const gate = deferred<vscode.TextEditor>(); host.show.mockReturnValueOnce(gate.promise);
    const run = register(), pending = run('安娜', target.sourcePath);
    await vi.waitFor(() => expect(host.show).toHaveBeenCalledOnce());
    const doc = await host.open.mock.results[0]!.value; Object.assign(doc, { version: 2 });
    const shown = editor(doc); gate.resolve(shown); await pending;
    expect(shown.revealRange).not.toHaveBeenCalled(); expect(shown.selection.active).toEqual(new Position(0, 1));
  });
  it('retains the native tree huge-file search limit while the explicit source command searches its full buffer', async () => {
    host.threshold = 1;
    const doc = document(target.sourcePath, '// ' + 'x'.repeat(9000) + '\n[{name:"安娜"}]'); host.open.mockResolvedValue(doc);
    await register(true)(target);
    expect((await host.show.mock.results[0]!.value).revealRange).not.toHaveBeenCalled();
    await register()('安娜', target.sourcePath);
    expect((await host.show.mock.results[1]!.value).selection.active).toEqual(doc.positionAt(doc.getText().indexOf('安娜')));
  });
  it('opens the first line for a missing legacy definition without resetting an unlocated tree preview', async () => {
    host.open.mockResolvedValue(document(target.sourcePath, '[]'));
    await register()('安娜', target.sourcePath);
    expect((await host.show.mock.results[0]!.value).selection.active).toEqual(new Position(0, 0));
    host.show.mockResolvedValue(editor(document()));
    await register(true)(target);
    expect((await host.show.mock.results[1]!.value).revealRange).not.toHaveBeenCalled();
  });
});
afterEach(() => { for (const subscription of subscriptions.reverse()) subscription.dispose(); });

describe('Code-owned openFileAt command', () => {
  it.each([
    ['/Book/角色 %2F.json5', 2, 3],
    [['/Book/角色 %2F.json5', '2', '3']],
    [{ fsPath: '/Book/角色 %2F.json5', line: 2, character: 3 }],
    [{ path: '/Book/角色 %2F.json5', ln: '2', ch: '3' }],
    [JSON.stringify(['/Book/角色 %2F.json5', 2, 3])],
    [JSON.stringify({ path: '/Book/角色 %2F.json5', line: 2, char: 3 })],
  ])('executes the original link / positional format %#', async (...args) => {
    const run = await register(); await run(...args);
    expect(host.open.mock.calls[0]![0].path).toBe('/Book/角色 %2F.json5');
    const shown = await host.show.mock.results[0]!.value;
    expect(shown.selection.active).toEqual(new Position(2, 3));
    expect(shown.revealRange).toHaveBeenCalledWith(new Range(2, 3, 2, 3), 2);
  });
  it('defaults coordinates and clamps positions against the actual document', async () => {
    expect(parseOpenFileAtArgs(['/Book/角色.md'])).toMatchObject({ line: 0, character: 0 });
    expect(parseOpenFileAtArgs([JSON.stringify(['/Book/角色.md', null, null])])).toMatchObject({ line: 0, character: 0 });
    const run = await register(); await run('/Book/角色.md', 200, 300);
    expect(host.show.mock.calls[0]![1]).toEqual({ preview: false, selection: new Range(2, 8, 2, 8) });
  });
  it.each([
    [undefined], [null], [{}], [['/Book/a.md', -1, 0]], [['/Book/a.md', 'NaN', 0]],
    [['/Book/a.md', 1.5, 0]], [['/Book/a.md', true, 0]], [['/Book/a.md', 0, '']],
    [['/Book/a.md', 0, Infinity]], [['/Book/a.md', 0, Number.MAX_SAFE_INTEGER + 1]],
    [['', 0, 0]], [[42, 0, 0]], [['a\0b', 0, 0]],
  ])('rejects malformed arguments without falling back to an unrelated hovered role %#', async (...args) => {
    host.active = editor(document('/Book/chapter.md'));
    const resolver = vi.fn<OpenFileAtSourceResolver>(); const run = await register(resolver);
    await run(...args);
    expect(resolver).not.toHaveBeenCalled(); expect(host.open).not.toHaveBeenCalled(); expect(host.error).toHaveBeenCalledOnce();
  });
  it('uses the source resolver only for zero arguments and retains its precise role location', async () => {
    host.active = editor(document('/Book/chapter.md'));
    const source = document();
    const resolver = vi.fn<OpenFileAtSourceResolver>().mockResolvedValue(new Location(source.uri, new Position(1, 5)));
    const run = await register(resolver); await run();
    expect(resolver).toHaveBeenCalledWith(host.active.document, host.active.selection.active, expect.anything());
    expect((await host.show.mock.results[0]!.value).selection.active).toEqual(new Position(1, 5));
  });
  it.each(['edit', 'close', 'cursor', 'focus', 'workspace', 'unload'] as const)('retires an asynchronous role lookup after %s', async action => {
    const source = document('/Book/chapter.md'); host.active = editor(source);
    const gate = deferred<vscode.Location>();
    const run = await register(() => gate.promise); const pending = run();
    if (action === 'edit') Object.assign(source, { version: 2 });
    if (action === 'close') Object.assign(source, { isClosed: true });
    if (action === 'cursor') host.active.selection = new Selection(0, 2, 0, 2);
    if (action === 'focus') host.active = editor(source);
    if (action === 'workspace') host.changed.forEach(listener => listener());
    if (action === 'unload') subscriptions.forEach(item => item.dispose());
    gate.resolve(new Location(Uri.file('/Book/roles.json5') as vscode.Uri, new Position(0, 0))); await pending;
    expect(host.open).not.toHaveBeenCalled(); expect(host.show).not.toHaveBeenCalled(); expect(host.changed.size).toBe(0);
  });
  it.each(['workspace', 'unload', 'newer'] as const)('discards a delayed document read after %s', async action => {
    const gate = deferred<vscode.TextDocument>(); host.open.mockReturnValueOnce(gate.promise);
    const run = await register(); const pending = run('/Book/old.md');
    if (action === 'workspace') host.changed.forEach(listener => listener());
    if (action === 'unload') subscriptions.forEach(item => item.dispose());
    if (action === 'newer') await run('/Book/new.md');
    gate.resolve(document('/Book/old.md')); await pending;
    expect(host.show).toHaveBeenCalledTimes(action === 'newer' ? 1 : 0);
    expect(host.changed.size).toBe(0);
  });
  it('does not mutate a retired editor after showTextDocument resolves', async () => {
    const gate = deferred<vscode.TextEditor>(); host.show.mockReturnValueOnce(gate.promise);
    const run = await register(); const pending = run('/Book/roles.json5', 2, 4);
    await vi.waitFor(() => expect(host.show).toHaveBeenCalledOnce());
    subscriptions.forEach(item => item.dispose());
    const shown = editor(document()); gate.resolve(shown); await pending;
    expect(shown.selection.active).toEqual(new Position(0, 1)); expect(shown.revealRange).not.toHaveBeenCalled();
  });
  it('does not open the old role after the source cursor moves during the target document read', async () => {
    const source = document('/Book/chapter.md'); host.active = editor(source);
    const gate = deferred<vscode.TextDocument>(); host.open.mockReturnValueOnce(gate.promise);
    const run = await register(() => new Location(Uri.file('/Book/roles.json5') as vscode.Uri, new Position(0, 0)));
    const pending = run(); await vi.waitFor(() => expect(host.open).toHaveBeenCalledOnce());
    host.active.selection = new Selection(0, 2, 0, 2);
    gate.resolve(document('/Book/roles.json5')); await pending;
    expect(host.show).not.toHaveBeenCalled();
  });
  it('propagates real filesystem failures while releasing request listeners', async () => {
    host.open.mockRejectedValueOnce(new Error('read denied')); const run = await register();
    await expect(run('/Book/roles.json5')).rejects.toThrow('read denied'); expect(host.changed.size).toBe(0);
  });
  it('does not register after unloading during command enumeration', async () => {
    const gate = deferred<string[]>(); host.getCommands.mockReturnValueOnce(gate.promise);
    const pending = ensureRegisterOpenFileAt({ subscriptions } as vscode.ExtensionContext);
    subscriptions.forEach(item => item.dispose()); gate.resolve([]); await pending;
    expect(host.commands.size).toBe(0);
  });
  it('preserves a command owned by another registration', async () => {
    const existing = vi.fn(); host.commands.set('andrea.openFileAt', existing);
    await register(); subscriptions.forEach(item => item.dispose());
    expect(host.commands.get('andrea.openFileAt')).toBe(existing);
  });
});
