/* eslint-disable @typescript-eslint/require-await -- Mock standard asynchronous memento persistence. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { EventEmitter } from '@anh/compat-core';
import type { Role } from '@anh/compat-core';
import { createPortableDocRolesView } from '../../andrea-novel-helper/src/Provider/view/portableDocRolesView';
import { PortableDocumentRolesModel } from '../../andrea-novel-helper/src/Provider/view/portableDocumentRolesModel';
import type { AnyNode } from '../../andrea-novel-helper/src/Provider/view/portableDocRolesTree';

const state = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  views: new Map<string, {
    expand(node: AnyNode): void;
    collapse(node: AnyNode): void;
    dispose: ReturnType<typeof vi.fn>;
  }>(),
  failOn: '',
  model: undefined as PortableDocumentRolesModel | undefined,
}));
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const event = new EventEmitter();
  return {
    EventEmitter, Disposable, Uri: URI,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ThemeIcon: class { constructor(readonly id: string) {} },
    TreeItem: class { constructor(public label: string, public collapsibleState: number) {} },
    workspace: {
      getConfiguration: () => ({ get: (key: string, fallback: unknown) => state.settings[key] ?? fallback }),
      onDidChangeTextDocument: event.event,
      onDidCloseTextDocument: event.event,
      onDidChangeConfiguration: event.event,
    },
    window: {
      onDidChangeActiveTextEditor: event.event,
      createTreeView(id: string) {
        if (state.failOn === id) throw new Error('view creation failed');
        const expand = new EventEmitter<{ element: AnyNode }>(), collapse = new EventEmitter<{ element: AnyNode }>();
        const view = {
          onDidExpandElement: expand.event, onDidCollapseElement: collapse.event,
          expand: (element: AnyNode) => expand.fire({ element }),
          collapse: (element: AnyNode) => collapse.fire({ element }),
          dispose: vi.fn(() => { expand.dispose(); collapse.dispose(); }),
        };
        state.views.set(id, view); return view;
      },
    },
  };
});
vi.mock('../../andrea-novel-helper/src/Provider/hoverProvider', () => ({ buildRoleMarkdown: (role: Role) => role.name }));
vi.mock('../../andrea-novel-helper/src/utils/i18n', () => ({ labelForRoleKey: (key: string) => key }));
vi.mock('../../andrea-novel-helper/src/utils/roleKeyIcons', () => ({ iconForRoleKey: () => ({ id: 'symbol-field' }) }));
vi.mock('../../andrea-novel-helper/src/commands/openRoleSource', () => ({ registerRoleTreeSourceCommand: vi.fn() }));
vi.mock('../../andrea-novel-helper/src/Provider/view/docRolesModel', () => ({ getDocumentRolesModel: () => state.model }));

const owned: vscode.Disposable[] = [];
const presentation = {
  roleTooltip: (role: Role) => role.name,
  labelForRoleKey: (key: string) => key,
  iconForRoleKey: () => ({ id: 'symbol-field' }) as vscode.ThemeIcon,
  resolveRoleIcon: (_role: Role, icon: string) => URI.parse(icon) as vscode.Uri,
};
function fixture(initial: Record<string, unknown> = {}, roles: Role[] = [{ name: '安娜', type: '主角', affiliation: '城', color: '#f00', future: { repeated: [{ same: 'a' }, { same: 'b' }] } }]) {
  const values = { ...initial };
  let document = { uri: URI.file('/book/first.md'), fileName: '/book/first.md', version: 1, languageId: 'markdown', getText: () => '安娜', isClosed: false } as vscode.TextDocument;
  const changes = new EventEmitter<{ uri: vscode.Uri }>(); owned.push(changes);
  const occurrences = vi.fn(() => new Map(roles.map(role => [role, [] as vscode.Range[]])));
  const model = new PortableDocumentRolesModel({ getEffectiveDocument: () => document, getDocumentRoleOccurrences: occurrences, onDidChangeOccurrences: changes.event });
  state.model = model; owned.push(model);
  const context = { subscriptions: owned, workspaceState: {
    get: (key: string, fallback: unknown) => values[key] ?? fallback,
    update: async (key: string, value: unknown) => { values[key] = value; },
  } } as unknown as vscode.ExtensionContext;
  const create = (id: 'docRolesView' | 'docRolesExplorerView') => createPortableDocRolesView(context, model, presentation, id);
  return { create, context, model, values, occurrences, roles, change(path: string) {
    document = { ...document, uri: URI.file(path), fileName: path } as vscode.TextDocument; model.forceRefresh();
  } };
}
beforeEach(() => { state.settings = {}; state.views.clear(); state.failOn = ''; vi.clearAllMocks(); });
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); state.model = undefined; vi.restoreAllMocks(); });

describe('shared Code document role view bindings', () => {
  it('restores the two original state keys and prefixes and reads one shared model snapshot', () => {
    const key = URI.file('/book/first.md').toString();
    const f = fixture({ 'docRolesView.expandedByDoc': { [key]: ['docAff:城'] }, 'docRolesExplorerView.expandedByDoc': { [key]: ['explDocAff:城|type:主角'] } });
    const main = f.create('docRolesView'), explorer = f.create('docRolesExplorerView');
    const mainRoot = main.provider.getChildren()[0]!, root = explorer.provider.getChildren()[0]!;
    expect(main.provider.getTreeItem(mainRoot).collapsibleState).toBe(2);
    expect(explorer.provider.getTreeItem(root).collapsibleState).toBe(1);
    const type = explorer.provider.getChildren(root)[0]!;
    expect(explorer.provider.getTreeItem(type).collapsibleState).toBe(2);
    expect(explorer.provider.getTreeItem(type).id).toContain('|explDocAff:城|type:主角');
    expect(f.occurrences).toHaveBeenCalledOnce();
    expect(explorer.view.description).toBe('first.md');
  });
  it('keeps unique nested IDs, parent lookup, original source command and unknown objects intact in both views', () => {
    const f = fixture();
    for (const id of ['docRolesView', 'docRolesExplorerView'] as const) {
      const binding = f.create(id), ids: string[] = [];
      const visit = (nodes = binding.provider.getChildren(), parent?: AnyNode) => {
        for (const node of nodes) {
          ids.push(binding.provider.getTreeItem(node).id!);
          expect(binding.provider.getParent(node)).toBe(parent);
          if (node.kind === 'role') expect(binding.provider.getTreeItem(node).command).toMatchObject({ command: 'AndreaNovelHelper.openDocRoleDefinition', arguments: [f.roles[0]] });
          visit(binding.provider.getChildren(node), node);
        }
      };
      visit(); expect(ids.length).toBeGreaterThan(15); expect(new Set(ids).size).toBe(ids.length);
    }
    expect(f.occurrences).toHaveBeenCalledOnce();
    expect(f.roles[0]!.future).toEqual({ repeated: [{ same: 'a' }, { same: 'b' }] });
  });
  it('persists expansion independently, inherits within each view and rejects late old-document events', () => {
    const f = fixture(), main = f.create('docRolesView'), explorer = f.create('docRolesExplorerView');
    const first = URI.file('/book/first.md').toString(), second = URI.file('/book/second.md').toString();
    const old = explorer.provider.getChildren()[0]!;
    state.views.get('docRolesExplorerView')!.expand(old);
    expect(f.values['docRolesExplorerView.expandedByDoc']).toEqual({ [first]: ['explDocAff:城'] });
    expect(f.values['docRolesView.expandedByDoc']).toBeUndefined();
    f.change('/book/second.md');
    const current = explorer.provider.getChildren()[0]!;
    expect(explorer.provider.getTreeItem(current).collapsibleState).toBe(2);
    expect(main.provider.getTreeItem(main.provider.getChildren()[0]!).collapsibleState).toBe(1);
    state.views.get('docRolesExplorerView')!.collapse(old);
    expect(f.values['docRolesExplorerView.expandedByDoc']).toEqual({ [first]: ['explDocAff:城'], [second]: ['explDocAff:城'] });
    state.views.get('docRolesExplorerView')!.collapse(current);
    expect(f.values['docRolesExplorerView.expandedByDoc']).toEqual({ [first]: ['explDocAff:城'] });
  });
  it('respects disabled inheritance and restores an existing destination document state', () => {
    state.settings['docRoles.inheritExpandedFromPrevious'] = false;
    const key = URI.file('/book/third.md').toString();
    const f = fixture({ 'docRolesExplorerView.expandedByDoc': { [key]: ['explDocAff:城'] } }), view = f.create('docRolesExplorerView');
    state.views.get('docRolesExplorerView')!.expand(view.provider.getChildren()[0]!);
    f.change('/book/second.md');
    expect(view.provider.getTreeItem(view.provider.getChildren()[0]!).collapsibleState).toBe(1);
    f.change('/book/third.md');
    expect(view.provider.getTreeItem(view.provider.getChildren()[0]!).collapsibleState).toBe(2);
  });
  it.each(['', '__FLAT__'])('restores and collapses legacy Explorer flat-role expansion with marker "%s"', marker => {
    state.settings['docRoles.groupBy'] = 'none';
    const key = URI.file('/book/first.md').toString(), legacy = `explDocRole::${encodeURIComponent('全部角色')}:${encodeURIComponent(marker)}:${encodeURIComponent('安娜')}`;
    const f = fixture({ 'docRolesExplorerView.expandedByDoc': { [key]: [legacy] } }), binding = f.create('docRolesExplorerView');
    const role = binding.provider.getChildren(binding.provider.getChildren()[0])[0]!;
    expect(role.kind).toBe('role');
    expect(binding.provider.getTreeItem(role).collapsibleState).toBe(2);
    state.views.get('docRolesExplorerView')!.collapse(role);
    expect(binding.provider.getTreeItem(role).collapsibleState).toBe(1);
    expect(f.values['docRolesExplorerView.expandedByDoc']).toEqual({});
  });
  it('preserves Explorer special groups and the original Explorer color-value override', () => {
    state.settings['docRoles.details.showColorOnValue'] = false;
    state.settings['roles.details.showColorOnValue'] = true;
    const f = fixture({}, [{ name: '灵力', type: '词汇', color: '#f00' }]);
    for (const id of ['docRolesView', 'docRolesExplorerView'] as const) {
      const binding = f.create(id), root = binding.provider.getChildren()[0]!;
      expect(root.key).toBe(id === 'docRolesView' ? '__DOC_SPECIAL__' : '__EXPL_DOC_SPECIAL__');
      const type = binding.provider.getChildren(root)[0]!, affiliation = binding.provider.getChildren(type)[0]!, role = binding.provider.getChildren(affiliation)[0]!;
      const color = binding.provider.getChildren(role).find(node => node.key === 'color')!;
      const value = binding.provider.getChildren(color)[0]!;
      expect(Boolean(binding.provider.getTreeItem(value).iconPath)).toBe(id === 'docRolesView');
    }
  });
  it('ignores malformed persisted entries and disposes bindings without disposing the borrowed model', () => {
    const f = fixture({ 'docRolesView.expandedByDoc': { bad: false, other: [null, 'docAff:城'] } }), binding = f.create('docRolesView');
    binding.dispose(); binding.dispose();
    expect(state.views.get('docRolesView')!.dispose).toHaveBeenCalledOnce();
    expect(f.model.isDisposed).toBe(false);
    f.model.forceRefresh(true); expect(f.model.getHierarchy()).toHaveLength(1);
  });
  it('releases a provider when the host rejects creating its view', () => {
    const f = fixture(), before = owned.length;
    state.failOn = 'docRolesView';
    expect(() => f.create('docRolesView')).toThrow('view creation failed');
    expect(owned).toHaveLength(before); expect(state.views.size).toBe(0);
    expect(f.model.isDisposed).toBe(false);
  });
  it('runs actual native registrations through the same binding and keeps singleton ownership in the main view', async () => {
    const f = fixture();
    const mainPath = '../../andrea-novel-helper/src/Provider/view/docRolesTreeView';
    const explorerPath = '../../andrea-novel-helper/src/Provider/view/docRolesExplorerView';
    const main = await import(mainPath) as { registerDocRolesTreeView(context: vscode.ExtensionContext): void };
    const explorer = await import(explorerPath) as { registerDocRolesExplorerView(context: vscode.ExtensionContext): void };
    main.registerDocRolesTreeView(f.context); explorer.registerDocRolesExplorerView(f.context);
    expect([...state.views.keys()]).toEqual(['docRolesView', 'docRolesExplorerView']);
    expect(owned.filter(item => item === f.model)).toHaveLength(2); // One fixture owner, one native main-view owner.
    expect(f.occurrences).not.toHaveBeenCalled();
    f.model.forceRefresh(); expect(f.occurrences).toHaveBeenCalledOnce();
  });
});
