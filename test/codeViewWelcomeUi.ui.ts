// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue';
const io = vi.hoisted(() => ({ execute: vi.fn(), errors: vi.fn(), available: new Set<string>() }));
vi.mock('monaco-editor', () => ({ Uri: {} }));
vi.mock('quasar', () => ({ useQuasar: () => ({ dark: { isActive: false } }), Notify: { create: io.errors }, openURL: vi.fn() }));
vi.mock('src/services/codeApi', () => ({
  commands: { executeCommand: (...args: unknown[]) => { io.execute(...args); return Promise.resolve(); } },
  hasCodeCommand: (id: string) => io.available.has(id), onDidChangeCodeCommands: vi.fn(), onDidChangeCodeEditorContext: vi.fn(),
  Uri: { parse: vi.fn() }, workspace: { openTextDocument: vi.fn() }, window: { showTextDocument: vi.fn() },
}));
vi.mock('src/services/codeConfiguration', () => ({ codeConfiguration: { onDidChangeConfiguration: vi.fn(), getConfiguration: () => ({ get: () => undefined }) } }));
vi.mock('src/services/codeWebviewViews', () => ({ setCodeWebviewViewTitleResolver: vi.fn() }));
vi.mock('src/stores/workspace', async () => {
  const { reactive } = await import('vue'); const state = reactive({ rootEntry: null, workspaceId: 'welcome' });
  return { useWorkspaceStore: () => ({ state }) };
});
vi.mock('../src/components/CodeResourceIcon.vue', async () => ({ default: (await import('vue')).defineComponent({ template: '<span />' }) }));
vi.mock('../src/components/EditorTitleMenu.vue', async () => ({ default: (await import('vue')).defineComponent({ template: '<span />' }) }));
import CodeTreeViewsPanel from '../src/components/CodeTreeViewsPanel.vue';
import { createCodeTreeView, codeTreeViews, requestedTreeView, type CodeTreeView } from '../src/services/codeTreeViews';
import { registerEditorContributions, codeMenuRevision } from '../src/services/codeMenus';
import { codeContextKeys } from '../src/services/codeContext';
import { MarkdownString } from '../src/services/codeRuntimePrimitives';
let app: App | undefined, root: HTMLDivElement;
const owned: { dispose(): unknown }[] = [];
const viewIds = ref<readonly string[]>(['original.tree']);
beforeEach(() => {
  io.execute.mockClear(); io.errors.mockClear(); io.available.clear(); codeContextKeys.value = {};
  viewIds.value = ['original.tree'];
  root = document.createElement('div'); document.body.append(root);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  app?.unmount(); app = undefined; owned.splice(0).reverse().forEach(item => item.dispose());
  codeTreeViews.value.forEach(view => view.dispose()); requestedTreeView.value = undefined;
  codeContextKeys.value = {}; root.remove(); expect(io.errors).not.toHaveBeenCalled();
});
function mount() {
  app = createApp({ setup: () => () => h(CodeTreeViewsPanel, { active: true, viewIds: viewIds.value }) });
  for (const name of ['q-btn', 'q-badge', 'q-icon', 'q-menu', 'q-tooltip', 'q-linear-progress', 'q-select', 'q-spinner']) app.component(name, defineComponent({ setup: (_props, { slots }) => () => h('span', slots.default?.()) }));
  app.mount(root);
}
describe('real tree welcome and focus UI', () => {
  it('delivers tree focus after the parent updates the selected container views', async () => {
    const first = createCodeTreeView<string>('original.tree', { treeDataProvider: { getChildren: () => [], getTreeItem: item => ({ label: item }) } });
    const second = createCodeTreeView<string>('second.tree', { treeDataProvider: { getChildren: () => ['第二视图正文'], getTreeItem: item => ({ label: item }) } });
    owned.push(first, second);
    const model = second as CodeTreeView<string>; await model.refresh(); mount();
    requestedTreeView.value = { id: 'second.tree', key: model.roots[0]!.key, focus: true }; await nextTick();
    viewIds.value = ['second.tree'];
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('第二视图正文'));
  });
  it('uses declarative welcome actions and original title, honors enablement and decodes command arguments', async () => {
    owned.push(registerEditorContributions({
      views: { original: [{ id: 'original.tree', name: '原树视图' }] },
      commands: [{ command: 'extension.create', title: '创建', enablement: 'canCreate' }],
      viewsWelcome: [{ view: 'original.tree', contents: '欢迎 **写作**\n\n[创建](command:extension.create?%5B%22手机灵感%22%5D)\n\n也可[刷新](command:extension.refresh)。' }],
    }));
    const view = createCodeTreeView('original.tree', { treeDataProvider: { getChildren: () => [], getTreeItem: item => item } });
    owned.push(view); await (view as CodeTreeView<never>).refresh(); mount(); await nextTick();
    expect(root.querySelector('.tree-title')?.textContent).toBe('原树视图');
    view.title = '动态标题'; await nextTick();
    expect(root.querySelector('.tree-title')?.textContent).toBe('动态标题');
    expect(root.querySelector('.view-welcome strong')?.textContent).toBe('写作');
    (view as CodeTreeView<never>).message = new MarkdownString(''); await nextTick();
    expect(root.querySelector('.view-welcome')).not.toBeNull();
    const button = root.querySelector<HTMLButtonElement>('.welcome-button')!;
    expect(button.disabled).toBe(true); button.click(); expect(io.execute).not.toHaveBeenCalled();
    io.available.add('extension.create'); io.available.add('extension.refresh');
    codeContextKeys.value = { canCreate: true }; codeMenuRevision.value++; await nextTick();
    expect(button.disabled).toBe(false); button.click(); await nextTick();
    expect(io.execute).toHaveBeenCalledWith('extension.create', '手机灵感');
    root.querySelector<HTMLAnchorElement>('a[data-code-href="command:extension.refresh"]')!.click(); await nextTick();
    expect(io.execute).toHaveBeenCalledWith('extension.refresh');
    requestedTreeView.value = { id: 'original.tree', key: '', focus: true }; await nextTick(); await nextTick();
    await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('.code-trees')));
    view.message = '提供器自己的消息'; await nextTick();
    expect(root.querySelector('.view-welcome')).toBeNull(); expect(root.textContent).toContain('提供器自己的消息');
  });
  it('hides welcome while loading, when populated, or when its contribution is removed', async () => {
    const contribution = registerEditorContributions({ viewsWelcome: [{ view: 'original.tree', contents: '[新建](command:create)' }] }); owned.push(contribution);
    let finish!: (items: { label: string }[]) => void;
    const data: { items?: { label: string }[] } = {};
    const pending = new Promise<{ label: string }[]>(resolve => { finish = resolve; });
    const view = createCodeTreeView('original.tree', { treeDataProvider: { getChildren: () => data.items ?? pending, getTreeItem: item => item } }); owned.push(view);
    mount(); expect(root.querySelector('.view-welcome')).toBeNull();
    finish([{ label: '已有内容' }]); await vi.waitFor(() => expect(root.textContent).toContain('已有内容'));
    expect(root.querySelector('.view-welcome')).toBeNull();
    data.items = []; await (view as CodeTreeView<{ label: string }>).refresh(); await nextTick();
    expect(root.querySelector('.welcome-button')).not.toBeNull();
    contribution.dispose(); await nextTick(); expect(root.querySelector('.welcome-button')).toBeNull();
  });
});
