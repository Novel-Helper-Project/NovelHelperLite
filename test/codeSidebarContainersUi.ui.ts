// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, reactive, type App, type ShallowRef } from 'vue';
const fixture = vi.hoisted(() => ({ genericMounts: 0, focus: vi.fn() }));
vi.mock('quasar', () => ({ useQuasar: () => ({ dark: { isActive: false }, screen: { width: 390 } }) }));
vi.mock('src/services/storage', () => ({ storage: { get: () => Promise.resolve(null), set: () => Promise.resolve() } }));
vi.mock('src/stores/workspace', async () => {
  const { reactive } = await import('vue');
  const state = reactive({ sidebarPanelVisible: true });
  return { useWorkspaceStore: () => ({ state, setSidebarPanelVisible: (value: boolean) => { state.sidebarPanelVisible = value; }, upsertAndFocus: vi.fn() }) };
});
vi.mock('src/stores/settings', () => ({ useSettingsStore: () => ({}) }));
vi.mock('src/anh/notesTrees', () => ({ ANH_NOTES_VIEW_IDS: ['note'] }));
vi.mock('src/services/codeTreeViews', async () => ({ requestedTreeView: (await import('vue')).shallowRef() }));
vi.mock('src/services/codeWebviewViews', async () => ({ requestedWebviewView: (await import('vue')).shallowRef() }));
vi.mock('src/services/codeMenus', () => ({ resolveCodeViewDefinition: () => ({ containerId: 'original.notes' }) }));
vi.mock('src/services/codeViewContainers', async () => {
  const { shallowRef } = await import('vue');
  const model = shallowRef({
    containers: [{ id: 'original.comments', title: '原版批注', icon: '$(comment-discussion)' }, { id: 'original.notes', title: '原版便签', icon: '$(notebook)' }],
    views: [{ id: 'comments', containerId: 'original.comments' }, { id: 'note', containerId: 'original.notes' }, { id: 'explorerView', containerId: 'explorer' }],
  });
  return { model, requestedCodeViewContainer: shallowRef(), registeredCodeSidebarViews: () => model.value,
    codeSidebarViewTarget: (id: string) => model.value.views.find(view => view.id === id)?.containerId };
});
vi.mock('../src/components/FileExplorer.vue', async () => ({ default: (await import('vue')).defineComponent({ template: '<div>文件树</div>' }) }));
vi.mock('../src/components/SearchPanel.vue', async () => ({ default: (await import('vue')).defineComponent({ template: '<div>搜索</div>' }) }));
vi.mock('../src/components/GitSyncPanel.vue', async () => ({ default: (await import('vue')).defineComponent({ template: '<div>Git</div>' }) }));
vi.mock('../src/components/NotesOutlinePanel.vue', async () => ({ default: (await import('vue')).defineComponent({ props: ['active'], template: '<div data-notes :data-active="String(active)">便签看板入口</div>' }) }));
vi.mock('../src/components/CodeContributionIcon.vue', async () => ({ default: (await import('vue')).defineComponent({ props: ['icon'], template: '<span :data-icon="icon" />' }) }));
vi.mock('../src/components/CodeExtensionViewsPanel.vue', async () => {
  const { defineComponent } = await import('vue');
  return { default: defineComponent({ props: ['active', 'containerId', 'fallbackViewIds', 'excludeViewIds'], setup: (_props, { expose }) => { fixture.genericMounts++; expose({ focus: fixture.focus }); }, template: '<div data-generic :data-container="containerId" :data-active="String(active)" />' }) };
});
import VscodeSidebar from '../src/components/VscodeSidebar.vue';
import { requestedTreeView } from '../src/services/codeTreeViews';
import { requestedWebviewView } from '../src/services/codeWebviewViews';
import { useWorkspaceStore } from '../src/stores/workspace';
import * as containerHost from '../src/services/codeViewContainers';
const model = (containerHost as unknown as { model: ShallowRef<{ containers: { id: string; title: string; icon: string }[]; views: { id: string; containerId: string }[] }> }).model;
let app: App, root: HTMLDivElement;
beforeEach(() => {
  fixture.genericMounts = 0; fixture.focus.mockClear(); requestedTreeView.value = undefined; requestedWebviewView.value = undefined;
  useWorkspaceStore().state.sidebarPanelVisible = true;
  root = document.createElement('div'); document.body.append(root); app = createApp(VscodeSidebar); app.mount(root);
});
afterEach(() => { app.unmount(); root.remove(); });
describe('original container sidebar routing', () => {
  it('opens and focuses the selected view for a standard container command without remounting it', async () => {
    useWorkspaceStore().setSidebarPanelVisible(false);
    containerHost.requestedCodeViewContainer.value = { id: 'original.comments', sequence: 1 };
    await nextTick(); await nextTick();
    expect(root.querySelector('.panel-title')?.textContent).toBe('原版批注');
    expect(useWorkspaceStore().state.sidebarPanelVisible).toBe(true);
    expect(fixture.focus).toHaveBeenCalledOnce(); expect(fixture.genericMounts).toBe(1);
  });
  it('uses original activity buttons, preserves the note board and a single generic view owner', async () => {
    expect(root.querySelector('[aria-label="原版批注"] [data-icon]')?.getAttribute('data-icon')).toBe('$(comment-discussion)');
    root.querySelector<HTMLButtonElement>('[aria-label="原版批注"]')!.click(); await nextTick();
    expect(root.querySelector('[data-generic]')?.getAttribute('data-container')).toBe('original.comments');
    expect(root.querySelector('.panel-title')?.textContent).toBe('原版批注');
    root.querySelector<HTMLButtonElement>('[aria-label="原版便签"]')!.click(); await nextTick();
    expect(root.querySelector('[data-notes]')?.getAttribute('data-active')).toBe('true');
    expect(root.querySelector('[data-generic]')?.getAttribute('data-active')).toBe('false');
    expect(fixture.genericMounts).toBe(1);
  });
  it('reopens folded panels and broadcasts the original shell-open event for mobile focus requests', async () => {
    useWorkspaceStore().setSidebarPanelVisible(false); await nextTick();
    const opened = vi.fn(); window.addEventListener('open-sidebar-tab', opened);
    try {
      requestedWebviewView.value = { id: 'comments', focus: true, sequence: 1 }; await nextTick();
      expect(useWorkspaceStore().state.sidebarPanelVisible).toBe(true);
      expect((opened.mock.calls[0]![0] as CustomEvent).detail).toBe('original.comments');
      expect(root.querySelector('[data-generic]')?.getAttribute('data-active')).toBe('true');
      requestedTreeView.value = { id: 'explorerView', key: '', focus: true }; await nextTick();
      expect(root.querySelector('[data-generic]')?.getAttribute('data-container')).toBe('explorer');
      root.querySelector<HTMLButtonElement>('[aria-label="资源管理器"]')!.click(); await nextTick();
      expect(useWorkspaceStore().state.sidebarPanelVisible).toBe(false);
      expect(fixture.genericMounts).toBe(1);
    } finally { window.removeEventListener('open-sidebar-tab', opened); }
  });
  it('falls back to explorer when the active container is removed', async () => {
    root.querySelector<HTMLButtonElement>('[aria-label="原版批注"]')!.click(); await nextTick();
    const previous = model.value;
    try {
      model.value = reactive({ containers: [], views: [] }); await nextTick();
      expect(root.querySelector('.panel-title')?.textContent).toBe('资源管理器');
      expect(root.querySelector('[aria-label="原版批注"]')).toBeNull();
    } finally { model.value = previous; }
  });
  it('omits the dead debug placeholder and only collapses on Escape when focus is inside the sidebar', async () => {
    expect(root.querySelector('[aria-label="运行调试"]')).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(useWorkspaceStore().state.sidebarPanelVisible).toBe(true);
    const btn = root.querySelector<HTMLButtonElement>('[aria-label="资源管理器"]')!;
    btn.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(useWorkspaceStore().state.sidebarPanelVisible).toBe(false);
  });
});
