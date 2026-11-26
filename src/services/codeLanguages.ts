import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { minimatch } from 'minimatch';
import { Position, Disposable } from '@anh/compat-core';
import { codeDocumentForModel } from './codeTextDocuments';
import {
  CompletionItemKind,
  CompletionTriggerKind,
  SnippetString,
} from './codeCompletionPrimitives';
import { toMonacoRange } from './codeDecorations';
import { createCodeNavigation, type CodeResourceResolver } from './codeNavigation';
import {
  createDiagnosticCollection,
  getDiagnostics,
  onDidChangeDiagnostics,
} from './codeDiagnostics';
import { createCodeActions, type CodeRequestScope, type CodeActionEditApplier } from './codeActions';
import { maskCodeMarkdownImages, prepareCodeMarkdownImages } from './codeMarkdownResources';
import { setLanguageConfiguration } from './codeLanguageConfiguration';

function matchFilter(
  filter: vscode.DocumentFilter | string,
  document: vscode.TextDocument,
): number {
  if (typeof filter === 'string')
    return filter === document.languageId ? 10 : filter === '*' ? 5 : 0;
  if (filter.notebookType) return 0;
  let score = 0;
  for (const [expected, actual] of [
    [filter.language, document.languageId],
    [filter.scheme, document.uri.scheme],
  ]) {
    if (expected === undefined) continue;
    if (expected !== '*' && expected !== actual) return 0;
    score = Math.max(score, expected === '*' ? 5 : 10);
  }
  if (filter.pattern) {
    let path = document.uri.fsPath.replace(/\\/g, '/');
    const windowsFile =
      document.uri.scheme === 'file' && (/^[A-Za-z]:/.test(path) || path.startsWith('//'));
    const pattern = typeof filter.pattern === 'string' ? filter.pattern : filter.pattern.pattern;
    if (typeof filter.pattern !== 'string') {
      const base = filter.pattern.baseUri;
      if (base.scheme !== document.uri.scheme || base.authority !== document.uri.authority)
        return 0;
      const prefix = base.fsPath.replace(/\\/g, '/').replace(/\/$/, '') + '/';
      if (
        !(windowsFile
          ? path.toLowerCase().startsWith(prefix.toLowerCase())
          : path.startsWith(prefix))
      )
        return 0;
      path = path.slice(prefix.length);
    }
    if (
      !minimatch(path, pattern, {
        dot: true,
        nocase: windowsFile,
      })
    )
      return 0;
    score = 10;
  }
  return score;
}
export function matchCodeDocument(
  selector: vscode.DocumentSelector,
  document: vscode.TextDocument,
): number {
  return Math.max(
    0,
    ...(Array.isArray(selector) ? selector : [selector]).map((filter) =>
      matchFilter(filter, document),
    ),
  );
}
const kinds = [
  'Text',
  'Method',
  'Function',
  'Constructor',
  'Field',
  'Variable',
  'Class',
  'Interface',
  'Module',
  'Property',
  'Unit',
  'Value',
  'Enum',
  'Keyword',
  'Snippet',
  'Color',
  'File',
  'Reference',
  'Folder',
  'EnumMember',
  'Constant',
  'Struct',
  'Event',
  'Operator',
  'TypeParameter',
  'User',
  'Issue',
] as const;
let nextProvider = 0;

interface RegisteredCompletionProvider {
  selector: vscode.DocumentSelector;
  provider: vscode.CompletionItemProvider;
  triggerCharacters: readonly string[];
  captureScope?: CodeRequestScope | undefined;
  executeCommand: (id: string, ...args: unknown[]) => Promise<unknown>;
  disposed: () => boolean;
}

const completionProviders = new Set<RegisteredCompletionProvider>();

export interface CodeCompletionResultItem {
  item: vscode.CompletionItem;
  executeCommand: (id: string, ...args: unknown[]) => Promise<unknown>;
  resolve: (token: vscode.CancellationToken) => Promise<vscode.CompletionItem>;
}

export function getCodeCompletionTriggerCharacters(document: vscode.TextDocument): Set<string> {
  const result = new Set<string>();
  for (const entry of completionProviders) {
    if (entry.disposed() || !matchCodeDocument(entry.selector, document)) continue;
    for (const ch of entry.triggerCharacters) {
      if (ch) result.add(ch);
    }
  }
  return result;
}

export async function queryCodeCompletions(
  document: vscode.TextDocument,
  position: vscode.Position,
  context: vscode.CompletionContext,
  token: vscode.CancellationToken,
): Promise<{ items: CodeCompletionResultItem[]; isIncomplete: boolean }> {
  const items: CodeCompletionResultItem[] = [];
  let isIncomplete = false;
  const version = document.version;
  for (const entry of [...completionProviders]) {
    if (token.isCancellationRequested || document.isClosed || document.version !== version) break;
    if (entry.disposed() || !matchCodeDocument(entry.selector, document)) continue;
    const currentScope = entry.captureScope?.() ?? (() => true);
    const alive = () =>
      !entry.disposed() &&
      currentScope() &&
      !token.isCancellationRequested &&
      !document.isClosed &&
      document.version === version;
    try {
      const result = await entry.provider.provideCompletionItems(document, position, token, context);
      if (!alive() || !result) continue;
      const list = Array.isArray(result) ? result : result.items;
      if (!Array.isArray(result) && result.isIncomplete) isIncomplete = true;
      for (const item of list) {
        items.push({
          item,
          executeCommand: (id, ...args) =>
            entry.disposed() ? Promise.resolve(undefined) : entry.executeCommand(id, ...args),
          resolve: async (resolveToken) => {
            if (entry.disposed() || resolveToken.isCancellationRequested || !entry.provider.resolveCompletionItem) {
              return item;
            }
            const resolved = await entry.provider.resolveCompletionItem(item, resolveToken);
            return resolved ?? item;
          },
        });
      }
    } catch (error) {
      console.warn('[CodeLanguages] completion provider failed', error);
    }
  }
  items.sort((a, b) => {
    const aKey = a.item.sortText ?? (typeof a.item.label === 'string' ? a.item.label : a.item.label.label);
    const bKey = b.item.sortText ?? (typeof b.item.label === 'string' ? b.item.label : b.item.label.label);
    return aKey.localeCompare(bKey);
  });
  return { items, isIncomplete };
}

export function createCodeLanguages(
  executeCommand: (id: string, ...args: unknown[]) => Promise<unknown>,
  resolveResource?: CodeResourceResolver,
  captureScope?: CodeRequestScope,
  applyWorkspaceEdit?: CodeActionEditApplier,
) {
  return {
    setLanguageConfiguration,
    createDiagnosticCollection,
    getDiagnostics,
    onDidChangeDiagnostics,
    ...createCodeActions(matchCodeDocument, executeCommand, resolveResource, captureScope, applyWorkspaceEdit),
    ...createCodeNavigation(matchCodeDocument, resolveResource, captureScope),
    match: matchCodeDocument,
    registerCompletionItemProvider(
      selector: vscode.DocumentSelector,
      provider: vscode.CompletionItemProvider,
      ...triggerCharacters: string[]
    ): vscode.Disposable {
      let disposed = false;
      const originals = new WeakMap<
        monaco.languages.CompletionItem,
        { item: vscode.CompletionItem; alive: () => boolean }
      >();
      const commandId = `_lite.completion.${nextProvider++}`;
      let commandBridge: monaco.IDisposable | undefined;
      const monacoCommand = (command: vscode.Command): monaco.languages.Command => {
        commandBridge ??= monaco.editor.registerCommand(
          commandId,
          // Monaco's command service awaits returned promises although this public callback is typed void.
          // eslint-disable-next-line @typescript-eslint/no-misused-promises
          (_accessor, source: vscode.Command) => {
            if (!disposed) return executeCommand(source.command, ...(source.arguments ?? []));
          },
        );
        return { id: commandId, title: command.title, arguments: [command] };
      };
      const convert = (
        item: vscode.CompletionItem,
        model: monaco.editor.ITextModel,
        position: monaco.Position,
        alive: () => boolean,
      ): monaco.languages.CompletionItem => {
        const word = model.getWordUntilPosition(position);
        const defaultRange = new monaco.Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn,
        );
        const sourceRange = item.textEdit?.range ?? item.range;
        const range = sourceRange
          ? 'inserting' in sourceRange
            ? {
                insert: toMonacoRange(sourceRange.inserting),
                replace: toMonacoRange(sourceRange.replacing),
              }
            : toMonacoRange(sourceRange)
          : defaultRange;
        const snippet =
          item.insertText instanceof SnippetString ||
          (item.insertText !== undefined && typeof item.insertText !== 'string');
        const insertText =
          item.textEdit?.newText ??
          (snippet
            ? (item.insertText as vscode.SnippetString).value
            : (item.insertText as string | undefined)) ??
          (typeof item.label === 'string' ? item.label : item.label.label);
        let rules = snippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : 0;
        if (item.keepWhitespace)
          rules |= monaco.languages.CompletionItemInsertTextRule.KeepWhitespace;
        const name = (kinds as readonly string[])[item.kind ?? CompletionItemKind.Text] as
          | (typeof kinds)[number]
          | undefined;
        const result: monaco.languages.CompletionItem = {
          label: item.label,
          kind:
            monaco.languages.CompletionItemKind[name ?? 'Text'] ??
            monaco.languages.CompletionItemKind.Text,
          insertText,
          range,
          ...(rules ? { insertTextRules: rules } : {}),
          ...(item.tags ? { tags: [...item.tags] } : {}),
          ...(item.detail !== undefined ? { detail: item.detail } : {}),
          ...(item.documentation !== undefined
            ? {
                documentation:
                  typeof item.documentation === 'string'
                    ? item.documentation
                    : maskCodeMarkdownImages(item.documentation),
              }
            : {}),
          ...(item.sortText !== undefined ? { sortText: item.sortText } : {}),
          ...(item.filterText !== undefined ? { filterText: item.filterText } : {}),
          ...(item.preselect !== undefined ? { preselect: item.preselect } : {}),
          ...(item.commitCharacters ? { commitCharacters: item.commitCharacters } : {}),
          ...(item.additionalTextEdits
            ? {
                additionalTextEdits: item.additionalTextEdits.map((edit) => ({
                  range: toMonacoRange(edit.range),
                  text: edit.newText,
                })),
              }
            : {}),
        };
        if (item.command) result.command = monacoCommand(item.command);
        originals.set(result, { item, alive });
        return result;
      };
      const registration = monaco.languages.registerCompletionItemProvider('*', {
        triggerCharacters,
        async provideCompletionItems(model, position, context, token) {
          const document = codeDocumentForModel(model);
          if (
            disposed ||
            token.isCancellationRequested ||
            !document ||
            !matchCodeDocument(selector, document)
          )
            return undefined;
          const version = model.getVersionId();
          const currentScope = captureScope?.() ?? (() => true);
          let released = false;
          const alive = () =>
            !disposed &&
            !released &&
            currentScope() &&
            !token.isCancellationRequested &&
            !model.isDisposed() &&
            !document.isClosed &&
            model.getVersionId() === version &&
            codeDocumentForModel(model) === document;
          const result = await provider.provideCompletionItems(
            document,
            new Position(position.lineNumber - 1, position.column - 1),
            token,
            {
              triggerKind:
                context.triggerKind === monaco.languages.CompletionTriggerKind.TriggerCharacter
                  ? CompletionTriggerKind.TriggerCharacter
                  : context.triggerKind ===
                      monaco.languages.CompletionTriggerKind.TriggerForIncompleteCompletions
                    ? CompletionTriggerKind.TriggerForIncompleteCompletions
                    : CompletionTriggerKind.Invoke,
              triggerCharacter: context.triggerCharacter,
            },
          );
          if (!alive() || !result) return undefined;
          const items = Array.isArray(result) ? result : result.items;
          return {
            suggestions: items.map((item) => convert(item, model, position, alive)),
            incomplete: !Array.isArray(result) && result.isIncomplete === true,
            dispose() {
              released = true;
            },
          };
        },
        async resolveCompletionItem(suggestion, token) {
          const original = originals.get(suggestion);
          if (disposed || token.isCancellationRequested || !original?.alive()) return suggestion;
          const resolved = await provider.resolveCompletionItem?.(original.item, token);
          if (disposed || token.isCancellationRequested || !original.alive()) return suggestion;
          const item = resolved ?? original.item;
          // Resolve may add documentation, details, edits and a command; insertion data stays stable.
          if (item.documentation !== undefined) {
            const alive = () => !disposed && !token.isCancellationRequested && original.alive();
            const documentation =
              typeof item.documentation === 'string'
                ? item.documentation
                : await prepareCodeMarkdownImages(item.documentation, alive);
            if (!alive()) return suggestion;
            suggestion.documentation = documentation;
          }
          if (item.detail !== undefined) suggestion.detail = item.detail;
          if (item.additionalTextEdits)
            suggestion.additionalTextEdits = item.additionalTextEdits.map((edit) => ({
              range: toMonacoRange(edit.range),
              text: edit.newText,
            }));
          if (item.command) suggestion.command = monacoCommand(item.command);
          originals.set(suggestion, { item, alive: original.alive });
          return suggestion;
        },
      });
      const entry: RegisteredCompletionProvider = {
        selector,
        provider,
        triggerCharacters,
        captureScope,
        executeCommand,
        disposed: () => disposed,
      };
      completionProviders.add(entry);
      return new Disposable(() => {
        disposed = true;
        completionProviders.delete(entry);
        registration.dispose();
        commandBridge?.dispose();
      });
    },
  };
}
