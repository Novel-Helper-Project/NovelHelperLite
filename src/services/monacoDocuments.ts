import * as monaco from 'monaco-editor';
import { watch } from 'vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { registerSnippetVariableResolver } from 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetVariables.js';
import { codeSnippetVariable } from './codeSnippetVariables';
import { inferMonacoLanguageId, normalizeMonacoLanguageId } from './monacoLanguageUtils';
export { inferMonacoLanguageId, normalizeMonacoLanguageId } from './monacoLanguageUtils';
const models = new Map<number, monaco.editor.ITextModel>();
const bindings = new Map<number, () => void>();
const workspace = useWorkspaceStore();
// Keep a document's undo history while it has any open tab, including cached tabs.
watch(
  () => workspace.state.openFiles.map((file) => file.uid),
  (ids) => {
    const open = new Set(ids);
    for (const [uid, model] of models)
      if (!open.has(uid)) {
        bindings.get(uid)?.();
        bindings.delete(uid);
        model.dispose();
        models.delete(uid);
      }
  },
  { flush: 'post' },
);
function resolveDocumentLanguage(
  file: OpenFile,
  requestedLanguage: string,
  forceLanguage = false,
): string {
  const normalized = normalizeMonacoLanguageId(requestedLanguage);
  if (forceLanguage) return normalized;
  if (normalized === 'plaintext') {
    const inferred = inferMonacoLanguageId(file.name, file.mime);
    if (inferred !== 'plaintext') return inferred;
  }
  return normalized;
}

export function getMonacoDocument(
  file: OpenFile,
  language: string,
  options?: { forceLanguage?: boolean },
): monaco.editor.ITextModel {
  const targetLanguage = resolveDocumentLanguage(file, language, options?.forceLanguage === true);
  let model = models.get(file.uid);
  if (!model || model.isDisposed()) {
    bindings.get(file.uid)?.();
    // Keep an extension's explicit language identity even before it supplies tokenization.
    // Monaco otherwise silently changes unknown language IDs to plaintext.
    if (!monaco.languages.getLanguages().some(value => value.id === targetLanguage)) {
      monaco.languages.register({ id: targetLanguage });
    }
    model = monaco.editor.createModel(
      file.content,
      targetLanguage,
      monaco.Uri.parse(`inmemory://anh/document/${file.uid}`),
    );
    models.set(file.uid, model);
    const retained = model;
    const variables = registerSnippetVariableResolver(model, name => {
      const current = workspace.state.openFiles.find(document => document.uid === file.uid);
      return current ? codeSnippetVariable(current, name) : undefined;
    });
    const unwatch = watch(
        () => workspace.state.openFiles.find((document) => document.uid === file.uid)?.content,
        (content) => {
          if (content !== undefined && !retained.isDisposed()) synchronizeModel(retained, content);
        },
        { flush: 'sync' },
      );
    bindings.set(file.uid, () => { unwatch(); variables.dispose(); });
  } else if (
    typeof model.getLanguageId === 'function' &&
    typeof monaco.editor.setModelLanguage === 'function'
  ) {
    const currentLanguage = model.getLanguageId();
    const shouldUpdateLanguage =
      currentLanguage !== targetLanguage &&
      (options?.forceLanguage === true ||
        currentLanguage === 'plaintext' ||
        currentLanguage === 'jsonc' ||
        targetLanguage !== 'plaintext');
    if (shouldUpdateLanguage) {
      if (!monaco.languages.getLanguages().some(value => value.id === targetLanguage)) {
        monaco.languages.register({ id: targetLanguage });
      }
      monaco.editor.setModelLanguage(model, targetLanguage);
    }
  }
  // A retained model may have no mounted view while another editor changes the document.
  synchronizeModel(model, file.content);
  return model;
}

/** Every view shares the same text and undo history, including views with no Monaco widget. */
function synchronizeModel(model: monaco.editor.ITextModel, content: string) {
  const previous = model.getValue();
  const eol = typeof model.getEOL === 'function' ? model.getEOL() : '\n';
  const target =
    eol === '\r\n' ? content.replace(/\r\n|\r|\n/g, '\r\n') : content.replace(/\r\n|\r/g, '\n');
  if (previous === target) return;
  model.pushStackElement();
  if (typeof model.getPositionAt === 'function') {
    let prefix = 0;
    const minLen = Math.min(previous.length, target.length);
    while (prefix < minLen && previous.charCodeAt(prefix) === target.charCodeAt(prefix)) {
      prefix++;
    }
    let suffix = 0;
    const maxSuffix = minLen - prefix;
    while (
      suffix < maxSuffix &&
      previous.charCodeAt(previous.length - 1 - suffix) ===
        target.charCodeAt(target.length - 1 - suffix)
    ) {
      suffix++;
    }
    const start = model.getPositionAt(prefix);
    const end = model.getPositionAt(previous.length - suffix);
    const replacement = target.slice(prefix, target.length - suffix);
    model.pushEditOperations(
      null,
      [
        {
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          text: replacement,
        },
      ],
      () => null,
    );
  } else {
    model.pushEditOperations(null, [{ range: model.getFullModelRange(), text: target }], () => null);
  }
  model.pushStackElement();
}
