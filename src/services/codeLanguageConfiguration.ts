import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';

export enum SyntaxTokenType {
  Other = 0,
  Comment = 1,
  String = 2,
  RegEx = 3,
}
export enum IndentAction {
  None = 0,
  Indent = 1,
  IndentOutdent = 2,
  Outdent = 3,
}

type Pair = { open: string; close: string };
type LanguageConfiguration = vscode.LanguageConfiguration & {
  surroundingPairs?: (Pair | [string, string])[];
  colorizedBracketPairs?: [string, string][];
  autoCloseBefore?: string;
  folding?: monaco.languages.FoldingRules;
};
const regexp = (value: RegExp) => new RegExp(value.source, value.flags);
const pair = (value: Pair | [string, string]): Pair =>
  Array.isArray(value)
    ? { open: value[0], close: value[1] }
    : { open: value.open, close: value.close };

/** Translate the public Code configuration (numeric token kinds) to Monaco's string token kinds. */
export function toMonacoLanguageConfiguration(
  source: LanguageConfiguration,
): monaco.languages.LanguageConfiguration {
  const result: monaco.languages.LanguageConfiguration = {};
  if (source.comments)
    result.comments = {
      ...(source.comments.lineComment !== undefined
        ? { lineComment: source.comments.lineComment }
        : {}),
      ...(source.comments.blockComment ? { blockComment: [...source.comments.blockComment] } : {}),
    };
  if (source.brackets) result.brackets = source.brackets.map((value) => [...value]);
  if (source.wordPattern) result.wordPattern = regexp(source.wordPattern);
  if (source.indentationRules) {
    const rules = source.indentationRules;
    result.indentationRules = {
      increaseIndentPattern: regexp(rules.increaseIndentPattern),
      decreaseIndentPattern: regexp(rules.decreaseIndentPattern),
      ...(rules.indentNextLinePattern
        ? { indentNextLinePattern: regexp(rules.indentNextLinePattern) }
        : {}),
      ...(rules.unIndentedLinePattern
        ? { unIndentedLinePattern: regexp(rules.unIndentedLinePattern) }
        : {}),
    };
  }
  if (source.onEnterRules)
    result.onEnterRules = source.onEnterRules.map((rule) => ({
      beforeText: regexp(rule.beforeText),
      ...(rule.afterText ? { afterText: regexp(rule.afterText) } : {}),
      ...(rule.previousLineText ? { previousLineText: regexp(rule.previousLineText) } : {}),
      action: { ...rule.action, indentAction: Number(rule.action.indentAction) },
    }));
  const pairs = source.autoClosingPairs ?? source.__characterPairSupport?.autoClosingPairs;
  if (pairs)
    result.autoClosingPairs = pairs.map((value) => ({
      ...pair(value),
      ...(value.notIn
        ? {
            notIn: value.notIn.map((token) =>
              typeof token === 'string'
                ? token
                : (['other', 'comment', 'string', 'regex'][token] ?? 'other'),
            ),
          }
        : {}),
    }));
  if (source.surroundingPairs) result.surroundingPairs = source.surroundingPairs.map(pair);
  if (source.colorizedBracketPairs)
    result.colorizedBracketPairs = source.colorizedBracketPairs.map((value) => [...value]);
  if (source.autoCloseBefore !== undefined) result.autoCloseBefore = source.autoCloseBefore;
  if (source.folding)
    result.folding = {
      ...(source.folding.offSide !== undefined ? { offSide: source.folding.offSide } : {}),
      ...(source.folding.markers
        ? {
            markers: {
              start: regexp(source.folding.markers.start),
              end: regexp(source.folding.markers.end),
            },
          }
        : {}),
    };
  const docComment = source.__electricCharacterSupport?.docComment;
  if (docComment)
    result.__electricCharacterSupport = {
      docComment: {
        open: docComment.open,
        ...(docComment.close !== undefined ? { close: docComment.close } : {}),
      },
    };
  return result;
}

export type CodeLanguageConfigurationHost = (
  language: string,
  configuration: monaco.languages.LanguageConfiguration,
) => vscode.Disposable;
let host: CodeLanguageConfigurationHost = (language, config) =>
  monaco.languages.setLanguageConfiguration(language, config);
const contributions = new Set<{
  language: string;
  configuration: monaco.languages.LanguageConfiguration;
  binding: vscode.Disposable;
}>();

/** Editor frontend supplies Code's extension priority, above lazy built-in language defaults. */
export function installCodeLanguageConfigurationHost(next: CodeLanguageConfigurationHost) {
  if (host === next) return;
  const replacements: {
    entry: typeof contributions extends Set<infer T> ? T : never;
    binding: vscode.Disposable;
  }[] = [];
  try {
    for (const entry of contributions) {
      replacements.push({ entry, binding: next(entry.language, entry.configuration) });
    }
  } catch (error) {
    for (const replacement of replacements.reverse()) replacement.binding.dispose();
    throw error;
  }
  host = next;
  for (const { entry, binding } of replacements) {
    entry.binding.dispose();
    entry.binding = binding;
  }
}

/** Disposing a contribution restores earlier language rules, including lazy built-in defaults. */
export function setLanguageConfiguration(
  language: string,
  configuration: vscode.LanguageConfiguration,
): vscode.Disposable {
  const converted = toMonacoLanguageConfiguration(configuration);
  const entry = { language, configuration: converted, binding: host(language, converted) };
  contributions.add(entry);
  return {
    dispose() {
      if (contributions.delete(entry)) entry.binding.dispose();
    },
  };
}
