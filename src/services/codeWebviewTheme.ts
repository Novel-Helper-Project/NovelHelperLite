export interface CodeWebviewTheme {
  kind: 'vscode-dark' | 'vscode-light' | 'vscode-high-contrast' | 'vscode-high-contrast-light';
  styles: Record<string, string>;
}

/** Isolated webviews cannot inherit CSS variables from the workbench document. */
export function readCodeWebviewTheme(): CodeWebviewTheme {
  const root = getComputedStyle(document.documentElement), body = getComputedStyle(document.body);
  const styles: Record<string, string> = {};
  for (const computed of [root, body]) {
    for (let index = 0; index < computed.length; index++) {
      const key = computed.item(index);
      if (key.startsWith('--vscode-')) styles[key] = computed.getPropertyValue(key).trim();
    }
  }
  // Explicitly copy inline custom properties as well (some engines omit unregistered --* keys from getComputedStyle iteration).
  for (const inlineStyle of [document.documentElement.style, document.body.style]) {
    for (let index = 0; index < inlineStyle.length; index++) {
      const key = inlineStyle.item(index);
      if (key.startsWith('--vscode-')) {
        const value = inlineStyle.getPropertyValue(key).trim();
        if (value) styles[key] = value;
      }
    }
  }
  const bodyClasses = document.body.classList;
  const kind: CodeWebviewTheme['kind'] = bodyClasses.contains('vscode-high-contrast-light')
    ? 'vscode-high-contrast-light'
    : bodyClasses.contains('vscode-high-contrast')
      ? 'vscode-high-contrast'
      : bodyClasses.contains('theme-light') || document.documentElement.classList.contains('theme-light')
        ? 'vscode-light'
        : 'vscode-dark';
  styles['--vscode-font-family'] ||= body.fontFamily || 'system-ui, sans-serif';
  styles['--vscode-font-size'] ||= body.fontSize || '13px';
  styles['--vscode-font-weight'] ||= body.fontWeight || '400';
  styles['--vscode-button-secondaryForeground'] ||= styles['--vscode-foreground'] ?? '';
  styles['--vscode-textLink-foreground'] ||= styles['--vscode-focusBorder'] ?? '';
  styles['--vscode-panel-border'] ||= styles['--vscode-border'] ?? '';
  styles['--vscode-list-hoverBackground'] ||= styles['--vscode-button-secondaryHoverBackground'] ?? '';
  return { kind, styles };
}

/** This self-contained function is also serialized into the isolated bootstrap. */
export function applyCodeWebviewTheme(target: Document, theme: CodeWebviewTheme) {
  const root = target.documentElement;
  // Remove retired host variables when a theme no longer contributes them.
  for (let index = root.style.length - 1; index >= 0; index--) {
    const key = root.style.item(index);
    if (key.startsWith('--vscode-') && !(key in theme.styles)) root.style.removeProperty(key);
  }
  for (const [key, value] of Object.entries(theme.styles)) {
    if (key.startsWith('--vscode-')) root.style.setProperty(key, value);
  }
  const isLight = theme.kind === 'vscode-light' || theme.kind === 'vscode-high-contrast-light';
  target.body.classList.remove(
    'vscode-light',
    'vscode-dark',
    'vscode-high-contrast',
    'vscode-high-contrast-light',
    'body--light',
    'body--dark',
  );
  target.body.classList.add(theme.kind, isLight ? 'body--light' : 'body--dark');
  target.body.dataset.vscodeThemeKind = theme.kind;
  root.style.colorScheme = isLight ? 'light' : 'dark';
}
