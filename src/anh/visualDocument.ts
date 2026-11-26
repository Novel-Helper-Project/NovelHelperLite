import type { VisualDocumentHost } from '../../../andrea-novel-helper/src/compat-core/visualDocumentController';
import { EventEmitter } from '@anh/compat-core';
import { watch } from 'vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { getCodeTextDocument } from 'src/services/codeTextDocuments';

interface ControllerApi { sourceChanged(): void; receive(message: unknown): Promise<void>; save(): Promise<boolean>; dispose(): void }
/** ANH visual views use Lite Editor's real shared document and undo history. */
export function createAnhVisualDocument(file: OpenFile, Controller: new (host: VisualDocumentHost) => ControllerApi) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const canonical = () => store.state.openFiles.find(item => item.uid === file.uid);
  const model = getMonacoDocument(file, 'plaintext');
  const document = getCodeTextDocument(() => canonical() ?? file, model);
  const messages = new EventEmitter<unknown>();
  let disposed = false, retired = false;
  const session = watch(() => [store.state.rootEntry, store.state.workspaceId] as const, () => { retired = true; }, { flush: 'sync' });
  const valid = () => !disposed && !retired && !!root && !model.isDisposed() &&
    store.state.rootEntry === root && store.state.workspaceId === id && canonical()?.path === file.path;
  const publish = (message: unknown) => { if (valid()) messages.fire(message); };
  const controller = new Controller({
    getText: () => document.getText(),
    isCurrent: valid,
    postMessage: publish,
    replaceText(text, expected) {
      if (!valid() || document.getText() !== expected) return false;
      model.pushStackElement();
      model.pushEditOperations(null, [{ range: model.getFullModelRange(), text }], () => null);
      model.pushStackElement();
      return valid() && document.getText() === text;
    },
    save: () => valid() ? document.save() : Promise.resolve(false),
  });
  const changes = model.onDidChangeContent(() => controller.sourceChanged());
  return {
    root, valid, publish,
    save: () => controller.save(),
    onMessage: (listener: (message: unknown) => void) => { const subscription = messages.event(listener); return () => subscription.dispose(); },
    postMessage: (message: unknown) => { void controller.receive(message); },
    dispose() { disposed = true; session(); controller.dispose(); changes.dispose(); messages.dispose(); },
  };
}
