import { shallowReactive, watch } from 'vue';
import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { Disposable, EventEmitter } from '@anh/compat-core';
import { useWorkspaceStore } from 'src/stores/workspace';
import { groupIds } from './editorGroupLayout';
import { workspaceApi } from './codeWorkspace';
import { storage } from './storage';
import { openCodeExternal } from './codeEnvironment';

type Transport = (message: unknown) => void;
type ResourceReader = (uri: vscode.Uri) => Promise<{ bytes: Uint8Array; mime: string }>;
const providers = new Map<string, ResourceReader>();
const panels = new Map<string, CodeWebviewPanel>();
const serializers = new Map<string, vscode.WebviewPanelSerializer>();
type SavedPanel = { id: string; viewType: string; title: string; column: number; state?: unknown; storage?: Record<string, string>;
  options: vscode.WebviewPanelOptions & Omit<vscode.WebviewOptions, 'localResourceRoots'> & { localResourceRoots?: string[] } };
const snapshotQueues = new Map<string, Promise<unknown>>();
const restored = new Map<string, { root: unknown; serializer: vscode.WebviewPanelSerializer }>();
const stateKey = (workspace: string) => `editor.webviews.${encodeURIComponent(workspace)}`;
function updateSnapshots(workspace: string, update: (values: SavedPanel[]) => SavedPanel[]) {
  const next = (snapshotQueues.get(workspace) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const values = await storage.get<SavedPanel[]>(stateKey(workspace));
    await storage.set(stateKey(workspace), update(Array.isArray(values) ? values : []).slice(-20));
  });
  snapshotQueues.set(workspace, next);
  void next.catch(error => console.warn('Webview state persistence failed', error));
  return next;
}
let execute: ((command: string, ...args: unknown[]) => Promise<unknown>) | undefined;
export function setCodeWebviewCommandExecutor(value: typeof execute) { execute = value; }
export function registerCodeWebviewResources(scheme: string, reader: ResourceReader, authority?: string) {
  scheme = authority === undefined ? scheme : `${scheme}://${authority}`;
  if (providers.has(scheme)) throw new Error(`Webview resource provider already registered: ${scheme}`);
  providers.set(scheme, reader);
  return new Disposable(() => { if (providers.get(scheme) === reader) providers.delete(scheme); });
}
function clone<T>(value: T): T { return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T; }
function within(uri: vscode.Uri, root: vscode.Uri) {
  if (uri.path.split('/').some(part => part === '..' || part === '.')) return false;
  const base = root.path.replace(/\/$/, '');
  return uri.scheme === root.scheme && uri.authority === root.authority &&
    (uri.path === base || uri.path.startsWith(base + '/'));
}
function copyOptions(value: vscode.WebviewOptions): vscode.WebviewOptions {
  return { ...value, ...(value.localResourceRoots ? { localResourceRoots: value.localResourceRoots.map(uri => monaco.Uri.parse(uri.toString())) } : {}),
    ...(Array.isArray(value.enableCommandUris) ? { enableCommandUris: [...value.enableCommandUris] } : {}) };
}
export function codeWebviewPanel(id: string) { return panels.get(id); }

/** Shared isolated content, transport and resource boundary for tabs and sidebar views. */
export abstract class CodeWebviewContent {
  readonly id = crypto.randomUUID();
  readonly render = shallowReactive({ html: '', revision: 0 });
  readonly webview: vscode.Webview;
  private readonly received = new EventEmitter<unknown>();
  private transport: Transport | undefined;
  private ready = false;
  private pending: unknown[] = [];
  private state: unknown;
  private localStorage: Record<string, string> = {};
  private webviewOptions: vscode.WebviewOptions;
  abstract current(): boolean;
  abstract get visible(): boolean;
  abstract get retainContextWhenHidden(): boolean;
  protected abstract persist(): void;
  protected assertCurrent() { if (!this.current()) throw new Error('Webview has been disposed'); }
  protected constructor(options: vscode.WebviewOptions = {}) {
    this.webviewOptions = copyOptions(options);
    // Accessors need the owning panel; their receiver is the separate Webview object.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const panel = this;
    this.webview = {
      get html() { return panel.render.html; },
      set html(value) { panel.assertCurrent(); panel.render.html = value; panel.invalidate(); panel.persist(); },
      get options() { return copyOptions(panel.webviewOptions); },
      set options(value) { panel.assertCurrent(); panel.webviewOptions = copyOptions(value); panel.invalidate(); panel.persist(); },
      cspSource: 'data: blob:',
      onDidReceiveMessage: this.received.event,
      asWebviewUri: uri => monaco.Uri.parse(`anh-webview-resource://${this.id}/${encodeURIComponent(uri.toString())}`),
      postMessage: message => {
        if (!panel.current() || (!panel.visible && !panel.retainContextWhenHidden)) return Promise.resolve(false);
        const data = clone(message);
        if (panel.ready && panel.transport) panel.transport(data);
        else if (panel.pending.length < 200) panel.pending.push(data);
        else return Promise.resolve(false);
        return Promise.resolve(true);
      },
    };
  }
  private invalidate() { this.ready = false; this.pending = []; this.render.revision++; }
  /** Component transport is not exposed as a VS Code API. */
  attach(transport: Transport) {
    this.assertCurrent(); this.transport = transport; this.ready = false;
    return () => { if (this.transport === transport) { this.transport = undefined; this.ready = false; } };
  }
  snapshotState() { return clone(this.state); }
  snapshotStorage() { return clone(this.localStorage); }
  receive(envelope: { kind?: string; value?: unknown }) {
    if (!this.current()) return;
    if (envelope.kind === 'ready') {
      this.ready = true;
      for (const data of this.pending.splice(0)) this.transport?.(data);
    } else if (envelope.kind === 'message') this.received.fire(clone(envelope.value));
    else if (envelope.kind === 'state') {
      if (JSON.stringify(envelope.value)?.length > 1_000_000) return;
      this.state = clone(envelope.value); this.persist();
    }
    else if (envelope.kind === 'storage') {
      if (!envelope.value || typeof envelope.value !== 'object' || Array.isArray(envelope.value) || JSON.stringify(envelope.value).length > 1_000_000) return;
      if (Object.values(envelope.value).some(value => typeof value !== 'string')) return;
      this.localStorage = clone(envelope.value as Record<string, string>); this.persist();
    }
    else if (envelope.kind === 'link' && typeof envelope.value === 'string') void this.openLink(envelope.value);
  }
  private async openLink(value: string) {
    if (!this.current()) return;
    const uri = monaco.Uri.parse(value);
    if (uri.scheme === 'command') {
      const enabled = this.webviewOptions.enableCommandUris;
      if (enabled !== true && !(Array.isArray(enabled) && enabled.includes(uri.path))) return;
      try {
        const parsed: unknown = uri.query ? JSON.parse(decodeURIComponent(uri.query)) : [];
        await execute?.(uri.path, ...(Array.isArray(parsed) ? parsed : [parsed]));
      } catch (error) { console.warn('Webview command failed', error); }
    } else {
      await openCodeExternal(uri);
    }
  }
  async readResource(value: string) {
    this.assertCurrent();
    const mapped = monaco.Uri.parse(value);
    if (mapped.scheme !== 'anh-webview-resource' || mapped.authority !== this.id) throw new Error('Invalid webview resource owner');
    const uri = monaco.Uri.parse(decodeURIComponent(mapped.path.slice(1)));
    const roots = this.webviewOptions.localResourceRoots ?? workspaceApi.workspaceFolders?.map(folder => folder.uri) ?? [];
    if (!roots.some(root => within(uri, root))) throw new Error('Resource is outside localResourceRoots');
    const provider = providers.get(`${uri.scheme}://${uri.authority}`) ?? providers.get(uri.scheme);
    const result = provider ? await provider(uri) : { bytes: await workspaceApi.fs.readFile(uri), mime: webviewMime(uri.path) };
    this.assertCurrent();
    if (result.bytes.length > 16 * 1024 * 1024) throw new Error('Webview resource exceeds 16 MB');
    return result;
  }
  protected disposeContent() { this.transport = undefined; this.pending = []; this.received.dispose(); }
}
export class CodeWebviewPanel extends CodeWebviewContent implements vscode.WebviewPanel {
  readonly options: vscode.WebviewPanelOptions;
  private readonly store = useWorkspaceStore();
  private readonly workspaceId = this.store.state.workspaceId;
  private readonly root = this.store.state.rootEntry;
  private readonly path = `webview-panel:${this.id}`;
  private readonly disposedEvent = new EventEmitter<void>();
  private readonly viewEvent = new EventEmitter<vscode.WebviewPanelOnDidChangeViewStateEvent>();
  readonly onDidDispose = this.disposedEvent.event;
  readonly onDidChangeViewState = this.viewEvent.event;
  private stopped = false;
  private stopWatch: (() => void) | undefined;
  iconPath?: vscode.IconPath;
  private previous = '';
  private _title: string;
  constructor(readonly viewType: string, title: string,
    showOptions: vscode.ViewColumn | { viewColumn: vscode.ViewColumn; preserveFocus?: boolean },
    options: vscode.WebviewPanelOptions & vscode.WebviewOptions = {}) {
    super(options);
    this._title = title;
    this.options = Object.freeze({ enableFindWidget: options.enableFindWidget ?? false, retainContextWhenHidden: options.retainContextWhenHidden ?? false });

    panels.set(this.id, this);
    this.store.loadDocument({ path: this.path, name: title, content: '', savedContent: '', webviewId: this.id, webviewType: viewType });
    const settings = typeof showOptions === 'number' ? { viewColumn: showOptions } : showOptions;
    this.reveal(settings.viewColumn, settings.preserveFocus);
    this.previous = this.viewSignature();
    this.stopWatch = watch(() => [this.store.state.workspaceId, this.store.state.rootEntry,
      this.store.state.openFiles.map(file => file.uid), this.viewSignature()], () => {
      if (!this.current()) { this.dispose(); return; }
      const next = this.viewSignature();
      if (next !== this.previous) { this.previous = next; this.viewEvent.fire({ webviewPanel: this }); }
      this.persist();
    }, { deep: true, flush: 'sync' });
    this.persist();
  }
  current() {
    return !this.stopped && this.store.state.workspaceId === this.workspaceId && this.store.state.rootEntry === this.root &&
      this.store.state.openFiles.some(file => file.webviewId === this.id);
  }

  get retainContextWhenHidden() { return this.options.retainContextWhenHidden === true; }
  private viewSignature() { return `${this.viewColumn}:${this.visible}:${this.active}`; }
  private group() {
    const uid = this.store.state.openFiles.find(file => file.webviewId === this.id)?.uid;
    return Object.values(this.store.state.editorGroups.groups).find(group => group.tabs.some(tab => tab.fileUid === uid));
  }
  get title() { return this._title; }
  set title(value: string) {
    this.assertCurrent(); this._title = value;
    const file = this.store.state.openFiles.find(file => file.webviewId === this.id);
    if (file) file.name = value;
    this.persist();
  }
  get viewColumn(): vscode.ViewColumn | undefined {
    const group = this.group();
    return group ? groupIds(this.store.state.editorGroups.root).indexOf(group.id) + 1 : undefined;
  }
  get visible() { const group = this.group(); return !!group && group.activeFileUid === this.store.state.openFiles.find(file => file.webviewId === this.id)?.uid; }
  get active() { return this.visible && this.group()?.id === this.store.state.editorGroups.activeGroupId; }
  reveal(viewColumn?: vscode.ViewColumn, preserveFocus = false) {
    this.assertCurrent();
    const previousGroup = this.store.state.editorGroups.activeGroupId;
    let group = this.group()?.id ?? previousGroup;
    if (Number(viewColumn) === -2) {
      const ordered = groupIds(this.store.state.editorGroups.root);
      group = ordered[ordered.indexOf(previousGroup) + 1] ?? this.store.splitEditorGroup(previousGroup, 'right', false) ?? previousGroup;
    }
    else if (Number(viewColumn) === -1) group = previousGroup;
    else if (viewColumn && Number(viewColumn) > 0) group = groupIds(this.store.state.editorGroups.root)[viewColumn - 1] ?? group;
    const file = this.store.state.openFiles.find(file => file.webviewId === this.id)!;
    this.store.openFileInGroup(file.uid, viewColumn === undefined && !this.group() ? undefined : group, !preserveFocus);
    if (preserveFocus) this.store.focusEditorGroup(previousGroup);
  }
  protected persist() {
    if (!this.current() || !serializers.has(this.viewType)) return;
    const options = { ...this.options, ...this.webview.options };
    const { localResourceRoots, ...rest } = options;
    const saved: SavedPanel = { id: this.id, viewType: this.viewType, title: this.title, column: this.viewColumn ?? 1,
      options: { ...rest, ...(localResourceRoots ? { localResourceRoots: localResourceRoots.map(uri => uri.toString()) } : {}) } };
    const state = this.snapshotState();
    if (state !== undefined) saved.state = state;
    saved.storage = this.snapshotStorage();
    void updateSnapshots(this.workspaceId, values => [...values.filter(item => item.id !== this.id), saved]);
  }
  dispose() {
    if (this.stopped) return;
    const switching = this.workspaceId !== this.store.state.workspaceId || this.root !== this.store.state.rootEntry;
    this.stopped = true; this.stopWatch?.(); panels.delete(this.id);
    if (!switching) void updateSnapshots(this.workspaceId, values => values.filter(item => item.id !== this.id));
    this.disposeContent();
    this.store.closeFile(this.path);
    this.disposedEvent.fire();
    this.viewEvent.dispose(); this.disposedEvent.dispose();
  }
}
export function webviewMime(path: string) {
  const ext = path.split('.').at(-1)?.toLowerCase();
  return ({ js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', woff: 'font/woff', woff2: 'font/woff2', html: 'text/html' } as Record<string, string>)[ext ?? ''] ?? 'application/octet-stream';
}
export function createCodeWebviewPanel(viewType: string, title: string,
  showOptions: vscode.ViewColumn | { viewColumn: vscode.ViewColumn; preserveFocus?: boolean },
  options?: vscode.WebviewPanelOptions & vscode.WebviewOptions): vscode.WebviewPanel {
  return new CodeWebviewPanel(viewType, title, showOptions, options);
}
export function registerCodeWebviewPanelSerializer(viewType: string, serializer: vscode.WebviewPanelSerializer) {
  if (serializers.has(viewType)) throw new Error(`Webview serializer already registered: ${viewType}`);
  serializers.set(viewType, serializer);
  void restoreCodeWebviewPanels(viewType).catch(error => console.warn('Webview restoration failed', error));
  return new Disposable(() => {
    if (serializers.get(viewType) !== serializer) return;
    serializers.delete(viewType);
    for (const [key, entry] of restored) if (entry.serializer === serializer) restored.delete(key);
  });
}
/** Registered serializers recreate their panels from device-local state, never from project files. */
export async function restoreCodeWebviewPanels(viewType: string) {
  const store = useWorkspaceStore(), workspaceId = store.state.workspaceId, root = store.state.rootEntry;
  const key = `${workspaceId}:${viewType}`;
  const owner = serializers.get(viewType);
  if (!owner || (restored.get(key)?.root === root && restored.get(key)?.serializer === owner)) return;
  restored.set(key, { root, serializer: owner });
  await snapshotQueues.get(workspaceId);
  const values = await storage.get<SavedPanel[]>(stateKey(workspaceId));
  for (const saved of Array.isArray(values) ? values : []) {
    const serializer = serializers.get(viewType);
    if (serializer !== owner || workspaceId !== store.state.workspaceId || root !== store.state.rootEntry) return;
    if (saved.viewType !== viewType || panels.has(saved.id)) continue;
    if (!saved.options || typeof saved.title !== 'string') continue;
    const { localResourceRoots, ...options } = saved.options;
    const panel = new CodeWebviewPanel(viewType, saved.title, { viewColumn: saved.column, preserveFocus: true }, {
      ...options, ...(Array.isArray(localResourceRoots) ? { localResourceRoots: localResourceRoots.map(value => monaco.Uri.parse(value)) } : {}),
    });
    panel.receive({ kind: 'state', value: saved.state });
    if (saved.storage) panel.receive({ kind: 'storage', value: saved.storage });
    try { await owner.deserializeWebviewPanel(panel, clone(saved.state)); }
    catch (error) { panel.dispose(); console.warn('Webview restoration failed', error); }
    await updateSnapshots(workspaceId, items => items.filter(item => item.id !== saved.id));
  }
}
