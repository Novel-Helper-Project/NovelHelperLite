import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { Disposable, Position } from '@anh/compat-core';
import { codeDocumentForModel } from './codeTextDocuments';
import { toMonacoRange } from './codeDecorations';
import { markedStringMarkdown, prepareCodeMarkdownImages } from './codeMarkdownResources';

export type CodeResourceResolver = (uri: vscode.Uri) => Promise<monaco.Uri | undefined>;

interface RegisteredHoverProvider {
  selector: vscode.DocumentSelector;
  provider: vscode.HoverProvider;
  match: (selector: vscode.DocumentSelector, document: vscode.TextDocument) => number;
  captureScope?: (() => () => boolean) | undefined;
  disposed: () => boolean;
}

interface RegisteredDefinitionProvider {
  selector: vscode.DocumentSelector;
  provider: vscode.DefinitionProvider;
  match: (selector: vscode.DocumentSelector, document: vscode.TextDocument) => number;
  captureScope?: (() => () => boolean) | undefined;
  disposed: () => boolean;
}

interface RegisteredDocumentLinkProvider {
  selector: vscode.DocumentSelector;
  provider: vscode.DocumentLinkProvider;
  match: (selector: vscode.DocumentSelector, document: vscode.TextDocument) => number;
  captureScope?: (() => () => boolean) | undefined;
  disposed: () => boolean;
}

interface RegisteredReferenceProvider {
  selector: vscode.DocumentSelector;
  provider: vscode.ReferenceProvider;
  match: (selector: vscode.DocumentSelector, document: vscode.TextDocument) => number;
  captureScope?: (() => () => boolean) | undefined;
  disposed: () => boolean;
}

const hoverProviders = new Set<RegisteredHoverProvider>();
const definitionProviders = new Set<RegisteredDefinitionProvider>();
const documentLinkProviders = new Set<RegisteredDocumentLinkProvider>();
const referenceProviders = new Set<RegisteredReferenceProvider>();

export interface CodeHoverResult {
  contents: vscode.MarkdownString[];
  range?: vscode.Range | undefined;
}

export async function queryCodeHovers(
  document: vscode.TextDocument,
  position: vscode.Position,
  token: vscode.CancellationToken,
): Promise<CodeHoverResult[]> {
  const results: CodeHoverResult[] = [];
  const version = document.version;
  for (const entry of [...hoverProviders]) {
    if (token.isCancellationRequested || document.isClosed || document.version !== version) break;
    if (entry.disposed() || !entry.match(entry.selector, document)) continue;
    const currentScope = entry.captureScope?.() ?? (() => true);
    const alive = () =>
      !entry.disposed() &&
      currentScope() &&
      !token.isCancellationRequested &&
      !document.isClosed &&
      document.version === version;
    try {
      const hover = await entry.provider.provideHover(document, position, token);
      if (!alive() || !hover) continue;
      const contents = await Promise.all(
        hover.contents.map((value) =>
          prepareCodeMarkdownImages(markedStringMarkdown(value), alive),
        ),
      );
      if (!alive()) continue;
      results.push({ contents, range: hover.range });
    } catch (error) {
      console.warn('[CodeNavigation] hover provider failed', error);
    }
  }
  return results;
}

export async function queryCodeDefinitions(
  document: vscode.TextDocument,
  position: vscode.Position,
  token: vscode.CancellationToken,
): Promise<(vscode.Location | vscode.LocationLink)[]> {
  const results: (vscode.Location | vscode.LocationLink)[] = [];
  const version = document.version;
  for (const entry of [...definitionProviders]) {
    if (token.isCancellationRequested || document.isClosed || document.version !== version) break;
    if (entry.disposed() || !entry.match(entry.selector, document)) continue;
    const currentScope = entry.captureScope?.() ?? (() => true);
    const alive = () =>
      !entry.disposed() &&
      currentScope() &&
      !token.isCancellationRequested &&
      !document.isClosed &&
      document.version === version;
    try {
      const def = await entry.provider.provideDefinition(document, position, token);
      if (!alive() || !def) continue;
      results.push(...(Array.isArray(def) ? def : [def]));
    } catch (error) {
      console.warn('[CodeNavigation] definition provider failed', error);
    }
  }
  return results;
}

export async function queryCodeDocumentLinks(
  document: vscode.TextDocument,
  token: vscode.CancellationToken,
): Promise<vscode.DocumentLink[]> {
  const results: vscode.DocumentLink[] = [];
  const version = document.version;
  for (const entry of [...documentLinkProviders]) {
    if (token.isCancellationRequested || document.isClosed || document.version !== version) break;
    if (entry.disposed() || !entry.match(entry.selector, document)) continue;
    const currentScope = entry.captureScope?.() ?? (() => true);
    const alive = () =>
      !entry.disposed() &&
      currentScope() &&
      !token.isCancellationRequested &&
      !document.isClosed &&
      document.version === version;
    try {
      const links = await entry.provider.provideDocumentLinks(document, token);
      if (!alive() || !links) continue;
      for (const link of links) {
        if (!link.target && entry.provider.resolveDocumentLink) {
          const resolved = await entry.provider.resolveDocumentLink(link, token);
          if (!alive()) break;
          results.push(resolved ?? link);
        } else {
          results.push(link);
        }
      }
    } catch (error) {
      console.warn('[CodeNavigation] document link provider failed', error);
    }
  }
  return results;
}

export async function queryCodeReferences(
  document: vscode.TextDocument,
  position: vscode.Position,
  token: vscode.CancellationToken,
  includeDeclaration = true,
): Promise<vscode.Location[]> {
  const results: vscode.Location[] = [];
  const version = document.version;
  for (const entry of [...referenceProviders]) {
    if (token.isCancellationRequested || document.isClosed || document.version !== version) break;
    if (entry.disposed() || !entry.match(entry.selector, document)) continue;
    const currentScope = entry.captureScope?.() ?? (() => true);
    const alive = () =>
      !entry.disposed() &&
      currentScope() &&
      !token.isCancellationRequested &&
      !document.isClosed &&
      document.version === version;
    try {
      const refs = await entry.provider.provideReferences(
        document,
        position,
        { includeDeclaration },
        token,
      );
      if (!alive() || !refs) continue;
      results.push(...refs);
    } catch (error) {
      console.warn('[CodeNavigation] reference provider failed', error);
    }
  }
  return results;
}

export function createCodeNavigation(
  match: (selector: vscode.DocumentSelector, document: vscode.TextDocument) => number,
  resolveResource: CodeResourceResolver = (uri) =>
    Promise.resolve(monaco.Uri.parse(uri.toString())),
  captureScope?: () => () => boolean,
) {
  const request = (
    selector: vscode.DocumentSelector,
    model: monaco.editor.ITextModel,
    token: vscode.CancellationToken,
    disposed: () => boolean,
  ) => {
    const document = codeDocumentForModel(model);
    if (disposed() || token.isCancellationRequested || !document || !match(selector, document))
      return;
    const version = model.getVersionId();
    const currentScope = captureScope?.() ?? (() => true);
    return {
      document,
      alive: () =>
        !disposed() &&
        currentScope() &&
        !token.isCancellationRequested &&
        !model.isDisposed() &&
        !document.isClosed &&
        model.getVersionId() === version &&
        codeDocumentForModel(model) === document,
    };
  };
  const position = (p: monaco.IPosition) => new Position(p.lineNumber - 1, p.column - 1);
  const location = async (
    value: vscode.Location | vscode.LocationLink,
    resolve: CodeResourceResolver,
  ): Promise<monaco.languages.LocationLink | undefined> => {
    const link = 'targetUri' in value;
    const uri = await resolve(link ? value.targetUri : value.uri);
    if (!uri) return;
    return {
      uri,
      range: toMonacoRange(link ? value.targetRange : value.range),
      ...(link
        ? {
            targetSelectionRange: toMonacoRange(value.targetSelectionRange ?? value.targetRange),
            ...(value.originSelectionRange
              ? { originSelectionRange: toMonacoRange(value.originSelectionRange) }
              : {}),
          }
        : {}),
    };
  };
  const locations = (values: readonly (vscode.Location | vscode.LocationLink)[]) => {
    const resources = new Map<string, Promise<monaco.Uri | undefined>>();
    const resolve: CodeResourceResolver = (uri) => {
      const key = uri.toString();
      let pending = resources.get(key);
      if (!pending) {
        pending = resolveResource(uri);
        resources.set(key, pending);
      }
      return pending;
    };
    return Promise.all(values.map((value) => location(value, resolve)));
  };
  return {
    registerDocumentLinkProvider(
      selector: vscode.DocumentSelector,
      provider: vscode.DocumentLinkProvider,
    ): vscode.Disposable {
      let disposed = false;
      const originals = new WeakMap<
        monaco.languages.ILink,
        { link: vscode.DocumentLink; alive: () => boolean }
      >();
      const convert = (link: vscode.DocumentLink, alive: () => boolean): monaco.languages.ILink => {
        const item: monaco.languages.ILink = {
          range: toMonacoRange(link.range),
          ...(link.target ? { url: monaco.Uri.parse(link.target.toString()) } : {}),
          ...(link.tooltip !== undefined ? { tooltip: link.tooltip } : {}),
        };
        originals.set(item, { link, alive });
        return item;
      };
      const registration = monaco.languages.registerLinkProvider('*', {
        async provideLinks(model, token) {
          const current = request(selector, model, token, () => disposed);
          if (!current) return;
          const result = await provider.provideDocumentLinks(current.document, token);
          if (!current.alive() || !result) return;
          let released = false;
          const alive = () => !released && current.alive();
          return {
            links: result.map((link) => convert(link, alive)),
            dispose() {
              released = true;
            },
          };
        },
        async resolveLink(item, token) {
          const original = originals.get(item);
          if (disposed || token.isCancellationRequested || !original?.alive()) return;
          if (!provider.resolveDocumentLink) return item;
          const resolved = await provider.resolveDocumentLink(original.link, token);
          return !disposed && !token.isCancellationRequested && original.alive()
            ? convert(resolved ?? original.link, original.alive)
            : undefined;
        },
      });
      const entry: RegisteredDocumentLinkProvider = {
        selector,
        provider,
        match,
        captureScope,
        disposed: () => disposed,
      };
      documentLinkProviders.add(entry);
      return new Disposable(() => {
        disposed = true;
        documentLinkProviders.delete(entry);
        registration.dispose();
      });
    },
    registerHoverProvider(
      selector: vscode.DocumentSelector,
      provider: vscode.HoverProvider,
    ): vscode.Disposable {
      let disposed = false;
      const registration = monaco.languages.registerHoverProvider('*', {
        async provideHover(model, at, token) {
          const current = request(selector, model, token, () => disposed);
          if (!current) return;
          const result = await provider.provideHover(current.document, position(at), token);
          if (!current.alive() || !result) return;
          const word = result.range ? undefined : model.getWordAtPosition(at);
          const range = result.range
            ? toMonacoRange(result.range)
            : new monaco.Range(
                at.lineNumber,
                word?.startColumn ?? at.column,
                at.lineNumber,
                word?.endColumn ?? at.column,
              );
          const contents = await Promise.all(
            result.contents.map((value) =>
              prepareCodeMarkdownImages(markedStringMarkdown(value), current.alive),
            ),
          );
          return current.alive() ? { contents, range } : undefined;
        },
      });
      const entry: RegisteredHoverProvider = {
        selector,
        provider,
        match,
        captureScope,
        disposed: () => disposed,
      };
      hoverProviders.add(entry);
      return new Disposable(() => {
        disposed = true;
        hoverProviders.delete(entry);
        registration.dispose();
      });
    },
    registerDefinitionProvider(
      selector: vscode.DocumentSelector,
      provider: vscode.DefinitionProvider,
    ): vscode.Disposable {
      let disposed = false;
      const registration = monaco.languages.registerDefinitionProvider('*', {
        async provideDefinition(model, at, token) {
          const current = request(selector, model, token, () => disposed);
          if (!current) return;
          const result = await provider.provideDefinition(current.document, position(at), token);
          if (!current.alive() || !result) return;
          const converted = await locations(Array.isArray(result) ? result : [result]);
          return current.alive()
            ? converted.filter((item): item is monaco.languages.LocationLink => !!item)
            : undefined;
        },
      });
      const entry: RegisteredDefinitionProvider = {
        selector,
        provider,
        match,
        captureScope,
        disposed: () => disposed,
      };
      definitionProviders.add(entry);
      return new Disposable(() => {
        disposed = true;
        definitionProviders.delete(entry);
        registration.dispose();
      });
    },
    registerReferenceProvider(
      selector: vscode.DocumentSelector,
      provider: vscode.ReferenceProvider,
    ): vscode.Disposable {
      let disposed = false;
      const registration = monaco.languages.registerReferenceProvider('*', {
        async provideReferences(model, at, context, token) {
          const current = request(selector, model, token, () => disposed);
          if (!current) return;
          const result = await provider.provideReferences(
            current.document,
            position(at),
            context,
            token,
          );
          if (!current.alive() || !result) return;
          const converted = await locations(result);
          return current.alive()
            ? converted.filter((item): item is monaco.languages.LocationLink => !!item)
            : undefined;
        },
      });
      const entry: RegisteredReferenceProvider = {
        selector,
        provider,
        match,
        captureScope,
        disposed: () => disposed,
      };
      referenceProviders.add(entry);
      return new Disposable(() => {
        disposed = true;
        referenceProviders.delete(entry);
        registration.dispose();
      });
    },
  };
}
