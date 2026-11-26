/** ANH database commands use Lite Editor's filesystem and document guards. */
import type * as vscode from 'vscode';
import { registerPortableDatabaseCommands, type DatabaseManagementHost } from '@anh/compat-core/database-commands';
import { commands, window as codeWindow, workspace } from 'src/services/codeApi';
import { codeConfiguration } from 'src/services/codeConfiguration';
import {
  hasPendingSqliteWal,
  inspectTrackingDatabase,
  mergeSqliteWal,
  migrateTrackingDatabase,
  optimizeTrackingDatabase,
  TRACKING_DIR,
} from 'src/services/trackingDatabase';
import { trackingPathIsInside } from '@anh/compat-core';
import { useWorkspaceStore } from 'src/stores/workspace';
import { writingStatsCommitted } from './writingActivityOwnership';
import { readProjectText } from 'src/services/projectCompatibility';

export function createAnhDatabaseManagementHost(alive: () => boolean = () => true): DatabaseManagementHost | undefined {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  if (!root) return;
  const isCurrent = () => alive() && store.state.rootEntry === root && store.state.workspaceId === id;
  const prefix = (root.path || root.name).replace(/\\/g, '/').replace(/\/+$/, '');
  const relative = (input: string) => {
    const path = input.replace(/\\/g, '/');
    for (const base of [prefix, '/' + prefix]) if (trackingPathIsInside(path, base, /^[a-z]:/i.test(prefix))) return path.slice(base.length).replace(/^\/+/, '');
    return undefined;
  };
  const internal = (input: string) => {
    const path = relative(input)?.toLowerCase();
    return !!path && (path === '.vscode/settings.json' || path === 'novel-helper/file-tracking.json' || path.startsWith(TRACKING_DIR + '/'));
  };
  const check = () => {
    if (!isCurrent()) throw Object.assign(new Error('数据库工作区已切换或扩展已卸载'), { name: 'AbortError' });
    for (const file of store.state.openFiles) if (file.workspaceRoot === root && internal(file.path) && file.content !== (file.savedContent ?? file.content)) throw new Error(`${file.name} 有未保存的编辑，请先保存后重试`);
    for (const document of workspace.textDocuments) if (document.uri.scheme === 'file' && document.isDirty && internal(document.fileName)) throw new Error(`${document.fileName} 有未保存的编辑，请先保存后重试`);
  };
  return {
    isCurrent,
    inspect: format => inspectTrackingDatabase(root, format, check),
    async optimize(expected) {
      await optimizeTrackingDatabase(root, expected, check);
      if (isCurrent()) writingStatsCommitted.fire({ root, path: '' });
    },
    async migrate(source, target, activate) {
      await migrateTrackingDatabase(root, source, target, activate, check);
      if (isCurrent()) {
        await codeConfiguration.load(root, true);
        for (const file of store.state.openFiles) {
          if (file.workspaceRoot !== root || !internal(file.path) || file.path.endsWith('.db') || file.content !== (file.savedContent ?? file.content)) continue;
          const path = relative(file.path)!, before = file.content;
          const text = await readProjectText(root, path);
          if (isCurrent() && file.content === before && text !== null && !workspace.textDocuments.some(document => document.isDirty && document.fileName.replace(/\\/g, '/') === file.path.replace(/\\/g, '/'))) {
            file.content = text; store.markFileSaved(file, text);
          }
        }
      }
      if (isCurrent()) {
        writingStatsCommitted.fire({ root, path: '' });
        window.dispatchEvent(new CustomEvent('workspace-files-changed'));
      }
    },
  };
}
export function registerAnhDatabaseManagement(context: vscode.ExtensionContext) {
  let disposed = false;
  context.subscriptions.push({ dispose() { disposed = true; } });
  registerPortableDatabaseCommands(context, createAnhDatabaseManagementHost);
  context.subscriptions.push(
    commands.registerCommand('andrea.database.mergeWal', async () => {
      const store = useWorkspaceStore();
      const root = store.state.rootEntry;
      const id = store.state.workspaceId;
      if (!root) {
        void codeWindow.showWarningMessage('请先打开一个工作区');
        return false;
      }
      const isCurrent = () => !disposed && store.state.rootEntry === root && store.state.workspaceId === id;
      const pending = await hasPendingSqliteWal(root);
      if (!pending) {
        void codeWindow.showInformationMessage('当前 SQLite 数据库没有待合并的 WAL/事务日志');
        return false;
      }
      const confirmed = await codeWindow.showWarningMessage(
        '检测到未合并的 SQLite WAL/事务日志。请先确认桌面端 VS Code 已完全关闭当前工作区，再执行合并（Lite 会先校验完整性并在写入前检测外部改动）。是否继续？',
        { modal: true },
        '确认合并 WAL',
      );
      if (confirmed !== '确认合并 WAL' || !isCurrent()) return false;
      try {
        const result = await mergeSqliteWal(root, () => {
          if (!isCurrent()) throw Object.assign(new Error('工作区已切换'), { name: 'AbortError' });
        });
        if (isCurrent()) {
          writingStatsCommitted.fire({ root, path: '' });
          window.dispatchEvent(new CustomEvent('workspace-files-changed'));
        }
        void codeWindow.showInformationMessage(
          result.merged ? '已成功合并 SQLite WAL 日志，数据库已恢复可写' : '当前没有待合并的 WAL 日志',
        );
        return result.merged;
      } catch (error) {
        void codeWindow.showErrorMessage(`合并 SQLite WAL 失败：${error instanceof Error ? error.message : String(error)}`);
        return false;
      }
    }),
  );
  void import('src/services/codeMenus').then(({ registerEditorContributions }) => {
    if (disposed) return;
    context.subscriptions.push(
      registerEditorContributions({
        commands: [
          { command: 'andrea.database.mergeWal', title: '合并 SQLite WAL 日志并恢复可写', category: '小说助手：数据库' },
        ],
      }),
    );
  });
}
