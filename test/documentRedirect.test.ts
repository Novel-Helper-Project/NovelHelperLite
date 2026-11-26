import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const state = vi.hoisted(() => ({
  docs: [] as vscode.TextDocument[],
  active: undefined as vscode.TextDocument | undefined,
  open: vi.fn(),
}));
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable } = await import('@anh/compat-core');
  return {
    EventEmitter,
    Disposable,
    Uri: { parse: (uri: string) => uri },
    workspace: {
      get textDocuments() {
        return state.docs;
      },
      openTextDocument: state.open,
    },
    window: {
      get activeTextEditor() {
        return state.active ? { document: state.active } : undefined;
      },
    },
  };
});
import { DocumentRedirect } from '../../andrea-novel-helper/src/context/documentRedirect';
import { previewDocumentRedirect } from '../../andrea-novel-helper/src/context/previewRedirect';
import { commentDocumentRedirect } from '../../andrea-novel-helper/src/context/commentRedirect';
import {
  getEffectiveSourceDocument,
  onDidChangeSourceDocument,
} from '../../andrea-novel-helper/src/context/effectiveDocument';
const doc = (name: string) =>
  ({ uri: { toString: () => name }, isClosed: false }) as vscode.TextDocument;
afterEach(() => {
  previewDocumentRedirect.setSource(undefined);
  commentDocumentRedirect.setSource(undefined);
  state.docs = [];
  state.active = undefined;
  state.open.mockReset();
});
describe('shared Code source document redirects', () => {
  it('gives comments then preview priority over a different text editor and never falls back while a source is opening', () => {
    const editor = doc('editor'),
      preview = doc('preview'),
      comment = doc('comment');
    state.docs = [editor, preview, comment];
    state.active = editor;
    const listener = vi.fn(),
      event = onDidChangeSourceDocument(listener);
    expect(getEffectiveSourceDocument()).toBe(editor);
    previewDocumentRedirect.setSource('preview');
    expect(getEffectiveSourceDocument()).toBe(preview);
    commentDocumentRedirect.setSource('comment');
    expect(getEffectiveSourceDocument()).toBe(comment);
    commentDocumentRedirect.setSource(undefined);
    expect(getEffectiveSourceDocument()).toBe(preview);
    previewDocumentRedirect.setSource('opening');
    expect(getEffectiveSourceDocument()).toBeUndefined();
    previewDocumentRedirect.setSource(undefined);
    expect(getEffectiveSourceDocument()).toBe(editor);
    event.dispose();
    const before = listener.mock.calls.length;
    previewDocumentRedirect.setSource('preview');
    expect(listener).toHaveBeenCalledTimes(before);
  });
  it('makes ownership safe across same-source panes, closing and asynchronous workspace retirement', async () => {
    const redirect = new DocumentRedirect(),
      source = doc('source');
    const a = redirect.bind('source'),
      b = redirect.bind('source');
    a.dispose();
    expect(redirect.isActive).toBe(true);
    state.docs = [source];
    expect(redirect.getSourceDocumentSync()).toBe(source);
    redirect.clearDocument(source);
    expect(redirect.isActive).toBe(false);
    b.dispose();
    let resolve!: (doc: vscode.TextDocument) => void;
    state.docs = [];
    state.open.mockReturnValue(
      new Promise<vscode.TextDocument>((done) => {
        resolve = done;
      }),
    );
    redirect.setSource('source');
    const pending = redirect.getSourceDocument();
    redirect.setSource('another');
    resolve(source);
    expect(await pending).toBeUndefined();
    redirect.dispose();
  });
});
