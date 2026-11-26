import { Dialog, Notify } from 'quasar';
import type { FsEntry } from 'src/services/filesystem';
import { codeConfiguration } from 'src/services/codeConfiguration';
import {
  onAmbiguousTrackingBackend,
  pinTrackingBackend,
  readTrackingBackendSummary,
  type TrackingBackendFileSummary,
  type TrackingFormat,
} from 'src/services/trackingDatabase';
import { useWorkspaceStore } from 'src/stores/workspace';

let activePrompt: { key: string; promise: Promise<TrackingFormat | null> } | null = null;
const dismissedKeys = new Set<string>();
let bound = false;

function workspacePromptKey(root: FsEntry, workspaceId?: string): string {
  return `${workspaceId ?? ''}:${root.path || root.name}`;
}

function formatSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatModified(ts?: number): string {
  if (typeof ts !== 'number' || !ts) return '';
  return new Date(ts).toLocaleString();
}

function describeOption(title: string, summary: TrackingBackendFileSummary): string {
  const details = [summary.path, formatSize(summary.size), formatModified(summary.lastModified)].filter(Boolean);
  return details.length ? `${title}（${details.join(' · ')}）` : title;
}

export function resetAmbiguousBackendPromptState(): void {
  activePrompt = null;
  dismissedKeys.clear();
}

/**
 * Shows a single deduplicated modal dialog when a workspace contains both
 * JSON shard and SQLite tracking databases without an explicit backend setting.
 */
export function promptAmbiguousTrackingBackend(
  root: FsEntry,
  workspaceId?: string,
  options: { force?: boolean } = {},
): Promise<TrackingFormat | null> {
  const key = workspacePromptKey(root, workspaceId);
  if (activePrompt && activePrompt.key === key) {
    return activePrompt.promise;
  }
  if (!options.force && dismissedKeys.has(key)) {
    return Promise.resolve(null);
  }

  const promise = (async (): Promise<TrackingFormat | null> => {
    const summary = await readTrackingBackendSummary(root).catch(() => null);
    const sqliteMod = summary?.sqlite.lastModified ?? 0;
    const jsonMod = summary?.json.lastModified ?? 0;
    const defaultModel: TrackingFormat = jsonMod > sqliteMod ? 'json' : 'sqlite';

    const sqliteLabel = summary
      ? describeOption('SQLite 数据库（推荐）', summary.sqlite)
      : 'SQLite 数据库（novel-helper/.anh-fsdb/tracking.db）';
    const jsonLabel = summary
      ? describeOption('JSON 分片数据库', summary.json)
      : 'JSON 分片数据库（novel-helper/.anh-fsdb/index.json）';

    const selected = await new Promise<TrackingFormat | null>((resolve) => {
      let settled = false;
      const done = (value: TrackingFormat | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      Dialog.create({
        title: '检测到两种追踪数据库',
        message:
          '当前工作区同时包含 JSON 分片数据库和 SQLite 数据库，且 .vscode/settings.json 尚未指定默认后端。请选择本工作区要使用的数据库（将自动写入 .vscode/settings.json 并保留原有配置）：',
        options: {
          type: 'radio',
          model: defaultModel,
          items: [
            { label: sqliteLabel, value: 'sqlite' },
            { label: jsonLabel, value: 'json' },
          ],
        },
        ok: { label: '保存并立即生效', color: 'primary', unelevated: true },
        cancel: { label: '暂不设置', flat: true },
        persistent: false,
      })
        .onOk((value: unknown) => {
          done(value === 'json' || value === 'sqlite' ? value : defaultModel);
        })
        .onCancel(() => done(null))
        .onDismiss(() => done(null));
    });

    if (!selected) {
      dismissedKeys.add(key);
      return null;
    }

    try {
      await pinTrackingBackend(root, selected);
      dismissedKeys.delete(key);
      await codeConfiguration.load(root, true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('workspace-files-changed'));
        window.dispatchEvent(new CustomEvent('explorer-order-changed'));
      }
      Notify.create({
        type: 'positive',
        message: `已将工作区数据库后端设置为 ${selected === 'sqlite' ? 'SQLite' : 'JSON'}，正在刷新数据`,
        timeout: 3000,
      });
      return selected;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      Notify.create({
        type: 'negative',
        message: `保存数据库后端配置失败：${msg}`,
        timeout: 6000,
      });
      return null;
    }
  })().finally(() => {
    if (activePrompt?.key === key) {
      activePrompt = null;
    }
  });

  activePrompt = { key, promise };
  return promise;
}

export function bindTrackingBackendResolver(): void {
  if (bound) return;
  bound = true;
  onAmbiguousTrackingBackend((root) => {
    const store = useWorkspaceStore();
    if (store.state.rootEntry !== root) return;
    void promptAmbiguousTrackingBackend(root, store.state.workspaceId);
  });
}
