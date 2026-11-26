import { shallowReactive, shallowRef } from 'vue';
import type * as vscode from 'vscode';
import { Disposable } from '@anh/compat-core';

export type CodeStatusBarItem = {
  id: string;
  alignment: number;
  priority: number;
  visible: boolean;
  text: string;
  name: string | undefined;
  tooltip: string | vscode.MarkdownString | undefined;
  command: string | vscode.Command | undefined;
  color: string | vscode.ThemeColor | undefined;
  backgroundColor: vscode.ThemeColor | undefined;
  accessibilityInformation: vscode.AccessibilityInformation | undefined;
  show(): void;
  hide(): void;
  dispose(): void;
};
export const statusBarItems = shallowRef<CodeStatusBarItem[]>([]);
let serial = 0;
export function createCodeStatusBarItem(
  idOrAlignment?: string | vscode.StatusBarAlignment,
  alignmentOrPriority?: vscode.StatusBarAlignment | number,
  priority?: number,
): vscode.StatusBarItem {
  const id = typeof idOrAlignment === 'string' ? idOrAlignment : `lite.status.${++serial}`;
  const alignment =
    typeof idOrAlignment === 'string' ? (alignmentOrPriority ?? 1) : (idOrAlignment ?? 1);
  const rank = typeof idOrAlignment === 'string' ? (priority ?? 0) : (alignmentOrPriority ?? 0);
  let disposed = false;
  const item = shallowReactive<CodeStatusBarItem>({
    id,
    alignment,
    priority: rank,
    visible: false,
    text: '',
    name: undefined,
    tooltip: undefined,
    command: undefined,
    color: undefined,
    backgroundColor: undefined,
    accessibilityInformation: undefined,
    show() {
      if (!disposed) item.visible = true;
    },
    hide() {
      item.visible = false;
    },
    dispose() {
      disposed = true;
      item.visible = false;
      statusBarItems.value = statusBarItems.value.filter((value) => value !== item);
    },
  });
  statusBarItems.value = [...statusBarItems.value, item];
  return item as unknown as vscode.StatusBarItem;
}
const messages: { id: number; text: string }[] = [];
let messageItem: vscode.StatusBarItem | undefined;
export function setCodeStatusBarMessage(
  text: string,
  timeoutOrThenable?: number | Thenable<unknown>,
): vscode.Disposable {
  const id = ++serial;
  messages.push({ id, text });
  const refresh = () => {
    const latest = messages.at(-1);
    if (!latest) {
      messageItem?.dispose();
      messageItem = undefined;
      return;
    }
    messageItem ??= createCodeStatusBarItem('lite.status.message', 1, Number.MAX_SAFE_INTEGER);
    messageItem.text = latest.text;
    messageItem.show();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const disposable = new Disposable(() => {
    if (timer !== undefined) clearTimeout(timer);
    const index = messages.findIndex((value) => value.id === id);
    if (index >= 0) messages.splice(index, 1);
    refresh();
  });
  refresh();
  if (typeof timeoutOrThenable === 'number')
    timer = setTimeout(() => disposable.dispose(), timeoutOrThenable);
  else if (timeoutOrThenable)
    void Promise.resolve(timeoutOrThenable).then(
      () => disposable.dispose(),
      () => disposable.dispose(),
    );
  return disposable;
}
