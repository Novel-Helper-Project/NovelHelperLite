import type * as vscode from 'vscode';

// Code enum values differ from Monaco's suggestion kinds.
export enum CompletionItemKind {
  Text,
  Method,
  Function,
  Constructor,
  Field,
  Variable,
  Class,
  Interface,
  Module,
  Property,
  Unit,
  Value,
  Enum,
  Keyword,
  Snippet,
  Color,
  File,
  Reference,
  Folder,
  EnumMember,
  Constant,
  Struct,
  Event,
  Operator,
  TypeParameter,
  User,
  Issue,
}
export enum CompletionTriggerKind {
  Invoke,
  TriggerCharacter,
  TriggerForIncompleteCompletions,
}
export enum CompletionItemTag {
  Deprecated = 1,
}

export class SnippetString implements vscode.SnippetString {
  private next = 1;
  constructor(public value = '') {}
  appendText(value: string): this {
    this.value += value.replace(/[$}\\]/g, '\\$&');
    return this;
  }
  appendTabstop(number = this.next++): this {
    this.value += `$${number}`;
    return this;
  }
  appendPlaceholder(
    value: string | ((snippet: vscode.SnippetString) => unknown),
    number = this.next++,
  ): this {
    this.value += '${' + number + ':' + this.nested(value) + '}';
    return this;
  }
  appendChoice(values: string[], number = this.next++): this {
    this.value +=
      '${' +
      number +
      '|' +
      values.map((value) => value.replace(/[\\,|]/g, '\\$&')).join(',') +
      '|}';
    return this;
  }
  appendVariable(
    name: string,
    defaultValue?: string | ((snippet: vscode.SnippetString) => unknown),
  ): this {
    this.value +=
      '${' + name + (defaultValue === undefined ? '' : ':' + this.nested(defaultValue)) + '}';
    return this;
  }
  private nested(value: string | ((snippet: vscode.SnippetString) => unknown)): string {
    if (typeof value === 'string') return value.replace(/[$}\\]/g, '\\$&');
    const nested = new SnippetString();
    nested.next = this.next;
    value(nested);
    this.next = nested.next;
    return nested.value;
  }
}

export class CompletionItem implements vscode.CompletionItem {
  declare kind?: vscode.CompletionItemKind;
  declare tags?: readonly vscode.CompletionItemTag[];
  declare detail?: string;
  declare documentation?: string | vscode.MarkdownString;
  declare sortText?: string;
  declare filterText?: string;
  declare preselect?: boolean;
  declare insertText?: string | vscode.SnippetString;
  declare range?: vscode.Range | { inserting: vscode.Range; replacing: vscode.Range };
  declare textEdit?: vscode.TextEdit;
  declare additionalTextEdits?: vscode.TextEdit[];
  declare commitCharacters?: string[];
  declare command?: vscode.Command;
  declare keepWhitespace?: boolean;
  constructor(
    public label: string | vscode.CompletionItemLabel,
    kind?: vscode.CompletionItemKind,
  ) {
    if (kind !== undefined) this.kind = kind;
  }
}
export class CompletionList<
  T extends vscode.CompletionItem = vscode.CompletionItem,
> implements vscode.CompletionList<T> {
  constructor(
    public items: T[] = [],
    public isIncomplete = false,
  ) {}
}
