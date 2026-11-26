import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { EventEmitter } from '@anh/compat-core';
import { codeDocumentForModel, documentEvents } from './codeTextDocuments';

export {
  Diagnostic,
  DiagnosticSeverity,
  DiagnosticTag,
  DiagnosticRelatedInformation,
} from './codeDiagnosticPrimitives';
const collections = new Set<CodeDiagnosticCollection>();
const changed = new EventEmitter<vscode.DiagnosticChangeEvent>();
let nextOwner = 0;
export const onDidChangeDiagnostics = changed.event;

export function diagnosticMarker(diagnostic: vscode.Diagnostic): monaco.editor.IMarkerData {
  const { range, message, source, code, tags, relatedInformation } = diagnostic;
  return {
    startLineNumber: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLineNumber: range.end.line + 1,
    endColumn: range.end.character + 1,
    message,
    severity: [8, 4, 2, 1][diagnostic.severity] ?? 8,
    ...(source !== undefined ? { source } : {}),
    ...(code !== undefined
      ? {
          code:
            typeof code === 'object'
              ? { value: String(code.value), target: code.target as monaco.Uri }
              : String(code),
        }
      : {}),
    ...(tags ? { tags: tags.map((tag) => tag as unknown as monaco.MarkerTag) } : {}),
    ...(relatedInformation
      ? {
          relatedInformation: relatedInformation.map((info) => ({
            resource: info.location.uri as monaco.Uri,
            message: info.message,
            startLineNumber: info.location.range.start.line + 1,
            startColumn: info.location.range.start.character + 1,
            endLineNumber: info.location.range.end.line + 1,
            endColumn: info.location.range.end.character + 1,
          })),
        }
      : {}),
  };
}

class CodeDiagnosticCollection implements vscode.DiagnosticCollection {
  private readonly values = new Map<
    string,
    { uri: vscode.Uri; diagnostics: readonly vscode.Diagnostic[] }
  >();
  private readonly owner = `code-diagnostics-${++nextOwner}`;
  private disposed = false;
  constructor(readonly name: string) {
    collections.add(this);
  }
  publish(uri: vscode.Uri) {
    const diagnostics = this.get(uri) ?? [];
    for (const model of monaco.editor.getModels?.() ?? []) {
      if (
        !model.isDisposed() &&
        (codeDocumentForModel(model)?.uri ?? model.uri).toString() === uri.toString()
      )
        monaco.editor.setModelMarkers(model, this.owner, diagnostics.map(diagnosticMarker));
    }
  }
  set(uri: vscode.Uri, diagnostics: readonly vscode.Diagnostic[] | undefined): void;
  set(entries: readonly [vscode.Uri, readonly vscode.Diagnostic[] | undefined][]): void;
  set(
    uriOrEntries: vscode.Uri | readonly [vscode.Uri, readonly vscode.Diagnostic[] | undefined][],
    diagnostics?: readonly vscode.Diagnostic[],
  ) {
    if (this.disposed) return;
    const entries = Array.isArray(uriOrEntries)
      ? uriOrEntries
      : [[uriOrEntries, diagnostics] as const];
    const updates = new Map<string, { uri: vscode.Uri; diagnostics: vscode.Diagnostic[] }>();
    for (const [uri, values] of entries) {
      const key = uri.toString();
      const update: { uri: vscode.Uri; diagnostics: vscode.Diagnostic[] } = updates.get(key) ?? {
        uri,
        diagnostics: [],
      };
      if (values === undefined) update.diagnostics = [];
      else update.diagnostics.push(...values);
      updates.set(key, update);
    }
    for (const [key, update] of updates) {
      if (update.diagnostics.length) this.values.set(key, update);
      else this.values.delete(key);
      this.publish(update.uri);
    }
    if (updates.size) changed.fire({ uris: [...updates.values()].map((update) => update.uri) });
  }
  delete(uri: vscode.Uri) {
    this.set(uri, undefined);
  }
  clear() {
    this.set([...this.values.values()].map(({ uri }) => [uri, undefined]));
  }
  get(uri: vscode.Uri) {
    const values = this.values.get(uri.toString())?.diagnostics;
    return values ? [...values] : undefined;
  }
  has(uri: vscode.Uri) {
    return this.values.has(uri.toString());
  }
  forEach(
    callback: (
      uri: vscode.Uri,
      diagnostics: readonly vscode.Diagnostic[],
      collection: vscode.DiagnosticCollection,
    ) => unknown,
    thisArg?: unknown,
  ) {
    for (const { uri, diagnostics } of this.values.values())
      callback.call(thisArg, uri, [...diagnostics], this);
  }
  *[Symbol.iterator](): IterableIterator<[vscode.Uri, readonly vscode.Diagnostic[]]> {
    for (const { uri, diagnostics } of this.values.values()) yield [uri, [...diagnostics]];
  }
  dispose() {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
    collections.delete(this);
  }
}
export function createDiagnosticCollection(name = ''): vscode.DiagnosticCollection {
  return new CodeDiagnosticCollection(name);
}
export function getDiagnostics(uri: vscode.Uri): vscode.Diagnostic[];
export function getDiagnostics(): [vscode.Uri, vscode.Diagnostic[]][];
export function getDiagnostics(uri?: vscode.Uri) {
  if (uri) return [...collections].flatMap((collection) => collection.get(uri) ?? []);
  const all = new Map<string, [vscode.Uri, vscode.Diagnostic[]]>();
  for (const collection of collections)
    for (const [resource, diagnostics] of collection) {
      const entry = all.get(resource.toString()) ?? [resource, []];
      entry[1].push(...diagnostics);
      all.set(resource.toString(), entry);
    }
  return [...all.values()];
}
// Diagnostics stored before a document is opened appear when its real Monaco model is bound.
documentEvents.onDidOpenTextDocument((document) => {
  for (const collection of collections) collection.publish(document.uri);
});
