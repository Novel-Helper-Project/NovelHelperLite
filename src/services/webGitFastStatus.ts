import git from 'isomorphic-git';
import ignore, { type Ignore } from 'ignore';
import type { WebGitFilesystem } from './webGitFilesystem';

export type FastStatusMatrixRow = [string, number, number, number];

interface ParsedGitIndexEntry {
  oid: string;
  size: number;
  mtimeSeconds: number;
  mode: number;
}

interface ParsedGitIndex {
  stageMap: Map<string, ParsedGitIndexEntry>;
  unmergedPaths: string[];
}

interface CachedBlobOid {
  size: number;
  mtimeMs: number;
  oid: string;
}

interface IgnoreLayer {
  base: string;
  ig: Ignore;
}

const UTF8_DECODER = new TextDecoder('utf-8');
const UTF8_ENCODER = new TextEncoder();
const HEX_TABLE: readonly string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

const headTreeCaches = new WeakMap<FileSystemDirectoryHandle, { headOid: string; blobs: Map<string, string> }>();
const blobOidCaches = new WeakMap<FileSystemDirectoryHandle, Map<string, CachedBlobOid>>();

export function resetFastGitCaches(handle: FileSystemDirectoryHandle): void {
  headTreeCaches.delete(handle);
}

function getBlobOidCache(handle: FileSystemDirectoryHandle): Map<string, CachedBlobOid> {
  let cache = blobOidCaches.get(handle);
  if (!cache) {
    cache = new Map();
    blobOidCaches.set(handle, cache);
  }
  return cache;
}

function bytesToHex(bytes: Uint8Array, start = 0, length = bytes.byteLength - start): string {
  let out = '';
  const end = start + length;
  for (let i = start; i < end; i++) {
    out += HEX_TABLE[bytes[i]!]!;
  }
  return out;
}

/**
 * Fast binary parser for Git index v2/v3 entries.
 * Returns `null` for unsupported index versions (e.g. v4 prefix compression) or malformed buffers.
 */
export function parseGitIndexV2V3(bytes: Uint8Array): ParsedGitIndex | null {
  if (bytes.byteLength < 12) return null;
  if (bytes[0] !== 0x44 || bytes[1] !== 0x49 || bytes[2] !== 0x52 || bytes[3] !== 0x43) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(4, false);
  if (version !== 2 && version !== 3) return null;
  const count = view.getUint32(8, false);

  const stageMap = new Map<string, ParsedGitIndexEntry>();
  const unmerged = new Set<string>();
  let offset = 12;

  for (let i = 0; i < count; i++) {
    const entryStart = offset;
    if (offset + 62 > bytes.byteLength) return null;
    const mtimeSeconds = view.getUint32(offset + 8, false);
    const mode = view.getUint32(offset + 24, false);
    const size = view.getUint32(offset + 36, false);
    const oid = bytesToHex(bytes, offset + 40, 20);
    const flags = view.getUint16(offset + 60, false);
    const stage = (flags >> 12) & 0x3;
    const extended = version >= 3 && ((flags >> 14) & 0x1) === 1;
    offset += extended ? 64 : 62;
    if (offset > bytes.byteLength) return null;

    let nul = offset;
    while (nul < bytes.byteLength && bytes[nul] !== 0) {
      nul++;
    }
    if (nul >= bytes.byteLength) return null;

    const filepath = UTF8_DECODER.decode(bytes.subarray(offset, nul));
    if (stage !== 0) {
      unmerged.add(filepath);
    } else if (mode !== 0o160000) {
      // Skip submodule gitlinks (0o160000), matching isomorphic-git statusMatrix behavior.
      stageMap.set(filepath, { oid, size, mtimeSeconds, mode });
    }

    const rawLen = nul - entryStart;
    const pad = 8 - (rawLen % 8);
    offset = entryStart + rawLen + pad;
  }

  return {
    stageMap,
    unmergedPaths: [...unmerged].sort((a, b) => a.localeCompare(b)),
  };
}

/** Computes the exact Git blob SHA-1 OID (`blob <len>\0<bytes>`) using native Web Crypto. */
export async function computeGitBlobOid(bytes: Uint8Array): Promise<string> {
  const header = UTF8_ENCODER.encode(`blob ${bytes.byteLength}\0`);
  const payload = new Uint8Array(header.byteLength + bytes.byteLength);
  payload.set(header, 0);
  payload.set(bytes, header.byteLength);
  const digest = await globalThis.crypto.subtle.digest('SHA-1', payload);
  return bytesToHex(new Uint8Array(digest));
}

async function readHeadBlobMap(
  handle: FileSystemDirectoryHandle,
  fs: WebGitFilesystem,
  cache: Record<string, unknown>,
  dir: string,
): Promise<Map<string, string>> {
  let headOid: string;
  try {
    headOid = await git.resolveRef({ fs, dir, ref: 'HEAD' });
  } catch {
    return new Map();
  }
  const cached = headTreeCaches.get(handle);
  if (cached && cached.headOid === headOid) {
    return cached.blobs;
  }

  const blobs = new Map<string, string>();
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: headOid })],
    map: async (filepath, [head]) => {
      if (!head) return null;
      if (filepath === '.') return undefined;
      const type = await head.type();
      if (type === 'commit') return null;
      if (type === 'blob') {
        const oid = await head.oid();
        if (oid) blobs.set(filepath, oid);
      }
      return undefined;
    },
  });
  headTreeCaches.set(handle, { headOid, blobs });
  return blobs;
}

function addAncestorDirs(target: Set<string>, filepath: string): void {
  let slash = filepath.indexOf('/');
  while (slash !== -1) {
    target.add(filepath.slice(0, slash));
    slash = filepath.indexOf('/', slash + 1);
  }
}

function isIgnoredByStack(relPath: string, isDir: boolean, stack: readonly IgnoreLayer[]): boolean {
  let ignored = false;
  for (const layer of stack) {
    let subPath: string;
    if (!layer.base) {
      subPath = relPath;
    } else if (relPath.startsWith(`${layer.base}/`)) {
      subPath = relPath.slice(layer.base.length + 1);
    } else {
      continue;
    }
    if (!subPath) continue;
    const candidate = isDir ? `${subPath}/` : subPath;
    const res = layer.ig.test(candidate);
    if (res.ignored) ignored = true;
    else if (res.unignored) ignored = false;
  }
  return ignored;
}

async function readOptionalTextFile(handle: FileSystemFileHandle): Promise<string> {
  try {
    const file = await handle.getFile();
    return await file.text();
  } catch {
    return '';
  }
}

async function readInitialIgnoreStack(fs: WebGitFilesystem, dir: string): Promise<IgnoreLayer[]> {
  const layers: IgnoreLayer[] = [];
  try {
    const excludeRaw = await fs.promises.readFile(`${dir}/.git/info/exclude`, 'utf8');
    if (typeof excludeRaw === 'string' && excludeRaw.trim()) {
      layers.push({ base: '', ig: ignore().add(excludeRaw) });
    }
  } catch {
    // `.git/info/exclude` is optional.
  }
  return layers;
}

function makeStatusRow(
  filepath: string,
  headOid: string | undefined,
  workdirOid: string | undefined,
  stageOid: string | undefined,
): FastStatusMatrixRow {
  const entry = [undefined, headOid, workdirOid, stageOid];
  return [
    filepath,
    entry.indexOf(headOid),
    entry.indexOf(workdirOid),
    entry.indexOf(stageOid),
  ];
}

async function runWithConcurrency<T>(items: readonly T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  if (!items.length) return;
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const current = items[cursor++]!;
      await worker(current);
    }
  });
  await Promise.all(runners);
}

/**
 * High-performance browser-safe Git status matrix scanner.
 *
 * Why this exists:
 * `isomorphic-git`'s `statusMatrix` defaults to `refresh: true` and compares POSIX `ctime`/`ino`/`uid`/`gid`,
 * which the browser File System Access API cannot expose. On desktop-created repositories with hundreds or
 * thousands of files, `isomorphic-git` hashes every tracked file and rewrites the entire `.git/index` once
 * per file (O(N^2) disk writes), stalling the status bar spinner for minutes.
 *
 * This scanner:
 * 1. Never writes to `.git/index`.
 * 2. Parses `.git/index` v2/v3 once and caches `HEAD` blob map per commit OID.
 * 3. Prunes `.gitignore`d subtrees before descending (unless they contain tracked files).
 * 4. Skips hashing unchanged tracked files using Git's `(size, mtimeSeconds)` + racy-git check and a session
 *    `(size, mtimeMs) -> oid` cache, using native Web Crypto SHA-1 only when needed.
 */
export async function fastWebGitStatusMatrix(
  handle: FileSystemDirectoryHandle,
  fs: WebGitFilesystem,
  cache: Record<string, unknown>,
  dir = '/repo',
): Promise<FastStatusMatrixRow[]> {
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    return (await git.statusMatrix({ fs, dir, cache, refresh: false })) as FastStatusMatrixRow[];
  }

  let parsedIndex: ParsedGitIndex;
  let indexMtimeSeconds = 0;
  try {
    const [rawIndex, indexStat] = await Promise.all([
      fs.promises.readFile(`${dir}/.git/index`),
      fs.promises.stat(`${dir}/.git/index`),
    ]);
    const bytes = typeof rawIndex === 'string' ? UTF8_ENCODER.encode(rawIndex) : rawIndex;
    const parsed = parseGitIndexV2V3(bytes);
    if (!parsed || parsed.unmergedPaths.length > 0) {
      return (await git.statusMatrix({ fs, dir, cache, refresh: false })) as FastStatusMatrixRow[];
    }
    parsedIndex = parsed;
    indexMtimeSeconds = indexStat.mtimeMs > 1000 ? Math.floor(indexStat.mtimeMs / 1000) : 0;
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      parsedIndex = { stageMap: new Map(), unmergedPaths: [] };
    } else {
      return (await git.statusMatrix({ fs, dir, cache, refresh: false })) as FastStatusMatrixRow[];
    }
  }

  const [headMap, rootIgnoreLayers] = await Promise.all([
    readHeadBlobMap(handle, fs, cache, dir),
    readInitialIgnoreStack(fs, dir),
  ]);

  const { stageMap } = parsedIndex;
  const trackedDirs = new Set<string>();
  for (const p of headMap.keys()) addAncestorDirs(trackedDirs, p);
  for (const p of stageMap.keys()) addAncestorDirs(trackedDirs, p);

  const blobCache = getBlobOidCache(handle);
  const visitedTracked = new Set<string>();
  const rows: FastStatusMatrixRow[] = [];

  const walkDirectory = async (
    dirHandle: FileSystemDirectoryHandle,
    relDir: string,
    parentIgnoreStack: readonly IgnoreLayer[],
  ): Promise<void> => {
    const iterable = dirHandle as FileSystemDirectoryHandle & {
      entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    if (typeof iterable.entries !== 'function') {
      throw new Error('Directory handle does not support entries()');
    }

    const files: Array<{ name: string; relPath: string; handle: FileSystemFileHandle }> = [];
    const subdirs: Array<{ name: string; relPath: string; handle: FileSystemDirectoryHandle }> = [];
    let gitignoreHandle: FileSystemFileHandle | null = null;

    for await (const [name, child] of iterable.entries()) {
      if (name === '.git' && !relDir) continue;
      const relPath = relDir ? `${relDir}/${name}` : name;
      if (child.kind === 'directory') {
        subdirs.push({ name, relPath, handle: child as FileSystemDirectoryHandle });
      } else if (child.kind === 'file') {
        const fh = child as FileSystemFileHandle;
        if (name === '.gitignore') gitignoreHandle = fh;
        files.push({ name, relPath, handle: fh });
      }
    }

    let ignoreStack = parentIgnoreStack;
    if (gitignoreHandle) {
      const rules = await readOptionalTextFile(gitignoreHandle);
      if (rules.trim()) {
        ignoreStack = [...parentIgnoreStack, { base: relDir, ig: ignore().add(rules) }];
      }
    }

    const trackedFiles: Array<{ relPath: string; handle: FileSystemFileHandle }> = [];
    for (const file of files) {
      const isTracked = headMap.has(file.relPath) || stageMap.has(file.relPath);
      if (isTracked) {
        visitedTracked.add(file.relPath);
        trackedFiles.push(file);
      } else if (!isIgnoredByStack(file.relPath, false, ignoreStack)) {
        rows.push([file.relPath, 0, 2, 0]);
      }
    }

    await runWithConcurrency(trackedFiles, 16, async ({ relPath, handle: fh }) => {
      const stage = stageMap.get(relPath);
      const headOid = headMap.get(relPath);
      let fileObj: File;
      try {
        fileObj = await fh.getFile();
      } catch {
        // File vanished concurrently; treat as deleted from worktree.
        visitedTracked.delete(relPath);
        return;
      }

      const fileMtimeMs = fileObj.lastModified ?? 0;
      const fileMtimeSec = fileMtimeMs > 1000 ? Math.floor(fileMtimeMs / 1000) : 0;
      let workdirOid: string;

      // Fast path 1: non-racy stat match against `.git/index` (size + mtimeSeconds).
      if (
        stage &&
        stage.size === fileObj.size &&
        stage.mtimeSeconds > 0 &&
        fileMtimeSec === stage.mtimeSeconds &&
        (indexMtimeSeconds === 0 || stage.mtimeSeconds < indexMtimeSeconds)
      ) {
        workdirOid = stage.oid;
      } else {
        // Fast path 2: per-workspace session cache keyed by exact (size, mtimeMs).
        const cached = fileMtimeMs > 1000 ? blobCache.get(relPath) : undefined;
        if (cached && cached.size === fileObj.size && cached.mtimeMs === fileMtimeMs) {
          workdirOid = cached.oid;
        } else {
          const bytes = new Uint8Array(await fileObj.arrayBuffer());
          workdirOid = await computeGitBlobOid(bytes);
          if (fileMtimeMs > 1000) {
            blobCache.set(relPath, { size: fileObj.size, mtimeMs: fileMtimeMs, oid: workdirOid });
          }
        }
      }

      rows.push(makeStatusRow(relPath, headOid, workdirOid, stage?.oid));
    });

    const dirsToWalk = subdirs.filter(({ relPath }) => {
      if (trackedDirs.has(relPath)) return true;
      return !isIgnoredByStack(relPath, true, ignoreStack);
    });

    await runWithConcurrency(dirsToWalk, 8, async (subdir) => {
      await walkDirectory(subdir.handle, subdir.relPath, ignoreStack);
    });
  };

  try {
    await walkDirectory(handle, '', rootIgnoreLayers);
  } catch {
    return (await git.statusMatrix({ fs, dir, cache, refresh: false })) as FastStatusMatrixRow[];
  }

  // Emit rows for tracked paths missing from the working tree (deleted files).
  const allTracked = new Set<string>([...headMap.keys(), ...stageMap.keys()]);
  for (const relPath of allTracked) {
    if (visitedTracked.has(relPath)) continue;
    const headOid = headMap.get(relPath);
    const stageOid = stageMap.get(relPath)?.oid;
    rows.push(makeStatusRow(relPath, headOid, undefined, stageOid));
  }

  rows.sort((a, b) => a[0].localeCompare(b[0]));
  return rows;
}
