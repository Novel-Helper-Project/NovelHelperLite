import type * as vscode from 'vscode';
import { DataTransfer, DataTransferItem } from '@anh/compat-core';
import { CancellationTokenSource } from './codeRuntimePrimitives';

// Browser transfers contain only an opaque session ID; extension objects never enter the DOM.
export const treeDragMarker = 'application/x-lite-editor-tree-drag';
const sessions = new Map<string, CodeTreeDrag>();
const lower = (types: readonly string[]) => types.map((type) => type.toLowerCase());
export const treeMimeType = (id: string) => `application/vnd.code.tree.${id.toLowerCase()}`;

export class CodeTreeDrag {
  readonly id = crypto.randomUUID();
  readonly data = new DataTransfer();
  readonly cancellation = new CancellationTokenSource();
  readonly ready: Promise<void>;
  readonly mimeTypes: string[];
  private claimed = false;
  private ended = false;
  constructor(
    readonly treeId: string,
    readonly controller: vscode.TreeDragAndDropController<unknown>,
    readonly current: () => boolean,
    source: readonly unknown[],
    readonly uris: string[],
  ) {
    this.mimeTypes = [
      ...new Set([
        treeMimeType(treeId),
        ...lower(controller.dragMimeTypes),
        ...(uris.length ? ['text/uri-list'] : []),
      ]),
    ];
    this.data.set(treeMimeType(treeId), new DataTransferItem(source));
    if (uris.length) this.data.set('text/uri-list', new DataTransferItem(uris.join('\r\n')));
    sessions.set(this.id, this);
    this.ready = Promise.resolve().then(async () => {
      if (this.valid) await controller.handleDrag?.(source, this.data, this.cancellation.token);
    });
    // A cancelled drag can finish before any drop consumes its Promise.
    void this.ready.catch(() => {
      this.cancel();
    });
  }
  get valid() {
    return !this.ended && this.current() && !this.cancellation.token.isCancellationRequested;
  }
  claim() {
    if (this.claimed || !this.valid) return false;
    this.claimed = true;
    return true;
  }
  endBrowserDrag() {
    if (!this.claimed) this.cancel();
  }
  cancel() {
    if (this.ended) return;
    this.ended = true;
    sessions.delete(this.id);
    this.cancellation.dispose(true);
  }
  writeBrowserTransfer(transfer: globalThis.DataTransfer) {
    transfer.effectAllowed = 'copyMove';
    transfer.setData(treeDragMarker, this.id);
    for (const type of this.mimeTypes) transfer.setData(type, '');
    if (this.uris.length) transfer.setData('text/uri-list', this.uris.join('\r\n'));
  }
}

export function browserTreeDrag(transfer: globalThis.DataTransfer) {
  return sessions.get(transfer.getData(treeDragMarker));
}
export function acceptsTreeDrop(
  controller: vscode.TreeDragAndDropController<unknown>,
  types: readonly string[],
) {
  const accepted = new Set(lower(controller.dropMimeTypes));
  return lower(types).some((type) => accepted.has(type));
}

/** Capture browser data synchronously during drop; the browser revokes access afterwards. */
export function captureBrowserTreeDrop(
  transfer: globalThis.DataTransfer,
  current: () => boolean,
): DataTransfer {
  const result = new DataTransfer();
  for (const type of Array.from(transfer.types)) {
    if (type.toLowerCase() !== treeDragMarker && type.toLowerCase() !== 'files')
      result.set(type, new DataTransferItem(transfer.getData(type)));
  }
  for (const [index, file] of Array.from(transfer.files).entries()) {
    const item = new DataTransferItem(undefined);
    const value: vscode.DataTransferFile = {
      name: file.name,
      async data() {
        if (!current()) throw new Error('拖放文件已失效');
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!current()) throw new Error('拖放文件已失效');
        return bytes;
      },
    };
    item.asFile = () => value;
    // File items have individual keys so two files with the same MIME type both survive.
    result.set(`application/vnd.lite-editor.file.${index}`, item);
  }
  return result;
}

export async function performTreeDrop<T>(options: {
  controller: vscode.TreeDragAndDropController<T>;
  target: T | undefined;
  input: CodeTreeDrag | DataTransfer;
  current: () => boolean;
  cancellation: CancellationTokenSource;
}): Promise<boolean> {
  const { controller, input, cancellation } = options;
  const session = input instanceof CodeTreeDrag ? input : undefined;
  if (session && !session.claim()) return false;
  const sourceCancellation = session?.cancellation.token.onCancellationRequested(() =>
    cancellation.cancel(),
  );
  const valid = () =>
    options.current() && !cancellation.token.isCancellationRequested && (!session || session.valid);
  try {
    if (session) {
      let subscription: vscode.Disposable | undefined;
      try {
        await Promise.race([
          session.ready,
          new Promise<void>((resolve) => {
            if (cancellation.token.isCancellationRequested) resolve();
            else subscription = cancellation.token.onCancellationRequested(() => resolve());
          }),
        ]);
      } finally {
        subscription?.dispose();
      }
    }
    if (!valid()) return false;
    const accepted = new Set(lower(controller.dropMimeTypes));
    const filtered = new DataTransfer();
    for (const [type, item] of session?.data ?? (input as DataTransfer)) {
      const available =
        !session || session.controller === controller || session.mimeTypes.includes(type);
      if (available && (accepted.has(type) || (accepted.has('files') && item.asFile())))
        filtered.set(type, item);
    }
    if (![...filtered].length || !controller.handleDrop) return false;
    await controller.handleDrop(options.target, filtered, cancellation.token);
    return true;
  } finally {
    sourceCancellation?.dispose();
    session?.cancel();
    cancellation.dispose();
  }
}
