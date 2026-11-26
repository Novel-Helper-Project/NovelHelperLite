import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';

type SnippetController = monaco.editor.IEditorContribution & {
  insert(template: string, options: { undoStopBefore: boolean; undoStopAfter: boolean; adjustWhitespace: boolean; clipboardText?: string }): void;
};
type Options = NonNullable<Parameters<vscode.TextEditor['insertSnippet']>[2]>;

/** Native Monaco sessions own placeholders, mirrors, choices, transforms and undo. */
export async function insertCodeSnippet(editor: monaco.editor.IStandaloneCodeEditor,
  snippet: vscode.SnippetString, location: Parameters<vscode.TextEditor['insertSnippet']>[1],
  options: Options | undefined, current: () => boolean, readClipboard: () => Promise<string>): Promise<boolean> {
  const model = editor.getModel();
  if (!current() || !model || model.isDisposed() || editor.getOption(monaco.editor.EditorOption.readOnly) || typeof snippet?.value !== 'string') return false;
  const version = model.getVersionId(), template = snippet.value;
  const insertOptions = { undoStopBefore: options?.undoStopBefore !== false, undoStopAfter: options?.undoStopAfter !== false, adjustWhitespace: !options?.keepWhitespace };
  const selections = editor.getSelections();
  const locations = location === undefined ? undefined : Array.isArray(location) ? location : [location];
  const ranges: monaco.Selection[] | undefined = locations?.map((value: vscode.Position | vscode.Range) => {
    if ('start' in value) return new monaco.Selection(value.start.line + 1, value.start.character + 1, value.end.line + 1, value.end.character + 1);
    return new monaco.Selection(value.line + 1, value.character + 1, value.line + 1, value.character + 1);
  });
  const targets = ranges ?? selections;
  if (!targets?.length || targets.some(range => !model.validateRange(range).equalsRange(range))) return false;
  const offsets = targets.map(range => ({ start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) })).sort((a, b) => a.start - b.start || a.end - b.end);
  if (offsets.some((range, i) => i > 0 && (range.start < offsets[i - 1]!.end || range.start === offsets[i - 1]!.start))) return false;
  // Clipboard access can be asynchronous: never apply to a changed document/view/caret.
  let clipboardText: string | undefined;
  if (/\$(?:CLIPBOARD\b|\{CLIPBOARD[}:/])/.test(template)) {
    try { clipboardText = await readClipboard(); } catch { /* Monaco uses the variable's fallback when permission is unavailable. */ }
  }
  if (!current() || editor.getModel() !== model || model.isDisposed() || model.getVersionId() !== version || editor.getOption(monaco.editor.EditorOption.readOnly)
    || !sameSelections(selections, editor.getSelections())) return false;
  const controller = editor.getContribution<SnippetController>('snippetController2');
  if (!controller) return false;
  if (ranges) editor.setSelections(ranges);
  controller.insert(template, { ...insertOptions, ...(clipboardText !== undefined ? { clipboardText } : {}) });
  return true;
}
function sameSelections(before: monaco.Selection[] | null, after: monaco.Selection[] | null) {
  return before?.length === after?.length && (before?.every((value, index) => value.equalsSelection(after![index]!)) ?? true);
}
