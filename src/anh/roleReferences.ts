import type * as vscode from 'vscode';
import { Uri, workspace } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { readTrackingDatabase } from 'src/services/trackingDatabase';
import type { RoleUsageStore } from '../../../andrea-novel-helper/src/context/portableRoleUsageStore';
import {
  rebuildPortableRoleUsageIndex,
  roleUsageScanDocument,
} from '../../../andrea-novel-helper/src/roleUsage/portableRoleUsageIndexer';
import { resolveRoleUsageRanges } from '../../../andrea-novel-helper/src/utils/portableRoleUsage';
import type { LiteRoleTreeHost } from '../../../andrea-novel-helper/src/lite/roleTree';
import { safeResourcePath, type Role } from '@anh/compat-core';
import { AnhRoleSearch } from './roleSearch';

/** ANH adapter: original tracking database inventory + shared index/store/worker. No editor models for background scans. */
export function createAnhRoleReferenceIndex(library: LiteRoleTreeHost, usage: RoleUsageStore) {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const folder = workspace.workspaceFolders?.[0];
  let disposed = false,
    dirty = true,
    revision = 0;
  let searcher: AnhRoleSearch | undefined,
    searchRoles: readonly Role[] | undefined,
    searchSettings = '';
  let active: AbortController | undefined;
  let pending:
    | { promise: Promise<boolean>; token: vscode.CancellationToken; revision: number }
    | undefined;
  const valid = () =>
    !disposed && !!root && store.state.rootEntry === root && store.state.workspaceId === id;
  const invalidate = () => {
    dirty = true;
    revision++;
    active?.abort();
  };
  const subscriptions = [
    library.onDidChangeSources(invalidate),
    workspace.onDidChangeTextDocument(invalidate),
    workspace.onDidOpenTextDocument(invalidate),
    workspace.onDidCloseTextDocument(invalidate),
    workspace.onDidChangeConfiguration(invalidate),
  ];
  const inside = (document: vscode.TextDocument) =>
    document.uri.scheme === 'untitled' || !!workspace.getWorkspaceFolder(document.uri);
  const rebuild = async (token: vscode.CancellationToken) => {
    const current = revision,
      abort = new AbortController();
    active = abort;
    const cancelled = token.onCancellationRequested(() => abort.abort());
    try {
      const published = await rebuildPortableRoleUsageIndex(
        {
          async getTrackedDocuments() {
            if (!root || !folder) return [];
            const { snapshot } = await readTrackingDatabase(root);
            if (!valid()) return [];
            const directories = new Map<FsEntry, Promise<FsEntry[]>>();
            const documents: vscode.Uri[] = [];
            for (const [mapping, uuid] of Object.entries(snapshot.pathMappings)) {
              const metadata = snapshot.files[uuid];
              if (metadata?.isDirectory) continue;
              const absolute = /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(mapping);
              let path = absolute ? workspace.asRelativePath(Uri.file(mapping)) : mapping;
              path = path.replace(/\\/g, '/');
              // Code metadata retains actual filename casing even when its relative index key is folded.
              const original = metadata?.filePath?.replace(/\\/g, '/');
              if (original?.toLowerCase().endsWith('/' + path.toLowerCase()))
                path = original.slice(-path.length);
              const safe = safeResourcePath(path);
              if (!safe) continue;
              // Windows Code indexes fold names. Recover real names for case-sensitive Web/Android filesystems.
              let entry: FsEntry | undefined = root;
              const parts: string[] = [];
              for (const part of safe.split('/')) {
                if (!entry || entry.kind !== 'directory' || token.isCancellationRequested) {
                  entry = undefined;
                  break;
                }
                let listing = directories.get(entry);
                if (!listing) directories.set(entry, (listing = Fs.list(entry)));
                const children = await listing;
                const exact = children.find((child) => child.name === part);
                const matches = exact
                  ? [exact]
                  : children.filter((child) => child.name.toLowerCase() === part.toLowerCase());
                if (matches.length > 1) throw new Error(`角色引用路径大小写有歧义：${safe}`);
                entry = matches[0];
                if (entry) parts.push(entry.name);
              }
              if (entry?.kind !== 'file') continue;
              const uri = Uri.joinPath(folder.uri, ...parts);
              if (workspace.getWorkspaceFolder(uri)) documents.push(uri);
            }
            return documents;
          },
          getOpenDocuments: () => workspace.textDocuments.filter(inside),
          async readDocument(uri, maxBytes, cancel) {
            if (!root || cancel.isCancellationRequested) return;
            const entry = await resolveProjectEntry(root, workspace.asRelativePath(uri));
            if (!entry || entry.kind !== 'file') return;
            const stat = await Fs.stat(entry);
            if ((stat.size ?? 0) > maxBytes || cancel.isCancellationRequested) return;
            return roleUsageScanDocument(uri, await Fs.readText(entry));
          },
          async collect(document, cancel) {
            const roles = library.getRoles();
            const config = workspace.getConfiguration('AndreaNovelHelper', document.uri);
            const options = {
              enableWordSegmentFilter: config.get<boolean>('enableWordSegmentFilter', true),
              autoFilterMaxLength: config.get<number>('wordSegment.autoFilterMaxLength', 1),
              extendedLookupKeyPrefixes: config.get<string[]>('extendedLookupKeyPrefixes', []),
            };
            const settings = JSON.stringify(options);
            if (!searcher || searchRoles !== roles || settings !== searchSettings) {
              searcher?.dispose();
              searcher = new AnhRoleSearch(roles, options);
              searchRoles = roles;
              searchSettings = settings;
            }
            const text = document.getText(),
              candidates = await searcher.search(text, abort.signal);
            return cancel.isCancellationRequested
              ? new Map()
              : resolveRoleUsageRanges(document, candidates, text).roleToRanges;
          },
          isCurrent: () => valid() && revision === current,
          publish: (documents) => usage.replaceDocuments(documents),
        },
        token,
      );
      if (published && valid() && revision === current) {
        dirty = false;
        await usage.flush();
      }
      return published;
    } catch (error) {
      if (abort.signal.aborted || !valid()) return false;
      throw error;
    } finally {
      cancelled.dispose();
      if (active === abort) active = undefined;
    }
  };
  return {
    async ensure(token: vscode.CancellationToken, force = false): Promise<boolean> {
      if (force) invalidate();
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!valid() || token.isCancellationRequested) return false;
        if (!dirty) return true;
        if (!pending) {
          const job = { promise: rebuild(token), token, revision };
          pending = job;
          void job.promise
            .finally(() => {
              if (pending === job) pending = undefined;
            })
            .catch(() => {});
        }
        const job = pending,
          success = await job.promise;
        if (!valid() || token.isCancellationRequested) return false;
        if (success) return !dirty && job.revision === revision;
        if (!job.token.isCancellationRequested || job.revision !== revision) return false;
      }
      return false;
    },
    clear() {
      invalidate();
      usage.clearAll();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      active?.abort();
      searcher?.dispose();
      subscriptions.forEach((subscription) => subscription.dispose());
    },
  };
}
