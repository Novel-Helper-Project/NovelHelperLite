import { createDashboardModel, createDashboardFileSession, type DashboardModelHost } from '@anh/compat-core/writing-dashboard-model';
import { PROJECT_MARKDOWN_FILE, buildWritingProjectOverview, rebuildTrackingWritingSummaries, writingDayKey, isAbsoluteTrackingPath, type TrackingSnapshot } from '@anh/compat-core';
import { Uri, workspace } from 'src/services/codeApi';
import Fs from 'src/services/filesystem';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readProjectText, resolveProjectEntry, parseAnhProject } from 'src/services/projectCompatibility';
import { readTrackingDatabase } from 'src/services/trackingDatabase';
import { ProjectTextTransaction } from 'src/services/projectFileTransaction';
import { withWorkspaceMutation, type WorkspaceMutationToken } from 'src/services/workspaceMutation';
import { resolveCodeWorkspacePath } from 'src/services/codeWorkspace';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { readAnhRoleLibrary } from './roleLibrary';

/** Platform capabilities shared by original dashboard pages and the original daily-plan tree command.
 * The caller owns the panel/tree lifetime and must retire its guard even on a workspace roundtrip.
 */
export function createAnhDashboardModelHost(guard: () => void): DashboardModelHost {
  guard();
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  const base = workspace.workspaceFolders?.[0]?.uri;
  if (!root || !base) throw new Error('请先打开工作区');
  const assert = () => {
    guard();
    if (store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('工作台工作区已切换');
  };
  let mutation: WorkspaceMutationToken | undefined, snapshot: Promise<TrackingSnapshot> | undefined, roles = 0;
  const data = () => snapshot ??= readTrackingDatabase(root, mutation).then(value => {
    assert(); const current = value.snapshot;
    if (!current.projectSummary || current.projectSummary.todayKey !== writingDayKey()) {
      const rebuilt = rebuildTrackingWritingSummaries(Object.entries(current.files), { bucketSizeMs: current.projectSummary?.bucketSizeMs ?? 60000, project: current.projectSummary, files: new Map(Object.entries(current.fileSummaries)) });
      current.projectSummary = { ...rebuilt.project }; current.fileSummaries = Object.fromEntries([...rebuilt.files].map(([key, summary]) => [key, { ...summary }]));
    }
    return current;
  });
  const absolute = (relative: string) => Uri.joinPath(base, ...relative.split('/'));
  return {
    hasWorkspace: true, workspaceName: root.name, assertCurrent: assert, displayPath: relative => absolute(relative).fsPath,
    relativeLabel(value) { try { if (resolveCodeWorkspacePath(Uri.file(value)).root === root) return workspace.asRelativePath(Uri.file(value)); } catch { /* A desktop path can belong to another machine. */ } return value.replace(/\\/g, '/').split('/').at(-1) ?? value; }, roleCount: () => roles,
    async readProjectConfig() {
      const [text, library] = await Promise.all([readProjectText(root, PROJECT_MARKDOWN_FILE), readAnhRoleLibrary(root)]); assert(); roles = library.roles.length;
      return text === null ? null : parseAnhProject(text) as unknown as Record<string, unknown>;
    },
    async resolveCover(source) {
      if (!source) return { coverPath: '', coverUrl: '' };
      if (/^(https?:|data:|blob:)/i.test(source)) return { coverPath: '', coverUrl: source };
      try {
        const target = /^file:/i.test(source) ? Uri.parse(source) : /^(?:[a-z]:[\\/]|[\\/])/i.test(source) ? Uri.file(source) : Uri.joinPath(base, ...source.replace(/\\/g, '/').split('/'));
        if (resolveCodeWorkspacePath(target).root !== root) return { coverPath: '', coverUrl: '' };
        await workspace.fs.stat(target); assert(); return { coverPath: target.fsPath, coverUrl: '' };
      } catch { return { coverPath: '', coverUrl: '' }; }
    },
    async trackedFiles() { return Object.values((await data()).files); },
    async writingStats() {
      const value = await data();
      return Object.values(value.files).filter(file => !!file.writingStats).map(file => {
        const relative = Object.entries(value.pathMappings).find(([path, id]) => id === file.uuid && !isAbsoluteTrackingPath(path))?.[0];
        const path = relative ?? file.filePath;
        return { filePath: isAbsoluteTrackingPath(path) ? path : absolute(path).fsPath, sessions: file.writingStats?.sessions ?? [] };
      });
    },
    async trackingStats() { return { totalFiles: Object.keys((await data()).files).length }; },
    async summary() { const summary = (await data()).projectSummary; return summary ? { ready: true, summary } : { ready: false, staleReason: 'summary-unavailable' }; },
    async overview() { const value = await data(), overview = buildWritingProjectOverview(value.projectSummary, Object.values(value.fileSummaries)); return overview ? { overview, approximate: overview.approximate } : {}; },
    run(action) {
      return withWorkspaceMutation(async token => {
        assert(); mutation = token; snapshot = undefined;
        let paths: string[] = [];
        const writable = () => {
          assert();
          for (const relative of paths) {
            const target = absolute(relative).toString();
            if (store.state.openFiles.some(file => Uri.file(file.path).toString() === target && file.content !== (file.savedContent ?? file.content)) || workspace.textDocuments.some(document => document.uri.toString() === target && document.isDirty)) throw new Error(`${relative} 有未保存的编辑，请先保存`);
          }
        };
        const transaction = new ProjectTextTransaction(root, writable);
        try {
          const session = createDashboardFileSession({
            read: path => transaction.read(path),
            exists: async path => !!await resolveProjectEntry(root, path),
            async list(path) { const directory = await resolveProjectEntry(root, path); return directory ? (await Fs.list(directory)).map(entry => ({ name: entry.name, isFile: () => entry.kind === 'file' })) : []; },
          }, assert);
          const result = await action(session.files); assert(); paths = [...session.changes.keys()]; writable();
          await transaction.commit(session.changes); assert();
          for (const [relative, text] of session.changes) {
            for (const file of store.state.openFiles.filter(file => Uri.file(file.path).toString() === absolute(relative).toString())) {
              file.content = text; store.markFileSaved(file, text); getMonacoDocument(file, file.name.endsWith('.md') ? 'markdown' : 'jsonc');
            }
          }
          if (session.changes.size) window.dispatchEvent(new CustomEvent('workspace-files-changed'));
          return result;
        } finally { mutation = undefined; snapshot = undefined; }
      });
    },
  };
}

export function createAnhDashboardPlan(fileName: unknown, guard: () => void): Promise<string> {
  return createDashboardModel(createAnhDashboardModelHost(guard)).createPlan(fileName);
}
