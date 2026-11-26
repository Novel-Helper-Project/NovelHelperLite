import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type * as Monaco from 'monaco-editor';
const state = vi.hoisted(() => ({
  providers: [] as {
    provider: Monaco.languages.CodeActionProvider;
    metadata?: Monaco.languages.CodeActionProviderMetadata;
    dispose: ReturnType<typeof vi.fn>;
  }[],
  documents: new WeakMap<object, vscode.TextDocument>(),
  models: new Map<string, Monaco.editor.ITextModel>(),
  commands: new Map<string, (...args: unknown[]) => unknown>(),
}));
vi.mock('../src/services/codeTextDocuments', () => ({
  codeDocumentForModel: (model: object) => state.documents.get(model),
  documentEvents: { onDidOpenTextDocument: () => ({ dispose() {} }) },
}));
vi.mock('monaco-editor', () => ({
  Range: class {
    constructor(
      public startLineNumber: number,
      public startColumn: number,
      public endLineNumber: number,
      public endColumn: number,
    ) {}
    getStartPosition() {
      return { lineNumber: this.startLineNumber, column: this.startColumn };
    }
    getEndPosition() {
      return { lineNumber: this.endLineNumber, column: this.endColumn };
    }
    equalsRange(other: Monaco.IRange) {
      return JSON.stringify(this) === JSON.stringify(other);
    }
  },
  Uri: { parse: (path: string) => ({ toString: () => path }) },
  languages: {
    CodeActionTriggerType: { Invoke: 1, Auto: 2 },
    registerCodeActionProvider: (
      _selector: unknown,
      provider: Monaco.languages.CodeActionProvider,
      metadata?: Monaco.languages.CodeActionProviderMetadata,
    ) => {
      const dispose = vi.fn();
      state.providers.push({ provider, dispose, ...(metadata ? { metadata } : {}) });
      return { dispose };
    },
  },
  editor: {
    getModels: () => [...state.models.values()],
    getModel: (uri: { toString(): string }) => state.models.get(uri.toString()),
    setModelMarkers: vi.fn(),
    registerCommand: (id: string, callback: (...args: unknown[]) => unknown) => {
      state.commands.set(id, callback);
      return { dispose: () => state.commands.delete(id) };
    },
  },
}));
import * as monaco from 'monaco-editor';
import { Range, TextEdit, snapshotWorkspaceEdit, type WorkspaceEditOperation } from '@anh/compat-core';
import {
  CodeAction,
  CodeActionKind,
  CodeActionTriggerKind,
} from '../src/services/codeActionPrimitives';
import { CancellationTokenSource, WorkspaceEdit } from '../src/services/codeRuntimePrimitives';
import {
  createDiagnosticCollection,
  Diagnostic,
  diagnosticMarker,
} from '../src/services/codeDiagnostics';
import { createCodeActions, type CodeActionEditApplier } from '../src/services/codeActions';
const subscriptions: vscode.Disposable[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const uri = (path: string) => ({ toString: () => path }) as vscode.Uri;
function fixture(path = '/a.md', initial = '正文 坏词') {
  let text = initial,
    version = 1,
    closed = false;
  const resource = uri(`inmemory://document${path}`);
  const model = {
    uri: resource,
    getValue: () => text,
    getVersionId: () => version,
    isDisposed: () => closed,
    getOffsetAt: (position: { column: number }) => position.column - 1,
    validateRange: (range: Monaco.IRange) =>
      new monaco.Range(
        1,
        Math.max(1, range.startColumn),
        1,
        Math.min(text.length + 1, range.endColumn),
      ),
  } as unknown as Monaco.editor.ITextModel;
  const document = {
    uri: uri(`file://${path}`),
    get isClosed() {
      return closed;
    },
  } as vscode.TextDocument;
  state.models.set(resource.toString(), model);
  state.documents.set(model, document);
  return {
    model,
    document,
    edit(next = text) {
      text = next;
      version++;
    },
    close() {
      closed = true;
    },
  };
}
function registration(
  provider: vscode.CodeActionProvider,
  metadata?: vscode.CodeActionProviderMetadata,
  resolve = vi.fn((...args: [vscode.Uri]) => {
    void args;
    return Promise.resolve(undefined as monaco.Uri | undefined);
  }),
  apply?: CodeActionEditApplier,
) {
  let current = true;
  const execute = vi.fn((...args: [string, ...unknown[]]) => {
    void args;
    return Promise.resolve('done');
  });
  const applyEdit = vi.fn(apply ?? ((_operations: readonly WorkspaceEditOperation[], current: () => void, beforeApply: () => void) => {
    beforeApply(); current(); return Promise.resolve(true);
  }));
  const api = createCodeActions(
    () => 10,
    execute,
    resolve,
    () => () => current,
    applyEdit,
  );
  const disposable = api.registerCodeActionsProvider({ scheme: 'file' }, provider, metadata);
  subscriptions.push(disposable);
  const adapter = state.providers.at(-1)!.provider;
  const invoke = async (
    f: ReturnType<typeof fixture>,
    markers: monaco.editor.IMarkerData[] = [],
    only?: string,
    cancellation = new CancellationTokenSource(),
  ) => {
    const list = await adapter.provideCodeActions(
      f.model,
      new monaco.Range(1, 4, 1, 6),
      {
        markers,
        trigger: monaco.languages.CodeActionTriggerType.Auto,
        ...(only !== undefined ? { only } : {}),
      },
      cancellation.token,
    );
    return list!;
  };
  const run = async (command: monaco.languages.Command | undefined) =>
    command && (await state.commands.get(command.id)?.(undefined, ...(command.arguments ?? [])));
  const resolveAction = async (
    action: monaco.languages.CodeAction,
    cancellation = new CancellationTokenSource(),
  ) => await adapter.resolveCodeAction!(action, cancellation.token);
  return {
    invoke,
    run,
    resolveAction,
    execute,
    applyEdit,
    resolve,
    disposable,
    retire() {
      current = false;
    },
  };
}
afterEach(() => {
  subscriptions
    .splice(0)
    .reverse()
    .forEach((item) => item.dispose());
  state.providers = [];
  state.models.clear();
  state.commands.clear();
  state.documents = new WeakMap();
});

describe('standard Code action API on Monaco', () => {
  it('uses dotted kind containment without treating similarly named kinds as descendants', () => {
    const nested = CodeActionKind.Refactor.append('extract').append('function');
    expect(nested.value).toBe('refactor.extract.function');
    expect(CodeActionKind.Refactor.contains(nested)).toBe(true);
    expect(nested.intersects(CodeActionKind.RefactorExtract)).toBe(true);
    expect(
      CodeActionKind.RefactorExtract.contains(CodeActionKind.Refactor.append('extractAll')),
    ).toBe(false);
    expect(CodeActionKind.Empty.contains(CodeActionKind.SourceFixAll)).toBe(true);
    expect(new CodeAction('no kind').kind).toBeUndefined();
  });
  it('passes original diagnostics with domain metadata, kind filters and triggers, then resolves versioned edits only on selection', async () => {
    const f = fixture(),
      diagnostic = Object.assign(new Diagnostic(new Range(0, 3, 0, 5), '敏感词', 1), {
        anhFixs: ['好词'],
      });
    const owner = createDiagnosticCollection('ANH');
    subscriptions.push(owner);
    owner.set(f.document.uri, [diagnostic]);
    const edit = new WorkspaceEdit();
    edit.replace(f.document.uri, diagnostic.range, '好词');
    const action = Object.assign(new CodeAction('修复', CodeActionKind.QuickFix), {
      diagnostics: [diagnostic],
      isPreferred: true,
      edit,
    });
    const provide = vi.fn(
      (...args: [vscode.TextDocument, vscode.Range, vscode.CodeActionContext]) => {
        void args;
        return [action, new CodeAction('other', CodeActionKind.Refactor)];
      },
    );
    const r = registration(
      { provideCodeActions: provide },
      { providedCodeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.Refactor] },
    );
    const list = await r.invoke(f, [diagnosticMarker(diagnostic)], 'quickfix');
    expect(provide.mock.calls[0]?.[2]).toMatchObject({
      diagnostics: [diagnostic],
      triggerKind: CodeActionTriggerKind.Automatic,
      only: CodeActionKind.QuickFix,
    });
    expect(provide.mock.calls[0]?.[2].diagnostics[0]).toBe(diagnostic);
    expect(state.providers.at(-1)!.metadata?.providedCodeActionKinds).toEqual([
      'quickfix',
      'refactor',
    ]);
    expect(list.actions).toHaveLength(1);
    expect(list.actions[0]).toMatchObject({ kind: 'quickfix', isPreferred: true });
    expect(list.actions[0]).not.toHaveProperty('edit');
    expect(r.resolve).not.toHaveBeenCalled();
    const resolved = await r.resolveAction(list.actions[0]!);
    expect(resolved?.edit?.edits).toEqual([
      {
        resource: f.model.uri,
        versionId: 1,
        textEdit: { range: new monaco.Range(1, 4, 1, 6), text: '好词' },
      },
    ]);
    expect(r.resolve).not.toHaveBeenCalled();
  });
  it('keeps command arguments and disabled reasons and refuses a command after its list is released', async () => {
    const f = fixture(),
      source = {
        title: '命令',
        command: 'domain.pick',
        arguments: [f.document.uri, new Range(0, 0, 0, 2), ['甲', '乙']],
      };
    const r = registration({
      provideCodeActions: () => [
        source,
        Object.assign(new CodeAction('不可用', CodeActionKind.QuickFix), {
          disabled: { reason: '原因' },
        }),
      ],
    });
    const list = await r.invoke(f);
    expect(list.actions[1]?.disabled).toBe('原因');
    await r.run(list.actions[0]?.command);
    expect(r.execute).toHaveBeenLastCalledWith(source.command, ...source.arguments);
    list.dispose();
    await r.run(list.actions[0]?.command);
    expect(r.execute).toHaveBeenCalledOnce();
  });
  it('does not attach ANH replacement metadata to a different diagnostic code and preserves foreign details', async () => {
    const f = fixture(),
      owner = createDiagnosticCollection('ANH');
    subscriptions.push(owner);
    const diagnostic = Object.assign(new Diagnostic(new Range(0, 3, 0, 5), '同名', 1), {
      code: 'anh',
      anhFixs: ['好词'],
    });
    owner.set(f.document.uri, [diagnostic]);
    const marker = {
      ...diagnosticMarker(diagnostic),
      code: { value: 'other', target: monaco.Uri.parse('https://example.com/diagnostic') },
      tags: [2],
      relatedInformation: [
        {
          resource: f.model.uri,
          message: '来源',
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 3,
        },
      ],
    };
    let received: readonly vscode.Diagnostic[] = [];
    const r = registration({
      provideCodeActions: (_doc, _range, context) => {
        void _doc;
        void _range;
        received = context.diagnostics;
        return [];
      },
    });
    await r.invoke(f, [marker]);
    expect(received[0]).not.toBe(diagnostic);
    expect(received[0]).not.toHaveProperty('anhFixs');
    expect(received[0]).toMatchObject({
      code: marker.code,
      tags: [2],
      relatedInformation: [{ message: '来源', location: { range: new Range(0, 0, 0, 2) } }],
    });
  });
  it('uses provider resolution and resolves background resources once without opening them while providing the menu', async () => {
    const f = fixture(),
      other = fixture('/b.md'),
      edit = new WorkspaceEdit();
    edit.replace(other.document.uri, new Range(0, 0, 0, 2), '他文');
    const action = new CodeAction('延迟', CodeActionKind.Refactor);
    const resolver = vi.fn(() => Promise.resolve(other.model.uri));
    const resolve = vi.fn((original: vscode.CodeAction) => Object.assign(original, { edit }));
    const r = registration(
      { provideCodeActions: () => [action], resolveCodeAction: resolve },
      undefined,
      resolver,
    );
    const list = await r.invoke(f);
    expect(resolver).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    const result = await r.resolveAction(list.actions[0]!);
    expect(resolve).toHaveBeenCalledWith(action, expect.anything());
    expect(resolver).toHaveBeenCalledOnce();
    expect(result?.edit?.edits[0]).toMatchObject({ resource: other.model.uri, versionId: 1 });
  });
  it('allows a combined action command after its own edit and rejects it after unrelated text changes', async () => {
    const f = fixture(),
      edit = new WorkspaceEdit();
    edit.replace(f.document.uri, new Range(0, 3, 0, 5), '好词');
    const r = registration({
      provideCodeActions: () => [
        Object.assign(new CodeAction('修复后执行', CodeActionKind.QuickFix), {
          edit,
          command: { title: '后续', command: 'after.fix', arguments: [12] },
        }),
      ],
    });
    const list = await r.invoke(f),
      item = list.actions[0]!;
    await r.resolveAction(item);
    f.edit('正文 好词');
    await r.run(item.command);
    expect(r.execute).toHaveBeenCalledWith('after.fix', 12);
    f.edit('正文 好词');
    await r.run(item.command);
    expect(r.execute).toHaveBeenCalledOnce();
  });
  it.each(['edit', 'close', 'cancel', 'scope', 'dispose', 'identity'] as const)(
    'drops a pending result after %s',
    async (reason) => {
      const f = fixture(),
        pending = deferred<vscode.CodeAction[]>(),
        r = registration({ provideCodeActions: () => pending.promise }),
        token = new CancellationTokenSource();
      const result = r.invoke(f, [], undefined, token);
      if (reason === 'edit') f.edit();
      if (reason === 'close') f.close();
      if (reason === 'cancel') token.cancel();
      if (reason === 'scope') r.retire();
      if (reason === 'dispose') r.disposable.dispose();
      if (reason === 'identity') state.documents.set(f.model, {} as vscode.TextDocument);
      pending.resolve([new CodeAction('old', CodeActionKind.Refactor)]);
      expect(await result).toBeUndefined();
    },
  );
  it('does not resolve or invoke stale menu actions after edits or scope retirement', async () => {
    const f = fixture(),
      edit = new WorkspaceEdit();
    edit.replace(f.document.uri, new Range(0, 0, 0, 2), '其它');
    const resolve = vi.fn((action: vscode.CodeAction) => action);
    const r = registration({
      provideCodeActions: () => [
        Object.assign(new CodeAction('old'), {
          edit,
          command: { title: 'pick', command: 'domain.pick' },
        }),
      ],
      resolveCodeAction: resolve,
    });
    const list = await r.invoke(f);
    f.edit();
    expect((await r.resolveAction(list.actions[0]!))?.edit?.edits).toEqual([]);
    expect(resolve).not.toHaveBeenCalled();
    await r.run(list.actions[0]?.command);
    expect(r.execute).not.toHaveBeenCalled();
    r.retire();
    await r.run(list.actions[0]?.command);
    expect(r.execute).not.toHaveBeenCalled();
  });
  it('rejects overlapping or invalid edits and suppresses their trailing commands', async () => {
    const f = fixture(),
      edit = new WorkspaceEdit();
    edit.replace(f.document.uri, new Range(0, 0, 0, 3), '甲');
    edit.replace(f.document.uri, new Range(0, 2, 0, 4), '乙');
    const r = registration({
      provideCodeActions: () => [
        Object.assign(new CodeAction('冲突'), {
          edit,
          command: { title: 'pick', command: 'domain.pick' },
        }),
      ],
    });
    const list = await r.invoke(f);
    await expect(r.resolveAction(list.actions[0]!)).rejects.toThrow('Overlapping');
    await r.run(list.actions[0]?.command);
    expect(r.execute).not.toHaveBeenCalled();
  });
  it('defers resource actions without flattening their ordered text and runs the command only after success', async () => {
    const f = fixture(), edit = new WorkspaceEdit();
    edit.renameFile(f.document.uri, uri('file:///renamed.md'));
    edit.replace(f.document.uri, new Range(0, 0, 0, 2), '文本');
    const r = registration({ provideCodeActions: () => [Object.assign(new CodeAction('资源修复'), {
      edit, command: { title: '后续', command: 'after.rename' },
    })] });
    const list = await r.invoke(f);
    expect(r.applyEdit).not.toHaveBeenCalled();
    await r.run(list.actions[0]?.command); expect(r.execute).not.toHaveBeenCalled();
    const resolved = await r.resolveAction(list.actions[0]!);
    expect(resolved?.edit?.edits).toEqual([]); expect(r.resolve).not.toHaveBeenCalled();
    expect(r.applyEdit).not.toHaveBeenCalled();
    await r.run(resolved?.command);
    expect(r.applyEdit.mock.calls[0]?.[0]).toEqual(snapshotWorkspaceEdit(edit));
    expect(r.execute).toHaveBeenCalledWith('after.rename');
    await r.run(resolved?.command); expect(r.applyEdit).toHaveBeenCalledOnce(); expect(r.execute).toHaveBeenCalledOnce();
  });
  it('applies edit-only EOL and metadata actions through the workspace executor and snapshots mutable input', async () => {
    const f = fixture(), edit = new WorkspaceEdit(), eol = TextEdit.setEndOfLine(2), bytes = new Uint8Array([1, 255]);
    edit.set(f.document.uri, [eol]); edit.createFile(uri('file:///new.bin'), { contents: bytes });
    const r = registration({ provideCodeActions: () => [Object.assign(new CodeAction('换行与新文件'), { edit })] });
    const item = (await r.invoke(f)).actions[0]!, resolved = await r.resolveAction(item);
    eol.newEol = 1; bytes[0] = 9; edit.deleteFile(f.document.uri);
    await r.run(resolved?.command);
    expect(r.applyEdit.mock.calls[0]?.[0]).toMatchObject([{ kind: 'text', edit: { newEol: 2 } }, { kind: 'create', options: { contents: new Uint8Array([1, 255]) } }]);
    expect(r.execute).not.toHaveBeenCalled();
  });
  it.each(['failure', 'throw', 'scope'] as const)('suppresses trailing commands after workspace %s', async reason => {
    const f = fixture(), edit = new WorkspaceEdit(); edit.deleteFile(uri('file:///other.md'));
    const pending = deferred<boolean>(), r = registration({ provideCodeActions: () => [Object.assign(new CodeAction('删除'), { edit, command: { title: '后续', command: 'after.delete' } })] }, undefined, undefined,
      () => pending.promise);
    const resolved = await r.resolveAction((await r.invoke(f)).actions[0]!), task = r.run(resolved?.command);
    const failure = expect(task).rejects.toThrow();
    if (reason === 'scope') r.retire();
    if (reason === 'throw') pending.reject(new Error('disk failed')); else pending.resolve(reason === 'scope');
    await failure; expect(r.execute).not.toHaveBeenCalled();
  });
  it('allows a selected edit to finish after its popup closes but rechecks versions inside a delayed mutation queue', async () => {
    const f = fixture(), edit = new WorkspaceEdit(); edit.renameFile(f.document.uri, uri('file:///new.md'));
    let start: (() => void) | undefined;
    const pending = deferred<boolean>(), r = registration({ provideCodeActions: () => [Object.assign(new CodeAction('移动'), { edit })] }, undefined, undefined,
      (_operations, current, beforeApply) => { start = () => { current(); beforeApply(); }; return pending.promise; });
    const list = await r.invoke(f), resolved = await r.resolveAction(list.actions[0]!), task = r.run(resolved?.command);
    list.dispose(); expect(() => start!()).not.toThrow();
    f.edit('new external content'); expect(() => start!()).toThrow('文档');
    pending.resolve(false); await expect(task).rejects.toThrow('失败');
  });
  it('rejects a changed already-open destination while a selected resource action is queued', async () => {
    const f = fixture(), other = fixture('/other.md'), edit = new WorkspaceEdit();
    edit.createFile(other.document.uri, { overwrite: true });
    const r = registration({ provideCodeActions: () => [Object.assign(new CodeAction('替换'), { edit })] });
    const resolved = await r.resolveAction((await r.invoke(f)).actions[0]!);
    other.edit(); await expect(r.run(resolved?.command)).rejects.toThrow('文档'); expect(r.execute).not.toHaveBeenCalled();
  });
  it.each(['before', 'during'] as const)(
    'blocks a trailing command when resolution is cancelled %s the provider resolves',
    async (when) => {
      const f = fixture(),
        pending = deferred<vscode.CodeAction>(),
        cancellation = new CancellationTokenSource();
      const action = Object.assign(new CodeAction('延迟修复'), {
        command: { title: '后续', command: 'after.fix' },
      });
      const resolve = vi.fn(() => pending.promise);
      const r = registration({ provideCodeActions: () => [action], resolveCodeAction: resolve });
      const item = (await r.invoke(f)).actions[0]!;
      if (when === 'before') cancellation.cancel();
      const job = r.resolveAction(item, cancellation);
      cancellation.cancel();
      pending.resolve(action);
      expect((await job)?.edit?.edits).toEqual([]);
      await r.run(item.command);
      expect(r.execute).not.toHaveBeenCalled();
      expect(resolve).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
    },
  );
  it('drops all target edits if an earlier target changes while another is loading', async () => {
    const f = fixture(),
      other = fixture('/b.md'),
      last = fixture('/c.md'),
      pending = deferred<monaco.Uri | undefined>(),
      edit = new WorkspaceEdit();
    edit.replace(other.document.uri, new Range(0, 0, 0, 2), '乙');
    edit.replace(last.document.uri, new Range(0, 0, 0, 2), '丙');
    const resolver = vi.fn((uri: vscode.Uri) =>
      uri.toString() === other.document.uri.toString()
        ? Promise.resolve(other.model.uri)
        : pending.promise,
    );
    const r = registration(
      {
        provideCodeActions: () => [
          Object.assign(new CodeAction('多文件'), {
            edit,
            command: { title: '后续', command: 'after.fix' },
          }),
        ],
      },
      undefined,
      resolver,
    );
    const item = (await r.invoke(f)).actions[0]!,
      job = r.resolveAction(item);
    await vi.waitFor(() => expect(resolver).toHaveBeenCalledTimes(2));
    other.edit('新正文');
    pending.resolve(last.model.uri);
    expect((await job)?.edit?.edits).toEqual([]);
    await r.run(item.command);
    expect(r.execute).not.toHaveBeenCalled();
  });
});
