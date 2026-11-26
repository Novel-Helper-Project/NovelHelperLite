import type * as vscode from 'vscode';
import { watch } from 'vue';
import { registerPortableTimeStatsPage, type TimeStatsRuntime } from '@anh/compat-core/time-stats';
import { registerPortableTimeStatsExport, type TimeStatsExportHost } from '@anh/compat-core/time-stats-export';
import { findTrackingKey, rebuildTrackingWritingSummaries, writingDayKey } from '@anh/compat-core';
import { getEffectiveSourceDocument } from '../../../andrea-novel-helper/src/context/effectiveDocument';
import { previewDocumentRedirect } from '../../../andrea-novel-helper/src/context/previewRedirect';
import { commands, Disposable, Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { readTrackingDatabase } from 'src/services/trackingDatabase';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { workspaceRelativePath } from 'src/services/fileTracking';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { ProjectTextTransaction } from 'src/services/projectFileTransaction';
import { readAnhGuideText } from './guideAssets';

/** ANH supplies the original dashboard with its existing Code-format database and session clock. */
export function registerAnhTimeStats(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  context.subscriptions.push(new Disposable(() => { retired = true; stop(); }));
  const assert = () => { if (retired || store.state.rootEntry !== root || store.state.workspaceId !== id) throw new Error('写作统计工作区已切换'); };
  const exporter = registerPortableTimeStatsExport(context, (guard): TimeStatsExportHost | undefined => {
    const document = getEffectiveSourceDocument(), folder = workspace.workspaceFolders?.[0];
    if (!root || !folder || !document || document.uri.scheme !== 'file' || !workspace.getWorkspaceFolder(document.uri)) return;
    const filePath = document.fileName, relative = workspaceRelativePath(root, filePath);
    const check = () => { assert(); guard(); };
    const target = (name: string) => {
      if (!/^time-stats-\d+(?:-\d+)?\.csv$/.test(name)) throw new Error('无效的统计导出文件名');
      return { path: `novel-helper/${name}`, uri: Uri.joinPath(folder.uri, 'novel-helper', name) };
    };
    const dirty = (uri: vscode.Uri) => workspace.textDocuments.some(doc => doc.isDirty && doc.uri.toString() === uri.toString()) ||
      store.state.openFiles.some(file => Uri.file(file.path).toString() === uri.toString() && file.content !== (file.savedContent ?? file.content));
    return {
      filePath, assertCurrent: check,
      run: action => withWorkspaceMutation(async token => {
        check();
        return action({
          async readStats() {
            const { snapshot } = await readTrackingDatabase(root, token); check();
            const key = findTrackingKey(snapshot.pathMappings, relative) ?? findTrackingKey(snapshot.pathMappings, filePath);
            const uuid = key ? snapshot.pathMappings[key] : undefined;
            return uuid ? snapshot.files[uuid]?.writingStats : undefined;
          },
          async exists(name) { const value = target(name); check(); const exists = dirty(value.uri) || !!await resolveProjectEntry(root, value.path); check(); return exists; },
          async create(name, content) {
            const value = target(name), writable = () => { check(); if (dirty(value.uri)) throw new Error(`${name} 有未保存的编辑，请先保存`); };
            writable(); const transaction = new ProjectTextTransaction(root, writable);
            if ((await transaction.read(value.path)) !== null) return;
            await transaction.commit(new Map([[value.path, content]])); check();
            window.dispatchEvent(new CustomEvent('workspace-files-changed')); return value.uri;
          },
        });
      }),
      reveal: uri => commands.executeCommand('revealInExplorer', uri),
    };
  });
  let page: vscode.Disposable;
  try { page = registerPortableTimeStatsPage(context, {
    assertCurrent: assert,
    sourceUri: () => getEffectiveSourceDocument()?.uri.toString(),
    bindSource: source => previewDocumentRedirect.bind(source),
    readTemplate: () => readAnhGuideText('media/time-stats.html'),
    read: guard => withWorkspaceMutation(async token => {
      guard();
      const runtime = await commands.executeCommand<TimeStatsRuntime>('_anh.core.timeStatsRuntime')
        ?? { filePath: getEffectiveSourceDocument()?.fileName, sessionStart: 0, isIdle: true };
      guard();
      const timestamp = Date.now(), bucketSizeMs = workspace.getConfiguration('AndreaNovelHelper.timeStats').get<number>('bucketSizeMs', 60000);
      if (!root) return { timestamp, bucketSizeMs, runtime };
      const { snapshot } = await readTrackingDatabase(root, token); guard();
      const relative = runtime.filePath ? workspaceRelativePath(root, runtime.filePath) : undefined;
      const key = relative ? findTrackingKey(snapshot.pathMappings, relative) : undefined;
      const uuid = key ? snapshot.pathMappings[key] : undefined;
      const stats = uuid ? snapshot.files[uuid]?.writingStats : undefined;
      const summary = snapshot.projectSummary?.todayKey === writingDayKey(timestamp) ? snapshot.projectSummary :
        rebuildTrackingWritingSummaries(Object.entries(snapshot.files), { bucketSizeMs, project: snapshot.projectSummary, files: new Map(Object.entries(snapshot.fileSummaries)), now: timestamp }).project;
      return {
        timestamp, bucketSizeMs, runtime,
        current: stats ? { totalMillis: stats.totalMillis, charsAdded: stats.charsAdded, buckets: stats.buckets ?? [], sessions: stats.sessions ?? [] } : undefined,
        summary,
      };
    }),
  }); } catch (error) { retired = true; stop(); exporter.dispose(); throw error; }
  return new Disposable(() => { retired = true; stop(); page.dispose(); exporter.dispose(); });
}
