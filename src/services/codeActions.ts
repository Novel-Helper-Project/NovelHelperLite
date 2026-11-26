import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { Disposable, Range, snapshotWorkspaceEdit, type WorkspaceEditOperation } from '@anh/compat-core';
import { CodeActionKind, CodeActionTriggerKind } from './codeActionPrimitives';
import { Diagnostic } from './codeDiagnosticPrimitives';
import { diagnosticMarker, getDiagnostics } from './codeDiagnostics';
import { codeDocumentForModel } from './codeTextDocuments';
import { toMonacoRange } from './codeDecorations';
import type { CodeResourceResolver } from './codeNavigation';

export type CodeRequestScope = () => () => boolean;
export type CodeActionEditApplier = (operations: readonly WorkspaceEditOperation[], current: () => void, beforeApply: () => void) => Promise<boolean>;
let nextCommand = 0;
const fromRange = (range: monaco.IRange) =>
  new Range(
    range.startLineNumber - 1,
    range.startColumn - 1,
    range.endLineNumber - 1,
    range.endColumn - 1,
  );
const severity = (value: number) => ({ 8: 0, 4: 1, 2: 2, 1: 3 })[value] ?? 0;
const markerCode = (value: monaco.editor.IMarkerData['code']) =>
  typeof value === 'object' ? [value.value, value.target.toString()] : [value];
function diagnosticsFor(
  document: vscode.TextDocument,
  markers: readonly monaco.editor.IMarkerData[],
) {
  const originals = getDiagnostics(document.uri);
  return markers.map(
    (marker) =>
      originals.find((diagnostic) => {
        const value = diagnosticMarker(diagnostic);
        return (
          value.message === marker.message &&
          value.severity === marker.severity &&
          value.source === marker.source &&
          JSON.stringify(markerCode(value.code)) === JSON.stringify(markerCode(marker.code)) &&
          value.startLineNumber === marker.startLineNumber &&
          value.startColumn === marker.startColumn &&
          value.endLineNumber === marker.endLineNumber &&
          value.endColumn === marker.endColumn
        );
      }) ??
      Object.assign(new Diagnostic(fromRange(marker), marker.message, severity(marker.severity)), {
        ...(marker.source !== undefined ? { source: marker.source } : {}),
        ...(marker.code !== undefined
          ? {
              code:
                typeof marker.code === 'object'
                  ? { value: marker.code.value, target: marker.code.target as vscode.Uri }
                  : String(marker.code),
            }
          : {}),
        ...(marker.tags
          ? { tags: marker.tags.map((tag) => tag as unknown as vscode.DiagnosticTag) }
          : {}),
        ...(marker.relatedInformation
          ? {
              relatedInformation: marker.relatedInformation.map((info) => ({
                location: { uri: info.resource as vscode.Uri, range: fromRange(info) },
                message: info.message,
              })),
            }
          : {}),
      }),
  );
}

/** Monaco owns text previews/undo; ordered resource and EOL actions share the workbench edit executor. */
export function createCodeActions(
  match: (selector: vscode.DocumentSelector, document: vscode.TextDocument) => number,
  executeCommand: (id: string, ...args: unknown[]) => Promise<unknown>,
  resolveResource: CodeResourceResolver = (uri) =>
    Promise.resolve(monaco.Uri.parse(uri.toString())),
  captureScope: CodeRequestScope = () => () => true,
  applyWorkspaceEdit?: CodeActionEditApplier,
) {
  return {
    registerCodeActionsProvider(
      selector: vscode.DocumentSelector,
      provider: vscode.CodeActionProvider,
      metadata?: vscode.CodeActionProviderMetadata,
    ): vscode.Disposable {
      let disposed = false;
      const commandId = `_lite.codeAction.${++nextCommand}`;
      let bridge: monaco.IDisposable | undefined;
      const command = (title: string, run: () => Promise<unknown>): monaco.languages.Command => {
        bridge ??= monaco.editor.registerCommand(
          commandId,
          // Monaco's command service awaits this promise, despite the public callback's void type.
          // eslint-disable-next-line @typescript-eslint/no-misused-promises
          (_accessor, callback: () => Promise<unknown>) => {
            if (!disposed) return callback();
          },
        );
        return { id: commandId, title, arguments: [run] };
      };
      type Original = {
        source: vscode.CodeAction;
        model: monaco.editor.ITextModel;
        document: vscode.TextDocument;
        version: number;
        live(): boolean;
        alive(): boolean;
        expectedText?: string;
        usable: boolean;
        resolved: boolean;
        scope(): boolean;
        pendingEdit?: readonly WorkspaceEditOperation[];
        targets?: { model: monaco.editor.ITextModel; version: number }[];
      };
      const originals = new WeakMap<monaco.languages.CodeAction, Original>();
      const invoke = async (record: Original) => {
        if (!record.usable || !record.live() || record.source.disabled) return;
        if (!record.resolved && (record.source.edit || provider.resolveCodeAction)) return;
        if (record.pendingEdit) {
          if (!record.alive()) return;
          // A selected action outlives the popup/list; extension/workspace ownership still applies.
          const current = () => { if (!record.scope()) throw new Error('CodeAction 所属工作区或扩展已失效'); };
          const beforeApply = () => {
            current();
            if (record.model.isDisposed() || record.document.isClosed || codeDocumentForModel(record.model) !== record.document ||
              record.model.getVersionId() !== record.version || record.targets?.some(target => target.model.isDisposed() || target.model.getVersionId() !== target.version))
              throw new Error('CodeAction 文档在应用前已变化');
          };
          record.usable = false; // Prevent concurrent/repeated clicks from applying resources twice.
          if (!applyWorkspaceEdit) throw new Error('CodeAction 工作区编辑宿主不可用');
          if (!await applyWorkspaceEdit(record.pendingEdit, current, beforeApply)) throw new Error('CodeAction 工作区编辑失败');
          current();
          const after = record.source.command;
          if (after) return executeCommand(after.command, ...(after.arguments ?? []));
          return;
        }
        // A combined action runs its command after Monaco has applied its own edit.
        const applied =
          record.expectedText !== undefined &&
          record.model.getVersionId() === record.version + 1 &&
          record.model.getValue() === record.expectedText;
        if (!record.alive() && !applied) return;
        const source = record.source.command;
        if (source) return executeCommand(source.command, ...(source.arguments ?? []));
      };
      const registration = monaco.languages.registerCodeActionProvider(
        '*',
        {
          async provideCodeActions(model, range, context, token) {
            const document = codeDocumentForModel(model);
            if (
              disposed ||
              token.isCancellationRequested ||
              !document ||
              !match(selector, document)
            )
              return;
            const version = model.getVersionId(),
              currentScope = captureScope();
            let released = false;
            const live = () =>
              !released &&
              !disposed &&
              currentScope() &&
              !model.isDisposed() &&
              !document.isClosed &&
              codeDocumentForModel(model) === document;
            const alive = () =>
              live() && !token.isCancellationRequested && model.getVersionId() === version;
            const only =
              context.only !== undefined ? CodeActionKind.Empty.append(context.only) : undefined;
            const result = await provider.provideCodeActions(
              document,
              fromRange(range),
              {
                diagnostics: diagnosticsFor(document, context.markers),
                only,
                triggerKind:
                  context.trigger === monaco.languages.CodeActionTriggerType.Auto
                    ? CodeActionTriggerKind.Automatic
                    : CodeActionTriggerKind.Invoke,
              },
              token,
            );
            if (!alive() || !result) return;
            const actions: monaco.languages.CodeAction[] = [];
            for (const source of result) {
              if (typeof source.command === 'string') {
                const original = source as vscode.Command;
                actions.push({
                  title: original.title,
                  command: command(original.title, async () =>
                    alive()
                      ? executeCommand(original.command, ...(original.arguments ?? []))
                      : undefined,
                  ),
                });
                continue;
              }
              const action = source as vscode.CodeAction;
              if (only && (!action.kind || !only.contains(action.kind))) continue;
              const item: monaco.languages.CodeAction = {
                title: action.title,
                ...(action.kind ? { kind: action.kind.value } : {}),
                ...(action.diagnostics
                  ? { diagnostics: action.diagnostics.map(diagnosticMarker) }
                  : {}),
                ...(action.isPreferred !== undefined ? { isPreferred: action.isPreferred } : {}),
                ...(action.disabled ? { disabled: action.disabled.reason } : {}),
              };
              const record: Original = {
                source: action,
                model,
                document,
                version,
                live,
                alive,
                usable: true,
                resolved: false,
                scope: () => !disposed && currentScope(),
              };
              // Leave edits unresolved until selection, so background target models are not opened for a menu.
              if (action.edit || action.command || provider.resolveCodeAction)
                item.command = command(item.title, () => invoke(record));
              originals.set(item, record);
              actions.push(item);
            }
            return {
              actions,
              dispose() {
                released = true;
              },
            };
          },
          async resolveCodeAction(item, token) {
            const record = originals.get(item);
            if (!record) return { ...item, edit: { edits: [] } };
            if (!record.alive() || token.isCancellationRequested) {
              record.usable = false;
              return { ...item, edit: { edits: [] } };
            }
            try {
              if (provider.resolveCodeAction)
                record.source =
                  (await provider.resolveCodeAction(record.source, token)) ?? record.source;
              if (!record.alive() || token.isCancellationRequested) {
                record.usable = false;
                return { ...item, edit: { edits: [] } };
              }
              const operations = record.source.edit ? snapshotWorkspaceEdit(record.source.edit) : [];
              if (operations.some(operation => operation.kind !== 'text' || operation.edit.newEol !== undefined || operation.metadata?.needsConfirmation)) {
                const paths = new Set(operations.flatMap(operation => operation.kind === 'rename' ? [operation.uri.toString(), operation.target.toString()] : [operation.uri.toString()]));
                record.targets = monaco.editor.getModels().filter(model => paths.has(model.uri.toString()) || paths.has(codeDocumentForModel(model)?.uri.toString() ?? ''))
                  .map(model => ({ model, version: model.getVersionId() }));
                record.pendingEdit = operations;
                record.resolved = true;
                return { ...item, edit: { edits: [] }, command: command(item.title, () => invoke(record)) };
              }
              const edits: monaco.languages.IWorkspaceTextEdit[] = [];
              const targets = new Map<
                string,
                { model: monaco.editor.ITextModel; version: number }
              >();
              let expectedText = record.model.getValue();
              for (const [uri, changes] of record.source.edit?.entries() ?? []) {
                if (!changes.length) continue;
                const key = uri.toString();
                let target = targets.get(key);
                if (!target) {
                  const resolved =
                    key === record.document.uri.toString()
                      ? record.model.uri
                      : await resolveResource(uri);
                  const model = resolved ? monaco.editor.getModel(resolved) : undefined;
                  if (!model || model.isDisposed()) throw new Error(`无法打开编辑目标：${key}`);
                  target = { model, version: model.getVersionId() };
                  targets.set(key, target);
                }
                const offsets = changes
                  .map((change) => {
                    if (change.newEol !== undefined)
                      throw new Error('CodeAction WorkspaceEdit.newEol 尚未实现');
                    const range = toMonacoRange(change.range);
                    if (!target.model.validateRange(range).equalsRange(range))
                      throw new Error('Invalid code action range');
                    edits.push({
                      resource: target.model.uri,
                      versionId: target.version,
                      textEdit: { range, text: change.newText },
                    });
                    return {
                      start: target.model.getOffsetAt(range.getStartPosition()),
                      end: target.model.getOffsetAt(range.getEndPosition()),
                      text: change.newText,
                    };
                  })
                  .sort((a, b) => a.start - b.start || a.end - b.end);
                if (
                  offsets.some((value, index) => index > 0 && value.start < offsets[index - 1]!.end)
                )
                  throw new Error('Overlapping code action edits');
                if (target.model === record.model)
                  for (const change of offsets.reverse())
                    expectedText =
                      expectedText.slice(0, change.start) +
                      change.text +
                      expectedText.slice(change.end);
              }
              if (
                !record.alive() ||
                token.isCancellationRequested ||
                [...targets.values()].some(
                  (target) =>
                    target.model.isDisposed() || target.model.getVersionId() !== target.version,
                )
              ) {
                record.usable = false;
                return { ...item, edit: { edits: [] } };
              }
              if ([...targets.values()].some((target) => target.model === record.model))
                record.expectedText = expectedText;
              record.resolved = true;
              return { ...item, edit: { edits } };
            } catch (error) {
              record.usable = false;
              throw error;
            }
          },
        },
        {
          ...(metadata?.providedCodeActionKinds
            ? {
                providedCodeActionKinds: metadata.providedCodeActionKinds.map((kind) => kind.value),
              }
            : {}),
          ...(metadata?.documentation
            ? {
                documentation: metadata.documentation.map((entry) => ({
                  kind: entry.kind.value,
                  command: command(entry.command.title, async () =>
                    executeCommand(entry.command.command, ...(entry.command.arguments ?? [])),
                  ),
                })),
              }
            : {}),
        },
      );
      return new Disposable(() => {
        disposed = true;
        registration.dispose();
        bridge?.dispose();
      });
    },
  };
}
