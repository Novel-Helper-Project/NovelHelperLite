import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  applyCodeColorTheme,
  BUILTIN_COLOR_THEMES,
  findColorTheme,
  importVsCodeThemeJson,
  listColorThemes,
  parseVsCodeThemeJson,
  removeCustomColorTheme,
  resolveThemeForSelection,
} from '../src/services/codeThemeService';
import { ColorThemeKind } from '../src/services/codeColorTheme';
import { applyCodeWebviewTheme, readCodeWebviewTheme } from '../src/services/codeWebviewTheme';

vi.mock('monaco-editor', () => ({
  editor: {
    defineTheme: vi.fn(),
    setTheme: vi.fn(),
  },
}));

describe('VS Code compatible color theme system', () => {
  let dom: JSDOM;
  const storage = new Map<string, string>();

  beforeEach(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>');
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    storage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    dom.window.close();
  });

  it('provides curated dark, light, writing-friendly, and high-contrast built-in themes', () => {
    const ids = BUILTIN_COLOR_THEMES.map((theme) => theme.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'Default Dark Modern',
        'Default Light Modern',
        'One Dark Pro',
        'Solarized Light',
        'Solarized Dark',
        'Nord',
        'Tokyo Night',
        'GitHub Light',
        'Default High Contrast',
        'Default High Contrast Light',
      ]),
    );
    expect(resolveThemeForSelection('auto', 'auto', false).id).toBe('Default Light Modern');
    expect(resolveThemeForSelection('auto', 'auto', true).id).toBe('Default Dark Modern');
    expect(resolveThemeForSelection('Solarized Light', 'dark', true).id).toBe('Solarized Light');
  });

  it('applies VS Code CSS variables and body classes for dark, light, and high-contrast themes', () => {
    const solarized = findColorTheme('Solarized Light')!;
    applyCodeColorTheme(solarized);
    expect(document.documentElement.style.getPropertyValue('--vscode-editor-background')).toBe('#fdf6e3');
    expect(document.documentElement.style.getPropertyValue('--vscode-main-bg')).toBe('#fdf6e3');
    // Inline variables must also be applied directly on <body> so body.theme-light / body.theme-dark rules cannot shadow them.
    expect(document.body.style.getPropertyValue('--vscode-editor-background')).toBe('#fdf6e3');
    expect(document.body.style.getPropertyValue('--vscode-main-bg')).toBe('#fdf6e3');
    expect(document.body.style.getPropertyValue('--vscode-sideBar-background')).toBe('#eee8d5');
    expect(document.body.classList.contains('theme-light')).toBe(true);
    expect(document.body.classList.contains('vscode-light')).toBe(true);
    expect(document.body.dataset.anhColorTheme).toBe('Solarized Light');

    const nord = findColorTheme('Nord')!;
    applyCodeColorTheme(nord);
    expect(document.body.classList.contains('theme-dark')).toBe(true);
    expect(document.body.classList.contains('vscode-dark')).toBe(true);
    expect(document.body.style.getPropertyValue('--vscode-editor-background')).toBe('#2e3440');
    expect(document.body.style.getPropertyValue('--vscode-sideBar-background')).toBe('#272c36');
    expect(document.body.style.getPropertyValue('--vscode-titleBar-activeBackground')).toBe('#242933');

    const hc = findColorTheme('Default High Contrast')!;
    applyCodeColorTheme(hc);
    expect(document.body.classList.contains('theme-dark')).toBe(true);
    expect(document.body.classList.contains('vscode-high-contrast')).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--vscode-editor-background')).toBe('#000000');
    expect(document.body.style.getPropertyValue('--vscode-editor-background')).toBe('#000000');
  });

  it('imports standard VS Code theme JSON/JSONC with colors and tokenColors, persists, and removes cleanly', () => {
    const jsonc = `{
      // Standard VS Code theme with comments and trailing commas
      "name": "Ink Paper",
      "type": "light",
      "colors": {
        "editor.background": "#faf5eb",
        "editor.foreground": "#2c2a29",
        "sideBar.background": "#f1eadc",
      },
      "tokenColors": [
        { "scope": ["comment", "punctuation.definition.comment"], "settings": { "foreground": "#8c857b", "fontStyle": "italic" } },
      ],
    }`;
    const parsed = parseVsCodeThemeJson(jsonc);
    expect(parsed.kind).toBe(ColorThemeKind.Light);
    expect(parsed.colors['editor.background']).toBe('#faf5eb');
    expect(parsed.tokenRules).toHaveLength(2);
    expect(parsed.tokenRules?.[0]).toEqual({ token: 'comment', foreground: '8c857b', fontStyle: 'italic' });

    const imported = importVsCodeThemeJson(jsonc);
    expect(listColorThemes().some((theme) => theme.id === imported.id)).toBe(true);
    applyCodeColorTheme(imported);
    expect(document.documentElement.style.getPropertyValue('--vscode-editor-background')).toBe('#faf5eb');
    expect(document.body.style.getPropertyValue('--vscode-editor-background')).toBe('#faf5eb');
    expect(document.body.style.getPropertyValue('--vscode-sideBar-background')).toBe('#f1eadc');
    expect(document.body.style.getPropertyValue('--vscode-tab-activeBackground')).toBe('#faf5eb');

    expect(removeCustomColorTheme(imported.id)).toBe(true);
    expect(listColorThemes().some((theme) => theme.id === imported.id)).toBe(false);
  });

  it('syncs both vscode-* and Quasar body--dark/body--light classes into isolated webview iframes', () => {
    vi.stubGlobal('getComputedStyle', dom.window.getComputedStyle.bind(dom.window));
    const solarizedDark = findColorTheme('Solarized Dark')!;
    applyCodeColorTheme(solarizedDark);
    const snapshot = readCodeWebviewTheme();
    expect(snapshot.kind).toBe('vscode-dark');
    expect(snapshot.styles['--vscode-editor-background']).toBe('#002b36');
    expect(snapshot.styles['--vscode-sideBar-background']).toBe('#073642');
    expect(snapshot.styles['--vscode-titleBar-activeBackground']).toBe('#00212b');

    const iframeDom = new JSDOM('<!doctype html><html><body></body></html>');
    try {
      applyCodeWebviewTheme(iframeDom.window.document, snapshot);
      expect(iframeDom.window.document.body.classList.contains('vscode-dark')).toBe(true);
      expect(iframeDom.window.document.body.classList.contains('body--dark')).toBe(true);
      expect(iframeDom.window.document.body.classList.contains('body--light')).toBe(false);
      expect(iframeDom.window.document.documentElement.style.getPropertyValue('--vscode-editor-background')).toBe('#002b36');

      applyCodeWebviewTheme(iframeDom.window.document, {
        kind: 'vscode-light',
        styles: { '--vscode-editor-background': '#fdf6e3' },
      });
      expect(iframeDom.window.document.body.classList.contains('vscode-light')).toBe(true);
      expect(iframeDom.window.document.body.classList.contains('body--light')).toBe(true);
      expect(iframeDom.window.document.body.classList.contains('body--dark')).toBe(false);
    } finally {
      iframeDom.window.close();
    }
  });
});
