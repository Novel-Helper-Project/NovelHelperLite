// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, ref, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';

const executed = vi.hoisted(() => [] as Array<{ id: string; args: unknown[] }>);

vi.mock('monaco-editor', () => ({
  Uri: { parse: (v: string) => ({ toString: () => v, path: v }), file: (v: string) => ({ toString: () => `file://${v}`, path: v }) },
  editor: { defineTheme: vi.fn(), setTheme: vi.fn(), getModel: vi.fn(), createModel: vi.fn() },
}));
vi.mock('src/services/codeApi', () => ({
  commands: {
    executeCommand: vi.fn((id: string, ...args: unknown[]) => {
      executed.push({ id, args });
      return Promise.resolve();
    }),
  },
  runActiveMonacoAction: vi.fn(() => Promise.resolve(true)),
  window: {
    showInformationMessage: vi.fn(),
    showErrorMessage: vi.fn(),
  },
}));
vi.mock('src/services/fileSaver', () => ({ saveFile: vi.fn() }));
vi.mock('src/services/editorCommands', () => ({ invokeEditorCommand: vi.fn() }));
vi.mock('src/services/editorTabIdentity', () => ({ editorInstanceId: () => 'editor-1' }));

import WorkbenchMenuBar from 'src/components/WorkbenchMenuBar.vue';

let app: App<Element> | undefined;
let root: HTMLDivElement;

describe('VS Code style WorkbenchMenuBar component', () => {
  beforeEach(() => {
    executed.length = 0;
    setActivePinia(createPinia());
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    app?.unmount();
    app = undefined;
    root.remove();
    document.querySelectorAll('.menubar-dropdown').forEach((el) => el.remove());
  });

  it('renders all 8 VS Code menu categories, supports hover-switch, executes real commands, and closes on Escape', async () => {
    const toggleSidebar = vi.fn();
    app = createApp(WorkbenchMenuBar, { compact: false, onToggleSidebar: toggleSidebar });
    app.mount(root);
    await nextTick();

    const triggers = Array.from(root.querySelectorAll<HTMLButtonElement>('.menubar-trigger'));
    expect(triggers.map((btn) => btn.textContent?.trim())).toEqual([
      '文件(F)',
      '编辑(E)',
      '选择(S)',
      '查看(V)',
      '转到(G)',
      '运行(R)',
      '终端(T)',
      '帮助(H)',
    ]);

    triggers[0]!.click();
    await nextTick();
    expect(document.body.querySelector('.menubar-dropdown')).not.toBeNull();

    // Hovering 查看(V) switches the open dropdown without a second click.
    triggers[3]!.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    await nextTick();
    const themeItem = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.menubar-action')).find(
      (btn) => btn.textContent?.includes('颜色主题'),
    );
    expect(themeItem).toBeTruthy();
    themeItem!.click();
    await nextTick();
    expect(executed).toContainEqual({ id: 'workbench.action.selectTheme', args: [] });
    expect(document.body.querySelector('.menubar-dropdown')).toBeNull();

    // Escape closes an open menu cleanly.
    triggers[7]!.click();
    await nextTick();
    expect(document.body.querySelector('.menubar-dropdown')?.textContent).toContain('关于 ANH Lite');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(document.body.querySelector('.menubar-dropdown')).toBeNull();
  });

  it('keeps all 8 menus directly visible with short labels on compact/mobile viewports', async () => {
    const compact = ref(true);
    app = createApp({
      components: { WorkbenchMenuBar },
      setup: () => ({ compact }),
      template: '<WorkbenchMenuBar :compact="compact" />',
    });
    app.mount(root);
    await nextTick();

    const triggers = Array.from(root.querySelectorAll<HTMLButtonElement>('.menubar-trigger'));
    expect(triggers.map((btn) => btn.textContent?.trim())).toEqual([
      '文件',
      '编辑',
      '选择',
      '查看',
      '转到',
      '运行',
      '终端',
      '帮助',
    ]);
    triggers[3]!.click();
    await nextTick();
    expect(document.body.querySelector('.menubar-dropdown')?.textContent).toContain('颜色主题');
  });
});
