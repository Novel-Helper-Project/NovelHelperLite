import { describe, expect, it, vi } from 'vitest';

vi.mock('monaco-editor', () => ({
  Uri: {
    parse: (v: string) => ({ toString: () => v, path: v }),
    file: (v: string) => ({ toString: () => `file://${v}`, path: v }),
  },
  editor: { defineTheme: vi.fn(), setTheme: vi.fn(), getModel: vi.fn(), createModel: vi.fn() },
}));

import {
  buildAnhLiteAboutPageSpec,
  buildLiteAboutSnapshot,
  formatAboutDiagnosticsText,
} from '../src/services/liteAboutInfo';
import { renderGenericInfoWebviewHtml } from '../src/services/genericInfoWebview';

describe('Generic Info/About Webview and ANH Lite metadata', () => {
  it('describes ANH Lite = Lite Editor + ANH4Lite Editor and includes VS Code desktop edition info', () => {
    const snapshot = buildLiteAboutSnapshot();
    expect(snapshot.productName).toBe('ANH Lite');
    expect(snapshot.formula.whole).toBe('ANH Lite');
    expect(snapshot.formula.hostName).toBe('Lite Editor');
    expect(snapshot.formula.extensionName).toContain('ANH4Lite Editor');
    expect(snapshot.liteEditor.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(snapshot.anh4Lite.extensionId).toBe('andreafrederica.andrea-novel-helper');
    expect(snapshot.anh4Lite.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(snapshot.anh4Lite.designPrinciples.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.vscodeEdition.name).toContain('VS Code');
    expect(snapshot.vscodeEdition.comparison.length).toBeGreaterThanOrEqual(4);
    expect(snapshot.liteEditor.stack.some((item) => item.value.includes('Monaco'))).toBe(true);
    expect(snapshot.contributors.length).toBeGreaterThan(0);

    const diagnostics = formatAboutDiagnosticsText(snapshot);
    expect(diagnostics).toContain('ANH Lite = Lite Editor + ANH4Lite Editor');
    expect(diagnostics).toContain(`Lite Editor: v${snapshot.liteEditor.version}`);
    expect(diagnostics).toContain(`v${snapshot.anh4Lite.version}`);
    expect(diagnostics).toContain('VS Code Edition Target');
  });

  it('renders a theme-aware, XSS-safe generic Webview HTML with all 4 sections and active tab selection', () => {
    const spec = buildAnhLiteAboutPageSpec();
    const html = renderGenericInfoWebviewHtml(spec, 'anh4lite');
    expect(html).toContain('data-tab-id="overview"');
    expect(html).toContain('data-tab-id="lite-editor"');
    expect(html).toContain('data-tab-id="anh4lite"');
    expect(html).toContain('data-tab-id="vscode"');
    expect(html).toContain('data-pane-id="anh4lite" role="tabpanel"');
    expect(html).toContain('class="tab-pane is-active" data-pane-id="anh4lite"');
    expect(html).toContain('ANH Lite 与 VS Code 桌面版对比');
    expect(html).toContain('acquireVsCodeApi');

    const unsafeHtml = renderGenericInfoWebviewHtml({
      viewType: 'test.xss',
      title: '<script>alert(1)</script>',
      productName: '<img onerror=alert(1)>',
      subtitle: 'safe',
      tabs: [{ id: 'a', label: 'A', sections: [] }],
    });
    expect(unsafeHtml).not.toContain('<script>alert(1)</script>');
    expect(unsafeHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
