import { watch } from 'vue';
import type * as vscode from 'vscode';
import { EventEmitter } from '@anh/compat-core';
import { useWorkspaceStore } from 'src/stores/workspace';
import { groupIds } from './editorGroupLayout';
import { messageApi } from './codeWindowUi';
import { codeDocumentUri } from './codeDocumentUri';

export class TabInputText {
  constructor(readonly uri: vscode.Uri) {}
}
export class TabInputCustom {
  constructor(
    readonly uri: vscode.Uri,
    readonly viewType: string,
  ) {}
}
export class TabInputWebview {
  constructor(readonly viewType: string) {}
}
type Tab = {
  label: string;
  group: Group;
  input: unknown;
  isActive: boolean;
  isDirty: boolean;
  isPinned: boolean;
  isPreview: boolean;
};
type Group = {
  isActive: boolean;
  viewColumn: vscode.ViewColumn;
  activeTab: Tab | undefined;
  tabs: Tab[];
};
const handles = new WeakMap<object, { id: string; state: object; store: ReturnType<typeof useWorkspaceStore> }>();
/** Optional targetable host lease; releasing it never changes focus or a subsequent manual lock. */
export function acquireCodeTabGroupLock(group: vscode.TabGroup): (vscode.Disposable & { readonly isActive: boolean }) | undefined {
  const handle = handles.get(group);
  if (!handle || handle.store.state.editorGroups.groups[handle.id] !== handle.state) return;
  const release = handle?.store.acquireEditorGroupLock(handle.id);
  return release ? { dispose: () => release.dispose(), get isActive() { return release.isActive; } } : undefined;
}

/** The public tab API describes actual tab views; it does not manufacture TextEditors. */
export function createCodeTabGroups() {
  const store = useWorkspaceStore();
  const tabs = new Map<number, Tab>(),
    groups = new Map<string, Group>();
  const tabKeys = new Map<Tab, { group: string; uid: number; instance: number }>();
  const groupKeys = new Map<Group, string>();
  const locks = new WeakMap<Group, string>();
  const tabChanges = new EventEmitter<vscode.TabChangeEvent>();
  const groupChanges = new EventEmitter<vscode.TabGroupChangeEvent>();
  let all: Group[] = [];
  const snapshot = () =>
    groupIds(store.state.editorGroups.root).map((id) => {
      const group = store.state.editorGroups.groups[id];
      return {
        id,
        active: store.state.editorGroups.activeGroupId === id,
        locked: !!group?.locked,
        lockRevision: group?.lockRevision ?? 0,
        tabs: store.getGroupFiles(id).map((file) => ({
          uid: file.uid,
          instance: file.editorInstanceId ?? file.uid,
          path: file.path,
          resourceUri: file.resourceUri,
          label: file.name,
          mode: file.editorMode ?? file.activeEditorId ?? 'monaco',
          settings: !!file.isSettings,
          webview: file.webviewType,
          dirty: file.content !== (file.savedContent ?? ''),
          active: group?.activeFileUid === file.uid,
        })),
      };
    });
  const sync = (values: ReturnType<typeof snapshot>, emit: boolean) => {
    const oldTabs = new Set(tabs.values()),
      oldGroups = new Set(groups.values());
    const opened: Tab[] = [],
      changed: Tab[] = [],
      added: Group[] = [],
      updated: Group[] = [];
    all = values.map((value, index) => {
      let group = groups.get(value.id);
      const newGroup = !group;
      if (!group) {
        group = { isActive: false, viewColumn: index + 1, activeTab: undefined, tabs: [] };
        groups.set(value.id, group);
        groupKeys.set(group, value.id);
        handles.set(group, { id: value.id, state: store.state.editorGroups.groups[value.id]!, store });
        added.push(group);
      }
      oldGroups.delete(group);
      const previousTabs = group.tabs,
        previousActive = group.activeTab;
      let groupChanged = group.isActive !== value.active || Number(group.viewColumn) !== index + 1;
      const lock = `${value.locked}:${value.lockRevision}`;
      groupChanged ||= locks.get(group) !== lock;
      locks.set(group, lock);
      group.isActive = value.active;
      group.viewColumn = index + 1;
      group.tabs = value.tabs.map((item) => {
        let tab = tabs.get(item.instance);
        const input = item.settings || item.webview
          ? new TabInputWebview(item.webview ?? 'settings')
          : item.mode === 'monaco'
            ? new TabInputText(codeDocumentUri(item))
            : new TabInputCustom(codeDocumentUri(item), item.mode);
        if (!tab) {
          tab = {
            label: item.label,
            group,
            input,
            isActive: item.active,
            isDirty: item.dirty,
            isPinned: false,
            isPreview: false,
          };
          tabs.set(item.instance, tab);
          opened.push(tab);
        } else {
          const sameInput =
            tab.input instanceof TabInputWebview && input instanceof TabInputWebview
              ? tab.input.viewType === input.viewType
              : (tab.input instanceof TabInputText || tab.input instanceof TabInputCustom) &&
                (input instanceof TabInputText || input instanceof TabInputCustom) &&
                tab.input.constructor === input.constructor &&
                tab.input.uri.toString() === input.uri.toString() &&
                (!(tab.input instanceof TabInputCustom) ||
                  (input instanceof TabInputCustom && tab.input.viewType === input.viewType));
          if (
            tab.label !== item.label ||
            tab.group !== group ||
            tab.isActive !== item.active ||
            tab.isDirty !== item.dirty ||
            !sameInput
          )
            changed.push(tab);
          Object.assign(tab, {
            label: item.label,
            group,
            input: sameInput ? tab.input : input,
            isActive: item.active,
            isDirty: item.dirty,
          });
        }
        oldTabs.delete(tab);
        tabKeys.set(tab, { group: value.id, uid: item.uid, instance: item.instance });
        return tab;
      });
      group.activeTab = group.tabs.find((tab) => tab.isActive);
      groupChanged ||=
        previousActive !== group.activeTab ||
        previousTabs.length !== group.tabs.length ||
        previousTabs.some((tab, i) => tab !== group.tabs[i]);
      if (!newGroup && groupChanged) updated.push(group);
      return group;
    });
    for (const tab of oldTabs) {
      tabs.delete(tabKeys.get(tab)!.instance);
      tabKeys.delete(tab);
    }
    for (const group of oldGroups) {
      handles.delete(group);
      groups.delete(groupKeys.get(group)!);
      groupKeys.delete(group);
    }
    if (emit && (added.length || updated.length || oldGroups.size))
      groupChanges.fire({ opened: added, changed: updated, closed: [...oldGroups] });
    if (emit && (opened.length || changed.length || oldTabs.size))
      tabChanges.fire({ opened, changed, closed: [...oldTabs] });
  };
  sync(snapshot(), false);
  const unwatch = watch(snapshot, (value) => sync(value, true), { flush: 'post' });
  const api: vscode.TabGroups = {
    get all() {
      return all;
    },
    get activeTabGroup() {
      return all.find((group) => group.isActive) ?? all[0]!;
    },
    onDidChangeTabGroups: groupChanges.event,
    onDidChangeTabs: tabChanges.event,
    async close(
      target: vscode.Tab | readonly vscode.Tab[] | vscode.TabGroup | readonly vscode.TabGroup[],
      preserveFocus = false,
    ) {
      const requested = Array.isArray(target) ? target : [target];
      const selected = new Set<Tab>();
      for (const value of requested) {
        if (tabKeys.has(value as Tab)) selected.add(value as Tab);
        else if (groupKeys.has(value as Group))
          for (const tab of (value as Group).tabs) selected.add(tab);
        else return false;
      }
      const root = store.state.rootEntry,
        workspaceId = store.state.workspaceId,
        previous = store.state.editorGroups.activeGroupId;
      const current = () =>
        root === store.state.rootEntry && workspaceId === store.state.workspaceId;
      for (const tab of selected) {
        const key = tabKeys.get(tab);
        if (!key || !current()) return false;
        const file = store.state.openFiles.find((file) => file.uid === key.uid);
        if (!file) return false;
        const elsewhere = Object.values(store.state.editorGroups.groups).some((group) =>
          group.tabs.some(
            (other) => other.instanceId !== key.instance && other.fileUid === key.uid,
          ),
        );
        const content = file.content;
        if (!elsewhere && content !== (file.savedContent ?? '')) {
          const answer = await messageApi.showWarningMessage<string>(
            `保存对 ${file.name} 的更改？`,
            { modal: true },
            '保存',
            '不保存',
            '取消',
          );
          if (
            !current() ||
            file.content !== content ||
            !tabKeys.has(tab) ||
            !answer ||
            answer === '取消'
          )
            return false;
          if (answer === '保存') {
            const { saveFile } = await import('./fileSaver');
            if (!current() || file.content !== content || !tabKeys.has(tab)) return false;
            try {
              await saveFile(file, content);
            } catch {
              return false;
            }
            if (!current() || file.content !== content || file.savedContent !== content)
              return false;
          }
        }
        if (
          !current() ||
          !store.state.editorGroups.groups[key.group]?.tabs.some(
            (value) => value.instanceId === key.instance,
          )
        )
          return false;
        store.closeEditorTab(key.group, key.uid);
      }
      if (preserveFocus && current()) store.focusEditorGroup(previous);
      return true;
    },
  };
  return {
    api,
    dispose() {
      unwatch();
      for (const group of groups.values()) handles.delete(group);
      tabs.clear();
      groups.clear();
      tabKeys.clear();
      groupKeys.clear();
      tabChanges.dispose();
      groupChanges.dispose();
    },
  };
}
let instance: ReturnType<typeof createCodeTabGroups> | undefined;
export function getCodeTabGroups(): vscode.TabGroups {
  return (instance ??= createCodeTabGroups()).api;
}
