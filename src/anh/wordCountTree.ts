/** ANH adapters only. Lite Editor supplies TreeView, commands, dialogs and workspace file transactions. */
import type * as vscode from 'vscode';
import { toRaw, watch } from 'vue';
import {
  Uri,
  workspace,
  window as codeWindow,
  commands,
  Disposable,
  RelativePattern,
} from 'src/services/codeApi';
import {
  findTrackingKey,
  detectExternalResourceMarker,
  DEFAULT_EXTERNAL_FOLDER_MARKER_KEYWORDS,
  type TrackingSnapshot,
  CODE_EDITOR_CONTRIBUTIONS,
  sortItems,
  orderPathKey,
  WORD_COUNT_PASTE_METADATA,
  WORD_COUNT_CREATE_METADATA,
  readVerifiedWordCountCache,
  sameWordCountMtime,
  isValidWordCountSnapshotCount,
} from '@anh/compat-core';
import {
  PortableWordCountProvider,
  type PortableWordCountHost,
} from '@anh/compat-core/word-count-provider';
import { getSupportedExtensions, type WordCountTreeNode } from '@anh/compat-core/word-count-tree';
import { createWorkspaceTreeDragController } from '@anh/compat-core/tree-drag-and-drop';
import { registerPortableWordCountOrderCommands } from '@anh/compat-core/word-count-order-commands';
import { registerPortableWordCountFileCommands } from '@anh/compat-core/word-count-file-commands';
import { registerPortableWordCountClipboard } from '@anh/compat-core/word-count-clipboard';
import { registerPortableWordCountCreate } from '@anh/compat-core/word-count-create';
import { registerPortableWordCountRescan } from '@anh/compat-core/word-count-rescan';
import { snapshotWorkspaceEdit } from '@anh/compat-core';
import { useWorkspaceStore } from 'src/stores/workspace';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { readTrackingDatabase, updateTrackingDatabase } from 'src/services/trackingDatabase';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { createWordCountIgnorePolicy } from './trackingIgnore';
import { orderAbsolute, readOrderDocument } from './wordCountOrderDocument';
import { AnhWritingCounter } from './writingCount';
import { readWritingGitGuard } from './writingGitGuard';
import { createAnhWordCountSnapshotStore } from './wordCountSnapshot';
import { editAnhWordCountOrder } from './wordCountOrder';
import {
  buildWordCountCacheKey,
  extractTrackingWordCountRecords,
  loadLocalWordCountCache,
  matchFastWordCountRecord,
  mergeFastWordCountCaches,
  parseFastSnapshotRecords,
  saveLocalWordCountCache,
  snapshotToFastCacheMap,
  type FastWordCountRecord,
} from './wordCountLocalCache';
import { isStructuredCloneableFileHandle } from 'src/host/mainThreadHost';
import {
  persistExplorerOrder,
  refreshExplorerOrder,
  sortExplorerEntries,
} from 'src/services/explorerOrder';

/** Code tree commands carry file URIs, including Windows drive and UNC casing variants. */
export function wordCountRelativePath(rootUri: vscode.Uri, path: string): string {
  const uri = Uri.file(path),
    base = rootUri.path.replace(/\/$/, '');
  const fold = !!rootUri.authority || /^\/[a-z]:/i.test(base);
  const normalize = (value: string) => (fold ? value.toLowerCase() : value);
  if (
    normalize(uri.authority) !== normalize(rootUri.authority) ||
    (normalize(uri.path) !== normalize(base) &&
      !normalize(uri.path).startsWith(normalize(base) + '/'))
  ) {
    throw new Error('路径不属于当前写作工作区');
  }
  return uri.path.slice(base.length).replace(/^\//, '');
}

export function registerAnhWordCountTree(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const rootUri = workspace.workspaceFolders?.[0]?.uri;
  if (!root || !rootUri) return;
  let retired = false,
    refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingRefreshTarget: string | undefined;
  let pendingRefreshFull = false;
  let orderPolicy: Awaited<ReturnType<PortableWordCountHost['prepare']>>['orderManager'];
  let currentOrderDocument: Awaited<ReturnType<typeof readOrderDocument>> | null = null;
  let lastConfigSignature: string | undefined;
  const manualOverrides = new Map<string, boolean>();
  let cutPaths: ReadonlySet<string> | null = null;
  let tracking: TrackingSnapshot | undefined;
  const wordCountConfigSignature = () => {
    const cfg = codeConfiguration.getConfiguration('AndreaNovelHelper', { root });
    return JSON.stringify([
      getSupportedExtensions(),
      cfg.get('workspaceDisabled', false),
      cfg.get('externalFolder.markerKeywords', []),
      cfg.get('externalFolder.enableMdLibraryNameMarkers', true),
      cfg.get('wordCount.respectGitignore', true),
      cfg.get('wordCount.respectWcignore', true),
      cfg.get('wordCount.skipStartupStatCheck', false),
      cfg.get('wordCount.parallelStatCheck', true),
      cfg.get('wordCount.largeFileThreshold', 51200),
      cfg.get('wordCount.largeFileAvgBytesPerChar', 3),
      cfg.get('wordCount.referenceVisibleExtensions', []),
      cfg.get('wordCount.primaryUnit', 'excludePunct'),
      cfg.get('wordCount.displayFormat', 'wan'),
      cfg.get('startupSnapshot.enabled', true),
      cfg.get('startupSnapshot.deleteOnDisable', true),
    ]);
  };
  const counter = new AnhWritingCounter(),
    output = codeWindow.createOutputChannel('ANH Word Count');
  const current = () =>
    !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const assertCurrent = () => {
    if (!current()) throw new Error('写作树工作区已切换');
  };
  const relative = (path: string) => wordCountRelativePath(rootUri, path);
  const entryCache = new Map<string, FsEntry>();
  const entryFor = async (path: string, fresh = false) => {
    assertCurrent();
    const pathInRoot = relative(path);
    if (!pathInRoot) return root;
    if (!fresh) {
      const cached = entryCache.get(pathInRoot);
      if (cached) return cached;
    }
    const entry = await resolveProjectEntry(root, pathInRoot);
    assertCurrent();
    if (!entry) throw new Error(`找不到文件：${pathInRoot}`);
    entryCache.set(pathInRoot, entry);
    return entry;
  };
  const report = (error: unknown) => {
    if (current()) output.appendLine(String(error));
  };
  const statEntry = async (entry: FsEntry) => {
    const info = await Fs.stat(entry);
    assertCurrent();
    return { mtimeMs: info.modified ?? 0, size: info.size ?? 0 };
  };
  const stat = async (path: string) => statEntry(await entryFor(path));
  const useFastLocalCache = Fs.getPlatform() !== 'node';
  const localCacheKey = buildWordCountCacheKey(id, root.path || root.name);
  let memoryFastCache = new Map<string, FastWordCountRecord>();
  const snapshotStore = createAnhWordCountSnapshotStore(root, rootUri, assertCurrent);
  const host: PortableWordCountHost = {
    readSnapshot: () => snapshotStore.readSnapshot(),
    async writeSnapshot(snapshot, signal) {
      if (useFastLocalCache && current() && !signal.aborted) {
        const nextMap = snapshotToFastCacheMap(snapshot);
        if (nextMap.size) {
          memoryFastCache = nextMap;
          await saveLocalWordCountCache(localCacheKey, nextMap);
        }
      }
      await snapshotStore.writeSnapshot(snapshot, signal);
    },
    root: rootUri,
    countConcurrency: Fs.getPlatform() === 'web' ? 8 : 4,
    scanConcurrency: 12,
    isCurrent: current,
    report,
    path: {
      join: (first, ...parts) => Uri.joinPath(Uri.file(first), ...parts).fsPath,
      resolve: (path) => Uri.file(path).fsPath,
      dirname: (path) => Uri.joinPath(Uri.file(path), '..').fsPath,
      extname: (path) =>
        /\.[^.]+$/.exec(path.replace(/\\/g, '/').split('/').at(-1) ?? '')?.[0] ?? '',
    },
    async prepare(signal) {
      entryCache.clear();
      const assertPrepared = () => {
        assertCurrent();
        signal.throwIfAborted();
      };
      await codeConfiguration.load(root);
      assertPrepared();
      const supportedExtensions = getSupportedExtensions();
      const [ignored, database, dotGitEntry, localCache, rawDiskSnapshot] = await Promise.all([
        createWordCountIgnorePolicy(root, supportedExtensions),
        readTrackingDatabase(root),
        resolveProjectEntry(root, '.git'),
        useFastLocalCache
          ? memoryFastCache.size
            ? Promise.resolve(memoryFastCache)
            : loadLocalWordCountCache(localCacheKey)
          : Promise.resolve(new Map<string, FastWordCountRecord>()),
        useFastLocalCache
          ? snapshotStore.readSnapshot().catch(() => null)
          : Promise.resolve(null),
      ]);
      assertPrepared();
      try {
        currentOrderDocument = await readOrderDocument(root, database.snapshot, assertPrepared);
      } catch (orderError) {
        if ((orderError as { name?: string })?.name === 'AbortError') throw orderError;
        // Preserve the untouched order file on disk and fall back to auto-sort so Writing Explorer still renders.
        currentOrderDocument = null;
      }
      assertPrepared();
      tracking = database.snapshot;
      manualOverrides.clear();
      orderPolicy = {
        isManual: (path) =>
          manualOverrides.get(path) ??
          (currentOrderDocument ? currentOrderDocument.model.isManual(orderAbsolute(root, relative(path))) : false),
        getIndex: (path) =>
          currentOrderDocument ? currentOrderDocument.model.getIndex(orderAbsolute(root, relative(path))) : undefined,
        formatIndex: (index) =>
          currentOrderDocument ? currentOrderDocument.model.formatIndex(index) : String(index).padStart(3, '0'),
      };
      const cfg = codeConfiguration.getConfiguration('AndreaNovelHelper', { root });
      const keywords = cfg.get<string[]>('externalFolder.markerKeywords', []);
      lastConfigSignature = wordCountConfigSignature();
      const fastCache = useFastLocalCache
        ? mergeFastWordCountCaches(
            extractTrackingWordCountRecords(database.snapshot),
            parseFastSnapshotRecords(rawDiskSnapshot),
            localCache,
          )
        : new Map<string, FastWordCountRecord>();
      if (useFastLocalCache && fastCache.size) {
        memoryFastCache = fastCache;
      }
      const fastCacheLower = new Map<string, FastWordCountRecord>();
      for (const [relPath, rec] of fastCache) {
        const lower = relPath.toLowerCase();
        if (!fastCacheLower.has(lower)) {
          fastCacheLower.set(lower, rec);
        }
      }
      // Lazy GitGuard: avoid blocking initial tree render & directory scan on full-repo webGit.statusMatrix.
      // Only attach strict Git+hash verification when `.git` exists AND tracking.db has verified wordCountStatsHash.
      let gitGuardPromise: ReturnType<typeof readWritingGitGuard> | undefined;
      const getGitGuard = () => (gitGuardPromise ??= readWritingGitGuard(root, assertPrepared));
      const hasEligibleCache = Object.values(database.snapshot.files).some(
        (meta) => !!meta?.wordCountStats && !!meta.hash && meta.wordCountStatsHash === meta.hash,
      );
      const hasGit = !!dotGitEntry;
      const canReadCache = fastCache.size > 0 || (hasGit && hasEligibleCache);
      return {
        readLenientCache(path: string) {
          assertPrepared();
          const rel = relative(path);
          const ext = host.path.extname(path).toLowerCase();
          const fast = fastCache.get(rel) ?? fastCacheLower.get(rel.toLowerCase());
          if (fast && fast.ext === ext) {
            return { stats: { ...fast.stats }, mtime: fast.mtime, size: fast.size };
          }
          const key = findTrackingKey(database.snapshot.pathMappings, rel);
          const metadata = key ? database.snapshot.files[database.snapshot.pathMappings[key]!] : undefined;
          if (!metadata?.wordCountStats) return undefined;
          if (metadata.wordCountStatsExtension && metadata.wordCountStatsExtension.toLowerCase() !== ext) {
            return undefined;
          }
          const candidate = {
            stats: metadata.wordCountStats,
            mtime: typeof metadata.mtime === 'number' ? metadata.mtime : 0,
            ...(typeof metadata.size === 'number' ? { size: metadata.size } : {}),
          };
          return isValidWordCountSnapshotCount(candidate)
            ? { ...candidate, stats: { ...candidate.stats } }
            : undefined;
        },
        ...(canReadCache ? {
          async readPersistentCache(path: string, observed: { mtimeMs: number; size: number }) {
            assertPrepared();
            const rel = relative(path);
            const ext = host.path.extname(path).toLowerCase();
            if (fastCache.size > 0) {
              const fastHit = matchFastWordCountRecord(
                fastCache.get(rel) ?? fastCacheLower.get(rel.toLowerCase()),
                observed,
                ext,
              );
              if (fastHit) return fastHit;
            }
            if (!hasGit || !hasEligibleCache) return undefined;
            const key = findTrackingKey(database.snapshot.pathMappings, rel);
            const metadata = key ? database.snapshot.files[database.snapshot.pathMappings[key]!] : undefined;
            return readVerifiedWordCountCache(metadata, observed, {
              extension: ext,
              check: assertPrepared,
              async shouldCountByGitOnly() {
                const guard = await getGitGuard();
                assertPrepared();
                return guard ? guard.shouldCount(rel) : true;
              },
              async readHash() {
                const entry = await entryFor(path);
                const rawHandle = entry.webHandle?.kind === 'file' ? toRaw(entry.webHandle) : undefined;
                if (rawHandle && isStructuredCloneableFileHandle(rawHandle)) {
                  const { hash } = await counter.hashHandle(rawHandle, signal);
                  return hash;
                }
                const bytes = await (await Fs.getBlob(entry)).arrayBuffer();
                return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
              },
              stat: () => stat(path),
            });
          },
        } : {}),
        cutClipboard: () => cutPaths,
        supportedExtensions,
        isIgnored: (path) => ignored(relative(path)),
        orderManager: orderPolicy,
        fileUuid(path) {
          const key = findTrackingKey(database.snapshot.pathMappings, relative(path));
          return key ? database.snapshot.pathMappings[key] : undefined;
        },
        isResourceMarker: (name) =>
          detectExternalResourceMarker(
            name,
            keywords.length ? keywords : DEFAULT_EXTERNAL_FOLDER_MARKER_KEYWORDS,
            cfg.get<boolean>('externalFolder.enableMdLibraryNameMarkers', true),
          ),
      };
    },
    async readDirectory(path) {
      const directory = await entryFor(path);
      if (directory.symbolicLink || (directory === root && (await Fs.stat(directory)).symbolicLink))
        throw new Error('资源重扫不跟随符号链接');
      const entries = await Fs.list(directory);
      assertCurrent();
      const baseRel = relative(path);
      for (const entry of entries) {
        const childRel = baseRel ? `${baseRel}/${entry.name}` : entry.name;
        entryCache.set(childRel, entry);
      }
      return entries.map((entry) => ({
        name: entry.name,
        isDirectory: () => entry.kind === 'directory',
        isSymbolicLink: () => entry.symbolicLink === true,
      }));
    },
    stat,
    async countFile(path, signal) {
      const entry = await entryFor(path);
      if (entry.kind !== 'file') throw new Error('统计目标必须是文件');
      const rawHandle = entry.webHandle?.kind === 'file' ? toRaw(entry.webHandle) : undefined;
      if (rawHandle && isStructuredCloneableFileHandle(rawHandle)) {
        const result = await counter.analyzeHandle(rawHandle, signal, entry.name);
        assertCurrent();
        signal.throwIfAborted();
        return result;
      }
      let before: { mtimeMs: number; size: number };
      let bytes: Uint8Array;
      if (rawHandle) {
        const file = await rawHandle.getFile();
        before = { mtimeMs: file.lastModified ?? 0, size: file.size ?? 0 };
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        before = await statEntry(entry);
        bytes = new Uint8Array(await (await Fs.getBlob(entry)).arrayBuffer());
      }
      assertCurrent();
      signal.throwIfAborted();
      const { stats, hash } = await counter.analyzeBytes(bytes, signal, entry.name, { ownBuffer: true });
      assertCurrent();
      signal.throwIfAborted();
      const after = await statEntry(entry);
      if (!sameWordCountMtime(before.mtimeMs, after.mtimeMs) || before.size !== after.size)
        throw new Error('计数期间文件已修改，请刷新重算');
      // Only re-read bytes for providers with coarse/zero mtime; real mtime+size already guards browser/OS files.
      if (before.mtimeMs <= 0) {
        const actual = new Uint8Array(await (await Fs.getBlob(await entryFor(path, true))).arrayBuffer());
        assertCurrent();
        signal.throwIfAborted();
        if (actual.length !== bytes.length || actual.some((byte, index) => byte !== bytes[index]))
          throw new Error('计数期间文件内容已改变，请刷新重算');
      }
      return { stats, mtime: after.mtimeMs, size: bytes.byteLength, hash };
    },
    async persistCounts(counts, signal) {
      const candidates = [...counts].filter(([path, result]) => {
        const key = tracking && findTrackingKey(tracking.pathMappings, relative(path));
        const meta = key && tracking?.files[tracking.pathMappings[key]!];
        return (
          meta &&
          result.hash &&
          typeof result.mtime === 'number' &&
          meta.hash === result.hash &&
          sameWordCountMtime(meta.mtime, result.mtime) &&
          meta.size === result.size
        );
      });
      if (!candidates.length) return;
      const internal = (path: string) =>
        path === '.vscode/settings.json' ||
        path === 'novel-helper/file-tracking.json' ||
        path.startsWith('novel-helper/.anh-fsdb/');
      const assertWritable = () => {
        assertCurrent();
        signal.throwIfAborted();
        for (const file of store.state.openFiles) {
          if (
            file.workspaceRoot === root &&
            internal(relative(file.path)) &&
            (file.isReadonly || file.content !== (file.savedContent ?? file.content))
          )
            throw new Error('数据库文档有未保存编辑或只读，已保留原字数缓存');
        }
        for (const doc of workspace.textDocuments) {
          if (doc.uri.scheme !== 'file' || !doc.isDirty) continue;
          let path: string;
          try {
            path = relative(doc.uri.fsPath);
          } catch {
            continue;
          }
          if (internal(path)) throw new Error('数据库文档有未保存编辑，已保留原字数缓存');
        }
      };
      await updateTrackingDatabase(
        root,
        async (snapshot) => {
          for (const [path, result] of candidates) {
            assertWritable();
            const key = findTrackingKey(snapshot.pathMappings, relative(path));
            const metadata = key && snapshot.files[snapshot.pathMappings[key]!];
            if (
              !metadata ||
              metadata.hash !== result.hash ||
              typeof result.mtime !== 'number' ||
              !sameWordCountMtime(metadata.mtime, result.mtime) ||
              metadata.size !== result.size
            )
              continue;
            const entry = await entryFor(path);
            const currentStat = await statEntry(entry);
            assertWritable();
            if (!sameWordCountMtime(currentStat.mtimeMs, result.mtime) || currentStat.size !== result.size)
              continue;
            // Real mtime+size already proves the file has not changed since countFile hashed it;
            // only re-read bytes on virtual/coarse providers with zero mtime.
            if (currentStat.mtimeMs <= 0) {
              const actual = new Uint8Array(await (await Fs.getBlob(entry)).arrayBuffer());
              const digest = Array.from(
                new Uint8Array(await crypto.subtle.digest('SHA-256', actual)),
                (byte) => byte.toString(16).padStart(2, '0'),
              ).join('');
              assertWritable();
              if (digest !== result.hash) continue;
            }
            if (metadata.wordCountStatsHash === result.hash && metadata.wordCountStatsExtension === metadata.fileExtension && JSON.stringify(metadata.wordCountStats) === JSON.stringify(result.stats)) continue;
            metadata.wordCountStats = { ...result.stats };
            metadata.wordCountStatsHash = result.hash;
            metadata.wordCountStatsExtension = metadata.fileExtension;
            metadata.updatedAt = Date.now();
            metadata.lastTrackedAt = Date.now();
          }
        },
        undefined,
        assertWritable,
      );
    },
  };
  const provider = new PortableWordCountProvider(host, context.workspaceState);
  registerPortableWordCountFileCommands(context, {
    root: rootUri,
    isCurrent: current,
    async apply(edit, _change, check) {
      const { applyCodeWorkspaceEditOperations } = await import('src/services/codeWorkspaceEdits');
      check();
      return applyCodeWorkspaceEditOperations(snapshotWorkspaceEdit(edit), check, assertCurrent);
    },
    refresh: () => provider.refresh(),
  });
  registerPortableWordCountOrderCommands(context, {
    root: rootUri,
    isCurrent: current,
    async validate(uri, directory) {
      if (uri.scheme !== 'file') throw new Error('排序目标必须属于当前工作区');
      const entry = await entryFor(uri.fsPath);
      if (directory && entry.kind !== 'directory') throw new Error('排序目标必须是文件夹');
    },
    async children(uri) {
      const entries = (await Fs.list(await entryFor(uri.fsPath))).map((entry) => ({
        label: entry.name,
        name: entry.name,
        kind: entry.kind,
        path: Uri.joinPath(uri, entry.name).fsPath,
        collapsibleState: entry.kind === 'directory' ? 1 : 0,
      }));
      assertCurrent();
      sortItems(entries);
      return entries.map((entry) => Uri.file(entry.path));
    },
    async edit(uri, action, expected) {
      const result = await editAnhWordCountOrder(
        root,
        async (model, kinds) => {
          const entry = await entryFor(uri.fsPath);
          kinds.set(orderPathKey(orderAbsolute(root, relative(uri.fsPath))), entry.kind);
          if (expected) {
            const actual = await Fs.list(entry);
            const keys = new Set(
              actual.map((child) => orderPathKey(Uri.joinPath(uri, child.name).fsPath)),
            );
            if (
              keys.size !== expected.length ||
              new Set(expected.map((child) => orderPathKey(child.fsPath))).size !==
                expected.length ||
              expected.some((child) => !keys.has(orderPathKey(child.fsPath)))
            )
              throw new Error('目录内容已改变，请刷新后重新排序');
            for (const child of actual)
              kinds.set(
                orderPathKey(orderAbsolute(root, relative(Uri.joinPath(uri, child.name).fsPath))),
                child.kind,
              );
          }
          assertCurrent();
          return action(model);
        },
        assertCurrent,
      );
      await refreshExplorerOrder(root);
      assertCurrent();
      window.dispatchEvent(new CustomEvent('explorer-order-changed'));
      return result;
    },
    refresh: () => provider.refresh(),
  });
  const children = async (uri: vscode.Uri) => {
    await refreshExplorerOrder(root);
    assertCurrent();
    const entries = (await Fs.list(await entryFor(uri.fsPath))).map((entry) => ({
      path: Uri.joinPath(uri, entry.name).fsPath,
      name: entry.name,
      kind: entry.kind,
    }));
    assertCurrent();
    return sortExplorerEntries(root, uri.fsPath, entries, (entry) => entry).map((entry) => ({
      resourceUri: Uri.file(entry.path),
    }));
  };
  const dragAndDropController = createWorkspaceTreeDragController<WordCountTreeNode>({
    mimeType: 'application/vnd.andrea.wordcount.item',
    roots: () => [rootUri],
    rootDropTarget: () => rootUri,
    isCurrent: current,
    children,
    order: () =>
      orderPolicy
        ? {
            isManual: (path) => orderPolicy!.isManual(path),
            async toggleManual(directory) {
              const ordered = await children(Uri.file(directory));
              assertCurrent();
              await persistExplorerOrder(
                root,
                directory,
                ordered.map((item) => item.resourceUri.fsPath),
              );
              assertCurrent();
              manualOverrides.set(directory, true);
              return true;
            },
            async rewriteSequential(directory, paths) {
              assertCurrent();
              await persistExplorerOrder(root, directory, paths);
              assertCurrent();
              manualOverrides.set(directory, true);
            },
          }
        : undefined,
    refresh: () => provider.refresh(),
  });
  const tree = codeWindow.createTreeView<WordCountTreeNode>('wordCountExplorer', {
    treeDataProvider: provider,
    canSelectMany: true,
    showCollapseAll: true,
    dragAndDropController,
  });
  const title = Object.values(CODE_EDITOR_CONTRIBUTIONS.views ?? {})
    .flat()
    .find((view) => view.id === 'wordCountExplorer')?.name;
  if (title !== undefined) tree.title = title;
  provider.setTreeView(tree);
  registerPortableWordCountClipboard(context, {
    root: rootUri,
    isCurrent: current,
    selection: () => tree.selection,
    setCut: (paths) => { cutPaths = paths ? new Set(paths) : null; },
    refresh: () => provider.refresh(),
    async paste(source, target, cut, check) {
      const { performCodeWorkspaceFileGesture } = await import('src/services/codeWorkspaceEdits');
      check();
      await performCodeWorkspaceFileGesture({
        kind: cut ? 'rename' : 'copy', root, source: relative(source.fsPath), target: relative(target.fsPath),
        overwrite: false, metadata: { [WORD_COUNT_PASTE_METADATA]: true },
      }, check);
    },
  });
  registerPortableWordCountCreate(context, {
    root: rootUri, isCurrent: current, refresh: () => provider.refresh(),
    async create(request, check) {
      const { performCodeWorkspaceFileGesture } = await import('src/services/codeWorkspaceEdits');
      check();
      await performCodeWorkspaceFileGesture({
        kind: 'create', root, source: relative(request.uri.fsPath),
        ...(request.directory ? { directory: true } : { contents: new Uint8Array() }),
        metadata: { [WORD_COUNT_CREATE_METADATA]: request.position ?? null },
      }, check);
    },
  });
  registerPortableWordCountRescan(context, {
    root: rootUri, isCurrent: current, refresh: () => provider.refresh(),
    scan: (uri, check) => provider.rescanResourceFilesInFolder(uri.fsPath, check),
    async reloadRoles(check) {
      const { reloadAnhRoleLibrary } = await import('./roleLibrary');
      const library = await reloadAnhRoleLibrary(root, check);
      for (const issue of library.issues) report(`${issue.path}: ${issue.message}`);
      return library.issues;
    },
  });
  const scheduleRefresh = (targetPath?: string) => {
    if (!current()) return;
    if (!targetPath) {
      pendingRefreshFull = true;
      pendingRefreshTarget = undefined;
    } else if (!pendingRefreshFull) {
      if (pendingRefreshTarget && pendingRefreshTarget !== targetPath) {
        pendingRefreshFull = true;
        pendingRefreshTarget = undefined;
      } else {
        pendingRefreshTarget = targetPath;
      }
    }
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      const target = pendingRefreshFull ? undefined : pendingRefreshTarget;
      pendingRefreshFull = false;
      pendingRefreshTarget = undefined;
      refreshTimer = undefined;
      if (current()) provider.refresh(target);
    }, 200);
  };
  const refresh = () => scheduleRefresh();
  const uriFor = (node: unknown): vscode.Uri | undefined => {
    if (node && typeof node === 'object' && 'resourceUri' in node)
      return node.resourceUri as vscode.Uri;
    if (node && typeof node === 'object' && 'scheme' in node) return node as vscode.Uri;
    return undefined;
  };
  const register = (name: string, handler: (...args: unknown[]) => unknown) => {
    const item = commands.registerCommand(name, async (...args) => {
      assertCurrent();
      try {
        return await handler(...args);
      } catch (error) {
        report(error);
        if (current()) await codeWindow.showErrorMessage(String(error));
      }
    });
    context.subscriptions.push(item);
    return item;
  };
  const watcher = workspace.createFileSystemWatcher(new RelativePattern(rootUri, '**/*'));
  const isInternalOrExcludedPath = (path: string) =>
    !path ||
    path === '.git' ||
    path.startsWith('.git/') ||
    path === 'node_modules' ||
    path.startsWith('node_modules/') ||
    path === '.vscode' ||
    path.startsWith('.vscode/') ||
    path.startsWith('novel-helper/.anh-fsdb/') ||
    path === 'novel-helper/file-tracking.json' ||
    path === 'novel-helper/wordcount-order.json';
  const isRelevantFileChange = (path: string) => {
    const name = path.split('/').at(-1) ?? '';
    if (name === '.gitignore' || name === '.wcignore') return true;
    const dot = name.lastIndexOf('.');
    if (dot < 0) return false;
    const ext = name.slice(dot + 1).toLowerCase();
    return getSupportedExtensions().includes(ext);
  };
  const onFileChanged = (uri: vscode.Uri) => {
    const path = relative(uri.fsPath);
    if (isInternalOrExcludedPath(path) || !isRelevantFileChange(path))
      return;
    entryCache.delete(path);
    scheduleRefresh(uri.fsPath);
  };
  const onStructureChanged = (uri: vscode.Uri) => {
    const path = relative(uri.fsPath);
    if (isInternalOrExcludedPath(path))
      return;
    entryCache.delete(path);
    scheduleRefresh();
  };
  const onOrderChanged = () => {
    if (!current() || !orderPolicy) return;
    void (async () => {
      try {
        const snapshot = tracking ?? (await readTrackingDatabase(root)).snapshot;
        currentOrderDocument = await readOrderDocument(root, snapshot, assertCurrent);
      } catch {
        return;
      }
      if (current()) {
        manualOverrides.clear();
        provider.notifyPresentationChanged();
      }
    })();
  };
  const refreshEvents = [
    'workspace-files-changed',
    'git-sync-completed',
  ] as const;
  const eventTarget = window;
  for (const event of refreshEvents) eventTarget.addEventListener(event, refresh);
  eventTarget.addEventListener('explorer-order-changed', onOrderChanged);
  const dispose = () => {
    retired = true;
    entryCache.clear();
    if (refreshTimer) clearTimeout(refreshTimer);
    for (const event of refreshEvents) eventTarget.removeEventListener(event, refresh);
    eventTarget.removeEventListener('explorer-order-changed', onOrderChanged);
    provider.dispose();
    counter.dispose();
  };
  context.subscriptions.push(
    tree,
    provider,
    output,
    watcher,
    new Disposable(dispose),
    new Disposable(
      watch([() => store.state.rootEntry, () => store.state.workspaceId], dispose, {
        flush: 'sync',
      }),
    ),
    watcher.onDidCreate(onStructureChanged),
    watcher.onDidChange(onFileChanged),
    watcher.onDidDelete(onStructureChanged),
    workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('AndreaNovelHelper')) return;
      if (lastConfigSignature === undefined) return;
      const nextSignature = wordCountConfigSignature();
      if (nextSignature === lastConfigSignature) return;
      lastConfigSignature = nextSignature;
      refresh();
    }),
    tree.onDidExpandElement((event) => provider.onDidExpandElement(event.element)),
    tree.onDidCollapseElement((event) => provider.onDidCollapseElement(event.element)),
  );
  context.subscriptions.push(
    register('AndreaNovelHelper.refreshWordCount', () => provider.refresh()),
    register('AndreaNovelHelper.wordCount.forceRecountAll', () => {
      provider.refresh(undefined, true);
      return provider.ensureComputed();
    }),
    register('AndreaNovelHelper.wordCount.forceRecountHere', (node) => {
      const uri = uriFor(node) ?? codeWindow.activeTextEditor?.document.uri;
      if (!uri) return;
      relative(uri.fsPath);
      provider.refresh(uri.fsPath, true);
      return provider.ensureComputed();
    }),
  );
  return { provider, tree, host };
}
