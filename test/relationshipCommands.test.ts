/* eslint-disable @typescript-eslint/require-await -- Async editor/platform test boundaries. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { GlobalRelationshipManager, CODE_EDITOR_CONTRIBUTIONS } from '@anh/compat-core';
import { registerPortableRelationshipCommands, type RelationshipCommandsHost } from '@anh/compat-core/relationship-commands';

const state = vi.hoisted(() => ({
  commands: new Map<string, () => Promise<void>>(), folders: new Set<() => void>(),
  source: undefined as vscode.TextDocument | undefined, texts: [] as string[],
  files: new Map<string, Uint8Array>(), fail: '',
  input: vi.fn(), confirm: vi.fn(), save: vi.fn(), open: vi.fn(),
  info: vi.fn(), errors: vi.fn(), warnings: vi.fn(),
}));
vi.mock('../../andrea-novel-helper/src/context/effectiveDocument', () => ({ getEffectiveSourceDocument: () => state.source }));
vi.mock('vscode', async () => {
  const { Disposable } = await import('@anh/compat-core');
  const { CancellationTokenSource } = await import('../src/services/codeRuntimePrimitives');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    Disposable, CancellationTokenSource, Uri: URI,
    commands: { registerCommand(id: string, action: () => Promise<void>) {
      if (id === state.fail || state.commands.has(id)) throw new Error('registration failed');
      state.commands.set(id, action); return new Disposable(() => { state.commands.delete(id); });
    } },
    workspace: {
      workspaceFolders: [{ uri: URI.file('/book') }], textDocuments: [],
      onDidChangeWorkspaceFolders(action: () => void) { state.folders.add(action); return new Disposable(() => { state.folders.delete(action); }); },
      async openTextDocument({ content }: { content: string }) { state.texts.push(content); return { getText: () => content }; },
      fs: {
        async readFile(uri: vscode.Uri) { const bytes = state.files.get(uri.path); if (!bytes) throw new Error('missing'); return bytes; },
        async writeFile(uri: vscode.Uri, bytes: Uint8Array) { state.files.set(uri.path, bytes); },
      },
    },
    window: {
      showTextDocument: vi.fn(), showInputBox: state.input, showOpenDialog: state.open, showSaveDialog: state.save,
      showInformationMessage: state.info, showErrorMessage: state.errors,
      showWarningMessage: (...args: unknown[]) => { state.warnings(...args); return state.confirm(...args); },
    },
  };
});
import { Uri } from 'vscode';

const relation = { sourceRole: '安娜', targetRole: '贝拉', literalValue: '相识', type: '朋友', metadata: { sourceRoleUuid: 'anna', targetRoleUuid: 'bella', strength: 0, isDirectional: false, future: [null, false] } };
const owned: vscode.Disposable[] = [];
const context = () => ({ subscriptions: owned }) as unknown as vscode.ExtensionContext;
function document(text = '[{from:"anna",to:"bella",type:"同行",strength:0,isDirectional:false}]', path = '/book/buffer.rjson5') {
  return { uri: Uri.file(path), version: 1, isClosed: false, getText: () => text } as unknown as vscode.TextDocument;
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function fixture() {
  const manager = new GlobalRelationshipManager(); manager.addRelationship(relation); manager.setRoleMapping('anna', '安娜'); manager.setRoleMapping('bella', '贝拉');
  const host: RelationshipCommandsHost = {
    assertCurrent() {}, readManager: async () => manager, sourceDocument: () => state.source,
    async exportFile(uri, text, check) { check(); state.files.set(uri.path, new TextEncoder().encode(text)); },
  };
  const controller = registerPortableRelationshipCommands(context(), host);
  return { manager, host, controller };
}
const run = (name: string) => state.commands.get(`andrea.${name}`)!();
beforeEach(() => { vi.clearAllMocks(); state.source = document(); state.texts.length = 0; state.files.clear(); state.fail = ''; });
afterEach(() => { for (const item of owned.splice(0).reverse()) item.dispose(); expect(state.commands.size).toBe(0); expect(state.folders.size).toBe(0); });

describe('shared original Code relationship commands', () => {
  it('runs all six actions with original JSON IDs, Unicode metadata, unsaved buffers and mapping recovery', async () => {
    const f = fixture(); expect(state.commands.size).toBe(6);
    expect([...state.commands.keys()].every(command => CODE_EDITOR_CONTRIBUTIONS.commands?.some(item => item.command === command))).toBe(true);
    await run('showRelationshipTable'); expect(state.texts[0]).toContain('总关系数：1');
    state.input.mockResolvedValueOnce('安娜'); await run('queryRelationshipsByRole'); expect(state.texts[1]).toContain('安娜 | 贝拉 | 相识 | 朋友');
    const target = Uri.file('/book/relationships.json'); state.save.mockResolvedValueOnce(target); await run('exportRelationships');
    const exported = new TextDecoder().decode(state.files.get(target.path));
    const payload = JSON.parse(exported) as { relationships: [string, typeof relation][]; timestamp: string };
    expect(payload.relationships).toEqual([[expect.any(String), relation]]); expect(payload.timestamp).toEqual(expect.any(String));
    state.confirm.mockResolvedValueOnce('确定'); await run('clearRelationshipTable'); expect(f.manager.getAllRelationships()).toEqual([]);
    state.open.mockResolvedValueOnce([target]); await run('importRelationships'); expect(f.manager.getAllRelationships()).toEqual([relation]);
    expect(f.manager.getRoleNameByUuid('anna')).toBe('安娜');
    await run('parseCurrentFileRelationships');
    expect(f.manager.getAllRelationships()).toContainEqual(expect.objectContaining({ sourceRole: '安娜', targetRole: '贝拉', type: '同行', metadata: expect.objectContaining({ strength: 0, isDirectional: false, sourceFile: state.source!.uri.fsPath }) }));
    expect(state.files.size).toBe(1); expect(state.source!.getText()).toContain('from:"anna"'); expect(state.errors).not.toHaveBeenCalled();
  });
  it('parses original canvas JSON5 and escapes table cells while preserving displayed records', async () => {
    const f = fixture(); state.source = document('{nodes:[{id:"a",text:"甲|乙"},{id:"b",text:"<角色>"}],lines:[{id:"l",from:"a",to:"b",text:"同行",data:{type:"朋友"}}]}');
    await run('parseCurrentFileRelationships'); await run('showRelationshipTable');
    expect(f.manager.getAllRelationships()).toHaveLength(2); expect(state.texts[0]).toContain('甲&#124;乙'); expect(state.texts[0]).toContain('&lt;角色&gt;');
  });
  it.each(['null', '{}', '{"relationships":[["valid",{}]]}', '{"relationships":[["id",null]]}', '{"relationships":[false]}', '{"relationships":[[7,{}]]}', JSON.stringify({ relationships: [['ok', relation], ['broken', {}]] }), JSON.stringify({ relationships: [['same', relation], ['same', relation]] })])('rejects invalid import without losing old data or UUID mappings: %s', async text => {
    const f = fixture(); const target = Uri.file('/book/import.json'); state.files.set(target.path, new TextEncoder().encode(text)); state.open.mockResolvedValueOnce([target]);
    const before = f.manager.exportToJSON(); await run('importRelationships');
    expect(JSON.parse(f.manager.exportToJSON()).relationships).toEqual(JSON.parse(before).relationships); expect(f.manager.getRoleNameByUuid('anna')).toBe('安娜'); expect(state.errors).toHaveBeenCalled();
  });
  it.each(['input', 'confirm', 'save', 'open'] as const)('does not change files or state when %s is canceled', async prompt => {
    const f = fixture(); state[prompt].mockResolvedValueOnce(undefined);
    await run({ input: 'queryRelationshipsByRole', confirm: 'clearRelationshipTable', save: 'exportRelationships', open: 'importRelationships' }[prompt]);
    expect(f.manager.getAllRelationships()).toEqual([relation]); expect(state.files.size).toBe(0); expect(state.texts).toEqual([]);
  });
  it.each(['workspace', 'dispose', 'library'] as const)('rejects an old clear confirmation after %s retirement', async reason => {
    const f = fixture(), wait = deferred<string>(); state.confirm.mockReturnValueOnce(wait.promise);
    const pending = run('clearRelationshipTable'); await vi.waitFor(() => expect(state.confirm).toHaveBeenCalled());
    if (reason === 'workspace') for (const listener of state.folders) listener();
    if (reason === 'dispose') f.controller.dispose();
    if (reason === 'library') f.host.assertManagerCurrent = () => { throw new Error('library changed'); };
    wait.resolve('确定'); await pending; expect(f.manager.getAllRelationships()).toEqual([relation]);
  });
  it('prevents duplicate starts and clears partial registration on error', async () => {
    const f = fixture(), wait = deferred<string>(); state.input.mockReturnValueOnce(wait.promise);
    const pending = run('queryRelationshipsByRole'); await vi.waitFor(() => expect(state.input).toHaveBeenCalled());
    await run('clearRelationshipTable'); expect(state.confirm).not.toHaveBeenCalled(); wait.resolve('安娜'); await pending;
    f.controller.dispose(); state.fail = 'andrea.exportRelationships'; expect(() => fixture()).toThrow('registration failed');
    expect(state.commands.size).toBe(0); expect(state.folders.size).toBe(0);
  });
  it('rejects source edits during manager loading and malformed buffers without partial relations', async () => {
    const f = fixture(), wait = deferred<GlobalRelationshipManager>(); f.host.readManager = () => wait.promise;
    const doc = state.source!; const pending = run('parseCurrentFileRelationships'); Object.assign(doc, { version: 2 }); wait.resolve(f.manager); await pending;
    expect(f.manager.getAllRelationships()).toEqual([relation]); expect(state.errors).toHaveBeenCalled();
    state.source = document('{broken'); await run('parseCurrentFileRelationships'); expect(f.manager.getAllRelationships()).toEqual([relation]);
  });
  it('uses the real native registration adapter and original manager for the same actions', async () => {
    const entry = '../../andrea-novel-helper/src/commands/relationshipCommands.ts';
    const native = await import(entry) as { registerRelationshipCommands(this: void, context: vscode.ExtensionContext): vscode.Disposable };
    native.registerRelationshipCommands(context());
    await run('parseCurrentFileRelationships'); const target = Uri.file('/book/native.json'); state.save.mockResolvedValueOnce(target); await run('exportRelationships');
    expect(JSON.parse(new TextDecoder().decode(state.files.get(target.path))).relationships[0][1]).toMatchObject({ sourceRole: 'anna', targetRole: 'bella', type: '同行' });
    state.confirm.mockResolvedValueOnce('确定'); await run('clearRelationshipTable'); expect(state.errors).not.toHaveBeenCalled();
  });
});
