import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { Disposable, Range } from '@anh/compat-core';
import { isProviderWritable } from './codeFileSystems';

/** Standalone Monaco delegates cross-file F12 and Ctrl+click to the editor workbench. */
export function bindCodeEditorNavigation(
  showTextDocument: (
    uri: vscode.Uri,
    options: vscode.TextDocumentShowOptions,
  ) => Promise<vscode.TextEditor>,
) {
  const open = async (resource: monaco.Uri, selection?: monaco.IRange | monaco.IPosition) => {
    if (!['file', 'untitled', 'inmemory'].includes(resource.scheme) && isProviderWritable(resource.scheme) === undefined) return false;
    const fragment =
      /^(?:L)?([1-9]\d*)(?:,([1-9]\d*))?(?:-(?:L)?([1-9]\d*)(?:,([1-9]\d*))?)?$/.exec(
        resource.fragment ?? '',
      );
    const coordinates = fragment
      ?.slice(1)
      .filter((value) => value !== undefined)
      .map(Number);
    const fragmentRange =
      fragment && coordinates?.every(Number.isSafeInteger)
        ? new Range(
            Number(fragment[1]) - 1,
            Number(fragment[2] ?? 1) - 1,
            Number(fragment[3] ?? fragment[1]) - 1,
            Number(fragment[4] ?? fragment[2] ?? 1) - 1,
          )
        : undefined;
    const target = selection
      ? 'startLineNumber' in selection
        ? new Range(
            selection.startLineNumber - 1,
            selection.startColumn - 1,
            selection.endLineNumber - 1,
            selection.endColumn - 1,
          )
        : new Range(
            selection.lineNumber - 1,
            selection.column - 1,
            selection.lineNumber - 1,
            selection.column - 1,
          )
      : fragmentRange;
    try {
      const editor = await showTextDocument(
        resource.fragment ? resource.with({ fragment: '' }) : resource,
        {
          ...(target ? { selection: target } : {}),
          preview: true,
        },
      );
      if (target) editor.revealRange(target);
      return true;
    } catch {
      return false;
    }
  };
  return Disposable.from(
    monaco.editor.registerEditorOpener({
      openCodeEditor: (_source, resource, selection) => open(resource, selection),
    }),
    monaco.editor.registerLinkOpener({ open: (resource) => open(resource) }),
  );
}
