import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { useWorkspaceStore } from 'src/stores/workspace';
import { codeDocumentUri } from './codeDocumentUri';
import { getMonacoDocument } from './monacoDocuments';

/** One text-only batch is prevalidated before changing any model. */
export async function applyCodeTextEdits(entries: [vscode.Uri, vscode.TextEdit[]][], current: () => void,
  open: (uri: vscode.Uri) => Promise<vscode.TextDocument>): Promise<boolean> {
  const store = useWorkspaceStore();
  const prepared: { model: monaco.editor.ITextModel; version: number; edits: monaco.editor.IIdentifiedSingleEditOperation[]; eol?: monaco.editor.EndOfLineSequence }[] = [];
  const applied: monaco.editor.ITextModel[] = [];
  try {
    for (const [uri, operations] of entries) {
      current();
      const document = await open(uri);
      current();
      const file = store.state.openFiles.find(file => codeDocumentUri(file).toString() === document.uri.toString())!;
      if (file.isReadonly) return false;
      const model = getMonacoDocument(file, document.languageId), offsets: { start: number; end: number }[] = [];
      if (prepared.some(item => item.model === model)) return false;
      let eol: monaco.editor.EndOfLineSequence | undefined;
      const edits: monaco.editor.IIdentifiedSingleEditOperation[] = [];
      for (const operation of operations) {
        if (operation.newEol !== undefined) {
          const value = Number(operation.newEol);
          if (value !== 1 && value !== 2) throw new Error('Invalid EOL');
          eol = value - 1;
          continue;
        }
        const range = new monaco.Range(operation.range.start.line + 1, operation.range.start.character + 1, operation.range.end.line + 1, operation.range.end.character + 1);
        if (!model.validateRange(range).equalsRange(range)) throw new Error('Invalid edit range');
        offsets.push({ start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) });
        edits.push({ range, text: operation.newText, forceMoveMarkers: true });
      }
      offsets.sort((a, b) => a.start - b.start || a.end - b.end);
      if (offsets.some((offset, index) => index > 0 && offset.start < offsets[index - 1]!.end)) return false;
      prepared.push({ model, version: model.getVersionId(), edits, ...(eol !== undefined ? { eol } : {}) });
    }
    current();
    if (prepared.some(item => item.model.isDisposed() || item.model.getVersionId() !== item.version)) return false;
    for (const item of prepared) {
      current();
      if (item.model.isDisposed() || item.model.getVersionId() !== item.version) throw new Error('Document changed during edit');
      item.model.pushStackElement();
      const before = item.model.getVersionId();
      try {
        if (item.edits.length) item.model.pushEditOperations(null, item.edits, () => null);
        if (item.eol !== undefined) item.model.pushEOL(item.eol);
      } finally {
        if (item.model.getVersionId() !== before) { applied.push(item.model); item.model.pushStackElement(); }
      }
    }
    current(); return true;
  } catch {
    for (const model of applied.reverse()) {
      try { if (!model.isDisposed()) await model.undo(); }
      catch (error) { console.error('回退文档编辑失败', error); }
    }
    return false;
  }
}
