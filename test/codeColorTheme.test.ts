import { afterEach, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { ColorThemeKind, getCodeColorTheme, onDidChangeCodeColorTheme } from '../src/services/codeColorTheme';
afterEach(() => vi.unstubAllGlobals());
it('reports actual theme changes, preserves event thisArgs and disconnects disposed listeners', async () => {
  const view = new JSDOM('<body class="theme-dark"></body>');
  vi.stubGlobal('document', view.window.document); vi.stubGlobal('MutationObserver', view.window.MutationObserver);
  const owner = { kinds: [] as ColorThemeKind[] }, disposables: { dispose(): void }[] = [];
  const subscription = onDidChangeCodeColorTheme(function (this: typeof owner, event) { this.kinds.push(event.kind); }, owner, disposables);
  try {
    expect(getCodeColorTheme().kind).toBe(ColorThemeKind.Dark);
    view.window.document.body.className = 'theme-light';
    await vi.waitFor(() => expect(owner.kinds).toEqual([ColorThemeKind.Light]));
    view.window.document.body.classList.add('unrelated'); await Promise.resolve();
    expect(owner.kinds).toHaveLength(1); expect(disposables).toEqual([subscription]);
    subscription.dispose(); view.window.document.body.className = 'theme-dark'; await Promise.resolve();
    expect(owner.kinds).toHaveLength(1);
  } finally { subscription.dispose(); view.window.close(); }
});
