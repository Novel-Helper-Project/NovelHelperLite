import type * as vscode from 'vscode';
import { matchCodeSnippetPrefix } from '@anh/compat-core';
import { codeSnippetRegistry } from './codeSnippetRegistry';
import { CompletionItemKind, SnippetString } from './codeCompletionPrimitives';
import { Range } from '@anh/compat-core';

export function registerCodeSnippetCompletions(languages: Pick<typeof vscode.languages, 'registerCompletionItemProvider'>) {
  return languages.registerCompletionItemProvider('*', {
    async provideCompletionItems(document, position, token) {
      const uri = document.uri.toString(), version = document.version, language = document.languageId;
      const line = document.lineAt(position.line).text, before = line.slice(0, position.character), after = line.slice(position.character);
      const snippets = await codeSnippetRegistry.list(language);
      if (token.isCancellationRequested || document.isClosed || document.uri.toString() !== uri || document.version !== version || document.languageId !== language) return;
      const items: vscode.CompletionItem[] = [];
      for (const snippet of snippets) {
        if (snippet.isFileTemplate || !codeSnippetRegistry.has(snippet)) continue;
        for (const prefix of snippet.prefixes) {
          const match = matchCodeSnippetPrefix(prefix, before, after);
          if (!match) continue;
          items.push({ label: prefix, kind: CompletionItemKind.Snippet, detail: `${snippet.name} — ${snippet.sourceLabel}`,
            documentation: snippet.description, insertText: new SnippetString(snippet.body),
            range: new Range(position.line, match.start, position.line, match.end) });
        }
      }
      return items.length ? items : undefined;
    },
  });
}
