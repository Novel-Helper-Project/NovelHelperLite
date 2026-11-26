import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { DecorationRangeBehavior, ThemeColor } from '@anh/compat-core';
import {
  captureMarkdownResourceScope,
  markedStringMarkdown,
  maskCodeMarkdownImages,
  prepareCodeMarkdownImages,
} from './codeMarkdownResources';

let nextType = 0;
export type DecorationInput = readonly vscode.Range[] | readonly vscode.DecorationOptions[];
const cssKeys: Record<string, string> = {
  color: 'color',
  backgroundColor: 'background-color',
  fontStyle: 'font-style',
  fontWeight: 'font-weight',
  textDecoration: 'text-decoration',
  border: 'border',
  borderColor: 'border-color',
  borderRadius: 'border-radius',
  borderSpacing: 'border-spacing',
  borderStyle: 'border-style',
  borderWidth: 'border-width',
  cursor: 'cursor',
  letterSpacing: 'letter-spacing',
  opacity: 'opacity',
  outline: 'outline',
  outlineColor: 'outline-color',
  outlineStyle: 'outline-style',
  outlineWidth: 'outline-width',
  margin: 'margin',
  padding: 'padding',
  width: 'width',
  height: 'height',
  backgroundSize: 'background-size',
  backgroundRepeat: 'background-repeat',
  backgroundPosition: 'background-position',
};
export function decorationCSS(value: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!value || typeof value !== 'object') return result;
  for (const [key, val] of Object.entries(value)) {
    if (!cssKeys[key] || val === undefined) continue;
    result[cssKeys[key]] =
      typeof val === 'object' && val && 'id' in val
        ? `var(--vscode-${String(val.id)
            .replace(/[^\w.-]/g, '')
            .replace(/\./g, '-')})`
        : String(val);
  }
  return result;
}
function colorValue(value: string | vscode.ThemeColor | undefined) {
  return typeof value === 'string'
    ? value
    : value
      ? `var(--vscode-${value.id.replace(/\./g, '-')})`
      : undefined;
}
function safeIcon(value: string | vscode.Uri | undefined): string | undefined {
  const url = value?.toString();
  if (!url || !/^(https?:|data:image\/|blob:|capacitor:|\/)/i.test(url)) return undefined;
  return `url(${JSON.stringify(url).replace(/</g, '\\3c ')})`;
}

/** A decoration type owns its CSS and ranges in every attached editor. */
export class CodeDecorationType {
  readonly key = `anh-code-deco-${++nextType}`;
  private style?: HTMLStyleElement;
  private bindings = new Set<() => void>();
  private nextVariant = 0;
  private variants = new Map<string, string>();
  disposed = false;
  constructor(readonly options: vscode.DecorationRenderOptions) {}
  private addRule(selector: string, options: unknown, content = false, icon?: string) {
    if (typeof document === 'undefined') return;
    this.style ??= document.createElement('style');
    if (!this.style.parentNode) document.head.appendChild(this.style);
    const declaration = document.createElement('span').style;
    for (const [property, value] of Object.entries(decorationCSS(options)))
      declaration.setProperty(property, value, 'important');
    if (content && options && typeof options === 'object' && 'contentText' in options)
      declaration.setProperty('content', JSON.stringify(String(options.contentText)));
    if (icon) declaration.setProperty('background-image', icon);
    // CSSStyleDeclaration serializes/rejects invalid values; no raw role data enters a stylesheet.
    this.style.appendChild(document.createTextNode(`${selector}{${declaration.cssText}}`));
  }
  renderOptions(
    overrides?: vscode.DecorationInstanceRenderOptions,
  ): monaco.editor.IModelDecorationOptions {
    const signature = JSON.stringify(overrides ?? {});
    let name = this.variants.get(signature);
    if (!name) {
      name = `${this.key}-${++this.nextVariant}`;
      this.variants.set(signature, name);
      const base = { ...this.options, ...overrides };
      for (const [theme, milkdownTheme, options] of [
        ['', '', base],
        ['.vs', '.theme-light', { ...base, ...this.options.light, ...overrides?.light }],
        ['.vs-dark', '.theme-dark', { ...base, ...this.options.dark, ...overrides?.dark }],
        ['.hc-black', '.theme-dark', { ...base, ...this.options.dark, ...overrides?.dark }],
      ] as const) {
        this.addRule(`.monaco-editor${theme} .${name}`, options);
        this.addRule(`.milkdown-code-host${milkdownTheme} .${name}`, options);
        if (base.isWholeLine) {
          const textOpts = {
            color: options.color,
            fontStyle: options.fontStyle,
            fontWeight: options.fontWeight,
            textDecoration: options.textDecoration,
            letterSpacing: options.letterSpacing,
          };
          this.addRule(`.monaco-editor${theme} .${name}-text`, textOpts);
          this.addRule(`.milkdown-code-host${milkdownTheme} .${name}-text`, textOpts);
        }
        this.addRule(`.monaco-editor${theme} .${name}-before::before`, options.before, true);
        this.addRule(`.milkdown-code-host${milkdownTheme} .${name}-before::before`, options.before, true);
        this.addRule(`.monaco-editor${theme} .${name}-after::after`, options.after, true);
        this.addRule(`.milkdown-code-host${milkdownTheme} .${name}-after::after`, options.after, true);
      }
      for (const [theme, milkdownTheme, options] of [
        ['', '', this.options],
        ['.vs', '.theme-light', { ...this.options, ...this.options.light }],
        ['.vs-dark', '.theme-dark', { ...this.options, ...this.options.dark }],
        ['.hc-black', '.theme-dark', { ...this.options, ...this.options.dark }],
      ] as const) {
        const icon = safeIcon(options.gutterIconPath);
        if (icon) {
          const glyphOpts = {
            width: '100%',
            height: '100%',
            backgroundSize: this.options.gutterIconSize ?? 'contain',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center',
          };
          this.addRule(`.monaco-editor${theme} .${name}-glyph`, glyphOpts, false, icon);
          this.addRule(`.milkdown-code-host${milkdownTheme} .${name}-glyph`, glyphOpts, false, icon);
        }
      }
    }
    const base = { ...this.options, ...overrides };
    return {
      ...(base.isWholeLine
        ? { className: name, inlineClassName: `${name}-text`, isWholeLine: true }
        : { inlineClassName: name }),
      inlineClassNameAffectsLetterSpacing: !!base.letterSpacing,
      stickiness: Number(base.rangeBehavior ?? DecorationRangeBehavior.OpenOpen),
      ...(base.before || base.light?.before || base.dark?.before
        ? { beforeContentClassName: `${name}-before` }
        : {}),
      ...(base.after || base.light?.after || base.dark?.after
        ? { afterContentClassName: `${name}-after` }
        : {}),
      ...(base.gutterIconPath ||
      this.options.light?.gutterIconPath ||
      this.options.dark?.gutterIconPath
        ? { glyphMarginClassName: `${name}-glyph` }
        : {}),
      ...(base.overviewRulerColor ||
      this.options.light?.overviewRulerColor ||
      this.options.dark?.overviewRulerColor
        ? {
            overviewRuler: {
              color: colorValue(
                this.options.light?.overviewRulerColor ??
                  base.overviewRulerColor ??
                  this.options.dark?.overviewRulerColor,
              )!,
              ...(this.options.dark?.overviewRulerColor
                ? { darkColor: colorValue(this.options.dark.overviewRulerColor)! }
                : {}),
              position: base.overviewRulerLane ?? 7,
            },
          }
        : {}),
    };
  }
  bind(clear: () => void) {
    this.bindings.add(clear);
    return () => {
      this.bindings.delete(clear);
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const clear of [...this.bindings]) clear();
    this.bindings.clear();
    this.variants.clear();
    this.style?.remove();
  }
}
export function createTextEditorDecorationType(options: vscode.DecorationRenderOptions) {
  return new CodeDecorationType(options);
}
export function toMonacoRange(range: Pick<vscode.Range, 'start' | 'end'>) {
  return new monaco.Range(
    range.start.line + 1,
    range.start.character + 1,
    range.end.line + 1,
    range.end.character + 1,
  );
}
export class CodeEditorDecorations {
  private bindings = new Map<
    CodeDecorationType,
    {
      collection: monaco.editor.IEditorDecorationsCollection;
      unbind: () => void;
      revision: number;
      glyph: boolean;
    }
  >();
  private glyphOwned = false;
  private syncGlyphMargin() {
    const glyph = [...this.bindings.values()].some((binding) => binding.glyph);
    if (glyph && !this.editor.getOption(monaco.editor.EditorOption.glyphMargin)) {
      this.editor.updateOptions({ glyphMargin: true });
      this.glyphOwned = true;
    } else if (!glyph && this.glyphOwned) {
      this.editor.updateOptions({ glyphMargin: false });
      this.glyphOwned = false;
    }
  }
  private readonly modelChange: monaco.IDisposable;
  constructor(private readonly editor: monaco.editor.IStandaloneCodeEditor) {
    this.modelChange = editor.onDidChangeModel(() => this.clear());
  }
  setDecorations(type: CodeDecorationType, ranges: DecorationInput) {
    if (type.disposed) throw new Error('Decoration type has been disposed');
    let binding = this.bindings.get(type);
    if (!binding) {
      const collection = this.editor.createDecorationsCollection();
      binding = {
        collection,
        revision: 0,
        glyph: false,
        unbind: type.bind(() => {
          collection.clear();
          this.bindings.delete(type);
          this.syncGlyphMargin();
        }),
      };
      this.bindings.set(type, binding);
    }
    const revision = ++binding.revision;
    const values = ranges.map((value) => {
      const item = 'range' in value ? value : undefined;
      const hover = item?.hoverMessage;
      return {
        range: toMonacoRange(item?.range ?? (value as vscode.Range)),
        options: {
          ...type.renderOptions(item?.renderOptions),
          // Hover remains untrusted unless the caller explicitly opts in, like Code.
          hoverMessage:
            hover == null
              ? null
              : (Array.isArray(hover) ? hover : [hover]).map((value) =>
                  typeof value === 'string'
                    ? { value }
                    : 'language' in value
                      ? { value: markedStringMarkdown(value).value }
                      : maskCodeMarkdownImages(value),
                ),
        },
      };
    });
    binding.glyph = values.some((value) => !!value.options.glyphMarginClassName);
    this.syncGlyphMargin();
    binding.collection.set(values);
    if (!values.some((value) => value.options.hoverMessage?.some((hover) => 'uris' in hover)))
      return;
    const target = binding,
      model = this.editor.getModel(),
      version = model?.getVersionId();
    const scope = captureMarkdownResourceScope();
    const alive = () =>
      this.bindings.get(type) === target &&
      target.revision === revision &&
      !type.disposed &&
      this.editor.getModel() === model &&
      !model?.isDisposed() &&
      model?.getVersionId() === version &&
      scope();
    void Promise.all(
      values.map(async (value) => ({
        ...value,
        options: {
          ...value.options,
          hoverMessage: value.options.hoverMessage
            ? await Promise.all(
                value.options.hoverMessage.map((hover) =>
                  'uris' in hover
                    ? prepareCodeMarkdownImages(hover as vscode.MarkdownString, alive)
                    : Promise.resolve(hover),
                ),
              )
            : null,
        },
      })),
    ).then((prepared) => {
      if (alive()) target.collection.set(prepared);
    });
  }
  clear() {
    for (const { collection, unbind } of this.bindings.values()) {
      collection.clear();
      unbind();
    }
    this.bindings.clear();
    this.syncGlyphMargin();
  }
  dispose() {
    this.clear();
    this.modelChange.dispose();
  }
}
export { ThemeColor };
