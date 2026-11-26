import { shallowRef, watch } from 'vue';
import type * as vscode from 'vscode';
import { EventEmitter } from '@anh/compat-core';
import { CancellationTokenSource } from './codeRuntimePrimitives';
import { CodeWebviewContent } from './codeWebviews';
import { useWorkspaceStore } from 'src/stores/workspace';
import { storage } from './storage';

export const codeWebviewViews = shallowRef<CodeWebviewViewRegistration[]>([]);
export const codeWebviewViewRevision = shallowRef(0);
export const requestedWebviewView = shallowRef<{ id: string; focus: boolean; sequence: number }>();
let sequence = 0;
let registerCommand: ((id: string, action: () => unknown) => vscode.Disposable) | undefined;
let viewTitle: ((id: string) => string | undefined) | undefined;
export function setCodeWebviewViewCommandRegistrar(value: NonNullable<typeof registerCommand>) { registerCommand = value; }
export function setCodeWebviewViewTitleResolver(value: NonNullable<typeof viewTitle>) { viewTitle = value; }
const changed = () => { codeWebviewViewRevision.value++; };
const clone = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
type SavedView = { state?: unknown; storage?: Record<string, string> };
const writes = new Map<string, Promise<void>>();

/** A sidebar WebviewView shares the exact iframe, resources and message bridge with tabs. */
export class CodeWebviewView extends CodeWebviewContent implements vscode.WebviewView {
  private stopped = false;
  private _visible = false;
  private visibility = new EventEmitter<void>();
  private disposed = new EventEmitter<void>();
  readonly onDidChangeVisibility = this.visibility.event;
  readonly onDidDispose = this.disposed.event;
  private _title: string | undefined;
  private _description: string | undefined;
  private _badge: vscode.ViewBadge | undefined;
  declare title?: string;
  declare description?: string;
  declare badge?: vscode.ViewBadge;
  constructor(readonly viewType: string, private readonly owner: CodeWebviewViewRegistration, private readonly valid: () => boolean, private readonly save: (value: SavedView) => void) {
    super(); this._title = viewTitle?.(viewType);
    // Optional Code properties retain their declared optional shape under exactOptionalPropertyTypes.
    Object.defineProperties(this, {
      title: { get: () => this._title, set: (value: string | undefined) => { this.assertCurrent(); this._title = value; changed(); } },
      description: { get: () => this._description, set: (value: string | undefined) => { this.assertCurrent(); this._description = value; changed(); } },
      badge: { get: () => this._badge, set: (value: vscode.ViewBadge | undefined) => { this.assertCurrent(); this._badge = value ? { ...value } : undefined; changed(); } },
    });
  }
  current() { return !this.stopped && this.valid(); }
  get visible() { return this._visible && this.current(); }
  get retainContextWhenHidden() { return this.owner.retainContextWhenHidden; }
  show(preserveFocus = false) { this.assertCurrent(); this.owner.requestShow(!preserveFocus); }
  setVisible(value: boolean) { if (!this.current() || value === this._visible) return; this._visible = value; this.visibility.fire(); changed(); }
  protected persist() { if (this.current()) this.save({ state: this.snapshotState(), storage: this.snapshotStorage() }); }
  dispose() {
    if (this.stopped) return;
    this._visible = false; this.visibility.fire(); this.stopped = true;
    this.disposeContent(); this.disposed.fire(); this.visibility.dispose(); this.disposed.dispose(); changed();
  }
}

/** Registration outlives individual workspace-owned views; providers resolve only when shown. */
export class CodeWebviewViewRegistration implements vscode.Disposable {
  view: CodeWebviewView | undefined;
  error = '';
  loading = false;
  private stopped = false;
  private epoch = 0;
  private wantedVisible = false;
  private task: Promise<void> | undefined;
  private cancellation: CancellationTokenSource | undefined;
  private readonly store = useWorkspaceStore();
  private readonly unwatch: () => void;
  private focusCommand: vscode.Disposable | undefined;
  constructor(readonly id: string, private readonly provider: vscode.WebviewViewProvider, readonly retainContextWhenHidden: boolean) {
    this.unwatch = watch([() => this.store.state.rootEntry, () => this.store.state.workspaceId], () => {
      this.retire(); if (this.wantedVisible) void this.resolve();
    }, { flush: 'sync' });
    try { this.focusCommand = registerCommand?.(`${id}.focus`, () => { this.requestShow(true); return this.resolve(); }); }
    catch (error) { this.unwatch(); throw error; }
  }
  requestShow(focus: boolean) {
    if (this.stopped) return;
    requestedWebviewView.value = { id: this.id, focus, sequence: ++sequence };
  }
  setVisible(value: boolean) {
    if (this.stopped) return;
    const entering = value && !this.wantedVisible;
    this.wantedVisible = value; this.view?.setVisible(value);
    if (value && (entering || !this.view && !this.error)) void this.resolve();
  }
  private retire() {
    ++this.epoch; this.cancellation?.cancel(); this.cancellation?.dispose(); this.cancellation = undefined;
    const previous = this.view; this.view = undefined; previous?.dispose();
    this.task = undefined; this.loading = false; this.error = ''; changed();
  }
  resolve(): Promise<void> {
    if (this.stopped || this.view && !this.loading) return Promise.resolve();
    if (this.task) return this.task;
    const root = this.store.state.rootEntry, workspaceId = this.store.state.workspaceId, expected = this.epoch;
    if (!root) return Promise.resolve();
    const valid = () => !this.stopped && expected === this.epoch && this.store.state.rootEntry === root && this.store.state.workspaceId === workspaceId;
    const key = `editor.webviewViews.${encodeURIComponent(workspaceId)}.${encodeURIComponent(this.id)}`;
    const cancellation = new CancellationTokenSource(); this.cancellation = cancellation;
    this.loading = true; this.error = ''; changed();
    const view = new CodeWebviewView(this.id, this, valid, value => {
      const data = clone(value), next = (writes.get(key) ?? Promise.resolve()).catch(() => {}).then(() => storage.set(key, data));
      writes.set(key, next); void next.catch(error => console.warn('Webview view state persistence failed', error));
    });
    this.view = view; view.setVisible(this.wantedVisible);
    const task = (async () => {
      try {
        await writes.get(key)?.catch(() => {});
        const saved = await storage.get<SavedView>(key);
        if (!valid()) return;
        if (saved?.storage) view.receive({ kind: 'storage', value: saved.storage });
        if (saved?.state !== undefined) view.receive({ kind: 'state', value: saved.state });
        await this.provider.resolveWebviewView(view, { state: clone(saved?.state) }, cancellation.token);
        if (!valid()) return;
      } catch (error) {
        if (!valid()) return;
        this.view = undefined; view.dispose(); this.error = error instanceof Error ? error.message : String(error);
      } finally {
        if (valid()) { this.loading = false; this.task = undefined; this.cancellation = undefined; changed(); }
        cancellation.dispose();
      }
    })();
    this.task = task;
    return task;
  }
  dispose() {
    if (this.stopped) return;
    this.stopped = true; this.unwatch(); this.retire(); this.focusCommand?.dispose();
    if (requestedWebviewView.value?.id === this.id) requestedWebviewView.value = undefined;
    codeWebviewViews.value = codeWebviewViews.value.filter(entry => entry !== this);
  }
}

export function registerCodeWebviewViewProvider(id: string, provider: vscode.WebviewViewProvider, options?: { webviewOptions?: { retainContextWhenHidden?: boolean } }): vscode.Disposable {
  if (codeWebviewViews.value.some(entry => entry.id === id)) throw new Error(`Webview view provider already registered: ${id}`);
  const entry = new CodeWebviewViewRegistration(id, provider, options?.webviewOptions?.retainContextWhenHidden === true);
  codeWebviewViews.value = [...codeWebviewViews.value, entry]; return entry;
}
