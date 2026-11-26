import type * as vscode from 'vscode';

/** Standard hierarchical action kinds. These data types do not require an editor. */
export class CodeActionKind implements vscode.CodeActionKind {
  static readonly Empty = new CodeActionKind('');
  static readonly QuickFix = new CodeActionKind('quickfix');
  static readonly Refactor = new CodeActionKind('refactor');
  static readonly RefactorExtract = new CodeActionKind('refactor.extract');
  static readonly RefactorInline = new CodeActionKind('refactor.inline');
  static readonly RefactorMove = new CodeActionKind('refactor.move');
  static readonly RefactorRewrite = new CodeActionKind('refactor.rewrite');
  static readonly Source = new CodeActionKind('source');
  static readonly SourceOrganizeImports = new CodeActionKind('source.organizeImports');
  static readonly SourceFixAll = new CodeActionKind('source.fixAll');
  static readonly Notebook = new CodeActionKind('notebook');
  private constructor(readonly value: string) {}
  append(parts: string): CodeActionKind {
    return new CodeActionKind(this.value ? `${this.value}.${parts}` : parts);
  }
  contains(other: vscode.CodeActionKind): boolean {
    return !this.value || this.value === other.value || other.value.startsWith(this.value + '.');
  }
  intersects(other: vscode.CodeActionKind): boolean {
    return this.contains(other) || !other.value || this.value.startsWith(other.value + '.');
  }
}
export const CodeActionTriggerKind = { Invoke: 1, Automatic: 2 } as const;
export class CodeAction implements vscode.CodeAction {
  kind?: vscode.CodeActionKind;
  diagnostics?: vscode.Diagnostic[];
  edit?: vscode.WorkspaceEdit;
  command?: vscode.Command;
  isPreferred?: boolean;
  disabled?: { readonly reason: string };
  constructor(
    public title: string,
    kind?: vscode.CodeActionKind,
  ) {
    if (kind) this.kind = kind;
  }
}
