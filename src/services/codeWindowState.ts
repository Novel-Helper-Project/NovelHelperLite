import { EventEmitter, Disposable } from '@anh/compat-core';
import type * as vscode from 'vscode';

let current: vscode.WindowState = Object.freeze({ focused: true, active: true });
const changes = new EventEmitter<vscode.WindowState>();
export const onDidChangeCodeWindowState = changes.event;
export const getCodeWindowState = () => current;
export function updateCodeWindowState(focused: boolean, active = focused) {
  if (current.focused === focused && current.active === active) return;
  current = Object.freeze({ focused, active });
  changes.fire(current);
}

/** Browser/WebView focus is a general editor API, independent of ANH's timer. */
export function bindCodeWindowState(target: Window = window, page: Document = document) {
  const refresh = () => updateCodeWindowState(page.visibilityState !== 'hidden' && page.hasFocus(), page.visibilityState !== 'hidden');
  const blur = () => updateCodeWindowState(false, page.visibilityState !== 'hidden');
  target.addEventListener('focus', refresh);
  target.addEventListener('blur', blur);
  page.addEventListener('visibilitychange', refresh);
  refresh();
  return new Disposable(() => {
    target.removeEventListener('focus', refresh);
    target.removeEventListener('blur', blur);
    page.removeEventListener('visibilitychange', refresh);
  });
}
