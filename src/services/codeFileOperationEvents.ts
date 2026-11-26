/** Editor file gestures / WorkspaceEdit events. Raw workspace.fs calls do not emit these. */
import type * as vscode from 'vscode';
import { EventEmitter } from '@anh/compat-core';
import { CancellationTokenSource } from './codeRuntimePrimitives';

const willCreate = new EventEmitter<vscode.FileWillCreateEvent>(), didCreate = new EventEmitter<vscode.FileCreateEvent>();
const willRename = new EventEmitter<vscode.FileWillRenameEvent>(), didRename = new EventEmitter<vscode.FileRenameEvent>();
const willDelete = new EventEmitter<vscode.FileWillDeleteEvent>(), didDelete = new EventEmitter<vscode.FileDeleteEvent>();
export const codeFileOperationEvents = {
  onWillCreateFiles: willCreate.event, onDidCreateFiles: didCreate.event,
  onWillRenameFiles: willRename.event, onDidRenameFiles: didRename.event,
  onWillDeleteFiles: willDelete.event, onDidDeleteFiles: didDelete.event,
};
export type CodeFileGesture = { kind: 'create' | 'delete'; uri: vscode.Uri } | { kind: 'rename'; uri: vscode.Uri; target: vscode.Uri };
/** waitUntil must be called while dispatching. Late/failed listeners cannot enqueue late edits. */
export async function collectCodeFileEdits(operation: CodeFileGesture): Promise<vscode.WorkspaceEdit[]> {
  const pending: Promise<void>[] = [], edits: (vscode.WorkspaceEdit | undefined)[] = [];
  const cancellation = new CancellationTokenSource(), token = cancellation.token;
  let accepting = true, finished = false;
  const waitUntil = (thenable: Thenable<vscode.WorkspaceEdit>) => {
    if (!accepting) throw new Error('waitUntil 必须在文件事件回调期间调用');
    const index = pending.length;
    pending.push(Promise.resolve(thenable).then(edit => { if (!finished) edits[index] = edit; }, () => {}));
  };
  if (operation.kind === 'rename') willRename.fire({ files: [{ oldUri: operation.uri, newUri: operation.target }], waitUntil, token });
  else if (operation.kind === 'create') willCreate.fire({ files: [operation.uri], waitUntil, token });
  else willDelete.fire({ files: [operation.uri], waitUntil, token });
  accepting = false;
  if (!pending.length) { cancellation.dispose(); return []; }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(pending),
      new Promise<undefined>(resolve => { timer = setTimeout(() => { finished = true; cancellation.cancel(); resolve(undefined); }, 1500); }),
    ]);
    return edits.filter((edit): edit is vscode.WorkspaceEdit => !!edit);
  } finally { finished = true; if (timer) clearTimeout(timer); cancellation.dispose(); }
}
export function emitCodeFileOperation(operation: CodeFileGesture) {
  if (operation.kind === 'rename') didRename.fire({ files: [{ oldUri: operation.uri, newUri: operation.target }] });
  else if (operation.kind === 'create') didCreate.fire({ files: [operation.uri] });
  else didDelete.fire({ files: [operation.uri] });
}
