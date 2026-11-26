import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { watch } from 'vue';
import { Position, Range, EventEmitter } from '@anh/compat-core';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { codeDocumentSaved } from './codeDocumentSignals';
import { codeDocumentUri } from './codeDocumentUri';

const opened = new EventEmitter<vscode.TextDocument>();
const changed = new EventEmitter<vscode.TextDocumentChangeEvent>();
const saved = new EventEmitter<vscode.TextDocument>();
const closed = new EventEmitter<vscode.TextDocument>();
export const documentEvents = {
  onDidOpenTextDocument: opened.event,
  onDidChangeTextDocument: changed.event,
  onDidSaveTextDocument: saved.event,
  onDidCloseTextDocument: closed.event,
};
const records = new Map<
  number,
  {
    document: vscode.TextDocument;
    model: monaco.editor.ITextModel;
    file: () => OpenFile;
    listener?: { dispose(): unknown };
  }
>();
codeDocumentSaved.event((uid) => {
  const record = records.get(uid);
  if (record && !record.model.isDisposed()) saved.fire(record.document);
});
export function textDocuments() {
  return [...records.values()]
    .filter((record) => !record.model.isDisposed())
    .map((record) => record.document);
}
/** Language providers must use the document belonging to this model, independent of focus. */
export function codeDocumentForModel(
  model: monaco.editor.ITextModel,
): vscode.TextDocument | undefined {
  if (model.isDisposed()) return undefined;
  return [...records.values()].find((record) => record.model === model)?.document;
}
export function codeModelForDocument(
  document: vscode.TextDocument,
): monaco.editor.ITextModel | undefined {
  return [...records.values()].find(
    (record) => record.document === document && !record.model.isDisposed(),
  )?.model;
}

/** A host capability may guard a queued save without changing the public Code API. */
export async function saveCodeTextDocument(document: vscode.TextDocument, assertCurrent: () => void = () => {}): Promise<boolean> {
  assertCurrent();
  const record = [...records.values()].find(item => item.document === document && !item.model.isDisposed());
  if (!record || record.file().path.startsWith('untitled:')) return false;
  const { saveFile } = await import('./fileSaver');
  const current = () => {
    assertCurrent();
    if (record.model.isDisposed() || records.get(record.file().uid) !== record ||
      !useWorkspaceStore().state.openFiles.some(file => file.uid === record.file().uid))
      throw new Error('Document save owner has closed');
  };
  current();
  try {
    await saveFile(record.file(), record.model.getValue(), current);
    return true;
  } catch {
    current();
    return false;
  }
}
export function getCodeTextDocument(
  file: () => OpenFile,
  model: monaco.editor.ITextModel,
): vscode.TextDocument {
  const uid = file().uid,
    existing = records.get(uid);
  if (existing?.model === model && !model.isDisposed()) return existing.document;
  existing?.listener?.dispose();
  const position = (p: monaco.IPosition) => new Position(p.lineNumber - 1, p.column - 1);
  const validatePosition = (p: vscode.Position) => {
    const line = Math.max(0, Math.min(p.line, model.getLineCount() - 1));
    return new Position(
      line,
      Math.max(0, Math.min(p.character, model.getLineContent(line + 1).length)),
    );
  };
  const range = (r: vscode.Range) =>
    new monaco.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
  const document = {
    get uri() {
      return codeDocumentUri(file());
    },
    get fileName() {
      return file().resourceUri ? codeDocumentUri(file()).fsPath : file().path;
    },
    get languageId() {
      return model.getLanguageId();
    },
    get version() {
      return model.getVersionId();
    },
    get lineCount() {
      return model.getLineCount();
    },
    get isDirty() {
      return model.getValue() !== (file().savedContent ?? '');
    },
    get isClosed() {
      return model.isDisposed();
    },
    get isUntitled() {
      return file().path.startsWith('untitled:');
    },
    get eol() {
      return model.getEOL() === '\r\n' ? 2 : 1;
    },
    encoding: 'utf8',
    getText: (r?: vscode.Range) => (r ? model.getValueInRange(range(r)) : model.getValue()),
    positionAt: (offset: number) =>
      position(model.getPositionAt(Math.max(0, Math.min(offset, model.getValue().length)))),
    offsetAt: (p: vscode.Position) => {
      const valid = validatePosition(p);
      return model.getOffsetAt({ lineNumber: valid.line + 1, column: valid.character + 1 });
    },
    validatePosition,
    validateRange: (r: vscode.Range) =>
      new Range(validatePosition(r.start), validatePosition(r.end)),
    getWordRangeAtPosition: (p: vscode.Position, regex?: RegExp) => {
      const valid = validatePosition(p),
        line = model.getLineContent(valid.line + 1);
      if (regex) {
        const matcher = new RegExp(regex.source, regex.flags.replace(/[gy]/g, '') + 'g');
        for (const match of line.matchAll(matcher))
          if (
            match[0].length &&
            match.index <= valid.character &&
            match.index + match[0].length >= valid.character
          )
            return new Range(valid.line, match.index, valid.line, match.index + match[0].length);
        return undefined;
      }
      const word = model.getWordAtPosition({
        lineNumber: valid.line + 1,
        column: valid.character + 1,
      });
      return word
        ? new Range(valid.line, word.startColumn - 1, valid.line, word.endColumn - 1)
        : undefined;
    },
    lineAt: (value: number | vscode.Position) => {
      const line = typeof value === 'number' ? value : value.line;
      if (!Number.isInteger(line) || line < 0 || line >= model.getLineCount())
        throw new RangeError('Illegal line number');
      const text = model.getLineContent(line + 1);
      return {
        lineNumber: line,
        text,
        range: new Range(line, 0, line, text.length),
        rangeIncludingLineBreak:
          line + 1 < model.getLineCount()
            ? new Range(line, 0, line + 1, 0)
            : new Range(line, 0, line, text.length),
        firstNonWhitespaceCharacterIndex: text.search(/\S/) < 0 ? text.length : text.search(/\S/),
        isEmptyOrWhitespace: !text.trim(),
      };
    },
    save: () => saveCodeTextDocument(document),
  } as unknown as vscode.TextDocument;
  const listener = model.onDidChangeContent?.((event) => {
    useWorkspaceStore().updateFileContent(uid, model.getValue(), event.changes);
    changed.fire({
      document,
      contentChanges: event.changes.map((change) => ({
        range: new Range(
          change.range.startLineNumber - 1,
          change.range.startColumn - 1,
          change.range.endLineNumber - 1,
          change.range.endColumn - 1,
        ),
        rangeOffset: change.rangeOffset,
        rangeLength: change.rangeLength,
        text: change.text,
      })),
      reason: event.isUndoing ? 1 : event.isRedoing ? 2 : undefined,
    });
  });
  records.set(uid, { document, model, file, ...(listener ? { listener } : {}) });
  opened.fire(document);
  return document;
}
const store = useWorkspaceStore();
watch(
  () => store.state.openFiles.map((file) => file.uid),
  () => {
    for (const [uid, record] of records)
      if (record.model.isDisposed()) {
        record.listener?.dispose();
        records.delete(uid);
        closed.fire(record.document);
      }
  },
  { flush: 'post' },
);
