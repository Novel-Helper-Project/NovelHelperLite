import * as monaco from 'monaco-editor';
import {
  JSON5_LANGUAGE_CONFIGURATION,
  JSON5_LANGUAGE_ID,
  JSON5_MONARCH_LANGUAGE,
  type PortableCompletionItem,
  type PortableDiagnostic,
  type PortableDocumentSymbol,
  type PortableHover,
  type PortableJson5Settings,
  type PortableMarkedString,
  type PortableMarkupContent,
  type PortablePosition,
  type PortableRange,
  type PortableSchemaConfiguration,
  type PortableSelectionRange,
  type PortableTextEdit,
} from 'better-json5/portable';
import { callExtHost } from 'src/host/mainThreadHost';
import { useWorkspaceStore } from 'src/stores/workspace';
import { codeConfiguration } from './codeConfiguration';
import { commands } from './codeApi';
import {
  BUILTIN_ANH_JSON5_SCHEMAS,
  JSON5_EXTENSIONS,
} from './monacoLanguageUtils';

export { BUILTIN_ANH_JSON5_SCHEMAS, JSON5_EXTENSIONS, JSON_EXTENSIONS } from './monacoLanguageUtils';
export const JSON5_MARKER_OWNER = 'better-json5';

const VALIDATION_DEBOUNCE_MS = 220;

let registered = false;
let configuredOnce = false;
let configSyncPromise: Promise<void> | null = null;
let formatEnabled = true;
let validateEnabled = true;

const modelDisposables = new Map<string, monaco.IDisposable[]>();
const validationTimers = new Map<string, ReturnType<typeof setTimeout>>();

function toLspPosition(position: monaco.IPosition): PortablePosition {
  return {
    line: Math.max(0, position.lineNumber - 1),
    character: Math.max(0, position.column - 1),
  };
}

function toLspRange(range: monaco.IRange): PortableRange {
  return {
    start: { line: Math.max(0, range.startLineNumber - 1), character: Math.max(0, range.startColumn - 1) },
    end: { line: Math.max(0, range.endLineNumber - 1), character: Math.max(0, range.endColumn - 1) },
  };
}

function fromLspRange(range: PortableRange): monaco.IRange {
  return {
    startLineNumber: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLineNumber: range.end.line + 1,
    endColumn: range.end.character + 1,
  };
}

function fromLspTextEdit(edit: PortableTextEdit): monaco.languages.TextEdit {
  return {
    range: fromLspRange(edit.range),
    text: edit.newText,
  };
}

function mapDiagnosticSeverity(severity?: number): monaco.MarkerSeverity {
  switch (severity) {
    case 1:
      return monaco.MarkerSeverity.Error;
    case 2:
      return monaco.MarkerSeverity.Warning;
    case 3:
      return monaco.MarkerSeverity.Info;
    case 4:
      return monaco.MarkerSeverity.Hint;
    default:
      return monaco.MarkerSeverity.Error;
  }
}

function mapCompletionItemKind(kind?: number): monaco.languages.CompletionItemKind {
  switch (kind) {
    case 1:
      return monaco.languages.CompletionItemKind.Text;
    case 2:
      return monaco.languages.CompletionItemKind.Method;
    case 3:
      return monaco.languages.CompletionItemKind.Function;
    case 4:
      return monaco.languages.CompletionItemKind.Constructor;
    case 5:
      return monaco.languages.CompletionItemKind.Field;
    case 6:
      return monaco.languages.CompletionItemKind.Variable;
    case 7:
      return monaco.languages.CompletionItemKind.Class;
    case 8:
      return monaco.languages.CompletionItemKind.Interface;
    case 9:
      return monaco.languages.CompletionItemKind.Module;
    case 10:
      return monaco.languages.CompletionItemKind.Property;
    case 11:
      return monaco.languages.CompletionItemKind.Unit;
    case 12:
      return monaco.languages.CompletionItemKind.Value;
    case 13:
      return monaco.languages.CompletionItemKind.Enum;
    case 14:
      return monaco.languages.CompletionItemKind.Keyword;
    case 15:
      return monaco.languages.CompletionItemKind.Snippet;
    case 16:
      return monaco.languages.CompletionItemKind.Color;
    case 17:
      return monaco.languages.CompletionItemKind.File;
    case 18:
      return monaco.languages.CompletionItemKind.Reference;
    case 19:
      return monaco.languages.CompletionItemKind.Folder;
    case 20:
      return monaco.languages.CompletionItemKind.EnumMember;
    case 21:
      return monaco.languages.CompletionItemKind.Constant;
    default:
      return monaco.languages.CompletionItemKind.Property;
  }
}

function mapSymbolKind(kind: number): monaco.languages.SymbolKind {
  // LSP SymbolKind is 1-based; Monaco SymbolKind is 0-based with matching order.
  const index = Math.max(0, kind - 1);
  return index as monaco.languages.SymbolKind;
}

function mapDocumentation(
  doc: PortableCompletionItem['documentation'],
): string | monaco.IMarkdownString | undefined {
  if (!doc) return undefined;
  if (typeof doc === 'string') return doc;
  return doc.kind === 'markdown' ? { value: doc.value, isTrusted: false } : doc.value;
}

function mapHoverContents(contents: PortableHover['contents']): monaco.IMarkdownString[] {
  const toMarkdown = (item: PortableMarkupContent | PortableMarkedString): monaco.IMarkdownString => {
    if (typeof item === 'string') return { value: item };
    if ('kind' in item) return { value: item.value };
    return { value: `\`\`\`${item.language}\n${item.value}\n\`\`\`` };
  };
  if (Array.isArray(contents)) return contents.map(toMarkdown);
  return [toMarkdown(contents)];
}

function mapDocumentSymbol(symbol: PortableDocumentSymbol): monaco.languages.DocumentSymbol {
  return {
    name: symbol.name,
    detail: symbol.detail ?? '',
    kind: mapSymbolKind(symbol.kind),
    tags: [],
    range: fromLspRange(symbol.range),
    selectionRange: fromLspRange(symbol.selectionRange),
    ...(symbol.children?.length
      ? { children: symbol.children.map(mapDocumentSymbol) }
      : {}),
  };
}

function mapSelectionRange(
  range: PortableSelectionRange,
): monaco.languages.SelectionRange[] {
  const result: monaco.languages.SelectionRange[] = [];
  let cursor: PortableSelectionRange | undefined = range;
  while (cursor) {
    result.push({ range: fromLspRange(cursor.range) });
    cursor = cursor.parent;
  }
  return result;
}

function resolveLogicalDocumentUri(model: monaco.editor.ITextModel): string {
  const rawUri = model.uri.toString();
  const match = /^inmemory:\/\/anh\/document\/(\d+)$/i.exec(rawUri);
  if (match) {
    const uid = Number(match[1]);
    try {
      const workspace = useWorkspaceStore();
      const openFile = workspace.state.openFiles.find((file) => file.uid === uid);
      if (openFile?.path) {
        const normalized = openFile.path.replace(/\\/gu, '/').replace(/^\/+/, '');
        const encoded = normalized
          .split('/')
          .map((segment) => encodeURIComponent(segment))
          .join('/');
        return `file:///${encoded}`;
      }
    } catch {
      // Pinia store may not be mounted in isolated unit tests.
    }
  }
  return rawUri;
}

function readJson5SettingsFromConfiguration(): PortableJson5Settings & {
  schemaDownloadEnable?: boolean;
} {
  const cfg = codeConfiguration.getConfiguration('json5');
  validateEnabled = cfg.get<boolean>('validate.enable', true) !== false;
  formatEnabled = cfg.get<boolean>('format.enable', true) !== false;

  const userSchemasRaw = cfg.get<unknown>('schemas', []);
  const schemas: PortableSchemaConfiguration[] = [...BUILTIN_ANH_JSON5_SCHEMAS];
  if (Array.isArray(userSchemasRaw)) {
    userSchemasRaw.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object') return;
      const item = entry as {
        url?: unknown;
        fileMatch?: unknown;
        schema?: unknown;
        folderUri?: unknown;
      };
      const fileMatch = Array.isArray(item.fileMatch)
        ? item.fileMatch.filter((v): v is string => typeof v === 'string')
        : undefined;
      const schemaObj =
        item.schema && typeof item.schema === 'object'
          ? (item.schema as Record<string, unknown>)
          : undefined;
      const uri =
        typeof item.url === 'string' && item.url.trim()
          ? item.url.trim()
          : schemaObj
            ? `anh://schemas/user-custom/${index}`
            : '';
      if (!uri) return;
      schemas.push({
        uri,
        ...(fileMatch ? { fileMatch } : {}),
        ...(schemaObj ? { schema: schemaObj } : {}),
        ...(typeof item.folderUri === 'string' ? { folderUri: item.folderUri } : {}),
      });
    });
  }

  const keyQuotes = cfg.get<PortableJson5Settings['keyQuotes']>('format.keyQuotes', 'keep') ?? 'keep';
  const stringQuotes =
    cfg.get<PortableJson5Settings['stringQuotes']>('format.stringQuotes', 'keep') ?? 'keep';
  const trailingCommas =
    cfg.get<PortableJson5Settings['trailingCommas']>('format.trailingCommas', 'keep') ?? 'keep';
  const keepLines = cfg.get<boolean>('format.keepLines', false) ?? false;
  const tabSize = cfg.get<number | boolean>('format.tabSize', false) ?? false;
  const startIgnoreDirective =
    cfg.get<string>('format.startIgnoreDirective', 'json5-fmt: off') ?? 'json5-fmt: off';
  const endIgnoreDirective =
    cfg.get<string>('format.endIgnoreDirective', 'json5-fmt: on') ?? 'json5-fmt: on';
  const maxItemsComputed = cfg.get<number>('maxItemsComputed', 5000) ?? 5000;
  const schemaDownloadEnable = cfg.get<boolean>('schemaDownload.enable', false) === true;

  return {
    validate: validateEnabled,
    schemas,
    keyQuotes,
    stringQuotes,
    trailingCommas,
    keepLines,
    tabSize,
    startIgnoreDirective,
    endIgnoreDirective,
    maxItemsComputed,
    schemaDownloadEnable,
  };
}

export async function syncJson5Configuration(): Promise<void> {
  const settings = readJson5SettingsFromConfiguration();
  const job = callExtHost('json5.configure', settings).then(() => {
    configuredOnce = true;
  });
  configSyncPromise = job;
  await job;
}

async function ensureConfigured(): Promise<void> {
  if (configuredOnce) return;
  if (configSyncPromise) {
    await configSyncPromise;
    return;
  }
  await syncJson5Configuration();
}

function toMarkers(diagnostics: PortableDiagnostic[]): monaco.editor.IMarkerData[] {
  return diagnostics.map((diag) => ({
    severity: mapDiagnosticSeverity(diag.severity),
    message: diag.message,
    source: diag.source ?? 'better-json5',
    ...(diag.code !== undefined ? { code: String(diag.code) } : {}),
    startLineNumber: diag.range.start.line + 1,
    startColumn: diag.range.start.character + 1,
    endLineNumber: diag.range.end.line + 1,
    endColumn: diag.range.end.character + 1,
  }));
}

export async function validateJson5ModelNow(model: monaco.editor.ITextModel): Promise<void> {
  if (model.isDisposed()) return;
  if (model.getLanguageId() !== JSON5_LANGUAGE_ID) {
    monaco.editor.setModelMarkers(model, JSON5_MARKER_OWNER, []);
    return;
  }
  try {
    await ensureConfigured();
    if (!validateEnabled) {
      if (!model.isDisposed()) {
        monaco.editor.setModelMarkers(model, JSON5_MARKER_OWNER, []);
      }
      return;
    }
    const version = model.getVersionId();
    const text = model.getValue();
    const uri = resolveLogicalDocumentUri(model);
    const diagnostics = await callExtHost('json5.validate', { uri, text, version });
    if (model.isDisposed() || model.getVersionId() !== version || model.getLanguageId() !== JSON5_LANGUAGE_ID) {
      return;
    }
    monaco.editor.setModelMarkers(model, JSON5_MARKER_OWNER, toMarkers(diagnostics));
  } catch (error) {
    console.warn('[BetterJSON5] validation failed:', error);
  }
}

function scheduleJson5Validation(model: monaco.editor.ITextModel): void {
  const key = model.uri.toString();
  const existing = validationTimers.get(key);
  if (existing) clearTimeout(existing);

  if (model.isDisposed() || model.getLanguageId() !== JSON5_LANGUAGE_ID) {
    validationTimers.delete(key);
    if (!model.isDisposed()) {
      monaco.editor.setModelMarkers(model, JSON5_MARKER_OWNER, []);
    }
    return;
  }

  const timer = setTimeout(() => {
    validationTimers.delete(key);
    void validateJson5ModelNow(model);
  }, VALIDATION_DEBOUNCE_MS);
  validationTimers.set(key, timer);
}

function trackModelForJson5Validation(model: monaco.editor.ITextModel): void {
  const key = model.uri.toString();
  if (modelDisposables.has(key)) return;

  const disposables: monaco.IDisposable[] = [
    model.onDidChangeContent(() => {
      if (model.getLanguageId() === JSON5_LANGUAGE_ID) {
        scheduleJson5Validation(model);
      }
    }),
    model.onDidChangeLanguage(() => {
      scheduleJson5Validation(model);
    }),
  ];
  modelDisposables.set(key, disposables);

  if (model.getLanguageId() === JSON5_LANGUAGE_ID) {
    scheduleJson5Validation(model);
  }
}

function untrackModelForJson5Validation(model: monaco.editor.ITextModel): void {
  const key = model.uri.toString();
  const timer = validationTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    validationTimers.delete(key);
  }
  const disposables = modelDisposables.get(key);
  if (disposables) {
    for (const item of disposables) item.dispose();
    modelDisposables.delete(key);
  }
}

export async function sortJson5Model(model: monaco.editor.ITextModel): Promise<boolean> {
  if (model.isDisposed() || model.getLanguageId() !== JSON5_LANGUAGE_ID) return false;
  await ensureConfigured();
  const options = model.getOptions();
  const edits = await callExtHost('json5.sort', {
    uri: resolveLogicalDocumentUri(model),
    text: model.getValue(),
    version: model.getVersionId(),
    options: {
      tabSize: options.tabSize,
      insertSpaces: options.insertSpaces,
    },
  });
  if (!edits.length || model.isDisposed()) return false;
  model.pushStackElement();
  model.pushEditOperations(
    null,
    edits.map((edit) => ({
      range: fromLspRange(edit.range),
      text: edit.newText,
    })),
    () => null,
  );
  model.pushStackElement();
  return true;
}

export function registerMonacoJson5EditorActions(
  editor: monaco.editor.IStandaloneCodeEditor,
): monaco.IDisposable {
  return editor.addAction({
    id: 'json5.sort',
    label: 'JSON5: 排序文档键 (Sort JSON5)',
    contextMenuGroupId: '1_modification',
    contextMenuOrder: 2.5,
    precondition: "editorLangId == 'json5'",
    run: async (ed) => {
      const model = ed.getModel();
      if (model) {
        await sortJson5Model(model);
      }
    },
  });
}

function configureBuiltInJsonAndJsonc(): void {
  // Configure Monaco's built-in JSON language service to accept comments & trailing commas
  // (e.g. .vscode/settings.json, tsconfig.json, ANH jsonc files) without false errors.
  const jsonApi = (
    monaco.languages as unknown as {
      json?: {
        jsonDefaults?: {
          setDiagnosticsOptions?: (options: Record<string, unknown>) => void;
        };
      };
    }
  ).json;
  jsonApi?.jsonDefaults?.setDiagnosticsOptions?.({
    validate: true,
    allowComments: true,
    comments: 'ignore',
    trailingCommas: 'ignore',
    enableSchemaRequest: false,
  });

  // Provide an immediate Monarch tokenizer fallback for `json` (upgraded once jsonMode.js loads)
  // and full first-class registration for `jsonc` so neither ever renders unhighlighted.
  monaco.languages.setMonarchTokensProvider(
    'json',
    JSON5_MONARCH_LANGUAGE as unknown as monaco.languages.IMonarchLanguage,
  );

  if (!monaco.languages.getLanguages().some((lang) => lang.id === 'jsonc')) {
    monaco.languages.register({
      id: 'jsonc',
      extensions: ['.jsonc'],
      aliases: ['JSON with Comments', 'jsonc'],
      mimetypes: ['application/json'],
    });
  }
  monaco.languages.setLanguageConfiguration(
    'jsonc',
    JSON5_LANGUAGE_CONFIGURATION as unknown as monaco.languages.LanguageConfiguration,
  );
  monaco.languages.setMonarchTokensProvider(
    'jsonc',
    JSON5_MONARCH_LANGUAGE as unknown as monaco.languages.IMonarchLanguage,
  );
}

/**
 * Registers JSON, JSONC, and Better JSON5 (`BlueGlassBlock/better-json5`) language support
 * in Monaco Editor, backed by the Extension Host Worker. Idempotent.
 */
export function registerMonacoJsonLanguages(): void {
  if (registered) return;
  registered = true;

  configureBuiltInJsonAndJsonc();

  if (!monaco.languages.getLanguages().some((lang) => lang.id === JSON5_LANGUAGE_ID)) {
    monaco.languages.register({
      id: JSON5_LANGUAGE_ID,
      extensions: [...JSON5_EXTENSIONS],
      aliases: ['JSON5', 'json5'],
      mimetypes: ['application/json5'],
    });
  }

  monaco.languages.setLanguageConfiguration(
    JSON5_LANGUAGE_ID,
    JSON5_LANGUAGE_CONFIGURATION as unknown as monaco.languages.LanguageConfiguration,
  );
  monaco.languages.setMonarchTokensProvider(
    JSON5_LANGUAGE_ID,
    JSON5_MONARCH_LANGUAGE as unknown as monaco.languages.IMonarchLanguage,
  );

  monaco.languages.registerCompletionItemProvider(JSON5_LANGUAGE_ID, {
    triggerCharacters: ['"', "'", ':', ',', '{', '[', ' '],
    async provideCompletionItems(model, position) {
      await ensureConfigured();
      const result = await callExtHost('json5.complete', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
        position: toLspPosition(position),
      });
      if (!result) return { suggestions: [] };

      const word = model.getWordUntilPosition(position);
      const defaultRange: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const suggestions: monaco.languages.CompletionItem[] = result.items.map((item) => {
        const range = item.textEdit ? fromLspRange(item.textEdit.range) : defaultRange;
        const insertText = item.textEdit ? item.textEdit.newText : (item.insertText ?? item.label);
        const documentation = mapDocumentation(item.documentation);
        const additionalTextEdits = item.additionalTextEdits?.map(fromLspTextEdit);

        return {
          label: item.label,
          kind: mapCompletionItemKind(item.kind),
          insertText,
          range,
          ...(item.insertTextFormat === 2
            ? { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet }
            : {}),
          ...(item.detail ? { detail: item.detail } : {}),
          ...(documentation !== undefined ? { documentation } : {}),
          ...(item.sortText ? { sortText: item.sortText } : {}),
          ...(item.filterText ? { filterText: item.filterText } : {}),
          ...(item.preselect ? { preselect: true } : {}),
          ...(item.commitCharacters ? { commitCharacters: item.commitCharacters } : {}),
          ...(additionalTextEdits ? { additionalTextEdits } : {}),
        };
      });

      return {
        suggestions,
        incomplete: result.isIncomplete,
      };
    },
  });

  monaco.languages.registerHoverProvider(JSON5_LANGUAGE_ID, {
    async provideHover(model, position) {
      await ensureConfigured();
      const hover = await callExtHost('json5.hover', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
        position: toLspPosition(position),
      });
      if (!hover) return null;
      return {
        contents: mapHoverContents(hover.contents),
        ...(hover.range ? { range: fromLspRange(hover.range) } : {}),
      };
    },
  });

  monaco.languages.registerDocumentFormattingEditProvider(JSON5_LANGUAGE_ID, {
    async provideDocumentFormattingEdits(model, options) {
      await ensureConfigured();
      if (!formatEnabled) return [];
      const edits = await callExtHost('json5.format', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
        options: {
          tabSize: options.tabSize,
          insertSpaces: options.insertSpaces,
        },
      });
      return edits.map(fromLspTextEdit);
    },
  });

  monaco.languages.registerDocumentRangeFormattingEditProvider(JSON5_LANGUAGE_ID, {
    async provideDocumentRangeFormattingEdits(model, range, options) {
      await ensureConfigured();
      if (!formatEnabled) return [];
      const edits = await callExtHost('json5.format', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
        range: toLspRange(range),
        options: {
          tabSize: options.tabSize,
          insertSpaces: options.insertSpaces,
        },
      });
      return edits.map(fromLspTextEdit);
    },
  });

  monaco.languages.registerDocumentSymbolProvider(JSON5_LANGUAGE_ID, {
    async provideDocumentSymbols(model) {
      await ensureConfigured();
      const symbols = await callExtHost('json5.symbols', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
      });
      return symbols.map(mapDocumentSymbol);
    },
  });

  monaco.languages.registerFoldingRangeProvider(JSON5_LANGUAGE_ID, {
    async provideFoldingRanges(model) {
      await ensureConfigured();
      const ranges = await callExtHost('json5.folding', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
      });
      return ranges.map((range) => ({
        start: range.startLine + 1,
        end: range.endLine + 1,
        ...(range.kind === 'comment'
          ? { kind: monaco.languages.FoldingRangeKind.Comment }
          : range.kind === 'region'
            ? { kind: monaco.languages.FoldingRangeKind.Region }
            : {}),
      }));
    },
  });

  monaco.languages.registerColorProvider(JSON5_LANGUAGE_ID, {
    async provideDocumentColors(model) {
      await ensureConfigured();
      const colors = await callExtHost('json5.colors', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
      });
      return colors.map((entry) => ({
        range: fromLspRange(entry.range),
        color: entry.color,
      }));
    },
    async provideColorPresentations(model, colorInfo) {
      await ensureConfigured();
      const presentations = await callExtHost('json5.colorPresentations', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
        color: colorInfo.color,
        range: toLspRange(colorInfo.range),
      });
      return presentations.map((item) => ({
        label: item.label,
        ...(item.textEdit ? { textEdit: fromLspTextEdit(item.textEdit) } : {}),
        ...(item.additionalTextEdits
          ? { additionalTextEdits: item.additionalTextEdits.map(fromLspTextEdit) }
          : {}),
      }));
    },
  });

  monaco.languages.registerSelectionRangeProvider(JSON5_LANGUAGE_ID, {
    async provideSelectionRanges(model, positions) {
      await ensureConfigured();
      const ranges = await callExtHost('json5.selectionRanges', {
        uri: resolveLogicalDocumentUri(model),
        text: model.getValue(),
        version: model.getVersionId(),
        positions: positions.map(toLspPosition),
      });
      return ranges.map(mapSelectionRange);
    },
  });

  // Track all existing and future Monaco models for live JSON5 diagnostics.
  for (const model of monaco.editor.getModels()) {
    trackModelForJson5Validation(model);
  }
  monaco.editor.onDidCreateModel(trackModelForJson5Validation);
  monaco.editor.onWillDisposeModel(untrackModelForJson5Validation);

  // Sync configuration whenever `json5.*` settings change.
  codeConfiguration.onDidChangeConfiguration((event) => {
    if (!event.affectsConfiguration('json5')) return;
    void syncJson5Configuration().then(() => {
      for (const model of monaco.editor.getModels()) {
        if (model.getLanguageId() === JSON5_LANGUAGE_ID) {
          scheduleJson5Validation(model);
        }
      }
    });
  });

  // Expose `json5.sort` command for Command Palette / extension invocations.
  commands.registerCommand('json5.sort', async () => {
    const active = useWorkspaceStore().state.currentFile;
    if (!active) return false;
    const model = monaco.editor.getModel(monaco.Uri.parse(`inmemory://anh/document/${active.uid}`));
    if (!model) return false;
    return sortJson5Model(model);
  });
}
