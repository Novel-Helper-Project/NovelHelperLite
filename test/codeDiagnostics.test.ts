import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type * as Monaco from 'monaco-editor';
import { Range } from '@anh/compat-core';
const state = vi.hoisted(() => ({
  models: [] as Monaco.editor.ITextModel[],
  documents: new WeakMap<object, vscode.TextDocument>(),
  opens: new Set<(document: vscode.TextDocument) => void>(),
  markers: vi.fn(),
}));
vi.mock('monaco-editor', () => ({
  editor: { getModels: () => state.models, setModelMarkers: state.markers },
}));
vi.mock('../src/services/codeTextDocuments', () => ({
  codeDocumentForModel: (model: object) => state.documents.get(model),
  documentEvents: {
    onDidOpenTextDocument: (listener: (document: vscode.TextDocument) => void) => {
      state.opens.add(listener);
      return { dispose: () => state.opens.delete(listener) };
    },
  },
}));
import {
  createDiagnosticCollection,
  Diagnostic,
  DiagnosticRelatedInformation,
  DiagnosticSeverity,
  DiagnosticTag,
  getDiagnostics,
  onDidChangeDiagnostics,
} from '../src/services/codeDiagnostics';
const subscriptions: { dispose(): void }[] = [];
const uri = (path: string) => ({ toString: () => path }) as vscode.Uri;
function collection() {
  const result = createDiagnosticCollection('same name');
  subscriptions.push(result);
  return result;
}
function bindModel(resource: vscode.Uri) {
  const model = {
    uri: uri('inmemory://document/1'),
    isDisposed: () => false,
  } as Monaco.editor.ITextModel;
  const document = { uri: resource } as vscode.TextDocument;
  state.models.push(model);
  state.documents.set(model, document);
  for (const listener of state.opens) listener(document);
  return model;
}
afterEach(() => {
  subscriptions.splice(0).forEach((item) => item.dispose());
  state.models = [];
  state.documents = new WeakMap();
  state.markers.mockClear();
});
describe('standard diagnostic collections on actual document identities', () => {
  it('stores diagnostics before a model opens and maps all severities, codes, tags and related information when bound', () => {
    const target = uri('file:///book/a.md'),
      related = uri('file:///book/b.md'),
      owner = collection();
    const values = [0, 1, 2, 3].map(
      (severity) => new Diagnostic(new Range(1, 2, 2, 3), '敏感词', severity),
    );
    const diagnostic = values[0]!;
    diagnostic.source = 'ANH';
    diagnostic.code = { value: 12, target: related };
    diagnostic.tags = [DiagnosticTag.Deprecated];
    diagnostic.relatedInformation = [
      new DiagnosticRelatedInformation({ uri: related, range: new Range(3, 4, 3, 5) }, '定义'),
    ];
    Object.assign(diagnostic, { anhFixs: ['修复'] });
    owner.set(target, values);
    expect(state.markers).not.toHaveBeenCalled();
    expect(getDiagnostics(target)[0]).toMatchObject({ anhFixs: ['修复'] });
    const model = bindModel(target),
      markers = state.markers.mock.calls[0]![2];
    expect(state.markers.mock.calls[0]![0]).toBe(model);
    expect(markers.map((marker: { severity: number }) => marker.severity)).toEqual([8, 4, 2, 1]);
    expect(markers[0]).toMatchObject({
      startLineNumber: 2,
      startColumn: 3,
      endLineNumber: 3,
      endColumn: 4,
      source: 'ANH',
      code: { value: '12', target: related },
      tags: [2],
      relatedInformation: [{ resource: related, startLineNumber: 4, startColumn: 5 }],
    });
  });
  it('keeps collections with the same name independent and clears only the disposed marker owner', () => {
    const target = uri('file:///book/a.md');
    bindModel(target);
    const first = collection(),
      second = collection(),
      diagnostic = new Diagnostic(new Range(0, 0, 0, 1), '问题');
    first.set(target, [diagnostic]);
    second.set(target, [diagnostic]);
    const owners = state.markers.mock.calls.map((call) => call[1]);
    expect(new Set(owners).size).toBe(2);
    first.dispose();
    expect(getDiagnostics(target)).toEqual([diagnostic]);
    expect(state.markers.mock.calls.at(-1)![1]).toBe(owners[0]);
    expect(state.markers.mock.calls.at(-1)![2]).toEqual([]);
    second.dispose();
    expect(getDiagnostics()).toEqual([]);
  });
  it('merges duplicate tuple entries in order and resets earlier values on undefined', () => {
    const target = uri('file:///a'),
      owner = collection(),
      a = new Diagnostic(new Range(0, 0, 0, 1), 'A'),
      b = new Diagnostic(a.range, 'B');
    owner.set([
      [target, [a]],
      [target, [b]],
    ]);
    expect(owner.get(target)).toEqual([a, b]);
    owner.set([
      [target, [a]],
      [target, undefined],
      [target, [b]],
    ]);
    expect(owner.get(target)).toEqual([b]);
    owner.set(target, undefined);
    expect(owner.has(target)).toBe(false);
  });
  it('exposes iterable snapshots and aggregated events without letting callers alter its arrays', () => {
    const target = uri('file:///a'),
      owner = collection(),
      diagnostic = new Diagnostic(new Range(0, 0, 0, 1), 'A', DiagnosticSeverity.Hint);
    const events: vscode.DiagnosticChangeEvent[] = [];
    subscriptions.push(onDidChangeDiagnostics((event) => events.push(event)));
    const source = [diagnostic];
    owner.set(target, source);
    source.length = 0;
    const values = owner.get(target) as vscode.Diagnostic[];
    values.length = 0;
    expect(owner.get(target)).toHaveLength(1);
    const callback = vi.fn();
    owner.forEach(callback);
    expect(callback).toHaveBeenCalledWith(target, [diagnostic], owner);
    expect([...owner]).toEqual([[target, [diagnostic]]]);
    expect(getDiagnostics()).toEqual([[target, [diagnostic]]]);
    owner.clear();
    expect(events).toEqual([{ uris: [target] }, { uris: [target] }]);
    expect(getDiagnostics()).toEqual([]);
  });
});
