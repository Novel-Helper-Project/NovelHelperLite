import type * as vscode from 'vscode';
import { RoleSearchWorkerError } from '@anh/compat-core';
import type { FsEntry } from 'src/services/filesystem';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { resolveRoleUsageRanges } from '../../../andrea-novel-helper/src/utils/portableRoleUsage';
import type {
  RoleDecorationsHost,
  RoleDecorationSnapshot,
} from '../../../andrea-novel-helper/src/events/portableRoleDecorations';
import { AnhRoleSearch } from './roleSearch';

import {
  readAnhRoleLibrary, getAnhRoleLibraryRoot, anhRoleLibraryGeneration, onDidChangeAnhRoleLibrary, emptyAnhRoleLibrary,
} from './roleLibrary';
export { setAnhRoleLibraryRoot as setRoleHighlightRoot, invalidateAnhRoleLibrary as invalidateRoleHighlights } from './roleLibrary';
export const ROLE_HIGHLIGHTS_CHANGED_EVENT = 'role-highlights-changed';
type Library = Awaited<ReturnType<typeof readAnhRoleLibrary>>;

export interface AnhRoleDecorationsHost extends RoleDecorationsHost {
  onDidChangeSources: vscode.Event<void>;
  dispose(): void;
}
/** ANH owns its library and worker transport. Rendering and lifetime use the shared Code controller. */
export function createAnhRoleDecorationsHost(
  getRoot: () => FsEntry | null = getAnhRoleLibraryRoot,
  isCurrent: () => boolean = () => true,
): AnhRoleDecorationsHost {
  let disposed = false,
    searchLibrary: unknown,
    currentLibrary: unknown;
  const searchers = new Map<string, { searcher: AnhRoleSearch; libraryKey: unknown }>();
  const disposeSearchers = () => {
    for (const entry of searchers.values()) entry.searcher.dispose();
    searchers.clear();
    searchLibrary = undefined;
  };
  const invalidate = () => {
    // Keep existing Workers alive; they will rebuild in-place via `update()` on next collect.
    searchLibrary = undefined;
  };
  const sourceChange = onDidChangeAnhRoleLibrary(invalidate);
  return {
    onDidChangeSources: onDidChangeAnhRoleLibrary,
    async snapshot(document) {
      const target = getRoot(),
        version = anhRoleLibraryGeneration();
      let library: Library;
      try {
        library = await readAnhRoleLibrary(target);
      } catch (error) {
        library = emptyAnhRoleLibrary([{ path: '角色库', message: String(error) }]);
      }
      if (!disposed && isCurrent() && anhRoleLibraryGeneration() === version && target === getRoot())
        currentLibrary = library;
      const configuration = codeConfiguration.resolveConfiguration(
        library.settings,
        document.languageId,
      );
      return {
        roles: library.roles,
        key: library,
        issues: library.issues,
        configuration: {
          get: <T>(key: string, fallback?: T) =>
            configuration.get<T>(`AndreaNovelHelper.${key}`, fallback as T),
        },
        isCurrent: () =>
          !disposed &&
          isCurrent() &&
          anhRoleLibraryGeneration() === version &&
          target === getRoot() &&
          currentLibrary === library,
      };
    },
    async collect(document, text, snapshot, token) {
      const cfg = snapshot.configuration;
      const options = {
        enableWordSegmentFilter: cfg.get('enableWordSegmentFilter', true),
        autoFilterMaxLength: cfg.get('wordSegment.autoFilterMaxLength', 1),
        extendedLookupKeyPrefixes: cfg.get<string[]>('extendedLookupKeyPrefixes', []),
      };
      if (searchLibrary !== snapshot.key) {
        searchLibrary = snapshot.key;
      }
      const key = JSON.stringify(options);
      let entry = searchers.get(key);
      if (!entry && snapshot.roles.length) {
        entry = { searcher: new AnhRoleSearch(snapshot.roles, options), libraryKey: snapshot.key };
        searchers.set(key, entry);
      } else if (entry && entry.libraryKey !== snapshot.key) {
        entry.searcher.update(snapshot.roles, options);
        entry.libraryKey = snapshot.key;
      }
      const searcher = snapshot.roles.length ? entry?.searcher : undefined;
      const abort = new AbortController(),
        cancellation = token.onCancellationRequested(() => abort.abort());
      if (token.isCancellationRequested) abort.abort();
      try {
        const candidates = searcher ? await searcher.search(text, abort.signal) : [];
        return resolveRoleUsageRanges(document, candidates, text);
      } catch (error) {
        if (
          error instanceof RoleSearchWorkerError &&
          ['disposed', 'invalidated', 'aborted'].includes(error.code)
        )
          return resolveRoleUsageRanges(document, [], text);
        throw error;
      } finally {
        cancellation.dispose();
      }
    },
    isSensitiveDefinition(document, snapshot: RoleDecorationSnapshot) {
      const normalize = (value: string) =>
        value
          .replace(/\\/g, '/')
          .replace(/^\/+|\/+$/g, '')
          .toLowerCase();
      const file = normalize(document.fileName),
        base = getRoot()?.path;
      return snapshot.roles.some((role) => {
        if (role.type !== '敏感词' || !role.sourcePath) return false;
        const source = normalize(role.sourcePath);
        return file === source || (!!base && file === normalize(`${base}/${role.sourcePath}`));
      });
    },
    error: (error) => console.warn('[ANH][Decorations]', error),
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeSearchers();
      sourceChange.dispose();
    },
  };
}
