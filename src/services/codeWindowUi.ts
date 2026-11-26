import { Dialog, Notify } from 'quasar';
import type * as vscode from 'vscode';

type Item = string | vscode.MessageItem;
export function showCodeMessage<T extends Item>(
  type: 'info' | 'warning' | 'negative',
  message: string,
  first?: vscode.MessageOptions | T,
  ...rest: T[]
): Promise<T | undefined> {
  const options: vscode.MessageOptions =
    first && typeof first === 'object' && !('title' in first)
      ? (first)
      : {};
  const items =
    first === undefined || (typeof first === 'object' && !('title' in first))
      ? rest
      : [first as T, ...rest];
  const label = (item: Item) => (typeof item === 'string' ? item : item.title);
  return new Promise((resolve) => {
    let finished = false;
    const finish = (item?: T) => {
      if (!finished) {
        finished = true;
        resolve(item);
      }
    };
    if (options.modal) {
      Dialog.create({
        title: type === 'negative' ? '错误' : type === 'warning' ? '提示' : '信息',
        message: options.detail ? `${message}\n\n${options.detail}` : message,
        ...(items.length
          ? {
              options: {
                type: 'radio' as const,
                model: '0',
                items: items.map((item, index) => ({ label: label(item), value: String(index) })),
              },
            }
          : {}),
        ok: { label: '确定' },
        cancel: { label: '取消', flat: true },
      })
        .onOk((index: string) => finish(items[Number(index)]))
        .onCancel(() =>
          finish(items.find((item) => typeof item !== 'string' && item.isCloseAffordance)),
        );
    } else {
      const dismiss = Notify.create({
        type,
        message,
        actions: items.map((item) => ({
          label: label(item),
          handler: () => {
            finish(item);
            dismiss();
          },
        })),
        onDismiss: () => finish(),
        timeout: items.length ? 0 : 4000,
        closeBtn: true,
      });
    }
  });
}
export const messageApi = {
  showInformationMessage: <T extends Item>(
    message: string,
    first?: vscode.MessageOptions | T,
    ...items: T[]
  ) => showCodeMessage('info', message, first, ...items),
  showWarningMessage: <T extends Item>(
    message: string,
    first?: vscode.MessageOptions | T,
    ...items: T[]
  ) => showCodeMessage('warning', message, first, ...items),
  showErrorMessage: <T extends Item>(
    message: string,
    first?: vscode.MessageOptions | T,
    ...items: T[]
  ) => showCodeMessage('negative', message, first, ...items),
};
