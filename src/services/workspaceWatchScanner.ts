import { toRaw } from 'vue';
import { Minimatch } from 'minimatch';
import type { FsEntry, FsStat } from './filesystem';
import { callExtHost, isStructuredCloneableDirectoryHandle } from 'src/host/mainThreadHost';

export type WorkspaceFileChange = { path: string; type: 'created' | 'changed' | 'deleted' };
export interface WatchScanFilesystem {
  list(entry: FsEntry): Promise<FsEntry[]>;
  stat(entry: FsEntry): Promise<FsStat>;
}
type Stamp = { kind: FsEntry['kind']; size: number | undefined; modified: number | undefined };
const MISSING_CODES = new Set(['ENOENT', 'ENOTDIR', 'FileNotFound', 'NotFoundError', 'OS-PLUG-FILE-0008']);
const missing = (error: unknown) => {
  const err = error as { code?: unknown; name?: unknown } | null | undefined;
  return (
    (typeof err?.code === 'string' && MISSING_CODES.has(err.code)) ||
    (typeof err?.name === 'string' && MISSING_CODES.has(err.name))
  );
};

/** Metadata reconciler over the actual workspace, shared by native signals and Web polling.
 * A failed/incomplete scan never replaces the baseline or fabricates deletions. */
export class WorkspaceWatchScanner {
  private baseline: Map<string, Stamp> | undefined;
  private disposed = false;
  private running: Promise<void> | undefined;
  private again = false;
  private hints = new Set<string>();
  private readonly matcher: Minimatch;
  constructor(private options: {
    root: FsEntry; base: string[]; pattern: string; fs: WatchScanFilesystem;
    emit(changes: WorkspaceFileChange[]): void;
    error(error: unknown): void;
    current(): boolean;
    maxEntries?: number;
  }) {
    this.matcher = new Minimatch(options.pattern, { dot: true, nocase: /^[/]?[A-Za-z]:/.test(options.root.path ?? '') });
  }
  private current() { return !this.disposed && this.options.current(); }
  hint(path?: string) {
    if (path !== undefined && this.hints.size < 20_000) this.hints.add(path.replace(/\\/g, '/'));
  }
  scan(): Promise<void> {
    if (!this.current()) return Promise.resolve();
    if (this.running) { this.again = true; return this.running; }
    this.running = this.drain().finally(() => { this.running = undefined; });
    return this.running;
  }
  private async drain() {
    do {
      this.again = false;
      const hints = this.hints;
      this.hints = new Set();
      try {
        const next = await this.snapshot();
        if (!this.current()) return;
        const previous = this.baseline;
        this.baseline = next;
        if (previous) {
          const changes: WorkspaceFileChange[] = [];
          const prefix = this.options.base.join('/');
          for (const [path, stamp] of next) {
            const old = previous.get(path);
            if (old && old.kind !== stamp.kind) changes.push({ path, type: 'deleted' });
            if (!old || old.kind !== stamp.kind) changes.push({ path, type: 'created' });
            else if (stamp.kind === 'file' && (stamp.size !== old.size || stamp.modified !== old.modified || hints.has(prefix ? `${prefix}/${path}` : path)))
              changes.push({ path, type: 'changed' });
          }
          for (const path of previous.keys()) if (!next.has(path)) changes.push({ path, type: 'deleted' });
          if (changes.length && this.current()) this.options.emit(changes);
        }
      } catch (error) {
        if (this.current()) { for (const path of hints) { if (this.hints.size < 20_000) this.hints.add(path); } this.options.error(error); }
      }
    } while (this.again && this.current());
  }
  private async snapshot() {
    const result = new Map<string, Stamp>();
    let count = 0;
    const check = () => {
      if (!this.current()) throw new Error('File watcher retired');
      if (count > (this.options.maxEntries ?? 20_000)) throw new Error(`文件监听扫描超过 ${this.options.maxEntries ?? 20_000} 个条目；请缩小 RelativePattern 范围`);
    };
    const rawRootHandle = toRaw(this.options.root.webHandle);
    if (isStructuredCloneableDirectoryHandle(rawRootHandle)) {
      check();
      const entries = await callExtHost('webFs.watchSnapshot', {
        rootHandle: rawRootHandle,
        base: this.options.base,
        pattern: this.options.pattern,
        nocase: !!this.matcher.options.nocase,
        maxEntries: this.options.maxEntries ?? 20_000,
      });
      check();
      for (const [path, stamp] of entries) {
        result.set(path, {
          kind: stamp.kind,
          size: stamp.size,
          modified: stamp.modified,
        });
      }
      return result;
    }
    const listing = async (entry: FsEntry) => {
      check();
      try { return await this.options.fs.list(entry); }
      catch (error) { if (missing(error)) return []; throw error; }
    };
    let base: FsEntry | undefined = this.options.root;
    for (const part of this.options.base) {
      if (base.kind !== 'directory') return result;
      base = (await listing(base)).find(child => this.matcher.options.nocase ? child.name.toLowerCase() === part.toLowerCase() : child.name === part);
      if (!base) return result;
    }
    const explicitExcluded = (name: string) =>
      this.options.base.includes(name) || this.options.pattern.includes(name);
    const pruneGit = !explicitExcluded('.git');
    const pruneNodeModules = !explicitExcluded('node_modules');
    const queue = [{ entry: base, path: '', depth: 0 }];
    while (queue.length) {
      const { entry, path, depth } = queue.shift()!;
      check();
      if (path && this.matcher.match(path)) {
        try {
          const stat = await this.options.fs.stat(entry);
          // Node's directory symlinks are listed as files; never descend through them.
          if (entry.kind === stat.kind) result.set(path, { kind: stat.kind, size: stat.size, modified: stat.modified });
        } catch (error) { if (!missing(error)) throw error; }
      }
      // A trailing slash adds an empty segment, which fails partial matching before
      // a literal segment (e.g. novel-helper/outline/**/* at novel-helper).
      if (entry.kind === 'directory' && (!path || this.matcher.match(path, true))) {
        if (depth >= 64) throw new Error('文件监听目录层级超过 64 层');
        for (const child of await listing(entry)) {
          if (child.kind === 'directory' && ((pruneGit && child.name === '.git') || (pruneNodeModules && child.name === 'node_modules'))) {
            continue;
          }
          count++;
          check();
          if (!child.name || child.name === '.' || child.name === '..' || /[/\\]/.test(child.name)) throw new Error('文件监听收到非法条目名');
          queue.push({ entry: child, path: path ? `${path}/${child.name}` : child.name, depth: depth + 1 });
        }
      }
    }
    return result;
  }
  dispose() { this.disposed = true; this.baseline = undefined; this.hints.clear(); }
}
