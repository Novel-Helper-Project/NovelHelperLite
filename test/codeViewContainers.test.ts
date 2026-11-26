import { afterEach, describe, expect, it, vi } from 'vitest';
import { CODE_EDITOR_CONTRIBUTIONS } from '@anh/compat-core';
import { nextTick } from 'vue';
const state = vi.hoisted(() => ({ commands: new Set<string>(), settings: new Map<string, unknown>() }));
vi.mock('monaco-editor', () => ({}));
vi.mock('../src/services/codeApi', () => ({
  onDidChangeCodeCommands: vi.fn(), onDidChangeCodeEditorContext: vi.fn(),
  hasCodeCommand: (id: string) => state.commands.has(id),
}));
vi.mock('../src/services/codeConfiguration', () => ({ codeConfiguration: {
  onDidChangeConfiguration: vi.fn(), getConfiguration: () => ({ get: (key: string) => state.settings.get(key) }),
} }));
vi.mock('../src/services/codeWebviewViews', async () => {
  const { shallowRef } = await import('vue');
  return { codeWebviewViews: shallowRef([]), codeWebviewViewRevision: shallowRef(0), setCodeWebviewViewTitleResolver: vi.fn() };
});
vi.mock('../src/services/codeTreeViews', async () => {
  const { shallowRef } = await import('vue');
  return { codeTreeViews: shallowRef([]), codeTreeRevision: shallowRef(0) };
});
import { codeTreeViews } from '../src/services/codeTreeViews';
import { codeWebviewViews } from '../src/services/codeWebviewViews';
import { codeContextKeys } from '../src/services/codeContext';
import { registerEditorContributions, resolveCodeViewContainers, resolveCodeViewDefinition, resolveCodeViewWelcome, isCodeViewWelcomeCommandEnabled } from '../src/services/codeMenus';
import { bindCodeViewContainerCommands, codeSidebarViewTarget, registeredCodeSidebarViews, requestedCodeViewContainer } from '../src/services/codeViewContainers';

const owned: { dispose(): unknown }[] = [];
afterEach(() => {
  owned.splice(0).reverse().forEach(item => item.dispose());
  codeTreeViews.value = []; codeWebviewViews.value = []; codeContextKeys.value = {};
  state.commands.clear(); state.settings.clear();
});
function trees(...ids: string[]) {
  codeTreeViews.value = ids.map(id => ({ id })) as typeof codeTreeViews.value;
}
describe('original extension view containers', () => {
  it('resolves ordered and default welcome contents with view, settings and command enablement', () => {
    const registration = registerEditorContributions({
      commands: [{ command: 'create', title: '创建', enablement: 'canCreate' }],
      viewsWelcome: [
        { view: 'child', contents: '回退', when: 'default' },
        { view: 'child', contents: '不是上下文', when: 'constructor' },
        { view: 'other', contents: '其他' },
        { view: 'child', contents: '后', when: 'view == child && config.welcome.enabled', group: '1_create@2' },
        { view: 'child', contents: '先', when: 'active', group: '1_create@1', enablement: 'canCreate' },
      ],
    }); owned.push(registration);
    expect(resolveCodeViewWelcome('child').map(entry => entry.contents)).toEqual(['回退']);
    codeContextKeys.value = { active: true }; state.settings.set('welcome.enabled', true);
    expect(resolveCodeViewWelcome('child').map(entry => [entry.contents, entry.enabled])).toEqual([['先', false], ['后', true]]);
    expect(isCodeViewWelcomeCommandEnabled('create', 'child')).toBe(false);
    state.commands.add('create'); codeContextKeys.value = { active: true, canCreate: true };
    expect(isCodeViewWelcomeCommandEnabled('create', 'child')).toBe(true);
    registration.dispose(); expect(resolveCodeViewWelcome('child')).toEqual([]);
  });
  it('binds standard container commands dynamically and rejects unavailable providers at execution', async () => {
    const actions = new Map<string, () => unknown>(), report = vi.fn();
    const binding = bindCodeViewContainerCommands({ registerCommand(id, action) {
      if (actions.has(id)) throw new Error('duplicate');
      actions.set(id, action); return { dispose: () => { actions.delete(id); } };
    } }, report); owned.push(binding);
    const registration = registerEditorContributions({
      viewsContainers: { activitybar: [{ id: 'plugin', title: '扩展', icon: '$(folder)', when: 'enabled' }] },
      views: { plugin: [{ id: 'child', name: '子视图' }] },
    }); owned.push(registration); await nextTick();
    const command = 'workbench.view.extension.plugin';
    expect(actions.has(command)).toBe(true);
    expect(() => actions.get(command)!()).toThrow('没有可用的视图');
    codeContextKeys.value = { enabled: true }; trees('child');
    actions.get(command)!(); const first = requestedCodeViewContainer.value;
    expect(first?.id).toBe('plugin'); actions.get(command)!();
    expect(requestedCodeViewContainer.value?.sequence).toBeGreaterThan(first!.sequence);
    codeContextKeys.value = { enabled: false };
    expect(() => actions.get(command)!()).toThrow('没有可用的视图');
    registration.dispose(); await nextTick(); expect(actions.size).toBe(0);
    binding.dispose(); expect(report).not.toHaveBeenCalled();
  });
  it('rolls back partially registered commands without deleting a foreign command', () => {
    const foreign = vi.fn(), actions = new Map<string, () => unknown>([['workbench.view.extension.second', foreign]]), report = vi.fn();
    owned.push(registerEditorContributions({ viewsContainers: { activitybar: [
      { id: 'first', title: '一', icon: '$(folder)' }, { id: 'second', title: '二', icon: '$(folder)' },
    ] } }));
    const binding = bindCodeViewContainerCommands({ registerCommand(id, action) {
      if (actions.has(id)) throw new Error('conflict'); actions.set(id, action);
      return { dispose: () => { actions.delete(id); } };
    } }, report); owned.push(binding);
    expect(report).toHaveBeenCalledOnce(); expect([...actions.keys()]).toEqual(['workbench.view.extension.second']);
    binding.dispose(); expect(actions.get('workbench.view.extension.second')).toBe(foreign);
  });
  it('reads all original localized containers, codicons and extension resource icons', () => {
    codeContextKeys.value = { 'andrea.anh.enabled': true };
    owned.push(registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS, { resolveIcon: path => `asset:${path}` }));
    const containers = resolveCodeViewContainers();
    expect(containers).toHaveLength(7);
    expect(containers.every(container => container.location === 'activitybar' && container.visible && !container.title.includes('%'))).toBe(true);
    expect(containers.find(container => container.id === 'AndreaNovelHelperSidebar')?.icon).toBe('asset:images/anh_logo_dark.svg');
    expect(containers.find(container => container.id === 'AndreaCommentsSidebar')?.icon).toBe('$(comment-discussion)');
    expect(resolveCodeViewDefinition('andrea.commentsManagerView')).toMatchObject({ containerId: 'AndreaCommentsSidebar', type: 'webview', visible: true });
    trees('docRolesView', 'andrea.notesDailyPlanTree', 'docRolesExplorerView');
    expect(registeredCodeSidebarViews().containers.map(container => container.id)).toEqual(['AndreaNovelHelperSidebar', 'AndreaNotesSidebar']);
    expect(codeSidebarViewTarget('docRolesView')).toBe('AndreaNovelHelperSidebar');
    expect(codeSidebarViewTarget('docRolesExplorerView')).toBe('explorer');
    expect(codeSidebarViewTarget('andrea.notesDailyPlanTree')).toBe('AndreaNotesSidebar');
    codeWebviewViews.value = [{ id: 'andrea.commentsManagerView' }] as typeof codeWebviewViews.value;
    expect(codeSidebarViewTarget('andrea.commentsManagerView')).toBe('AndreaCommentsSidebar');
    codeContextKeys.value = { 'andrea.anh.enabled': false };
    expect(registeredCodeSidebarViews()).toEqual({ views: [], containers: [] });
    expect(codeSidebarViewTarget('docRolesView')).toBeUndefined();
  });
  it('reacts to provider removal, view/container conditions and contribution disposal', () => {
    codeContextKeys.value = { enabled: true, child: true };
    const registration = registerEditorContributions({
      viewsContainers: { activitybar: [{ id: 'plugin', title: { value: '原扩展' }, icon: { light: 'light.svg', dark: 'dark.svg' }, when: 'enabled' }] },
      views: { plugin: [{ id: 'child', name: '原视图', when: 'child' }] },
    }, { resolveIcon: path => `resolved:${path}` }); owned.push(registration);
    trees('child', 'uncontributed');
    expect(registeredCodeSidebarViews({ dark: true }).containers[0]).toMatchObject({ title: '原扩展', icon: 'resolved:dark.svg' });
    expect(codeSidebarViewTarget('uncontributed')).toBe('codeViews');
    codeContextKeys.value = { enabled: false, child: true };
    expect(codeSidebarViewTarget('child')).toBeUndefined();
    codeContextKeys.value = { enabled: true, child: false };
    expect(registeredCodeSidebarViews().containers).toHaveLength(0);
    codeContextKeys.value = { enabled: true, child: true }; trees('uncontributed');
    expect(registeredCodeSidebarViews().containers).toHaveLength(0);
    trees('child'); registration.dispose();
    expect(resolveCodeViewDefinition('child')).toBeUndefined();
    expect(codeSidebarViewTarget('child')).toBe('codeViews');
  });
});
