import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type * as Monaco from 'monaco-editor';
const state = vi.hoisted(() => ({
  documents: new WeakMap<object, vscode.TextDocument>(),
  hover: undefined as Monaco.languages.HoverProvider | undefined,
  definition: undefined as Monaco.languages.DefinitionProvider | undefined,
  references: undefined as Monaco.languages.ReferenceProvider | undefined,
  opener: undefined as Monaco.editor.ICodeEditorOpener | undefined,
  linkOpener: undefined as Monaco.editor.ILinkOpener | undefined,
  links: undefined as Monaco.languages.LinkProvider | undefined,
}));
vi.mock('../src/services/codeTextDocuments', () => ({
  codeDocumentForModel: (model: object) => state.documents.get(model),
  documentEvents: { onDidOpenTextDocument: () => ({ dispose() {} }) },
}));
vi.mock('monaco-editor', () => ({
  Range: class {
    constructor(
      public startLineNumber: number,
      public startColumn: number,
      public endLineNumber: number,
      public endColumn: number,
    ) {}
  },
  Uri: { parse: (uri: string) => ({ scheme: uri.split(':')[0], toString: () => uri }) },
  languages: {
    registerLinkProvider: (_selector: unknown, provider: Monaco.languages.LinkProvider) => {
      state.links = provider;
      return { dispose: vi.fn() };
    },
    registerHoverProvider: (_selector: unknown, provider: Monaco.languages.HoverProvider) => {
      state.hover = provider;
      return { dispose: vi.fn() };
    },
    registerDefinitionProvider: (
      _selector: unknown,
      provider: Monaco.languages.DefinitionProvider,
    ) => {
      state.definition = provider;
      return { dispose: vi.fn() };
    },
    registerReferenceProvider: (
      _selector: unknown,
      provider: Monaco.languages.ReferenceProvider,
    ) => {
      state.references = provider;
      return { dispose: vi.fn() };
    },
  },
  editor: {
    registerLinkOpener: (opener: Monaco.editor.ILinkOpener) => {
      state.linkOpener = opener;
      return { dispose: vi.fn() };
    },
    registerEditorOpener: (opener: Monaco.editor.ICodeEditorOpener) => {
      state.opener = opener;
      return { dispose: vi.fn() };
    },
  },
}));
import { createCodeLanguages } from '../src/services/codeLanguages';
import {
  CancellationTokenSource,
  Hover,
  Location,
  MarkdownString,
  DocumentLink,
} from '../src/services/codeRuntimePrimitives';
import { Position, Range } from '@anh/compat-core';
import { bindCodeEditorNavigation } from '../src/services/codeEditorNavigation';
import { setCodeMarkdownResourceHost } from '../src/services/codeMarkdownResources';
function fixture() {
  let version = 1,
    closed = false;
  const uri = { scheme: 'file', toString: () => 'file:///book/chapter.md' } as vscode.Uri;
  const document = {
    uri,
    languageId: 'markdown',
    get isClosed() {
      return closed;
    },
  } as vscode.TextDocument;
  const model = {
    getVersionId: () => version,
    isDisposed: () => closed,
    getWordAtPosition: () => ({ startColumn: 2, endColumn: 4 }),
  } as unknown as Monaco.editor.ITextModel;
  state.documents.set(model, document);
  return {
    document,
    model,
    token: new CancellationTokenSource(),
    at: { lineNumber: 2, column: 3 } as Monaco.Position,
    edit: () => version++,
    close: () => {
      closed = true;
    },
  };
}
afterEach(() => {
  state.hover = undefined;
  state.definition = undefined;
  state.references = undefined;
  state.opener = undefined;
  state.links = undefined;
  state.linkOpener = undefined;
});
describe('standard Code navigation on standalone Monaco', () => {
  it.each(['edit', 'cancel', 'dispose', 'scope'] as const)(
    'drops a hover while its project image is loading after %s',
    async (action) => {
      const f = fixture();
      let release!: (value: Uint8Array) => void,
        current = true;
      const readFile = vi.fn(
        () =>
          new Promise<Uint8Array>((resolve) => {
            release = resolve;
          }),
      );
      const bridge = setCodeMarkdownResourceHost({ readFile, captureScope: () => () => current });
      const source = new MarkdownString('![头像](pic.png)');
      source.baseUri = f.document.uri;
      const registration = createCodeLanguages(
        vi.fn(),
        undefined,
        () => () => current,
      ).registerHoverProvider('markdown', { provideHover: () => new Hover(source) });
      try {
        const pending = state.hover!.provideHover(f.model, f.at, f.token.token);
        await vi.waitFor(() => expect(readFile).toHaveBeenCalledOnce());
        if (action === 'scope') current = false;
        else if (action === 'cancel') f.token.cancel();
        else if (action === 'dispose') registration.dispose();
        else f.edit();
        release(new Uint8Array([1]));
        expect(await pending).toBeUndefined();
      } finally {
        registration.dispose();
        bridge.dispose();
      }
    },
  );
  it('retains document link targets and tooltips without opening every target, and resolves lazy links', async () => {
    const f = fixture(),
      resolveResource = vi.fn();
    const first = new DocumentLink(new Range(0, 1, 0, 8));
    first.tooltip = '打开双链';
    const target = { toString: () => 'file:///book/b.md#L3,4' } as vscode.Uri;
    const resolve = vi.fn(() => Promise.resolve(new DocumentLink(first.range, target)));
    createCodeLanguages(vi.fn(), resolveResource).registerDocumentLinkProvider('markdown', {
      provideDocumentLinks: () => [first],
      resolveDocumentLink: resolve,
    });
    const result = await state.links!.provideLinks(f.model, f.token.token);
    expect(result?.links[0]).toMatchObject({
      range: { startLineNumber: 1, startColumn: 2, endColumn: 9 },
      tooltip: '打开双链',
    });
    expect(result?.links[0]?.url).toBeUndefined();
    const link = await state.links!.resolveLink!(result!.links[0]!, f.token.token);
    expect(resolve).toHaveBeenCalledWith(first, f.token.token);
    expect(link?.url?.toString()).toBe('file:///book/b.md#L3,4');
    expect(resolveResource).not.toHaveBeenCalled();
    result!.dispose!();
    expect(await state.links!.resolveLink!(result!.links[0]!, f.token.token)).toBeUndefined();
  });
  it.each(['edit', 'close', 'cancel', 'dispose'] as const)(
    'drops pending document links after %s',
    async (action) => {
      const f = fixture();
      let release!: (links: vscode.DocumentLink[]) => void;
      const registration = createCodeLanguages(vi.fn()).registerDocumentLinkProvider('markdown', {
        provideDocumentLinks: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      });
      const pending = state.links!.provideLinks(f.model, f.token.token);
      if (action === 'cancel') f.token.cancel();
      else if (action === 'dispose') registration.dispose();
      else f[action]();
      release([new DocumentLink(new Range(0, 0, 0, 2))]);
      expect(await pending).toBeUndefined();
    },
  );
  it.each(['edit', 'close', 'cancel', 'dispose', 'release'] as const)(
    'drops pending lazy document link resolution after %s',
    async (action) => {
      const f = fixture();
      let release!: (link: vscode.DocumentLink) => void;
      const initial = new DocumentLink(new Range(0, 0, 0, 4));
      const registration = createCodeLanguages(vi.fn()).registerDocumentLinkProvider('markdown', {
        provideDocumentLinks: () => [initial],
        resolveDocumentLink: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      });
      const list = await state.links!.provideLinks(f.model, f.token.token);
      const pending = state.links!.resolveLink!(list!.links[0]!, f.token.token);
      if (action === 'cancel') f.token.cancel();
      else if (action === 'dispose') registration.dispose();
      else if (action === 'release') list!.dispose!();
      else f[action]();
      release(initial);
      expect(await pending).toBeUndefined();
    },
  );
  it('ignores invalid numeric link fragments and still opens the local document', async () => {
    const show = vi.fn(() =>
      Promise.resolve({ revealRange: vi.fn() } as unknown as vscode.TextEditor),
    );
    bindCodeEditorNavigation(show);
    const clean = { scheme: 'file', fragment: '', path: '/book/b.md' } as Monaco.Uri;
    const uri = {
      ...clean,
      fragment: `L${'9'.repeat(400)},2`,
      with: () => clean,
    } as unknown as Monaco.Uri;
    expect(await state.linkOpener!.open(uri)).toBe(true);
    expect(show).toHaveBeenCalledWith(clean, { preview: true });
  });
  it('routes local link line fragments to the workbench and keeps external links with the browser', async () => {
    const show = vi.fn(() =>
      Promise.resolve({ revealRange: vi.fn() } as unknown as vscode.TextEditor),
    );
    bindCodeEditorNavigation(show);
    const clean = { scheme: 'file', fragment: '', path: '/book/b.md' } as Monaco.Uri;
    const uri = { ...clean, fragment: 'L3,4', with: vi.fn(() => clean) } as unknown as Monaco.Uri;
    expect(await state.linkOpener!.open(uri)).toBe(true);
    expect(show).toHaveBeenCalledWith(clean, { preview: true, selection: new Range(2, 3, 2, 3) });
    expect(await state.linkOpener!.open({ scheme: 'https' } as Monaco.Uri)).toBe(false);
  });
  it('uses the request document and preserves Markdown metadata, legacy code blocks and explicit ranges', async () => {
    const f = fixture(),
      provide = vi.fn();
    const markdown = new MarkdownString('**说明**', true);
    markdown.isTrusted = { enabledCommands: ['safe'] };
    markdown.supportHtml = true;
    markdown.baseUri = f.document.uri;
    provide.mockReturnValue(
      new Hover(
        [markdown, { language: 'ts', value: '```\nconst n=1' }, '普通 Markdown'],
        new Range(1, 0, 1, 4),
      ),
    );
    createCodeLanguages(vi.fn()).registerHoverProvider(
      { scheme: 'file', language: 'markdown' },
      { provideHover: provide },
    );
    const result = await state.hover!.provideHover(f.model, f.at, f.token.token);
    expect(provide).toHaveBeenCalledWith(f.document, new Position(1, 2), f.token.token);
    expect(result?.contents[0]).toBe(markdown);
    expect(result?.contents[1]?.value).toBe('````ts\n```\nconst n=1\n````');
    expect(result?.range).toMatchObject({ startLineNumber: 2, startColumn: 1, endColumn: 5 });
  });
  it('infers an omitted hover range and does not invoke a provider for the wrong selector', async () => {
    const f = fixture(),
      provider = { provideHover: vi.fn(() => new Hover('说明')) };
    const api = createCodeLanguages(vi.fn());
    api.registerHoverProvider('plaintext', provider);
    expect(await state.hover!.provideHover(f.model, f.at, f.token.token)).toBeUndefined();
    expect(provider.provideHover).not.toHaveBeenCalled();
    api.registerHoverProvider('markdown', provider);
    expect((await state.hover!.provideHover(f.model, f.at, f.token.token))?.range).toMatchObject({
      startColumn: 2,
      endColumn: 4,
    });
  });
  it.each(['edit', 'close', 'cancel', 'dispose'] as const)(
    'drops a pending hover after %s',
    async (action) => {
      const f = fixture();
      let release!: (result: vscode.Hover) => void;
      const registration = createCodeLanguages(vi.fn()).registerHoverProvider('markdown', {
        provideHover: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      });
      const pending = state.hover!.provideHover(f.model, f.at, f.token.token);
      if (action === 'cancel') f.token.cancel();
      else if (action === 'dispose') registration.dispose();
      else f[action]();
      release(new Hover('过期'));
      expect(await pending).toBeUndefined();
    },
  );
  it('converts Locations and LocationLinks to actual target model URIs, retaining origin and target selections', async () => {
    const f = fixture(),
      uri = { toString: () => 'file:///book/roles.json5' } as vscode.Uri;
    const internal = {
      scheme: 'inmemory',
      toString: () => 'inmemory://anh/document/2',
    } as Monaco.Uri;
    const resolve = vi.fn(() => Promise.resolve(internal));
    createCodeLanguages(vi.fn(), resolve).registerDefinitionProvider('markdown', {
      provideDefinition: () => [
        {
          targetUri: uri,
          targetRange: new Range(2, 0, 4, 0),
          targetSelectionRange: new Range(3, 8, 3, 10),
          originSelectionRange: new Range(1, 1, 1, 3),
        },
      ],
    });
    const result = (await state.definition!.provideDefinition(
      f.model,
      f.at,
      f.token.token,
    )) as Monaco.languages.LocationLink[];
    expect(resolve).toHaveBeenCalledWith(uri);
    expect(result[0]).toMatchObject({
      uri: internal,
      range: { startLineNumber: 3, endLineNumber: 5 },
      targetSelectionRange: { startLineNumber: 4, startColumn: 9 },
      originSelectionRange: { startLineNumber: 2, startColumn: 2 },
    });
    createCodeLanguages(vi.fn(), resolve).registerDefinitionProvider('markdown', {
      provideDefinition: () => new Location(uri, new Position(3, 8)),
    });
    const direct = (await state.definition!.provideDefinition(
      f.model,
      f.at,
      f.token.token,
    )) as Monaco.languages.LocationLink[];
    expect(direct[0]?.range).toMatchObject({ startLineNumber: 4, startColumn: 9, endColumn: 9 });
  });
  it('checks liveness again while a target resource is being resolved', async () => {
    const f = fixture();
    let release!: (uri: Monaco.Uri) => void;
    createCodeLanguages(
      vi.fn(),
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    ).registerDefinitionProvider('markdown', {
      provideDefinition: () => new Location(f.document.uri, new Position(0, 0)),
    });
    const pending = state.definition!.provideDefinition(f.model, f.at, f.token.token);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    f.edit();
    release({} as Monaco.Uri);
    expect(await pending).toBeUndefined();
  });
  it('passes includeDeclaration to reference providers and omits unresolved resources', async () => {
    const f = fixture(),
      provide = vi.fn(() => [new Location(f.document.uri, new Range(1, 0, 1, 2))]);
    createCodeLanguages(vi.fn(), () => Promise.resolve(undefined)).registerReferenceProvider(
      'markdown',
      {
        provideReferences: provide,
      },
    );
    expect(
      await state.references!.provideReferences(
        f.model,
        f.at,
        { includeDeclaration: false },
        f.token.token,
      ),
    ).toEqual([]);
    expect(provide).toHaveBeenCalledWith(
      f.document,
      new Position(1, 2),
      { includeDeclaration: false },
      f.token.token,
    );
  });
  it('resolves repeated references in one file once instead of loading a model for each occurrence', async () => {
    const f = fixture(),
      resolve = vi.fn(() =>
        Promise.resolve({ toString: () => 'inmemory://document/2' } as Monaco.Uri),
      );
    createCodeLanguages(vi.fn(), resolve).registerReferenceProvider('markdown', {
      provideReferences: () => [
        new Location(f.document.uri, new Range(0, 0, 0, 2)),
        new Location(f.document.uri, new Range(2, 0, 2, 2)),
      ],
    });
    const result = await state.references!.provideReferences(
      f.model,
      f.at,
      { includeDeclaration: false },
      f.token.token,
    );
    expect(result).toHaveLength(2);
    expect(resolve).toHaveBeenCalledTimes(1);
  });
  it('opens F12 targets in the workbench with zero-based selections and reveals the destination', async () => {
    const show = vi.fn(() =>
      Promise.resolve({ revealRange: vi.fn() } as unknown as vscode.TextEditor),
    );
    bindCodeEditorNavigation(show);
    const resource = { scheme: 'inmemory' } as Monaco.Uri;
    expect(
      await state.opener!.openCodeEditor({} as Monaco.editor.ICodeEditor, resource, {
        lineNumber: 4,
        column: 9,
      }),
    ).toBe(true);
    expect(show).toHaveBeenCalledWith(resource, {
      preview: true,
      selection: new Range(3, 8, 3, 8),
    });
    const editor = await show.mock.results[0]!.value;
    expect(editor.revealRange).toHaveBeenCalledWith(new Range(3, 8, 3, 8));
    expect(
      await state.opener!.openCodeEditor(
        {} as Monaco.editor.ICodeEditor,
        { scheme: 'https' } as Monaco.Uri,
      ),
    ).toBe(false);
  });
});
