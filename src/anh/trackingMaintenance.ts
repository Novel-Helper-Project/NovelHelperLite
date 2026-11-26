/** ANH's original maintenance commands on the existing JSON/SQLite publication pipeline. */
import {
  createTrackedMetadata, isAbsoluteTrackingPath, planTrackingPathRepair, rebuildTrackingWritingSummaries,
  recoverTrackingWorkspacePath, trackingMarkdownHeading, trackingPathIsInside, trackingRelativePath,
  type TrackingSnapshot, type FileMetadata,
} from '@anh/compat-core';
import { registerPortableTrackingMaintenance, type TrackingMaintenanceHost } from '@anh/compat-core/tracking-maintenance';
import type * as vscode from 'vscode';
import { workspace as codeWorkspace } from 'src/services/codeApi';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { readTrackingDatabase, TRACKING_DIR, updateTrackingDatabase } from 'src/services/trackingDatabase';
import { readProjectText } from 'src/services/projectCompatibility';
import { workspaceRelativePath } from 'src/services/workspacePaths';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { useWorkspaceStore } from 'src/stores/workspace';
import { writingStatsCommitted } from './writingActivityOwnership';

const internal = (path: string) => path === 'novel-helper/file-tracking.json' || path.startsWith(TRACKING_DIR + '/');
export function createAnhTrackingMaintenanceHost(isAlive: () => boolean = () => true): TrackingMaintenanceHost | undefined {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  if (!root) return;
  const isCurrent = () => isAlive() && store.state.rootEntry === root && store.state.workspaceId === id;
  const assertCurrent = () => {
    if (!isCurrent()) throw Object.assign(new Error('文件追踪工作区已切换或服务已卸载'), { name: 'AbortError' });
    for (const file of store.state.openFiles) {
      if (file.workspaceRoot !== root) continue;
      const path = workspaceRelativePath(root, file.path);
      if (internal(path) && file.content !== (file.savedContent ?? file.content)) throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
    }
    for (const document of codeWorkspace.textDocuments) {
      if (document.uri.scheme !== 'file' || !document.isDirty) continue;
      const path = key(document.fileName);
      if (internal(path)) throw new Error(`${path} 有未保存的编辑，请先保存后重试`);
    }
  };
  const prefix = (root.path || root.name).replace(/\\/g, '/').replace(/\/+$/, '');
  const fold = /^[a-z]:/i.test(prefix);
  const key = (input: string) => {
    const value = input.replace(/\\/g, '/');
    for (const base of [prefix, '/' + prefix]) {
      if (trackingPathIsInside(value, base, fold)) return value.slice(base.length).replace(/^\/+/, '');
    }
    if (isAbsoluteTrackingPath(value)) return value;
    const parts: string[] = [];
    for (const part of value.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') { if (!parts.length) throw new Error(`路径超出工作区：${input}`); parts.pop(); }
      else parts.push(part);
    }
    return parts.join('/');
  };
  // Windows-created lowercase indices must resolve to actual case on Android/Web.
  const actual = async (input: string): Promise<{ entry: FsEntry; path: string } | undefined> => {
    const relative = key(input);
    if (!relative || isAbsoluteTrackingPath(relative)) return;
    const parts = trackingRelativePath(relative).split('/'), names: string[] = [];
    let entry = root;
    for (const part of parts) {
      assertCurrent(); if (entry.kind !== 'directory') return;
      const children = await Fs.list(entry); assertCurrent();
      const exact = children.find(child => child.name === part), folded = children.filter(child => child.name.toLowerCase() === part.toLowerCase());
      if (!exact && folded.length > 1) throw new Error(`存在大小写不同的同名路径，无法确定身份：${relative}`);
      const next = exact ?? folded[0]; if (!next) return;
      names.push(next.name); entry = next;
    }
    return { entry, path: names.join('/') };
  };
  const paths = {
    resolve: (input: string) => isAbsoluteTrackingPath(input) || trackingPathIsInside(input, prefix, fold) ? input.replace(/\\/g, '/') : `${prefix}/${key(input)}`,
    isInside: (input: string) => trackingPathIsInside(input, prefix, fold) || trackingPathIsInside(input, '/' + prefix, fold),
    joinSuffix: (parts: string[]) => `${prefix}/${parts.join('/')}`,
    exists: async (input: string) => !!await actual(input),
  };
  const refresh = async () => {
    if (!isCurrent()) return;
    for (const file of store.state.openFiles) {
      if (file.workspaceRoot !== root || file.content !== (file.savedContent ?? file.content)) continue;
      const path = workspaceRelativePath(root, file.path); if (!internal(path) || path.endsWith('.db')) continue;
      const before = file.content, text = await readProjectText(root, path);
      if (isCurrent() && text !== null && file.content === before) {
        const dirty = codeWorkspace.textDocuments.some(document => document.uri.scheme === 'file' && key(document.fileName) === path && document.isDirty);
        if (!dirty) {file.content = text; store.markFileSaved(file, text);}
      }
    }
    if (isCurrent()) {writingStatsCommitted.fire({ root, path: '' }); window.dispatchEvent(new CustomEvent('workspace-files-changed'));}
  };
  const update = async <T>(mutate: (snapshot: TrackingSnapshot) => T | Promise<T>, repairMissingMetadata = false) => {
    const result = await updateTrackingDatabase(root, mutate, undefined, assertCurrent, { repairMissingMetadata });
    await refresh(); return result;
  };
  const build = async (uuid: string, path: string): Promise<FileMetadata | undefined> => {
    const found = await actual(path); assertCurrent(); if (!found) return;
    const stat = await Fs.stat(found.entry), directory = found.entry.kind === 'directory'; assertCurrent();
    const bytes = directory ? new ArrayBuffer(0) : await (await Fs.getBlob(found.entry)).arrayBuffer(); assertCurrent();
    const hash = directory ? '' : Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join(''); assertCurrent();
    const heading = !directory && /\.md$/i.test(found.path) ? trackingMarkdownHeading(new TextDecoder().decode(bytes)) : {};
    return createTrackedMetadata({ uuid, filePath: found.path, size: stat.size ?? bytes.byteLength, mtime: stat.modified ?? Date.now(), hash, isDirectory: directory, ...heading });
  };
  return {
    isCurrent,
    isInside: path => paths.isInside(path.replace(/\\/g, '/')),
    async readMappings() { assertCurrent(); const { snapshot } = await readTrackingDatabase(root); assertCurrent(); return new Map(Object.entries(snapshot.pathMappings)); },
    repairPaths: () => update(async snapshot => {
      const plan = await planTrackingPathRepair(Object.entries(snapshot.pathMappings), {
        load: uuid => Promise.resolve(snapshot.files[uuid]),
        async recover(raw, metadata) {
          const recovered = await recoverTrackingWorkspacePath(raw, metadata, paths); assertCurrent();
          if (!recovered) return;
          return (await actual(recovered))?.path ?? key(recovered);
        },
        build, key, stored: path => path, exists: paths.exists, check: assertCurrent,
      });
      snapshot.pathMappings = Object.fromEntries(plan.mappings);
      for (const [uuid, metadata] of plan.metadata) {
        snapshot.files[uuid] = { ...metadata };
        if (snapshot.fileSummaries[uuid]) snapshot.fileSummaries[uuid].path = metadata.filePath;
      }
      return plan.result;
    }, true),
    repairSummary: () => update(snapshot => {
      const records = new Map<string, FileMetadata>();
      for (const uuid of new Set(Object.values(snapshot.pathMappings))) if (snapshot.files[uuid]) records.set(uuid, snapshot.files[uuid]);
      const bucketSizeMs = codeConfiguration.getConfiguration('AndreaNovelHelper.timeStats', { root }).get<number>('bucketSizeMs', 60000);
      const rebuilt = rebuildTrackingWritingSummaries(records, { bucketSizeMs, project: snapshot.projectSummary, files: new Map(Object.entries(snapshot.fileSummaries)) });
      snapshot.projectSummary = { ...rebuilt.project }; snapshot.fileSummaries = Object.fromEntries([...rebuilt.files].map(([uuid, summary]) => [uuid, { ...summary }]));
      return rebuilt.project;
    }),
    removeMappings: expected => update(snapshot => {
      for (const [path, uuid] of expected) if (snapshot.pathMappings[path] !== uuid) throw new Error(`路径映射已被修改：${path}`);
      for (const path of expected.keys()) delete snapshot.pathMappings[path];
      return expected.size;
    }),
  };
}
export function registerAnhTrackingMaintenance(context: vscode.ExtensionContext) {
  registerPortableTrackingMaintenance(context, createAnhTrackingMaintenanceHost);
}
