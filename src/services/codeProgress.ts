import { Notify } from 'quasar';
import type * as vscode from 'vscode';
import { CancellationTokenSource } from './codeRuntimePrimitives';
import { createCodeStatusBarItem } from './codeStatusBar';

export const ProgressLocation = { SourceControl: 1, Window: 10, Notification: 15 } as const;

/** View locations use a notification until Lite Editor supplies per-view progress surfaces. */
export async function withCodeProgress<R>(
  options: vscode.ProgressOptions,
  task: (
    progress: vscode.Progress<{ message?: string; increment?: number }>,
    token: vscode.CancellationToken,
  ) => Thenable<R>,
): Promise<R> {
  const cancellation = new CancellationTokenSource();
  let finished = false;
  let percentage: number | undefined;
  let message = '';
  let status: vscode.StatusBarItem | undefined;
  let notification: ReturnType<typeof Notify.create> | undefined;
  const caption = () => [message, percentage === undefined ? '' : `${Math.round(percentage)}%`].filter(Boolean).join(' · ');
  const render = () => {
    if (status) {
      status.text = `$(loading~spin) ${[options.title, caption()].filter(Boolean).join(' · ')}`;
      status.tooltip = options.title ?? message;
      status.show();
    } else notification?.({ caption: caption() });
  };
  try {
    if (Number(options.location) === ProgressLocation.Window) {
      status = createCodeStatusBarItem(undefined, Number.MAX_SAFE_INTEGER);
    } else {
      notification = Notify.create({
        group: false,
        timeout: 0,
        spinner: true,
        message: options.title ?? '正在处理…',
        closeBtn: false,
        actions: options.cancellable ? [{
          label: '取消', noDismiss: true,
          handler: () => {
            if (finished || cancellation.token.isCancellationRequested) return;
            cancellation.cancel();
            notification?.({ caption: '正在取消…', actions: [] });
          },
        }] : [],
      });
    }
    render();
    return await task({ report(value) {
      if (finished || cancellation.token.isCancellationRequested) return;
      if (value.message !== undefined) message = value.message;
      if (typeof value.increment === 'number' && Number.isFinite(value.increment)) {
        percentage = Math.max(0, Math.min(100, (percentage ?? 0) + value.increment));
      }
      render();
    } }, cancellation.token);
  } finally {
    finished = true;
    cancellation.dispose();
    status?.dispose();
    notification?.();
  }
}
