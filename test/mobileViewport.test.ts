import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeCompletionPopupLayout,
  computeVisibleViewportMetrics,
  detectLandscapeOrientation,
} from '../src/utils/mobileViewport';
import { MILKDOWN_THEMES } from '../src/services/milkdownAppearance';
import { buildCssVariables, BUILTIN_COLOR_THEMES } from '../src/services/codeThemeService';

describe('mobileViewport & IME completion layout', () => {
  it('computes visible area above keyboard in VirtualKeyboard overlay mode', () => {
    const metrics = computeVisibleViewportMetrics({
      innerWidth: 390,
      innerHeight: 844,
      visualWidth: 390,
      visualHeight: 844,
      visualOffsetTop: 0,
      virtualKeyboardHeight: 310,
      isTouchDevice: true,
    });
    expect(metrics.keyboardVisible).toBe(true);
    expect(metrics.keyboardHeight).toBe(310);
    expect(metrics.viewportHeight).toBe(534);
    expect(metrics.visibleBottom).toBe(534);
    expect(metrics.useMobileCompletionDock).toBe(true);

    const layout = computeCompletionPopupLayout({
      anchorX: 180,
      anchorTop: 480,
      anchorBottom: 504,
      hasDoc: true,
      innerHeight: 844,
      metrics,
    });
    expect(layout.mode).toBe('mobile-dock');
    // Anchored 6px directly above the 310px soft keyboard.
    expect(layout.style.bottom).toBe('316px');
    expect(layout.style.left).toBe('8px');
    expect(layout.style.right).toBe('8px');
  });

  it('computes visible area in iOS/Android VisualViewport resize mode without false URL-bar trigger', () => {
    const urlBarOnly = computeVisibleViewportMetrics({
      innerWidth: 390,
      innerHeight: 844,
      visualWidth: 390,
      visualHeight: 780,
      visualOffsetTop: 0,
      isTouchDevice: true,
    });
    expect(urlBarOnly.keyboardVisible).toBe(false);
    expect(urlBarOnly.keyboardHeight).toBe(0);

    const withKeyboard = computeVisibleViewportMetrics({
      innerWidth: 390,
      innerHeight: 844,
      visualWidth: 390,
      visualHeight: 500,
      visualOffsetTop: 20,
      isTouchDevice: true,
    });
    expect(withKeyboard.keyboardVisible).toBe(true);
    expect(withKeyboard.keyboardHeight).toBe(324);
    expect(withKeyboard.visibleBottom).toBe(520);
    expect(withKeyboard.useMobileCompletionDock).toBe(true);

    const layout = computeCompletionPopupLayout({
      anchorX: 100,
      anchorTop: 440,
      anchorBottom: 460,
      hasDoc: false,
      innerHeight: 844,
      metrics: withKeyboard,
    });
    expect(layout.mode).toBe('mobile-dock');
    expect(layout.style.bottom).toBe('330px');
  });

  it('detects Capacitor Android adjustResize keyboard via orientation baseline height', () => {
    const metrics = computeVisibleViewportMetrics({
      innerWidth: 390,
      innerHeight: 520,
      baselineHeight: 844,
      visualWidth: 390,
      visualHeight: 520,
      visualOffsetTop: 0,
      isTouchDevice: true,
    });
    expect(metrics.keyboardVisible).toBe(true);
    expect(metrics.keyboardHeight).toBe(324);
    expect(metrics.viewportHeight).toBe(520);
    expect(metrics.useMobileCompletionDock).toBe(true);
  });

  it('does not double-subtract virtualKeyboardHeight when adjustResize already shrank viewport', () => {
    const metrics = computeVisibleViewportMetrics({
      innerWidth: 390,
      innerHeight: 500,
      baselineHeight: 844,
      visualWidth: 390,
      visualHeight: 500,
      visualOffsetTop: 0,
      virtualKeyboardHeight: 344,
      isTouchDevice: true,
    });
    expect(metrics.keyboardVisible).toBe(true);
    expect(metrics.keyboardHeight).toBe(344);
    expect(metrics.viewportHeight).toBe(500);
  });

  it('does not misclassify portrait phone as landscape when tall soft keyboard shrinks innerHeight below innerWidth', () => {
    expect(
      detectLandscapeOrientation({
        orientationType: 'portrait-primary',
        screenWidth: 390,
        screenHeight: 844,
        innerWidth: 390,
        innerHeight: 360,
      }),
    ).toBe(false);
    expect(
      detectLandscapeOrientation({
        screenWidth: 390,
        screenHeight: 844,
        innerWidth: 390,
        innerHeight: 360,
      }),
    ).toBe(false);
    expect(
      detectLandscapeOrientation({
        orientationType: 'landscape-primary',
        screenWidth: 844,
        screenHeight: 390,
        innerWidth: 844,
        innerHeight: 180,
      }),
    ).toBe(true);
  });

  it('uses floating layout on desktop and flips upward when near bottom edge', () => {
    const metrics = computeVisibleViewportMetrics({
      innerWidth: 1280,
      innerHeight: 800,
      isTouchDevice: false,
    });
    expect(metrics.useMobileCompletionDock).toBe(false);
    const bottomLayout = computeCompletionPopupLayout({
      anchorX: 1100,
      anchorTop: 720,
      anchorBottom: 742,
      hasDoc: true,
      innerHeight: 800,
      metrics,
    });
    expect(bottomLayout.mode).toBe('floating');
    expect(bottomLayout.flipUp).toBe(true);
    expect(Number.parseInt(bottomLayout.style.left!, 10)).toBeLessThanOrEqual(1280 - 620 - 8);
  });

  it('never uses scoped :global(html.mobile-keyboard-open) descendant selectors that hide <html>', () => {
    const source = readFileSync(
      resolve(__dirname, '../src/components/CodeStatusBar.vue'),
      'utf8',
    );
    expect(source).not.toMatch(/:global\([^)]*mobile-keyboard-open[^)]*\)\s+\S/);
    expect(source).toMatch(/<style>\s*html\.mobile-keyboard-open\s+\.code-status-bar\s*\{/);
  });

  it('skips programmatic editor DOM focus in activateCodeEditor on touch devices', () => {
    const source = readFileSync(resolve(__dirname, '../src/services/codeApi.ts'), 'utf8');
    expect(source).toContain('if (focus && uid !== undefined && !isTouchViewportDevice())');
  });

  it('triggers Milkdown completion on touch IME composition updates and post-composition flush', () => {
    const source = readFileSync(
      resolve(__dirname, '../src/services/milkdownCodeBridge.ts'),
      'utf8',
    );
    expect(source).toContain('this.pendingCompletionAfterComposition');
    expect(source).toContain('isTouchViewportDevice()');
  });

  it('keeps Monaco selection touch handles below selected text and enables touch long-press context menu', () => {
    const source = readFileSync(
      resolve(__dirname, '../src/components/editors/MonacoEditor.vue'),
      'utf8',
    );
    expect(source).toContain('setupTouchContextMenu');
    expect(source).toContain("editor.getContribution('editor.contrib.contextmenu')");
    expect(source).toContain('.selection-handle-start .selection-touch-area');
    expect(source).toContain('.selection-handle-end .selection-touch-area');
  });
});

describe('Milkdown & workbench theme contrast tokens', () => {
  it('defines explicit caret, icon, selection, and widget tokens for every Milkdown theme', () => {
    for (const theme of MILKDOWN_THEMES) {
      expect(theme.vars['--md-caret'], `${theme.id} --md-caret`).toBeTruthy();
      expect(theme.vars['--md-icon'], `${theme.id} --md-icon`).toBeTruthy();
      expect(theme.vars['--md-selection-bg'], `${theme.id} --md-selection-bg`).toBeTruthy();
      expect(theme.vars['--md-widget-bg'], `${theme.id} --md-widget-bg`).toBeTruthy();
      expect(theme.vars['--md-widget-border'], `${theme.id} --md-widget-border`).toBeTruthy();
    }
  });

  it('derives editorCursor and suggest/hover widget tokens for every builtin workbench theme', () => {
    for (const theme of BUILTIN_COLOR_THEMES) {
      const vars = buildCssVariables(theme);
      expect(vars['--vscode-editorCursor-foreground'], theme.id).toBeTruthy();
      expect(vars['--vscode-editorSuggestWidget-background'], theme.id).toBeTruthy();
      expect(vars['--vscode-editorSuggestWidget-foreground'], theme.id).toBeTruthy();
      expect(vars['--vscode-editorHoverWidget-background'], theme.id).toBeTruthy();
      expect(vars['--vscode-editor-selectionBackground'], theme.id).toBeTruthy();
    }
  });
});
