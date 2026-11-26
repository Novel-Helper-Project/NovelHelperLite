import type * as vscode from 'vscode';
import { SnippetString } from './codeCompletionPrimitives';
import { codeSnippetRegistry, type RegisteredCodeSnippet } from './codeSnippetRegistry';

type Pick = (items: (vscode.QuickPickItem & { snippet: RegisteredCodeSnippet })[]) => Promise<(vscode.QuickPickItem & { snippet: RegisteredCodeSnippet }) | undefined>;
export async function executeCodeInsertSnippet(editor: vscode.TextEditor | undefined, argument: unknown, current: () => boolean, pick: Pick): Promise<boolean> {
  if (argument !== undefined && (!argument || typeof argument !== 'object' || Array.isArray(argument))) throw new Error('insertSnippet expects an options object');
  const options = (argument ?? {}) as { snippet?: unknown; name?: unknown; langId?: unknown };
  for (const key of ['snippet', 'name', 'langId'] as const) if (options[key] !== undefined && typeof options[key] !== 'string') throw new Error(`insertSnippet ${key} must be a string`);
  if (!editor || !current()) return false;
  if (typeof options.snippet === 'string') return editor.insertSnippet(new SnippetString(options.snippet));
  const document = editor.document, uri = document.uri.toString(), version = document.version, language = document.languageId;
  const selections = editor.selections;
  const valid = () => current() && editor.document === document && !document.isClosed && document.uri.toString() === uri && document.version === version
    && document.languageId === language && selections.length === editor.selections.length
    && selections.every((value, i) => value.anchor.isEqual(editor.selections[i]!.anchor) && value.active.isEqual(editor.selections[i]!.active));
  const snippets = await codeSnippetRegistry.list(typeof options.langId === 'string' ? options.langId : language, true);
  if (!valid()) return false;
  let snippet: RegisteredCodeSnippet | undefined;
  if (typeof options.name === 'string') snippet = snippets.find(item => item.name === options.name);
  else {
    const selected = await pick(snippets.map(item => ({ label: item.name, description: item.sourceLabel,
      detail: item.description || item.prefixes.join(', '), snippet: item })));
    snippet = selected?.snippet;
  }
  if (!snippet || !valid() || !codeSnippetRegistry.has(snippet)) return false;
  return editor.insertSnippet(new SnippetString(snippet.body));
}
