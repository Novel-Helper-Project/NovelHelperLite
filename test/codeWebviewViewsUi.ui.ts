// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref, type App, type PropType } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type * as vscode from 'vscode';
const io = vi.hoisted(() => ({ data: new Map<string, unknown>(), execute: vi.fn(), errors: vi.fn() }));
vi.mock('monaco-editor', async () => ({ Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI }));
vi.mock('src/services/storage', () => ({ storage: { get: (key: string) => Promise.resolve(io.data.get(key)), set: (key: string, value: unknown) => { io.data.set(key, value); return Promise.resolve(); } } }));
vi.mock('src/services/workspaceState', () => ({ readWorkspaceState: () => Promise.resolve(null), saveWorkspaceState: () => Promise.resolve() }));
vi.mock('src/services/fileTracking', () => ({ recordWritingEdit: vi.fn(), discardWritingEdits: vi.fn() }));
vi.mock('src/services/codeWorkspace', () => ({ workspaceApi: { workspaceFolders: [], fs: {} } }));
vi.mock('src/services/codeApi', () => ({ commands: { executeCommand: (id: string) => { io.execute(id); return Promise.resolve(); } } }));
vi.mock('src/services/codeTreeViews', async () => { const { shallowRef } = await import('vue'); return { codeTreeViews: shallowRef([{ id: 'tree', title: '角色树' }]), codeTreeRevision: shallowRef(0), requestedTreeView: shallowRef() }; });
vi.mock('src/services/codeMenus', () => ({ resolveCodeViewDefinition: (id: string) => ({ name: id === 'notes' ? '原便签视图' : id, containerId: id === 'preview' ? 'second' : 'first', visible: true }), resolveCodeViewMenu: () => ({ primary: [{ id: 'unique-action-id', command: 'plugin.refresh', title: '刷新', tooltip: '刷新原视图', enabled: true, group: 'navigation' }], secondary: [] }) }));
vi.mock('quasar', () => ({ useQuasar: () => ({ dark: { isActive: false } }), Notify: { create: io.errors } }));
vi.mock('../src/components/CodeTreeViewsPanel.vue', async () => { const { defineComponent, h } = await import('vue'); return { default: defineComponent({ props: ['active', 'viewIds'], setup: props => () => h('div', { 'data-tree-active': String(props.active) }, String(props.viewIds)) }) }; });
vi.mock('../src/components/CodeContributionIcon.vue', async () => { const { defineComponent, h } = await import('vue'); return { default: defineComponent({ setup: () => () => h('span') }) }; });
vi.mock('../src/components/EditorTitleMenu.vue', async () => { const { defineComponent, h } = await import('vue'); return { default: defineComponent({ setup: () => () => h('span') }) }; });
import CodeExtensionViewsPanel from '../src/components/CodeExtensionViewsPanel.vue';
import { useWorkspaceStore } from '../src/stores/workspace';
import { codeWebviewViews, registerCodeWebviewViewProvider, requestedWebviewView } from '../src/services/codeWebviewViews';
import { requestedTreeView } from '../src/services/codeTreeViews';
let app: App | undefined, root: HTMLDivElement;
const active = ref(true), owned: vscode.Disposable[] = [];
const containerId = ref<string>();
beforeEach(() => {
  setActivePinia(createPinia()); io.execute.mockClear(); io.errors.mockClear();
  const store = useWorkspaceStore(); store.state.rootEntry = { kind: 'directory', name: 'book', path: '/book' }; store.state.workspaceId = crypto.randomUUID(); store.state.openFiles = [];
  active.value = true; containerId.value = undefined;
  requestedTreeView.value = undefined; requestedWebviewView.value = undefined;
  root = document.createElement('div'); document.body.append(root);
});
afterEach(async () => { app?.unmount(); app = undefined; owned.splice(0).reverse().forEach(item => item.dispose()); await nextTick(); root.remove(); expect(codeWebviewViews.value).toHaveLength(0); expect(io.errors).not.toHaveBeenCalled(); });
function mount() {
  app = createApp({ setup: () => () => h(CodeExtensionViewsPanel, { active: active.value, containerId: containerId.value }) });
  app.component('q-select', defineComponent({ props: { modelValue: String, options: { type: Array as PropType<{ label: string; value: string }[]>, default: () => [] } }, emits: ['update:modelValue'], setup: (props, { emit, attrs }) => () => h('select', { ...attrs, value: props.modelValue, onChange: (event: Event) => emit('update:modelValue', (event.target as HTMLSelectElement).value) }, props.options.map(option => h('option', { value: option.value }, option.label))) }));
  app.component('q-btn', defineComponent({ props: ['disable'], setup: (props, { attrs, slots }) => () => h('button', { ...attrs, disabled: props.disable }, slots.default?.()) }));
  for (const name of ['q-badge', 'q-icon', 'q-menu', 'q-linear-progress']) app.component(name, defineComponent({ setup: (_props, { slots }) => () => h('span', slots.default?.()) }));
  app.mount(root);
}
async function select(id: string) { const select = root.querySelector('select')!; select.value = id; select.dispatchEvent(new Event('change')); await nextTick(); }
function send(frame: HTMLIFrameElement, kind: string, value: unknown, token?: string) {
  const secret = token ?? JSON.parse(/secret = ("[^"]+")/.exec(frame.srcdoc)![1]!) as string;
  window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: { anhWebview: secret, kind, value } }));
}
describe('actual generic sidebar Vue and iframe components', () => {
  it('routes delayed container focus requests and retains each container selection and iframe exactly once', async () => {
    const resolveNotes = vi.fn((view: vscode.WebviewView) => { view.webview.html = '<p>批注</p>'; });
    const resolvePreview = vi.fn((view: vscode.WebviewView) => { view.webview.html = '<p>预览</p>'; });
    owned.push(registerCodeWebviewViewProvider('notes', { resolveWebviewView: resolveNotes }, { webviewOptions: { retainContextWhenHidden: true } }),
      registerCodeWebviewViewProvider('preview', { resolveWebviewView: resolvePreview }, { webviewOptions: { retainContextWhenHidden: true } }));
    containerId.value = 'first'; mount();
    expect(root.querySelector('select')?.textContent).not.toContain('preview');
    await select('notes'); await vi.waitFor(() => expect(root.querySelector('iframe')?.srcdoc).toContain('批注'));
    const notes = root.querySelector('iframe')!;
    requestedWebviewView.value = { id: 'preview', focus: true, sequence: 20 }; await nextTick();
    expect(resolvePreview).not.toHaveBeenCalled();
    containerId.value = 'second'; await vi.waitFor(() => expect(root.querySelectorAll('iframe')).toHaveLength(2));
    const preview = [...root.querySelectorAll('iframe')].find(frame => frame !== notes)!;
    expect(preview.srcdoc).toContain('预览'); expect(notes.parentElement!.style.display).toBe('none');
    containerId.value = 'first'; await nextTick();
    expect(root.querySelector('select')?.value).toBe('notes');
    expect(root.querySelectorAll('iframe')).toHaveLength(2); expect(root.querySelector('iframe')).toBe(notes);
    expect(notes.parentElement!.style.display).not.toBe('none'); expect(preview.parentElement!.style.display).toBe('none');
    await select('tree'); containerId.value = 'second'; await nextTick(); containerId.value = 'first'; await nextTick();
    expect(root.querySelector('select')?.value).toBe('tree'); expect(resolveNotes).toHaveBeenCalledOnce(); expect(resolvePreview).toHaveBeenCalledOnce();
    // A stale pending Webview request must not override a later tree request.
    containerId.value = 'second'; await nextTick();
    requestedWebviewView.value = { id: 'notes', focus: true, sequence: 21 }; await nextTick();
    requestedTreeView.value = { id: 'tree', key: '', focus: true }; await nextTick();
    containerId.value = 'first'; await nextTick();
    expect(root.querySelector('select')?.value).toBe('tree');
  });
  it('shows a provider failure without a render retry loop and retries only on request', async () => {
    const resolve = vi.fn().mockRejectedValueOnce(new Error('解析失败')).mockImplementationOnce((view: vscode.WebviewView) => { view.webview.html = '<p>重试成功</p>'; });
    owned.push(registerCodeWebviewViewProvider('notes', { resolveWebviewView: resolve })); mount(); await select('notes');
    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('解析失败'));
    await nextTick(); await nextTick(); expect(resolve).toHaveBeenCalledOnce();
    root.querySelector<HTMLButtonElement>('button[label="重试"]')!.click();
    await vi.waitFor(() => expect(root.querySelector('iframe')?.srcdoc).toContain('重试成功')); expect(resolve).toHaveBeenCalledTimes(2);
  });
  it('switches trees and Webviews, runs real menu command IDs and recreates hidden documents with saved state', async () => {
    const resolve = vi.fn((view: vscode.WebviewView) => { view.webview.options = { enableScripts: true }; view.webview.html = '<main>原Code便签</main>'; });
    owned.push(registerCodeWebviewViewProvider('notes', { resolveWebviewView: resolve })); mount(); expect(resolve).not.toHaveBeenCalled();
    expect(root.querySelector('select')?.textContent).toContain('原便签视图'); await select('notes'); await vi.waitFor(() => expect(root.querySelector('iframe')?.srcdoc).toContain('原Code便签'));
    const first = root.querySelector('iframe')!; expect(first.getAttribute('sandbox')).toBe('allow-scripts'); expect(useWorkspaceStore().state.openFiles).toHaveLength(0);
    root.querySelector<HTMLButtonElement>('[aria-label="刷新"]')!.click(); await vi.waitFor(() => expect(io.execute).toHaveBeenCalledWith('plugin.refresh'));
    send(first, 'ready', undefined); send(first, 'state', { filter: '手机灵感' });
    active.value = false; await nextTick(); await vi.waitFor(() => expect(root.querySelector('iframe')).toBeNull());
    active.value = true; await vi.waitFor(() => expect(root.querySelector('iframe')?.srcdoc).toContain('手机灵感')); expect(root.querySelector('iframe')).not.toBe(first); expect(resolve).toHaveBeenCalledOnce();
    requestedTreeView.value = { id: 'tree', key: '', focus: false }; await nextTick(); expect(root.querySelector('[data-tree-active="true"]')).not.toBeNull();
  });
  it('keeps retained iframe identity while hidden and rejects forged or obsolete iframe messages', async () => {
    const received: unknown[] = []; let view: vscode.WebviewView | undefined;
    owned.push(registerCodeWebviewViewProvider('notes', { resolveWebviewView(value) { view = value; value.webview.options = { enableScripts: true }; value.webview.html = '<p>保留</p>'; value.webview.onDidReceiveMessage(message => received.push(message)); } }, { webviewOptions: { retainContextWhenHidden: true } }));
    mount(); requestedWebviewView.value = { id: 'notes', focus: true, sequence: 1 }; await vi.waitFor(() => expect(root.querySelector('iframe')?.srcdoc).toContain('保留'));
    const first = root.querySelector('iframe')!; send(first, 'message', 'forged', 'wrong-token'); send(first, 'message', 'ok'); expect(received).toEqual(['ok']);
    await select('tree'); expect(root.querySelector('iframe')).toBe(first); active.value = false; await nextTick(); expect(root.querySelector('iframe')).toBe(first);
    active.value = true; await select('notes'); expect(root.querySelector('iframe')).toBe(first);
    view!.webview.html = '<p>新文档</p>'; await vi.waitFor(() => expect(root.querySelector('iframe')?.srcdoc).toContain('新文档'));
    send(first, 'message', 'obsolete'); expect(received).toEqual(['ok']);
  });
});
