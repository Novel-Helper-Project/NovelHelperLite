import type * as vscode from 'vscode';
import type { ThemeColor } from '@anh/compat-core';
import { Disposable, EventEmitter, Range } from '@anh/compat-core';
export { CodeAction, CodeActionKind, CodeActionTriggerKind } from './codeActionPrimitives';
export {
  CompletionItem,
  CompletionItemKind,
  CompletionList,
  CompletionTriggerKind,
  CompletionItemTag,
  SnippetString,
} from './codeCompletionPrimitives';
export const ViewColumn = {
  Active: -1,
  Beside: -2,
  One: 1,
  Two: 2,
  Three: 3,
  Four: 4,
  Five: 5,
  Six: 6,
  Seven: 7,
  Eight: 8,
  Nine: 9,
} as const;
export const QuickPickItemKind = { Separator: -1, Default: 0 } as const;
export const TextEditorRevealType = {
  Default: 0,
  InCenter: 1,
  InCenterIfOutsideViewport: 2,
  AtTop: 3,
} as const;
export const InputBoxValidationSeverity = { Info: 1, Warning: 2, Error: 3 } as const;
export const UIKind = { Desktop: 1, Web: 2 } as const;
export const ExtensionMode = { Production: 1, Development: 2, Test: 3 } as const;
export const ExtensionKind = { UI: 1, Workspace: 2 } as const;
export {
  Diagnostic,
  DiagnosticSeverity,
  DiagnosticTag,
  DiagnosticRelatedInformation,
} from './codeDiagnosticPrimitives';
export const StatusBarAlignment = { Left: 1, Right: 2 } as const;
/** Standard MarkdownString data API. Rendering and command-link policy belong to each UI. */
export class MarkdownString implements vscode.MarkdownString {
  value: string;
  isTrusted?: boolean | { readonly enabledCommands: readonly string[] };
  supportHtml?: boolean;
  baseUri?: vscode.Uri;
  constructor(
    value = '',
    public supportThemeIcons = false,
  ) {
    this.value = value;
  }
  appendText(value: string): this {
    this.value += value.replace(/[\\`*_{}[\]()#+\-.!<>|]/g, '\\$&').replace(/\r\n|\n/g, '  \n');
    return this;
  }
  appendMarkdown(value: string): this {
    this.value += value;
    return this;
  }
  appendCodeblock(value: string, language = ''): this {
    const longest = (value.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
    const fence = '`'.repeat(Math.max(3, longest + 1));
    this.value += `\n${fence}${language.replace(/[\r\n`]/g, '')}\n${value}\n${fence}\n`;
    return this;
  }
}
export class Hover implements vscode.Hover {
  contents: (vscode.MarkedString | vscode.MarkdownString)[];
  range!: vscode.Range;
  constructor(
    contents:
      | vscode.MarkedString
      | vscode.MarkdownString
      | (vscode.MarkedString | vscode.MarkdownString)[],
    range?: vscode.Range,
  ) {
    this.contents = Array.isArray(contents) ? contents : [contents];
    if (range) this.range = range;
  }
}
export class Location implements vscode.Location {
  range: vscode.Range;
  constructor(
    public uri: vscode.Uri,
    rangeOrPosition: vscode.Range | vscode.Position,
  ) {
    this.range =
      'start' in rangeOrPosition ? rangeOrPosition : new Range(rangeOrPosition, rangeOrPosition);
  }
}
export class DocumentLink implements vscode.DocumentLink {
  target?: vscode.Uri;
  tooltip?: string;
  constructor(
    public range: vscode.Range,
    target?: vscode.Uri,
  ) {
    if (target) this.target = target;
  }
}
export class ThemeIcon {
  static File = new ThemeIcon('file');
  static Folder = new ThemeIcon('folder');
  constructor(
    readonly id: string,
    readonly color?: ThemeColor,
  ) {}
}
export const QuickInputButtons = {
  Back: { iconPath: new ThemeIcon('arrow-left'), tooltip: '返回' },
} as const;
export const QuickInputButtonLocation = { Title: 1, Inline: 2, Input: 3 } as const;
export class CancellationTokenSource {
  private cancelled = false;
  private emitter = new EventEmitter<void>();
  private parent: { dispose(): unknown } | undefined;
  readonly token: vscode.CancellationToken;
  constructor(parent?: vscode.CancellationToken) {
    const isCancelled = () => this.cancelled;
    this.token = {
      get isCancellationRequested() {
        return isCancelled();
      },
      onCancellationRequested: (listener, thisArgs, disposables) => {
        if (!this.cancelled) return this.emitter.event(listener, thisArgs, disposables);
        let active = true;
        queueMicrotask(() => {
          if (active) listener.call(thisArgs, undefined);
        });
        const disposable = new Disposable(() => {
          active = false;
        });
        disposables?.push(disposable);
        return disposable;
      },
    };
    if (parent?.isCancellationRequested) this.cancel();
    else this.parent = parent?.onCancellationRequested(() => this.cancel());
  }
  cancel() {
    if (!this.cancelled) {
      this.cancelled = true;
      this.emitter.fire(undefined);
    }
  }
  dispose(cancel = false) {
    if (cancel) this.cancel();
    this.parent?.dispose();
    this.emitter.dispose();
  }
}
export { TextEdit, WorkspaceEdit } from '@anh/compat-core';
