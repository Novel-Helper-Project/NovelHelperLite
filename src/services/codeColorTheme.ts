import { Disposable } from '@anh/compat-core';
import type * as vscode from 'vscode';
export enum ColorThemeKind { Light = 1, Dark = 2, HighContrast = 3, HighContrastLight = 4 }
export function getCodeColorTheme() {
  const classes = typeof document === 'undefined' ? undefined : document.body.classList;
  return { kind: classes?.contains('vscode-high-contrast-light') ? ColorThemeKind.HighContrastLight
    : classes?.contains('vscode-high-contrast') ? ColorThemeKind.HighContrast
    : classes?.contains('theme-light') ? ColorThemeKind.Light : ColorThemeKind.Dark };
}
export const onDidChangeCodeColorTheme: vscode.Event<vscode.ColorTheme> = (listener, thisArgs, disposables) => {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return new Disposable(() => {});
  let signature = `${getCodeColorTheme().kind}:${document.body.dataset.anhColorTheme ?? ''}`;
  const observer = new MutationObserver(() => {
    const theme = getCodeColorTheme();
    const next = `${theme.kind}:${document.body.dataset.anhColorTheme ?? ''}`;
    if (next !== signature) {
      signature = next;
      listener.call(thisArgs, theme);
    }
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-anh-color-theme'] });
  const disposable = new Disposable(() => observer.disconnect());
  disposables?.push(disposable); return disposable;
};
