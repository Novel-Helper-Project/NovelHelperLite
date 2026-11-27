import { collectNewMilestones, findTrackingKey, readWritingCountingOptions, type WritingSessionInterval } from '@anh/compat-core';
import type * as vscode from 'vscode';
import type { LiteWritingStatsHost } from '../../../andrea-novel-helper/src/lite/writingStats';
import { useWorkspaceStore } from 'src/stores/workspace';
import { workspace } from 'src/services/codeApi';
import { readTrackingDatabase, updateTrackingDatabase } from 'src/services/trackingDatabase';
import { trackDocument, workspaceRelativePath, recordWritingSession, pendingWritingEdits, acknowledgeWritingEdits } from 'src/services/fileTracking';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { claimWritingActivity, writingStatsCommitted } from './writingActivityOwnership';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { readProjectText } from 'src/services/projectCompatibility';
import ignore from 'ignore';
import { toRaw, watch } from 'vue';
import { AnhWritingCounter } from './writingCount';
import {
  addIgnoreContent,
  isIgnoredRelative,
} from '../../../andrea-novel-helper/src/utils/Parser/portableIgnore';

/** UUID and JSON/SQLite access are ANH adapters, outside Lite Editor. */
export function createAnhWritingStatsHost(): LiteWritingStatsHost {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  let disposed = false;
  const counter = new AnhWritingCounter();
  let activePath: string | undefined, focused = true;
  const identities = new WeakMap<vscode.TextDocument, { uid: number; path: string }>();
  const rawRoot = root ? toRaw(root) : null;
  const sameRoot = (candidate: unknown) => !!rawRoot && toRaw(candidate) === rawRoot;
  // Capture identities before close/root-switch removes the open store records.
  const knownFiles = new Map<string, number>();
  const syncKnownFiles = () => {
    for (const file of store.state.openFiles) {
      if (sameRoot(file.workspaceRoot)) {
        knownFiles.set(file.path, file.uid);
        knownFiles.set(normalize(file.path), file.uid);
      }
    }
  };
  const normalize = (path: string) => path.replace(/\\/g, '/');
  syncKnownFiles();
  const stopOpenFilesWatch = watch(
    () => store.state.openFiles.map(file => `${file.uid}:${file.path}`),
    syncKnownFiles,
  );
  const ignoredPaths = new Set<string>();
  const enqueuedSessions = new WeakSet<WritingSessionInterval>();
  const claim = root ? claimWritingActivity(root, path => {
    const cfg = codeConfiguration.getConfiguration('AndreaNovelHelper', { root });
    return !disposed && focused && normalize(path) === activePath && sameRoot(store.state.rootEntry) && store.state.workspaceId === id
      && !ignoredPaths.has(normalize(path)) && !cfg.get('workspaceDisabled', false);
  }) : undefined;
  const remember = (document: vscode.TextDocument) => {
    const normalizedName = normalize(document.fileName);
    const file = store.state.openFiles.find(
      item => (item.path === document.fileName || normalize(item.path) === normalizedName) && sameRoot(item.workspaceRoot),
    );
    const known = identities.get(document);
    const uid = file?.uid ?? known?.uid ?? knownFiles.get(document.fileName) ?? knownFiles.get(normalizedName);
    if (!root || uid === undefined) throw new Error('写作统计文档身份不可用');
    knownFiles.set(document.fileName, uid);
    knownFiles.set(normalizedName, uid);
    const identity = { uid, path: workspaceRelativePath(root, document.fileName) };
    identities.set(document, identity);
    return identity;
  };
  const pathFor = (document: vscode.TextDocument) => {
    if (
      disposed ||
      !root ||
      store.state.rootEntry !== root ||
      store.state.workspaceId !== id ||
      document.isClosed ||
      !workspace.getWorkspaceFolder(document.uri)
    )
      throw new Error('写作统计工作区已失效');
    return workspaceRelativePath(root, document.fileName);
  };
  const ignoredPath = async (path: string) => {
    if (
      !codeConfiguration
        .getConfiguration('AndreaNovelHelper.timeStats', { root })
        .get<boolean>('respectWcignore', false)
    )
      return false;
    const [git, wc] = await Promise.all([
      readProjectText(root!, '.gitignore'),
      readProjectText(root!, '.wcignore'),
    ]);
    const gitMatcher = ignore(),
      wcMatcher = ignore();
    addIgnoreContent(gitMatcher, '.gitignore', git ?? '');
    addIgnoreContent(wcMatcher, '.wcignore', wc ?? '');
    return isIgnoredRelative(gitMatcher, path) || isIgnoredRelative(wcMatcher, path);
  };
  const ignored = async (document: vscode.TextDocument) => {
    const result = await ignoredPath(pathFor(document));
    pathFor(document);
    if (result) ignoredPaths.add(normalize(document.fileName));
    else ignoredPaths.delete(normalize(document.fileName));
    return result;
  };
  return {
    analyzeText: (text, signal) => counter.analyze(text, signal),
    onDidChangeStats(listener, thisArgs, disposables) {
      return writingStatsCommitted.event(event => { if (!disposed && toRaw(event.root) === toRaw(root)) listener.call(thisArgs); }, undefined, disposables);
    },
    setActivityContext(document, hasFocus) {
      focused = hasFocus; activePath = undefined;
      if (document && !disposed && root && store.state.rootEntry === root && store.state.workspaceId === id && workspace.getWorkspaceFolder(document.uri)) {
        remember(document);
        const cfg = codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats', { root });
        if (cfg.get<string[]>('enabledLanguages', ['markdown', 'plaintext']).includes(document.languageId)) activePath = normalize(document.fileName);
      }
    },
    async flushActivity(document, session) {
      if (disposed) throw new Error('写作统计宿主已卸载');
      const identity = remember(document);
      if (session && !enqueuedSessions.has(session)) {
        enqueuedSessions.add(session);
        recordWritingSession(identity.uid, session, readWritingCountingOptions(codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats', { root })));
      }
      const requested = pendingWritingEdits(identity.uid);
      if (!requested.length) return;
      // The document/root were captured while the session existed. Its final history
      // may finish committing after closing or switching away; it always targets root.
      await withWorkspaceMutation(async token => {
        const pending = pendingWritingEdits(identity.uid);
        const edits = requested.filter(edit => pending.includes(edit));
        if (!edits.length) return;
        if (await ignoredPath(identity.path)) {
          acknowledgeWritingEdits(identity.uid, edits.length);
          return;
        }
        await trackDocument(root!, identity.path, edits, token);
        acknowledgeWritingEdits(identity.uid, edits.length);
        writingStatsCommitted.fire({ root: root!, path: identity.path });
      });
    },
    async readStats(document) {
      const path = pathFor(document);
      try { remember(document); } catch { /* ignore non-workspace/transient docs during read */ }
      if (await ignored(document))
        return {
          totalMillis: 0,
          charsAdded: 0,
          lastSeen: 0,
          buckets: [],
          sessions: [],
          ignored: true,
        };
      const { snapshot } = await readTrackingDatabase(root!);
      pathFor(document);
      const key = findTrackingKey(snapshot.pathMappings, path);
      const uuid = key ? snapshot.pathMappings[key] : undefined;
      const stats = uuid ? snapshot.files[uuid]?.writingStats : undefined;
      return {
        totalMillis: stats?.totalMillis ?? 0,
        charsAdded: stats?.charsAdded ?? 0,
        lastSeen: stats?.lastActiveTime ?? 0,
        buckets: stats?.buckets ?? [],
        sessions: stats?.sessions ?? [],
      };
    },
    recordMilestones(document, oldCount, newCount, targets, valid) {
      return withWorkspaceMutation(async (token) => {
        const path = pathFor(document);
        if (await ignored(document)) return [];
        if (!valid()) return [];
        const uuid = await trackDocument(root!, path, [], token);
        pathFor(document);
        if (!valid()) return [];
        return updateTrackingDatabase(
          root!,
          (snapshot) => {
            pathFor(document);
            if (!valid()) return [];
            const metadata = snapshot.files[uuid];
            if (!metadata) throw new Error('文件身份元数据缺失');
            const stats = metadata.writingStats ?? {
              totalMillis: 0,
              charsAdded: 0,
              charsDeleted: 0,
              lastActiveTime: 0,
              sessionsCount: 0,
              averageCPM: 0,
            };
            const achieved = new Set(stats.achievedMilestones ?? []);
            const crossed = collectNewMilestones(oldCount, newCount, targets, achieved);
            if (crossed.length) {
              metadata.writingStats = { ...stats, achievedMilestones: [...achieved] };
            }
            return crossed;
          },
          token,
        );
      });
    },
    dispose() {
      disposed = true;
      stopOpenFilesWatch();
      counter.dispose();
      claim?.dispose();
    },
  };
}
