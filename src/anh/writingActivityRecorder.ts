/** ANH activity adapter around Code's original stable counter and session rules. */
import {
  StableWritingCounter, DEFAULT_WRITING_COUNTING_OPTIONS, readWritingCountingOptions,
  type WritingCountingOptions, type WritingTextChange, type WritingSessionInterval, Disposable,
} from '@anh/compat-core';
import { toRaw } from 'vue';
import type { FsEntry } from 'src/services/filesystem';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { useWorkspaceStore } from 'src/stores/workspace';
import { workspaceDocumentContentChanging, workspaceDocumentClosed } from 'src/services/codeDocumentSignals';
import { isSessionManaged, mayRecordWritingActivity } from './writingActivityOwnership';

export interface WritingEdit { at: number; start: number; added: number; deleted: number; speedAdded?: number; bucketSizeMs?: number; persistReadOnlySessions?: boolean; completedSession?: boolean }
const activity = new Map<number, WritingEdit[]>();
const previousEdit = new Map<number, number>();
interface PendingCounter {
  counter: StableWritingCounter;
  lastAt: number;
  lastEdit?: WritingEdit;
  options: () => WritingCountingOptions;
  timer?: ReturnType<typeof setTimeout>;
  root?: FsEntry | null;
}
const counters = new Map<number, PendingCounter>();
function flushWritingCounter(uid: number) {
  const state = counters.get(uid);
  if (!state?.lastEdit) return;
  if (state.timer) clearTimeout(state.timer);
  delete state.timer;
  const options = state.options();
  const result = state.counter.flush(options);
  // Once a save snapshots this queue, subsequent input must never mutate its entries.
  Object.assign(state.lastEdit, { added: result.added, deleted: result.deleted, speedAdded: result.speedAdded, bucketSizeMs: options.bucketSizeMs, persistReadOnlySessions: options.persistReadOnlySessions });
  delete state.lastEdit;
}
/** Code's stable word-count deltas; edit intervals remain separate from count changes. */
export function recordWritingEdit(uid: number, before: string, after: string, at = Date.now(), root?: FsEntry | null, changes?: readonly WritingTextChange[], path?: string): void {
  if (before === after) return;
  const options = () => root
    ? readWritingCountingOptions(codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats', { root }))
    : DEFAULT_WRITING_COUNTING_OPTIONS;
  const cfg = options();
  let state = counters.get(uid);
  if (!mayRecordWritingActivity(root, path)) {
    flushWritingCounter(uid);
    if (state?.timer) clearTimeout(state.timer);
    counters.set(uid, { counter: new StableWritingCounter(after), lastAt: at, options, ...(root ? { root } : {}) });
    previousEdit.delete(uid);
    return;
  }
  if (!state) {
    state = { counter: new StableWritingCounter(before), lastAt: at, options, ...(root ? { root } : {}) };
    counters.set(uid, state);
  }
  // Explicit timestamps also work when a host is paused and no JS timer has run.
  if (state.lastEdit && at - state.lastAt >= cfg.imeDebounceMs) flushWritingCounter(uid);
  state.counter.observe(before, after, cfg, changes);
  state.options = options;
  state.lastAt = at;
  const last = previousEdit.get(uid);
  const edits = activity.get(uid) ?? [];
  const edit = { at, start: !isSessionManaged(root) && last !== undefined && at - last <= cfg.idleThresholdMs ? last : at, added: 0, deleted: 0 };
  edits.push(edit);
  state.lastEdit = edit;
  activity.set(uid, edits);
  previousEdit.set(uid, at);
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => flushWritingCounter(uid), cfg.imeDebounceMs);
}
export function pendingWritingEdits(uid: number): WritingEdit[] { flushWritingCounter(uid); return [...(activity.get(uid) ?? [])]; }
export function acknowledgeWritingEdits(uid: number, count: number): void {
  const rest = (activity.get(uid) ?? []).slice(count);
  if (rest.length) activity.set(uid, rest); else activity.delete(uid);
}
export function discardWritingEdits(uid: number): void {
  const counter = counters.get(uid);
  // The Code close event follows removal from the store. Keep its already captured
  // activity until the session controller's final transaction acknowledges it.
  const retain = isSessionManaged(counter?.root);
  if (retain) flushWritingCounter(uid);
  if (counter?.timer) clearTimeout(counter.timer);
  counters.delete(uid); if (!retain) activity.delete(uid); previousEdit.delete(uid);
}

export function recordWritingSession(uid: number, interval: WritingSessionInterval, options: WritingCountingOptions) {
  const edits = activity.get(uid) ?? [];
  edits.push({ at: interval.end, start: interval.start, added: 0, deleted: 0, speedAdded: 0,
    bucketSizeMs: options.bucketSizeMs, persistReadOnlySessions: options.persistReadOnlySessions, completedSession: true });
  activity.set(uid, edits);
}

interface RecordingScope { references: number; uids: Set<number>; subscriptions: Disposable[] }
const recordingScopes = new WeakMap<FsEntry, RecordingScope>();

/** Capture one workspace scope per extension activation. Repeated mounts of the
 * same root share a single subscription, so split views and hosts cannot double count. */
export function registerAnhWritingActivity(root: FsEntry | null = useWorkspaceStore().state.rootEntry): Disposable {
  if (!root) return new Disposable(() => {});
  const captured = toRaw(root);
  let scope = recordingScopes.get(captured);
  if (!scope) {
    scope = { references: 0, uids: new Set(), subscriptions: [] };
    const owned = scope;
    scope.subscriptions.push(workspaceDocumentContentChanging.event(event => {
      if (!owned.references || !event.root || toRaw(event.root) !== captured) return;
      const { file } = event;
      if (file.isSettings || file.isImage || file.webviewId || file.resourceUri) return;
      owned.uids.add(file.uid);
      recordWritingEdit(file.uid, event.before, event.after, event.at, event.root, event.changes, file.path);
    }), workspaceDocumentClosed.event(event => {
      if (!owned.references || !event.root || toRaw(event.root) !== captured || !owned.uids.delete(event.file.uid)) return;
      discardWritingEdits(event.file.uid);
    }));
    recordingScopes.set(captured, scope);
  }
  scope.references++;
  const owned = scope;
  return new Disposable(() => {
    if (--owned.references) return;
    for (const subscription of owned.subscriptions) subscription.dispose();
    for (const uid of owned.uids) discardWritingEdits(uid);
    owned.uids.clear(); recordingScopes.delete(captured);
  });
}
