import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type * as vscode from 'vscode';
const control = vi.hoisted(() => ({
  values: {} as Record<string, unknown>, groups: undefined as vscode.TabGroups | undefined,
  configuration: undefined as { event: vscode.Event<vscode.ConfigurationChangeEvent>; fire(value: vscode.ConfigurationChangeEvent): void } | undefined,
  editor: undefined as { event: vscode.Event<vscode.TextEditor | undefined> } | undefined,
  execute: vi.fn(),
}));
vi.mock('src/services/storage', () => ({ storage: { get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve() } }));
vi.mock('src/services/workspaceState', () => ({ readWorkspaceState: () => Promise.resolve(null), saveWorkspaceState: () => Promise.resolve() }));
vi.mock('monaco-editor', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Uri: URI };
});
vi.mock('vscode', async () => {
  const { EventEmitter, Disposable, ThemeColor } = await import('@anh/compat-core');
  const { TabInputText, TabInputCustom, TabInputWebview } = await import('../src/services/codeTabGroups');
  const { createCodeStatusBarItem } = await import('../src/services/codeStatusBar');
  control.configuration = new EventEmitter<vscode.ConfigurationChangeEvent>();
  control.editor = new EventEmitter<vscode.TextEditor | undefined>();
  return {
    EventEmitter, Disposable, ThemeColor, TabInputText, TabInputCustom, TabInputWebview,
    StatusBarAlignment: { Right: 2 }, ConfigurationTarget: { Global: 1 },
    window: {
      get tabGroups() { return control.groups!; }, onDidChangeActiveTextEditor: control.editor.event,
      createStatusBarItem: createCodeStatusBarItem, showInformationMessage: vi.fn(),
    },
    workspace: {
      onDidChangeConfiguration: control.configuration.event,
      getConfiguration: () => ({
        get: (key: string, fallback: unknown) => control.values[key] ?? fallback,
        update: (key: string, value: unknown) => { control.values[key] = value; configChanged(); return Promise.resolve(); },
      }),
    },
    commands: { executeCommand: (...args: unknown[]) => control.execute(...args) },
  };
});
import { useWorkspaceStore } from '../src/stores/workspace';
import { createCodeTabGroups, acquireCodeTabGroupLock } from '../src/services/codeTabGroups';
import { statusBarItems } from '../src/services/codeStatusBar';
import { SmartTabGroupLockManager, type SmartTabGroupLockHost } from '../../andrea-novel-helper/src/utils/smartTabGroupLock';
import { SmartTabGroupLockStatusBar } from '../../andrea-novel-helper/src/utils/smartTabGroupLockStatusBar';
import { registerLiteSmartTabGroupLock } from '../../andrea-novel-helper/src/lite/smartTabGroupLock';
const store = useWorkspaceStore();
let tabs: ReturnType<typeof createCodeTabGroups>;
let manager: SmartTabGroupLockManager | undefined;
const disposables: vscode.Disposable[] = [];
const context = () => ({ subscriptions: disposables } as unknown as vscode.ExtensionContext);
function configChanged() {
  control.configuration!.fire({ affectsConfiguration: section => section.startsWith('AndreaNovelHelper.smartTabGroupLock') });
}
function open(name: string) { return store.upsertAndFocus({ path: `/book/${name}`, name, content: '原文', savedContent: '原文' })!; }
async function special() {
  const file = open('preview'); file.webviewType = 'myPreview'; await nextTick();
  return store.state.editorGroups.activeGroupId;
}
async function settle() { await nextTick(); await manager?.whenIdle(); await nextTick(); await manager?.whenIdle(); }
beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers(); control.values = {}; control.execute.mockReset();
  store.state.openFiles = []; store.state.currentFile = null; store.state.workspaceId = 'smart-lock';
  store.setRootEntry({ kind: 'directory', path: '/book', name: 'book' }); store.restoreEditorGroups();
  tabs = createCodeTabGroups(); control.groups = tabs.api;
});
afterEach(async () => {
  manager?.dispose(); await manager?.whenIdle(); manager = undefined;
  disposables.splice(0).reverse().forEach(item => item.dispose());
  tabs.dispose(); statusBarItems.value.forEach(item => item.dispose());
  vi.clearAllTimers(); vi.useRealTimers();
});
const host: SmartTabGroupLockHost = { acquire: acquireCodeTabGroupLock };
describe('Code smart group locks on actual Lite tab groups', () => {
  it('protects special groups, routes ordinary opens, honors explicit targets and retains shared dirty text', async () => {
    const id = await special(); control.values.enabled = true;
    manager = new SmartTabGroupLockManager(context(), host); await settle();
    expect(store.state.editorGroups.groups[id]?.locked).toBe(true);
    expect(manager.hasActiveLocks).toBe(true);
    const file = open('正文.md'), ordinary = store.state.editorGroups.activeGroupId;
    await settle();
    expect(ordinary).not.toBe(id); expect(tabs.api.all).toHaveLength(2);
    file.content = '未保存的灵感'; store.focusEditorGroup(id); store.setActiveFile(file.path);
    expect(store.state.editorGroups.activeGroupId).toBe(ordinary);
    expect(store.getGroupFiles(id).map(file => file.name)).toEqual(['preview']);
    store.openFileInGroup(file.uid, id); await settle();
    expect(store.state.editorGroups.groups[id]?.locked).toBe(false);
    expect(file.content).toBe('未保存的灵感'); expect(store.getGroupFiles(id)[1]?.uid).toBe(file.uid);
  });
  it('enables after startup, responds to all classification settings and unlocks background groups', async () => {
    const id = await special(); manager = new SmartTabGroupLockManager(context(), host); await settle();
    expect(manager.isEnabled).toBe(false);
    control.values.enabled = true; configChanged(); await settle(); expect(manager.hasActiveLocks).toBe(true);
    const other = store.splitEditorGroup(id, 'right', false)!; await settle();
    control.values.enableBuiltinTypes = false; configChanged(); await settle();
    expect(store.state.editorGroups.groups[id]?.locked).toBe(false);
    control.values.customWebviewTypes = ['myPreview']; configChanged(); await settle();
    expect(store.state.editorGroups.groups[id]?.locked).toBe(true);
    expect(store.state.editorGroups.activeGroupId).toBe(other);
    control.values.enabled = false; configChanged(); await settle();
    expect(store.state.editorGroups.groups[id]?.locked).toBe(false);
    expect(manager.hasActiveLocks).toBe(false);
  });
  it('preserves manual locks and manual takeover of automatic locks, including same-value writes', async () => {
    const id = await special(); store.setEditorGroupLocked(id, true); control.values.enabled = true;
    manager = new SmartTabGroupLockManager(context(), host); await settle();
    expect(manager.hasActiveLocks).toBe(false);
    store.setEditorGroupLocked(id, false); manager.dispose(); await settle();
    manager = new SmartTabGroupLockManager(context(), host); await settle(); expect(manager.hasActiveLocks).toBe(true);
    store.setEditorGroupLocked(id, true); await settle(); expect(manager.hasActiveLocks).toBe(false);
    manager.dispose(); await settle(); expect(store.state.editorGroups.groups[id]?.locked).toBe(true);
  });
  it('uses group identity after index changes and never unlocks another group on removal or disposal', async () => {
    open('left.md'); const left = store.state.editorGroups.activeGroupId;
    const right = store.splitEditorGroup(left, 'right', false)!; await special();
    control.values.enabled = true; manager = new SmartTabGroupLockManager(context(), host); await settle();
    const retained = tabs.api.all[1]; store.closeEditorTab(left, store.getGroupFiles(left)[0]!.uid); await settle();
    expect(tabs.api.all[0]).toBe(retained); expect(store.state.editorGroups.groups[right]?.locked).toBe(true);
    manager.dispose(); await settle(); expect(store.state.editorGroups.groups[right]?.locked).toBe(false);
  });
  it('releases an acquisition completing after disable/uninstall and never resurrects a stale workspace lease', async () => {
    const id = await special(); control.values.enabled = true;
    let finish!: (value: ReturnType<typeof acquireCodeTabGroupLock>) => void;
    manager = new SmartTabGroupLockManager(context(), { acquire: () => new Promise(resolve => { finish = resolve; }) });
    await nextTick(); await Promise.resolve();
    const lease = acquireCodeTabGroupLock(tabs.api.all[0]!)!;
    manager.dispose(); finish(lease); await settle(); expect(store.state.editorGroups.groups[id]?.locked).toBe(false);
    const old = store.acquireEditorGroupLock(id)!;
    store.state.workspaceId = 'elsewhere'; store.state.workspaceId = 'smart-lock';
    store.setEditorGroupLocked(id, true); old.dispose();
    expect(old.isActive).toBe(false); expect(store.state.editorGroups.groups[id]?.locked).toBe(true);
  });
  it('persists only manual locks and permits reopening an existing tab in a locked group', () => {
    const file = open('正文.md'), id = store.state.editorGroups.activeGroupId;
    const lease = store.acquireEditorGroupLock(id)!;
    expect(store.serializeEditorGroups().groups[0]?.locked).toBeUndefined();
    store.setActiveFile(file.path); expect(tabs.api.all).toHaveLength(1);
    lease.dispose(); store.setEditorGroupLocked(id, true);
    const saved = store.serializeEditorGroups(); expect(saved.groups[0]?.locked).toBe(true);
    store.restoreEditorGroups(saved); expect(store.state.editorGroups.groups[id]?.locked).toBe(true);
    expect(store.serializeEditorGroups().groups[0]?.locked).toBe(true);
    const newFile = store.loadDocument({ path: '/book/另章.md', name: '另章.md', content: '' })!;
    store.openFileInGroup(newFile.uid, undefined, false);
    expect(store.state.editorGroups.activeGroupId).toBe(id);
    expect(store.getGroupFiles(id)).toHaveLength(1); expect(Object.keys(store.state.editorGroups.groups)).toHaveLength(2);
  });
  it('keeps the original type exclusions, normalization and custom scheme rules', async () => {
    const id = await special(); const file = store.state.currentFile!;
    control.values.enabled = true; manager = new SmartTabGroupLockManager(context(), host); await settle();
    file.webviewType = 'mainThreadWebview-myPreview.patchouli'; await settle();
    expect(manager.hasActiveLocks).toBe(true);
    delete file.webviewType; store.getGroupFiles(id)[0]!.editorMode = 'andrea.roleEditor'; control.values.customEditorTypes = ['andrea.roleEditor'];
    await settle(); expect(store.state.editorGroups.groups[id]?.locked).toBe(false);
    control.values.excludeRoleEditor = false; configChanged(); await settle(); expect(manager.hasActiveLocks).toBe(true);
    store.getGroupFiles(id)[0]!.editorMode = 'monaco'; file.resourceUri = 'custom-outline:/chapter';
    control.values.customUriSchemes = ['custom-outline']; configChanged(); await settle(); expect(manager.hasActiveLocks).toBe(true);
    control.values.customUriSchemes = []; configChanged(); await settle(); expect(manager.hasActiveLocks).toBe(false);
  });
  it('updates the original status bar after asynchronous acquisition and disposes it cleanly', async () => {
    await special(); control.values.enabled = true; manager = new SmartTabGroupLockManager(context(), host);
    const status = new SmartTabGroupLockStatusBar(); status.activate(context(), manager); disposables.push(status);
    await settle(); const item = statusBarItems.value.find(item => item.id === 'andrea.smartTabGroupLock')!;
    expect(item.text).toBe('$(lock) 分组锁'); expect(item.color).toMatchObject({ id: 'charts.green' });
    control.values.enabled = false; configChanged(); await settle();
    expect(item.text).toBe('$(unlock) 分组锁'); expect(item.tooltip).toContain('已禁用');
    status.dispose(); expect(statusBarItems.value).not.toContain(item);
  });
  it('uses the same manager in the native Code host with serialized commands and restored focus', async () => {
    const id = await special(), other = store.splitEditorGroup(id, 'right', false)!; await nextTick();
    control.values.enabled = true;
    control.execute.mockImplementation(async (command: string, column?: number) => {
      if (command === 'workbench.action.focusGroup') {
        const group = tabs.api.all[column! - 1]!;
        const ids = Object.keys(store.state.editorGroups.groups);
        store.focusEditorGroup(ids[tabs.api.all.indexOf(group)]!); await nextTick();
      } else store.setEditorGroupLocked(store.state.editorGroups.activeGroupId, command === 'workbench.action.lockEditorGroup');
    });
    manager = new SmartTabGroupLockManager(context()); await settle();
    expect(store.state.editorGroups.groups[id]?.locked).toBe(true);
    expect(store.state.editorGroups.activeGroupId).toBe(other);
    manager.dispose(); await settle(); expect(store.state.editorGroups.groups[id]?.locked).toBe(false);
    expect(store.state.editorGroups.activeGroupId).toBe(other);
    expect(control.execute.mock.calls.map(args => args[0])).toContain('workbench.action.unlockEditorGroup');
  });
  it('mounts the original portable entry and refuses a host that arrives after extension disposal', async () => {
    await special(); control.values.enabled = true; control.execute.mockResolvedValue(host);
    manager = await registerLiteSmartTabGroupLock(context()); await settle();
    expect(control.execute).toHaveBeenCalledWith('_anh.host.smartTabGroupLock');
    expect(manager?.hasActiveLocks).toBe(true);
    disposables.splice(0).reverse().forEach(item => item.dispose()); await settle();
    expect(statusBarItems.value.find(item => item.id === 'andrea.smartTabGroupLock')).toBeUndefined();
    expect(store.state.editorGroups.groups[store.state.editorGroups.activeGroupId]?.locked).toBe(false);
    let resolve!: (value: SmartTabGroupLockHost) => void;
    control.execute.mockReturnValueOnce(new Promise<SmartTabGroupLockHost>(done => { resolve = done; }));
    const pending = registerLiteSmartTabGroupLock(context());
    disposables.splice(0).reverse().forEach(item => item.dispose()); resolve(host);
    expect(await pending).toBeUndefined();
    expect(statusBarItems.value.find(item => item.id === 'andrea.smartTabGroupLock')).toBeUndefined();
  });
});
