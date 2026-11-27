import { reactive } from 'vue';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import {
  Position,
  Range,
  Selection,
} from '@anh/compat-core';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import type { OpenFile } from 'src/stores/workspace';
import { getMonacoDocument } from './monacoDocuments';
import { getCodeTextDocument } from './codeTextDocuments';
import {
  attachCustomCodeEditor,
  commands as codeCommands,
  setCodeEditorVisible,
  window as codeWindow,
  workspace as codeWorkspace,
  type CustomCodeEditorHandle,
} from './codeApi';
import type { CodeDecorationType, DecorationInput } from './codeDecorations';
import {
  getDiagnostics,
  onDidChangeDiagnostics,
  DiagnosticSeverity,
} from './codeDiagnostics';
import {
  getCodeCompletionTriggerCharacters,
  queryCodeCompletions,
  type CodeCompletionResultItem,
} from './codeLanguages';
import {
  queryCodeDefinitions,
  queryCodeDocumentLinks,
  queryCodeHovers,
  queryCodeReferences,
} from './codeNavigation';
import {
  markedStringMarkdown,
  prepareCodeMarkdownImages,
} from './codeMarkdownResources';
import { CancellationTokenSource, MarkdownString } from './codeRuntimePrimitives';
import { CompletionTriggerKind, SnippetString } from './codeCompletionPrimitives';
import { editorInstanceId } from './editorTabIdentity';
import Fs from 'src/services/filesystem';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { workspaceRelativePath } from 'src/services/workspacePaths';
import { isTouchViewportDevice } from 'src/utils/mobileViewport';
import {
  buildMilkdownPositionMap,
  mdOffsetToPmPos,
  mdRangeToPmRange,
  pmPosToMdOffset,
  pmSelectionToMdOffsets,
  type MilkdownPositionMap,
} from './milkdownPositionMap';

export const milkdownCodePluginKey = new PluginKey<DecorationSet>('anh-milkdown-code-decorations');

export interface MilkdownHoverState {
  visible: boolean;
  x: number;
  top: number;
  bottom: number;
  contents: vscode.MarkdownString[];
}

export interface MilkdownCompletionEntry {
  id: string;
  label: string;
  detail?: string | undefined;
  kind: number;
  documentation?: vscode.MarkdownString | string | undefined;
  raw: CodeCompletionResultItem;
}

export interface MilkdownCompletionState {
  visible: boolean;
  x: number;
  top: number;
  bottom: number;
  items: MilkdownCompletionEntry[];
  activeIndex: number;
  activeDoc?: vscode.MarkdownString | string | undefined;
}

interface StoredDecoration {
  type: CodeDecorationType;
  ranges: DecorationInput;
  unbind: () => void;
}

function expandSnippetText(value: string): string {
  return value
    .replace(/\$\{\d+:([^}]*)\}/g, '$1')
    .replace(/\$\{\d+\|([^,|}]*)[^}]*\|\}/g, '$1')
    .replace(/\$\d+/g, '')
    .replace(/\\([$}\\] )/g, '$1');
}

function rangeContainsPosition(range: vscode.Range, pos: vscode.Position): boolean {
  if (pos.line < range.start.line || pos.line > range.end.line) return false;
  if (pos.line === range.start.line && pos.character < range.start.character) return false;
  if (pos.line === range.end.line && pos.character > range.end.character) return false;
  return true;
}

function diagnosticClass(severity: vscode.DiagnosticSeverity): string {
  switch (Number(severity)) {
    case Number(DiagnosticSeverity.Error):
      return 'milkdown-code-diag-error';
    case Number(DiagnosticSeverity.Warning):
      return 'milkdown-code-diag-warning';
    case Number(DiagnosticSeverity.Information):
      return 'milkdown-code-diag-info';
    default:
      return 'milkdown-code-diag-hint';
  }
}

function severityBadge(severity: vscode.DiagnosticSeverity): string {
  switch (Number(severity)) {
    case Number(DiagnosticSeverity.Error):
      return '错误';
    case Number(DiagnosticSeverity.Warning):
      return '警告';
    case Number(DiagnosticSeverity.Information):
      return '提示';
    default:
      return '建议';
  }
}

export class MilkdownCodeBridge {
  readonly hoverState = reactive<MilkdownHoverState>({
    visible: false,
    x: 0,
    top: 0,
    bottom: 0,
    contents: [],
  });

  readonly completionState = reactive<MilkdownCompletionState>({
    visible: false,
    x: 0,
    top: 0,
    bottom: 0,
    items: [],
    activeIndex: 0,
  });

  readonly focusState = reactive({
    focused: false,
    composing: false,
  });

  private view: EditorView | null = null;
  private model: monaco.editor.ITextModel;
  private editorHandle: CustomCodeEditorHandle | null = null;
  private decorations = new Map<CodeDecorationType, StoredDecoration>();
  private posMap: MilkdownPositionMap | null = null;
  private posMapVersion = -1;
  private posMapDoc: unknown = null;
  private diagSubscription: { dispose(): void } | null = null;
  private modelChangeSub: { dispose(): void } | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private hoverCancel: CancellationTokenSource | null = null;
  private hoverOverCard = false;
  private hoverCloseTimer: ReturnType<typeof setTimeout> | undefined;
  private completionTimer: ReturnType<typeof setTimeout> | undefined;
  private completionCancel: CancellationTokenSource | null = null;
  private resolveCancel: CancellationTokenSource | null = null;
  private completionTriggerLine = -1;
  private completionTriggerChar = -1;
  private suppressCompletionFromOwnAccept = false;
  private keepCompletionOnScroll = false;
  private completionPanelPointerActive = false;
  private decoScheduleTimer: ReturnType<typeof setTimeout> | undefined;
  private imageResolveTimer: ReturnType<typeof setTimeout> | undefined;
  private imageBlobUrls = new Map<string, string>();
  private composing = false;
  private pendingDecoAfterComposition = false;
  private pendingCompletionAfterComposition = false;
  private postCompositionTimer: ReturnType<typeof setTimeout> | undefined;
  private lastDecorationSignature = '';
  private lastDecorationDoc: unknown = null;
  private disposed = false;
  private lastHasFocus = false;

  constructor(
    private readonly getFile: () => OpenFile,
    private readonly isReadonly: () => boolean,
  ) {
    this.model = getMonacoDocument(this.getFile(), 'markdown');
    this.modelChangeSub = this.model.onDidChangeContent(() => {
      this.invalidatePosMap();
      this.editorHandle?.notifyContentChange();
      this.scheduleDecorationRefresh();
    });
    this.diagSubscription = onDidChangeDiagnostics((event) => {
      if (this.disposed || this.model.isDisposed()) return;
      const doc = getCodeTextDocument(this.getFile, this.model);
      const target = doc.uri.toString();
      if (event.uris.some((uri) => uri.toString() === target)) {
        this.scheduleDecorationRefresh();
      }
    });
  }

  getModel(): monaco.editor.ITextModel {
    if (this.model.isDisposed()) {
      this.model = getMonacoDocument(this.getFile(), 'markdown');
    }
    return this.model;
  }

  private getDocument(): vscode.TextDocument {
    return getCodeTextDocument(this.getFile, this.getModel());
  }

  private invalidatePosMap() {
    this.posMap = null;
    this.posMapVersion = -1;
    this.posMapDoc = null;
  }

  private ensurePosMap(): MilkdownPositionMap | null {
    const view = this.view;
    if (!view || this.disposed) return null;
    const model = this.getModel();
    const version = model.getVersionId();
    if (this.posMap && this.posMapVersion === version && this.posMapDoc === view.state.doc) {
      return this.posMap;
    }
    this.posMap = buildMilkdownPositionMap(view.state.doc, model.getValue());
    this.posMapVersion = version;
    this.posMapDoc = view.state.doc;
    return this.posMap;
  }

  private mdPositionToOffset(pos: vscode.Position): number {
    const model = this.getModel();
    const lineCount = model.getLineCount();
    const line = Math.max(0, Math.min(pos.line, lineCount - 1));
    const maxCol = model.getLineContent(line + 1).length;
    const col = Math.max(0, Math.min(pos.character, maxCol));
    return model.getOffsetAt({ lineNumber: line + 1, column: col + 1 });
  }

  private mdOffsetToPosition(offset: number): vscode.Position {
    const model = this.getModel();
    const max = model.getValue().length;
    const p = model.getPositionAt(Math.max(0, Math.min(offset, max)));
    return new Position(p.lineNumber - 1, p.column - 1);
  }

  private getCurrentSelection(): vscode.Selection {
    const view = this.view;
    const map = this.ensurePosMap();
    if (!view || !map) return new Selection(0, 0, 0, 0);
    const { anchor, head } = view.state.selection;
    const offsets = pmSelectionToMdOffsets(map, anchor, head);
    const a = this.mdOffsetToPosition(offsets.anchor);
    const b = this.mdOffsetToPosition(offsets.active);
    return new Selection(a.line, a.character, b.line, b.character);
  }

  private getVisibleRanges(): readonly vscode.Range[] {
    const view = this.view;
    const map = this.ensurePosMap();
    if (!view || !map) {
      const model = this.getModel();
      const lastLine = Math.max(0, model.getLineCount() - 1);
      return [new Range(0, 0, lastLine, model.getLineContent(lastLine + 1).length)];
    }
    const rect = view.dom.getBoundingClientRect();
    const topPos = view.posAtCoords({ left: rect.left + 16, top: Math.max(rect.top + 8, 8) });
    const bottomPos = view.posAtCoords({
      left: rect.left + 16,
      top: Math.min(rect.bottom - 8, (typeof window !== 'undefined' ? window.innerHeight : rect.bottom) - 8),
    });
    if (topPos && bottomPos) {
      const start = this.mdOffsetToPosition(pmPosToMdOffset(map, topPos.pos));
      const end = this.mdOffsetToPosition(pmPosToMdOffset(map, bottomPos.pos));
      return [start.isAfter(end) ? new Range(end, start) : new Range(start, end)];
    }
    const model = this.getModel();
    const lastLine = Math.max(0, model.getLineCount() - 1);
    return [new Range(0, 0, lastLine, model.getLineContent(lastLine + 1).length)];
  }

  /** Create the ProseMirror plugin to register on Milkdown's Editor instance. */
  createProsePlugin(): Plugin {
    return new Plugin({
      key: milkdownCodePluginKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, oldSet) => {
          const next = tr.getMeta(milkdownCodePluginKey) as DecorationSet | undefined;
          if (next) return next;
          if (tr.docChanged) {
            return oldSet.map(tr.mapping, tr.doc);
          }
          return oldSet;
        },
      },
      props: {
        decorations: (state) => milkdownCodePluginKey.getState(state) ?? DecorationSet.empty,
        handleKeyDown: (view, event) => this.handleKeyDown(view, event),
        handleDOMEvents: {
          focus: () => {
            this.lastHasFocus = true;
            this.focusState.focused = true;
            this.editorHandle?.notifyFocusChange(true);
            return false;
          },
          blur: () => {
            this.lastHasFocus = false;
            this.editorHandle?.notifyFocusChange(false);
            // Delay hiding completion/dock so clicks/touches inside the completion dock/menu register first.
            setTimeout(() => {
              if (this.lastHasFocus || this.completionPanelPointerActive) return;
              const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
              if (
                activeEl instanceof HTMLElement &&
                activeEl.closest('.milkdown-mobile-suggest-dock, .milkdown-code-suggest-wrap')
              ) {
                return;
              }
              this.focusState.focused = false;
              this.hideCompletion();
            }, 180);
            return false;
          },
          compositionstart: () => {
            this.composing = true;
            this.focusState.composing = true;
            this.pendingCompletionAfterComposition = false;
            if (this.postCompositionTimer) {
              clearTimeout(this.postCompositionTimer);
              this.postCompositionTimer = undefined;
            }
            if (!isTouchViewportDevice() && this.completionState.visible) this.hideCompletion();
            return false;
          },
          compositionend: () => {
            this.composing = false;
            this.focusState.composing = false;
            this.pendingCompletionAfterComposition = true;
            if (this.pendingDecoAfterComposition) {
              this.pendingDecoAfterComposition = false;
              this.scheduleDecorationRefresh();
            }
            // ProseMirror flushes compositionend DOM mutations asynchronously (20-50ms later) and
            // may still have view.composing=true during that flush; check after flush settles.
            if (this.postCompositionTimer) clearTimeout(this.postCompositionTimer);
            this.postCompositionTimer = setTimeout(() => {
              this.postCompositionTimer = undefined;
              const currentView = this.view;
              if (!currentView || this.disposed || this.isReadonly()) return;
              if (!this.pendingCompletionAfterComposition) return;
              this.pendingCompletionAfterComposition = false;
              const { from, empty } = currentView.state.selection;
              if (!empty || from <= 1) return;
              const prevChar = currentView.state.doc.textBetween(Math.max(0, from - 1), from, '\n', '\n');
              if (!prevChar || /\s/.test(prevChar)) return;
              const triggers = getCodeCompletionTriggerCharacters(this.getDocument());
              if (triggers.has(prevChar)) {
                this.scheduleCompletion(CompletionTriggerKind.TriggerCharacter, prevChar);
              } else if (/[\p{L}\p{N}_]/u.test(prevChar)) {
                this.scheduleCompletion(CompletionTriggerKind.Invoke);
              }
            }, 60);
            return false;
          },
          mousemove: (view, event) => {
            this.handleMouseMove(view, event);
            return false;
          },
          mouseleave: () => {
            this.scheduleHoverClose();
            return false;
          },
          click: (view, event) => {
            if (event.ctrlKey || event.metaKey) {
              void this.handleCtrlClick(view, event);
              return true;
            }
            return false;
          },
        },
      },
      view: (editorView) => {
        this.attachView(editorView);
        return {
          update: (view, prevState) => {
            if (this.disposed) return;
            if (!view.state.doc.eq(prevState.doc)) {
              this.invalidatePosMap();
              this.scheduleDecorationRefresh();
              this.scheduleLocalImageResolve();
              if (this.suppressCompletionFromOwnAccept) {
                this.suppressCompletionFromOwnAccept = false;
              } else if (
                this.pendingCompletionAfterComposition ||
                isTouchViewportDevice() ||
                (!this.composing && !view.composing)
              ) {
                const fromComposition =
                  this.pendingCompletionAfterComposition || this.composing || view.composing;
                this.pendingCompletionAfterComposition = false;
                this.handleDocChangedForCompletion(view, prevState, fromComposition);
              }
            }
            if (!view.state.selection.eq(prevState.selection)) {
              this.editorHandle?.notifySelectionChange();
              if (this.completionState.visible && view.state.doc.eq(prevState.doc)) {
                this.hideCompletion();
              }
            }
          },
          destroy: () => {
            if (this.view === editorView) {
              this.view = null;
            }
          },
        };
      },
    });
  }

  private attachView(view: EditorView) {
    this.view = view;
    this.invalidatePosMap();
    if (!this.editorHandle && !this.disposed) {
      this.editorHandle = attachCustomCodeEditor({
        file: this.getFile,
        getModel: () => this.getModel(),
        getSelection: () => this.getCurrentSelection(),
        getSelections: () => [this.getCurrentSelection()],
        setSelections: (selections) => {
          const currentView = this.view;
          const map = this.ensurePosMap();
          const first = selections[0];
          if (!currentView || !map || !first) return;
          const anchorPos = mdOffsetToPmPos(map, this.mdPositionToOffset(first.anchor));
          const headPos = mdOffsetToPmPos(map, this.mdPositionToOffset(first.active));
          if (anchorPos === undefined || headPos === undefined) return;
          const size = currentView.state.doc.content.size;
          const safeAnchor = Math.max(0, Math.min(anchorPos, size));
          const safeHead = Math.max(0, Math.min(headPos, size));
          const tr = currentView.state.tr.setSelection(
            TextSelection.between(
              currentView.state.doc.resolve(safeAnchor),
              currentView.state.doc.resolve(safeHead),
            ),
          );
          currentView.dispatch(tr);
        },
        getVisibleRanges: () => this.getVisibleRanges(),
        hasTextFocus: () => this.lastHasFocus || !!this.view?.hasFocus(),
        isReadonly: () => this.isReadonly(),
        focus: () => this.view?.focus(),
        setDecorations: (type, ranges) => this.setDecorations(type, ranges),
        clearDecorations: () => this.clearDecorations(),
        applyEdits: (edits) => this.applyExternalEdits(edits),
        revealRange: (range) => this.revealRange(range),
        insertText: (text) => {
          if (this.isReadonly() || !this.view) return;
          const { from, to } = this.view.state.selection;
          this.view.dispatch(this.view.state.tr.insertText(text, from, to));
        },
      });
    }
    this.scheduleDecorationRefresh();
    this.scheduleLocalImageResolve();
  }

  setVisible(visible: boolean) {
    if (this.disposed) return;
    setCodeEditorVisible(editorInstanceId(this.getFile()), visible);
    if (!visible) {
      this.hideHover();
      this.hideCompletion();
    } else {
      this.scheduleDecorationRefresh();
    }
  }

  setKeepCompletionOnScroll(keep: boolean) {
    this.keepCompletionOnScroll = keep;
  }

  setCompletionPanelInteracting(active: boolean) {
    this.completionPanelPointerActive = active;
  }

  focusEditor() {
    if (!this.disposed) this.view?.focus();
  }

  blurEditor() {
    if (this.disposed) return;
    this.completionPanelPointerActive = false;
    this.lastHasFocus = false;
    this.focusState.focused = false;
    this.hideCompletion();
    this.view?.dom.blur();
  }

  triggerCompletionManual() {
    if (this.disposed || this.isReadonly()) return;
    this.view?.focus();
    void this.triggerCompletion(CompletionTriggerKind.Invoke);
  }

  notifyScroll(options?: { keepCompletion?: boolean }) {
    this.editorHandle?.notifyVisibleRangesChange();
    if (this.hoverState.visible) this.hideHover();
    if (!this.completionState.visible) return;
    if (options?.keepCompletion || this.keepCompletionOnScroll) {
      this.refreshCompletionCoords();
      return;
    }
    this.hideCompletion();
  }

  refreshCompletionCoords() {
    const view = this.view;
    if (!view || this.disposed || !this.completionState.visible) return;
    try {
      const coords = view.coordsAtPos(view.state.selection.head);
      this.completionState.x = coords.left;
      this.completionState.top = coords.top;
      this.completionState.bottom = coords.bottom;
    } catch {
      // Ignore transient coord lookup errors during resize/layout.
    }
  }

  /** Keep the caret line visible when an in-flow dock reduces the editor height. */
  scrollCursorIntoView() {
    const view = this.view;
    if (!view || this.disposed) return;
    try {
      const coords = view.coordsAtPos(view.state.selection.head);
      const scrollHost = view.dom.closest<HTMLElement>('.milkdown');
      if (!scrollHost) return;
      const rect = scrollHost.getBoundingClientRect();
      const pad = 16;
      if (coords.bottom > rect.bottom - pad) {
        scrollHost.scrollTop += coords.bottom - (rect.bottom - pad);
      } else if (coords.top < rect.top + pad) {
        scrollHost.scrollTop -= rect.top + pad - coords.top;
      }
      this.refreshCompletionCoords();
    } catch {
      // Ignore transient layout lookup errors.
    }
  }

  setDecorations(type: CodeDecorationType, ranges: DecorationInput) {
    if (type.disposed) throw new Error('Decoration type has been disposed');
    const existing = this.decorations.get(type);
    if (existing) {
      existing.ranges = ranges;
    } else {
      const entry: StoredDecoration = {
        type,
        ranges,
        unbind: type.bind(() => {
          this.decorations.delete(type);
          this.scheduleDecorationRefresh();
        }),
      };
      this.decorations.set(type, entry);
    }
    this.scheduleDecorationRefresh();
  }

  clearDecorations() {
    for (const entry of this.decorations.values()) {
      entry.unbind();
    }
    this.decorations.clear();
    this.scheduleDecorationRefresh();
  }

  private scheduleDecorationRefresh() {
    if (this.disposed) return;
    if (this.decoScheduleTimer) clearTimeout(this.decoScheduleTimer);
    this.decoScheduleTimer = setTimeout(() => {
      this.decoScheduleTimer = undefined;
      this.rebuildProseDecorations();
    }, 16);
  }

  private rebuildProseDecorations() {
    const view = this.view;
    if (!view || this.disposed || this.model.isDisposed()) return;
    if (this.composing || view.composing) {
      this.pendingDecoAfterComposition = true;
      return;
    }
    const map = this.ensurePosMap();
    if (!map) return;

    const pmDecorations: Decoration[] = [];
    const signatureParts: string[] = [];

    // 1. Code API Decorations (roles, sensitive words, regex patterns, comments, typo highlights)
    for (const { type, ranges } of this.decorations.values()) {
      if (type.disposed) continue;
      for (const value of ranges) {
        const item = 'range' in value ? value : undefined;
        const range = item?.range ?? (value as vscode.Range);
        const startOff = this.mdPositionToOffset(range.start);
        const endOff = this.mdPositionToOffset(range.end);
        const pmRange = mdRangeToPmRange(map, startOff, endOff);
        if (!pmRange) continue;

        const rendered = type.renderOptions(item?.renderOptions);
        const classes: string[] = [];
        if (rendered.inlineClassName) classes.push(rendered.inlineClassName);
        if (rendered.className && rendered.className !== rendered.inlineClassName) {
          classes.push(rendered.className);
        }

        if (classes.length && pmRange.to > pmRange.from) {
          const className = classes.join(' ');
          signatureParts.push(`i:${pmRange.from}:${pmRange.to}:${className}`);
          pmDecorations.push(
            Decoration.inline(pmRange.from, pmRange.to, {
              class: className,
            }),
          );
        }
        if (rendered.beforeContentClassName) {
          const beforeClass = rendered.beforeContentClassName;
          signatureParts.push(`b:${pmRange.from}:${beforeClass}`);
          pmDecorations.push(
            Decoration.widget(
              pmRange.from,
              () => {
                const span = document.createElement('span');
                span.className = beforeClass;
                span.contentEditable = 'false';
                span.setAttribute('aria-hidden', 'true');
                span.style.userSelect = 'none';
                span.style.pointerEvents = 'none';
                return span;
              },
              { side: -1, ignoreSelection: true },
            ),
          );
        }
        if (rendered.afterContentClassName) {
          const afterClass = rendered.afterContentClassName;
          signatureParts.push(`a:${pmRange.to}:${afterClass}`);
          pmDecorations.push(
            Decoration.widget(
              pmRange.to,
              () => {
                const span = document.createElement('span');
                span.className = afterClass;
                span.contentEditable = 'false';
                span.setAttribute('aria-hidden', 'true');
                span.style.userSelect = 'none';
                span.style.pointerEvents = 'none';
                return span;
              },
              { side: 1, ignoreSelection: true },
            ),
          );
        }
      }
    }

    // 2. Code Diagnostics (errors, warnings, info squiggles)
    const doc = this.getDocument();
    for (const diagnostic of getDiagnostics(doc.uri)) {
      const startOff = this.mdPositionToOffset(diagnostic.range.start);
      const endOff = this.mdPositionToOffset(diagnostic.range.end);
      const pmRange = mdRangeToPmRange(map, startOff, endOff);
      if (!pmRange || pmRange.to <= pmRange.from) continue;
      const cls = diagnosticClass(diagnostic.severity);
      signatureParts.push(`d:${pmRange.from}:${pmRange.to}:${cls}`);
      pmDecorations.push(
        Decoration.inline(pmRange.from, pmRange.to, {
          class: cls,
        }),
      );
    }

    // 3. Built-in ANH / Obsidian extension syntax decorations (#tag, [[wikilink]], <!-- comment -->, ==mark==, [!CALLOUT])
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === 'code_block') return false;
      if (!node.isText || !node.text) return true;
      if (node.marks.some((mark) => mark.type.name === 'inlineCode' || mark.type.name === 'code')) {
        return true;
      }
      const text = node.text;

      // 3a. HTML comments: <!-- ... -->
      const commentRe = /<!--[\s\S]*?-->/g;
      for (const m of text.matchAll(commentRe)) {
        const from = pos + m.index;
        const to = from + m[0].length;
        signatureParts.push(`xc:${from}:${to}`);
        pmDecorations.push(Decoration.inline(from, to, { class: 'milkdown-ext-comment' }));
      }

      // 3b. Obsidian wikilinks / embeds: [[target]] / ![[embed]]
      const wikiRe = /!?\[\[[^\]\n]+\]\]/g;
      for (const m of text.matchAll(wikiRe)) {
        const from = pos + m.index;
        const to = from + m[0].length;
        signatureParts.push(`xw:${from}:${to}`);
        pmDecorations.push(Decoration.inline(from, to, { class: 'milkdown-ext-wikilink' }));
      }

      // 3c. ANH / Obsidian tags: #标签 (excluding pure hex color codes like #fff / #ff00aa)
      const tagRe = /(^|[\s([（【「『《,;，；。！？!?])(#[A-Za-z0-9_\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af/.-]+)/g;
      for (const m of text.matchAll(tagRe)) {
        const tag = m[2]!;
        if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(tag)) continue;
        const from = pos + m.index + m[1]!.length;
        const to = from + tag.length;
        signatureParts.push(`xt:${from}:${to}`);
        pmDecorations.push(Decoration.inline(from, to, { class: 'milkdown-ext-tag' }));
      }

      // 3d. Highlight syntax: ==highlight==
      const markRe = /==[^=\n]+==/g;
      for (const m of text.matchAll(markRe)) {
        const from = pos + m.index;
        const to = from + m[0].length;
        signatureParts.push(`xm:${from}:${to}`);
        pmDecorations.push(Decoration.inline(from, to, { class: 'milkdown-ext-mark' }));
      }

      // 3e. Obsidian Callout marker: [!NOTE], [!TIP], [!WARNING], etc.
      const calloutRe = /\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO|TODO|ABSTRACT|SUMMARY|SUCCESS|QUESTION|FAILURE|DANGER|BUG|EXAMPLE|QUOTE)\]/gi;
      for (const m of text.matchAll(calloutRe)) {
        const from = pos + m.index;
        const to = from + m[0].length;
        signatureParts.push(`xo:${from}:${to}`);
        pmDecorations.push(Decoration.inline(from, to, { class: 'milkdown-ext-callout-tag' }));
      }

      return true;
    });

    const signature = signatureParts.join('|');
    if (signature === this.lastDecorationSignature && this.lastDecorationDoc === view.state.doc) {
      return;
    }
    this.lastDecorationSignature = signature;
    this.lastDecorationDoc = view.state.doc;

    const decoSet = DecorationSet.create(view.state.doc, pmDecorations);
    view.dispatch(
      view.state.tr
        .setMeta(milkdownCodePluginKey, decoSet)
        .setMeta('addToHistory', false),
    );
  }

  private scheduleLocalImageResolve() {
    if (this.disposed) return;
    if (this.imageResolveTimer) clearTimeout(this.imageResolveTimer);
    this.imageResolveTimer = setTimeout(() => {
      this.imageResolveTimer = undefined;
      void this.resolveLocalImages();
    }, 60);
  }

  async resolveImageUrl(rawSrc: string): Promise<string> {
    if (!rawSrc || /^(?:https?:|data:|blob:|capacitor:|\/)/i.test(rawSrc)) {
      return rawSrc;
    }
    const file = this.getFile();
    const root = file.workspaceRoot;
    if (!root || this.disposed) return rawSrc;

    let currentDir = '';
    try {
      const rel = workspaceRelativePath(root, file.path);
      const slash = rel.lastIndexOf('/');
      currentDir = slash >= 0 ? rel.slice(0, slash) : '';
    } catch {
      return rawSrc;
    }

    let decoded = rawSrc;
    try {
      decoded = decodeURIComponent(rawSrc.split(/[?#]/)[0] ?? rawSrc);
    } catch {
      decoded = rawSrc.split(/[?#]/)[0] ?? rawSrc;
    }
    const normalized = decoded.replace(/\\/g, '/').replace(/^\.\//, '');
    const segments = [...(currentDir ? currentDir.split('/') : []), ...normalized.split('/')];
    const resolvedParts: string[] = [];
    for (const seg of segments) {
      if (!seg || seg === '.') continue;
      if (seg === '..') resolvedParts.pop();
      else resolvedParts.push(seg);
    }
    const targetRel = resolvedParts.join('/');
    if (!targetRel) return rawSrc;

    const cached = this.imageBlobUrls.get(targetRel);
    if (cached) return cached;

    try {
      const entry =
        (await resolveProjectEntry(root, targetRel)) ??
        (await resolveProjectEntry(root, normalized));
      if (this.disposed || !entry || entry.kind !== 'file') return rawSrc;
      const blob = await Fs.getBlob(entry);
      if (this.disposed) return rawSrc;
      const blobUrl = URL.createObjectURL(blob);
      this.imageBlobUrls.set(targetRel, blobUrl);
      return blobUrl;
    } catch {
      return rawSrc;
    }
  }

  private async resolveLocalImages() {
    const view = this.view;
    if (!view || this.disposed) return;

    const imgs = view.dom.querySelectorAll<HTMLImageElement>('img');
    for (const img of imgs) {
      const rawSrc = img.getAttribute('data-anh-raw-src') ?? img.getAttribute('src') ?? '';
      if (!rawSrc || /^(?:https?:|data:|blob:|capacitor:|\/)/i.test(rawSrc)) continue;
      if (!img.hasAttribute('data-anh-raw-src')) {
        img.setAttribute('data-anh-raw-src', rawSrc);
      }
      const resolved = await this.resolveImageUrl(rawSrc);
      if (!this.disposed && resolved && resolved !== rawSrc && img.src !== resolved) {
        img.src = resolved;
      }
    }
  }

  private applyExternalEdits(edits: readonly { range: vscode.Range; text: string }[]): boolean {
    if (this.isReadonly() || !edits.length) return false;
    const view = this.view;
    const map = this.ensurePosMap();

    // Fast path: single inline edit within ProseMirror preserves cursor & undo stack.
    if (view && map && edits.length === 1 && !edits[0]!.text.includes('\n')) {
      const edit = edits[0]!;
      const startOff = this.mdPositionToOffset(edit.range.start);
      const endOff = this.mdPositionToOffset(edit.range.end);
      const pmRange = mdRangeToPmRange(map, startOff, endOff);
      if (pmRange) {
        view.dispatch(view.state.tr.insertText(edit.text, pmRange.from, pmRange.to));
        return true;
      }
    }

    // General path: apply to shared Monaco model; workspace sync updates Milkdown view.
    const model = this.getModel();
    if (model.isDisposed()) return false;
    model.pushStackElement();
    model.pushEditOperations(
      null,
      edits.map((edit) => ({
        range: {
          startLineNumber: edit.range.start.line + 1,
          startColumn: edit.range.start.character + 1,
          endLineNumber: edit.range.end.line + 1,
          endColumn: edit.range.end.character + 1,
        },
        text: edit.text,
        forceMoveMarkers: true,
      })),
      () => null,
    );
    model.pushStackElement();
    return true;
  }

  private revealRange(range: vscode.Range) {
    const view = this.view;
    const map = this.ensurePosMap();
    if (!view || !map) return;
    const startOff = this.mdPositionToOffset(range.start);
    const pmPos = mdOffsetToPmPos(map, startOff);
    if (pmPos === undefined) return;
    const clamped = Math.max(0, Math.min(pmPos, view.state.doc.content.size));
    try {
      const domPos = view.domAtPos(clamped);
      const target =
        domPos.node instanceof Element ? domPos.node : domPos.node.parentElement;
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // Fallback: ignore if DOM node is detached
    }
  }

  // ---- Hover ----

  setHoverCardEntered(entered: boolean) {
    this.hoverOverCard = entered;
    if (entered) {
      if (this.hoverCloseTimer) {
        clearTimeout(this.hoverCloseTimer);
        this.hoverCloseTimer = undefined;
      }
    } else {
      this.scheduleHoverClose();
    }
  }

  hideHover() {
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = undefined;
    }
    if (this.hoverCloseTimer) {
      clearTimeout(this.hoverCloseTimer);
      this.hoverCloseTimer = undefined;
    }
    this.hoverCancel?.cancel();
    this.hoverCancel?.dispose();
    this.hoverCancel = null;
    this.hoverState.visible = false;
    this.hoverState.contents = [];
  }

  private scheduleHoverClose() {
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = undefined;
    }
    if (this.hoverCloseTimer) clearTimeout(this.hoverCloseTimer);
    this.hoverCloseTimer = setTimeout(() => {
      this.hoverCloseTimer = undefined;
      if (!this.hoverOverCard) {
        this.hideHover();
      }
    }, 180);
  }

  private handleMouseMove(view: EditorView, event: MouseEvent) {
    if (this.disposed || this.completionState.visible) return;
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    const clientX = event.clientX;
    const clientY = event.clientY;
    this.hoverTimer = setTimeout(() => {
      this.hoverTimer = undefined;
      void this.triggerHoverAt(view, clientX, clientY);
    }, 240);
  }

  private async triggerHoverAt(view: EditorView, clientX: number, clientY: number) {
    if (this.disposed || this.view !== view) return;
    const coords = view.posAtCoords({ left: clientX, top: clientY });
    if (!coords) {
      if (!this.hoverOverCard) this.hideHover();
      return;
    }
    const map = this.ensurePosMap();
    if (!map) return;
    const mdOffset = pmPosToMdOffset(map, coords.pos);
    const position = this.mdOffsetToPosition(mdOffset);
    const doc = this.getDocument();

    this.hoverCancel?.cancel();
    this.hoverCancel?.dispose();
    const cancel = new CancellationTokenSource();
    this.hoverCancel = cancel;

    const contents: vscode.MarkdownString[] = [];

    // 1. Diagnostics at position
    for (const diag of getDiagnostics(doc.uri)) {
      if (rangeContainsPosition(diag.range, position)) {
        const prefix = diag.source ? `[${diag.source}] ` : '';
        const md = new MarkdownString(
          `**${severityBadge(diag.severity)}** ${prefix}${diag.message}`,
        );
        contents.push(md);
      }
    }

    // 2. Decoration hoverMessage at position
    for (const { type, ranges } of this.decorations.values()) {
      if (type.disposed) continue;
      for (const value of ranges) {
        if (!('range' in value) || !value.hoverMessage) continue;
        if (!rangeContainsPosition(value.range, position)) continue;
        const list = Array.isArray(value.hoverMessage)
          ? value.hoverMessage
          : [value.hoverMessage];
        for (const entry of list) {
          const prepared = await prepareCodeMarkdownImages(
            markedStringMarkdown(entry),
            () => !this.disposed && !cancel.token.isCancellationRequested,
          );
          if (cancel.token.isCancellationRequested) return;
          contents.push(prepared);
        }
      }
    }

    // 3. Registered HoverProviders (ANH role cards, etc.)
    let providerHovers = await queryCodeHovers(doc, position, cancel.token);
    if (!providerHovers.length && coords.pos > 1 && !cancel.token.isCancellationRequested) {
      const prevPos = this.mdOffsetToPosition(pmPosToMdOffset(map, coords.pos - 1));
      providerHovers = await queryCodeHovers(doc, prevPos, cancel.token);
    }
    if (this.disposed || cancel.token.isCancellationRequested) return;
    for (const hover of providerHovers) {
      contents.push(...hover.contents);
    }

    if (!contents.length) {
      if (!this.hoverOverCard) this.hideHover();
      return;
    }

    const posCoords = view.coordsAtPos(coords.pos);
    this.hoverState.x = posCoords.left;
    this.hoverState.top = posCoords.top;
    this.hoverState.bottom = posCoords.bottom;
    this.hoverState.contents = contents;
    this.hoverState.visible = true;
  }

  private async jumpToDefinitionOrLink(pmPos: number) {
    const map = this.ensurePosMap();
    if (!map) return;
    const doc = this.getDocument();
    const position = this.mdOffsetToPosition(pmPosToMdOffset(map, pmPos));
    const fallbackPosition =
      pmPos > 1 ? this.mdOffsetToPosition(pmPosToMdOffset(map, pmPos - 1)) : undefined;

    const cancel = new CancellationTokenSource();
    try {
      // 1. DefinitionProvider (roles, Obsidian wikilinks, symbols)
      let defs = await queryCodeDefinitions(doc, position, cancel.token);
      if (!defs.length && fallbackPosition) {
        defs = await queryCodeDefinitions(doc, fallbackPosition, cancel.token);
      }
      const first = defs[0];
      if (first) {
        const uri = 'targetUri' in first ? first.targetUri : first.uri;
        const range =
          'targetRange' in first ? first.targetSelectionRange ?? first.targetRange : first.range;
        const targetDoc = await codeWorkspace.openTextDocument(uri);
        await codeWindow.showTextDocument(targetDoc, {
          selection: new Selection(range.start, range.end),
        });
        return;
      }

      // 2. DocumentLinkProvider (Obsidian [[wikilinks]], local/external links)
      const links = await queryCodeDocumentLinks(doc, cancel.token);
      const matchedLink = links.find(
        (link) =>
          rangeContainsPosition(link.range, position) ||
          (fallbackPosition !== undefined && rangeContainsPosition(link.range, fallbackPosition)),
      );
      if (matchedLink?.target) {
        await codeCommands.executeCommand('vscode.open', matchedLink.target);
      }
    } catch (error) {
      console.warn('[MilkdownCodeBridge] definition/link jump failed', error);
    } finally {
      cancel.dispose();
    }
  }

  private async showReferencesAt(pmPos: number) {
    const map = this.ensurePosMap();
    if (!map) return;
    const doc = this.getDocument();
    const position = this.mdOffsetToPosition(pmPosToMdOffset(map, pmPos));
    const cancel = new CancellationTokenSource();
    try {
      let refs = await queryCodeReferences(doc, position, cancel.token, true);
      if (!refs.length && pmPos > 1) {
        const prevPos = this.mdOffsetToPosition(pmPosToMdOffset(map, pmPos - 1));
        refs = await queryCodeReferences(doc, prevPos, cancel.token, true);
      }
      if (refs.length) {
        await codeCommands.executeCommand('editor.action.showReferences', doc.uri, position, refs);
      }
    } catch (error) {
      console.warn('[MilkdownCodeBridge] show references failed', error);
    } finally {
      cancel.dispose();
    }
  }

  private async handleCtrlClick(view: EditorView, event: MouseEvent) {
    const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!coords) return;
    await this.jumpToDefinitionOrLink(coords.pos);
  }

  // ---- Completions ----

  hideCompletion() {
    if (this.completionTimer) {
      clearTimeout(this.completionTimer);
      this.completionTimer = undefined;
    }
    this.completionCancel?.cancel();
    this.completionCancel?.dispose();
    this.completionCancel = null;
    this.resolveCancel?.cancel();
    this.resolveCancel?.dispose();
    this.resolveCancel = null;
    this.completionState.visible = false;
    this.completionState.items = [];
    this.completionState.activeIndex = 0;
    this.completionState.activeDoc = undefined;
  }

  private handleKeyDown(view: EditorView, event: KeyboardEvent): boolean {
    // F12: Go to Definition / Link; Shift+F12: Find References (works even in readonly mode)
    if (event.key === 'F12' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (event.shiftKey) {
        void this.showReferencesAt(view.state.selection.head);
      } else {
        void this.jumpToDefinitionOrLink(view.state.selection.head);
      }
      return true;
    }

    if (this.isReadonly()) return false;

    // Ctrl+Space triggers completion manually.
    if ((event.ctrlKey || event.metaKey) && event.code === 'Space' && !event.altKey) {
      event.preventDefault();
      void this.triggerCompletion(CompletionTriggerKind.Invoke);
      return true;
    }

    if (event.key === 'Escape') {
      if (this.completionState.visible) {
        event.preventDefault();
        this.hideCompletion();
        return true;
      }
      if (this.hoverState.visible) {
        this.hideHover();
      }
      return false;
    }

    if (!this.completionState.visible || !this.completionState.items.length) {
      return false;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selectCompletionIndex(
        (this.completionState.activeIndex + 1) % this.completionState.items.length,
      );
      return true;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      const len = this.completionState.items.length;
      this.selectCompletionIndex((this.completionState.activeIndex - 1 + len) % len);
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      void this.acceptCompletion(this.completionState.activeIndex);
      return true;
    }

    void view;
    return false;
  }

  private handleDocChangedForCompletion(
    view: EditorView,
    prevState: EditorView['state'],
    fromComposition = false,
  ) {
    if (this.isReadonly()) return;
    const { from, empty } = view.state.selection;
    if (!empty || from <= 1) {
      if (this.completionState.visible) this.hideCompletion();
      return;
    }
    const prevChar = view.state.doc.textBetween(Math.max(0, from - 1), from, '\n', '\n');
    const shrank = view.state.doc.content.size < prevState.doc.content.size;
    if (shrank && !fromComposition) {
      // Distinguish pure Backspace deletion from IME/text replacement (e.g. "shi" -> "示" shrinks doc size).
      const prevAtSamePos =
        from <= prevState.doc.content.size
          ? prevState.doc.textBetween(Math.max(0, from - 1), from, '\n', '\n')
          : '';
      const isPureDeletion = prevAtSamePos === prevChar;
      if (isPureDeletion) {
        if (this.completionState.visible) {
          this.scheduleCompletion(CompletionTriggerKind.Invoke);
        }
        return;
      }
    }
    if (!prevChar || /\s/.test(prevChar)) {
      this.hideCompletion();
      return;
    }
    const triggers = getCodeCompletionTriggerCharacters(this.getDocument());
    if (triggers.has(prevChar)) {
      this.scheduleCompletion(CompletionTriggerKind.TriggerCharacter, prevChar);
    } else if (/[\p{L}\p{N}_]/u.test(prevChar)) {
      this.scheduleCompletion(CompletionTriggerKind.Invoke);
    }
  }

  private scheduleCompletion(triggerKind: vscode.CompletionTriggerKind, triggerCharacter?: string) {
    if (this.completionTimer) clearTimeout(this.completionTimer);
    this.completionTimer = setTimeout(() => {
      this.completionTimer = undefined;
      void this.triggerCompletion(triggerKind, triggerCharacter);
    }, 80);
  }

  async triggerCompletion(
    triggerKind: vscode.CompletionTriggerKind,
    triggerCharacter?: string,
  ) {
    const view = this.view;
    if (!view || this.disposed || this.isReadonly()) return;
    const map = this.ensurePosMap();
    if (!map) return;

    const { head } = view.state.selection;
    const mdOffset = pmPosToMdOffset(map, head);
    const position = this.mdOffsetToPosition(mdOffset);
    const doc = this.getDocument();

    this.completionCancel?.cancel();
    this.completionCancel?.dispose();
    const cancel = new CancellationTokenSource();
    this.completionCancel = cancel;

    const { items } = await queryCodeCompletions(
      doc,
      position,
      { triggerKind, triggerCharacter },
      cancel.token,
    );
    if (this.disposed || cancel.token.isCancellationRequested) return;
    if (!items.length) {
      this.hideCompletion();
      return;
    }

    const maxItems = 40;
    const entries: MilkdownCompletionEntry[] = items.slice(0, maxItems).map((entry, index) => {
      const label = typeof entry.item.label === 'string' ? entry.item.label : entry.item.label.label;
      return {
        id: `${index}-${label}`,
        label,
        ...(entry.item.detail ? { detail: entry.item.detail } : {}),
        kind: entry.item.kind ?? 0,
        ...(entry.item.documentation !== undefined ? { documentation: entry.item.documentation } : {}),
        raw: entry,
      };
    });

    const coords = view.coordsAtPos(head);
    this.hideHover();
    this.completionTriggerLine = position.line;
    this.completionTriggerChar = position.character;
    this.completionState.x = coords.left;
    this.completionState.top = coords.top;
    this.completionState.bottom = coords.bottom;
    this.completionState.items = entries;
    this.completionState.activeIndex = 0;
    this.completionState.visible = true;
    void this.resolveActiveCompletionDoc(0);
  }

  selectCompletionIndex(index: number) {
    if (index < 0 || index >= this.completionState.items.length) return;
    this.completionState.activeIndex = index;
    void this.resolveActiveCompletionDoc(index);
  }

  private async resolveActiveCompletionDoc(index: number) {
    const entry = this.completionState.items[index];
    if (!entry) {
      this.completionState.activeDoc = undefined;
      return;
    }
    this.completionState.activeDoc = entry.documentation;
    this.resolveCancel?.cancel();
    this.resolveCancel?.dispose();
    const cancel = new CancellationTokenSource();
    this.resolveCancel = cancel;
    try {
      const resolved = await entry.raw.resolve(cancel.token);
      if (this.disposed || cancel.token.isCancellationRequested) return;
      if (this.completionState.items[this.completionState.activeIndex] !== entry) return;
      if (resolved.detail) entry.detail = resolved.detail;
      if (resolved.documentation !== undefined) {
        const doc =
          typeof resolved.documentation === 'string'
            ? resolved.documentation
            : await prepareCodeMarkdownImages(
                resolved.documentation,
                () => !this.disposed && !cancel.token.isCancellationRequested,
              );
        if (!cancel.token.isCancellationRequested) {
          entry.documentation = doc;
          this.completionState.activeDoc = doc;
        }
      }
    } catch {
      // ignore resolve errors
    }
  }

  async acceptCompletion(index: number) {
    const entry = this.completionState.items[index];
    const view = this.view;
    if (!entry || !view || this.disposed || this.isReadonly()) {
      this.hideCompletion();
      return;
    }
    const item = entry.raw.item;
    const insertRaw =
      item.textEdit?.newText ??
      (item.insertText instanceof SnippetString
        ? expandSnippetText(item.insertText.value)
        : typeof item.insertText === 'string'
          ? item.insertText
          : item.insertText
            ? expandSnippetText((item.insertText as vscode.SnippetString).value)
            : typeof item.label === 'string'
              ? item.label
              : item.label.label);

    const map = this.ensurePosMap();
    const { head } = view.state.selection;
    const $head = view.state.doc.resolve(head);
    const blockStart = $head.start();
    let pmFrom = head;
    let pmTo = head;

    const sourceRange = item.textEdit?.range ?? item.range;
    if (sourceRange) {
      const targetRange = 'inserting' in sourceRange ? sourceRange.inserting : sourceRange;
      const isCursorAnchoredSameLine =
        targetRange.start.line === targetRange.end.line &&
        targetRange.end.line === this.completionTriggerLine &&
        targetRange.end.character === this.completionTriggerChar;
      if (isCursorAnchoredSameLine) {
        const removeLen = Math.max(0, targetRange.end.character - targetRange.start.character);
        pmTo = head;
        pmFrom = Math.max(blockStart, head - removeLen);
      } else if (map) {
        const startOff = this.mdPositionToOffset(targetRange.start);
        const endOff = this.mdPositionToOffset(targetRange.end);
        const mapped = mdRangeToPmRange(map, startOff, endOff);
        if (mapped) {
          pmFrom = mapped.from;
          pmTo = mapped.to;
        }
      }
    }

    this.hideCompletion();
    this.composing = false;
    this.focusState.composing = false;
    this.pendingCompletionAfterComposition = false;
    this.suppressCompletionFromOwnAccept = true;
    // Focus BEFORE dispatching so ProseMirror synchronously pushes the new caret to the DOM selection
    // (otherwise focusing after dispatch on touch taps restores the browser's stale pre-insert caret).
    view.focus();
    const tr = view.state.tr.insertText(insertRaw, pmFrom, pmTo);
    const nextCaret = Math.max(0, Math.min(tr.doc.content.size, pmFrom + insertRaw.length));
    tr.setSelection(TextSelection.create(tr.doc, nextCaret));
    tr.scrollIntoView();
    view.dispatch(tr);
    view.focus();

    if (item.command) {
      try {
        await entry.raw.executeCommand(item.command.command, ...(item.command.arguments ?? []));
      } catch (error) {
        console.warn('[MilkdownCodeBridge] completion command failed', error);
      }
    }
  }

  dispose() {
    this.disposed = true;
    if (this.decoScheduleTimer) clearTimeout(this.decoScheduleTimer);
    if (this.imageResolveTimer) clearTimeout(this.imageResolveTimer);
    if (this.postCompositionTimer) clearTimeout(this.postCompositionTimer);
    for (const url of this.imageBlobUrls.values()) {
      URL.revokeObjectURL(url);
    }
    this.imageBlobUrls.clear();
    this.hideHover();
    this.hideCompletion();
    this.diagSubscription?.dispose();
    this.diagSubscription = null;
    this.modelChangeSub?.dispose();
    this.modelChangeSub = null;
    this.clearDecorations();
    this.editorHandle?.dispose();
    this.editorHandle = null;
    this.view = null;
  }
}
