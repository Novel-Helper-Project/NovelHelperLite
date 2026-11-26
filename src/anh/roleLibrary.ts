/** ANH's single role-library generation, shared by tree/navigation and decorations. */
import { EventEmitter } from '@anh/compat-core';
import type { FsEntry } from 'src/services/filesystem';
import { loadRoleLibrarySnapshot } from 'src/services/roleCompatibility';
import { codeConfiguration } from 'src/services/codeConfiguration';

type Library = Awaited<ReturnType<typeof loadRoleLibrarySnapshot>>;
let root: FsEntry | null = null,
  generation = 0;
let cache: { root: FsEntry; generation: number; library: Library; loadedAt: number } | undefined;
let pending: { root: FsEntry; generation: number; promise: Promise<Library> } | undefined;
let events: EventTarget | undefined;
const changes = new EventEmitter<void>();
const publishedEvents = new WeakSet<Event>();
export const onDidChangeAnhRoleLibrary = changes.event;
export const getAnhRoleLibraryRoot = () => root;
export const anhRoleLibraryGeneration = () => generation;
function invalidate(publish: boolean): void {
  generation++;
  cache = undefined;
  changes.fire();
  if (publish && typeof window !== 'undefined') {
    const event = new CustomEvent('role-highlights-changed');
    publishedEvents.add(event);
    window.dispatchEvent(event);
  }
}
export function invalidateAnhRoleLibrary(): void {
  invalidate(true);
}
const roleChange = (event: Event) => {
  if (!publishedEvents.has(event)) invalidate(false);
};
function listen(): void {
  if (typeof window === 'undefined' || events === window) return;
  events?.removeEventListener('workspace-files-changed', invalidateAnhRoleLibrary);
  events?.removeEventListener('role-highlights-changed', roleChange);
  events = window;
  events.addEventListener('workspace-files-changed', invalidateAnhRoleLibrary);
  events.addEventListener('role-highlights-changed', roleChange);
}
export function setAnhRoleLibraryRoot(value: FsEntry | null): void {
  listen();
  if (root === value && cache?.root === value && cache.generation === generation) return;
  root = value;
  invalidateAnhRoleLibrary();
}
codeConfiguration.onDidChangeConfiguration((event) => {
  if (event.affectsConfiguration('AndreaNovelHelper')) {
    invalidateAnhRoleLibrary();
  }
});

export function emptyAnhRoleLibrary(issues: Library['issues'] = []): Library {
  return {
    roles: [],
    relationships: [],
    relationshipStats: { totalRoles: 0, totalRelationships: 0, relationshipsByType: new Map<string, number>() },
    issues,
    settings: {},
    externalFolders: [],
    resourcePaths: [],
    externalScanReport: {
      generatedAt: new Date(0).toISOString(),
      workspaceRoots: [],
      ignoredDirectories: [],
      markerKeywords: [],
      legacyInitEnabled: true,
      totalCandidateFiles: 0,
      matchedLegacyInitFiles: 0,
      matchedMarkerFiles: 0,
      externalFolderCount: 0,
      externalFolders: [],
      sampleMatchedFiles: [],
      durationMs: 0,
    },
  };
}

export async function readAnhRoleLibrary(target: FsEntry | null): Promise<Library> {
  listen();
  if (!target) return emptyAnhRoleLibrary();
  const version = generation;
  if (cache?.root === target && cache.generation === version) return cache.library;
  if (pending?.root === target && pending.generation === version) return pending.promise;
  const promise = loadRoleLibrarySnapshot(target)
    .then((library) => {
      if (generation === version) {
        cache = { root: target, generation: version, library, loadedAt: Date.now() };
      }
      return library;
    })
    .finally(() => {
      if (pending?.promise === promise) pending = undefined;
    });
  pending = { root: target, generation: version, promise };
  return promise;
}
export async function reloadAnhRoleLibrary(target: FsEntry, check: () => void): Promise<Library> {
  check();
  listen();
  invalidateAnhRoleLibrary();
  const version = generation,
    library = await readAnhRoleLibrary(target);
  check();
  if (generation !== version) throw new Error('角色库在重扫期间已改变，请重试');
  return library;
}

/** A committed file gesture can receive its own delayed watcher notification while refreshing. */
export async function refreshAnhRoleLibraryAfterFileGesture(target: FsEntry, check: () => void): Promise<Library> {
  check(); listen(); invalidateAnhRoleLibrary();
  for (let attempt = 0; attempt < 3; attempt++) {
    check(); const version = generation, library = await readAnhRoleLibrary(target); check();
    if (version === generation) return library;
  }
  throw new Error('角色库在重扫期间持续改变，请重试');
}
