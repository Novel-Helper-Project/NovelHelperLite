import { mkdtemp, mkdir, writeFile, rm, rename, utimes, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as disk from '../src/services/filesystem/adapters/node';
import type { FsEntry } from '../src/services/filesystem';
import { WorkspaceWatchScanner, type WorkspaceFileChange } from '../src/services/workspaceWatchScanner';

let directory: string;
const owned: WorkspaceWatchScanner[] = [];
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'anh-watch-scan-')); });
afterEach(async () => { owned.splice(0).forEach(item => item.dispose()); await rm(directory, { recursive: true, force: true }); });
function fixture(options: Partial<ConstructorParameters<typeof WorkspaceWatchScanner>[0]> = {}) {
  const events: WorkspaceFileChange[] = [], error = vi.fn();
  const scanner = new WorkspaceWatchScanner({ root: { kind: 'directory', name: 'Book', path: directory }, base: [], pattern: '**/*', fs: disk,
    emit: changes => events.push(...changes), error, current: () => true, ...options });
  owned.push(scanner);
  return { scanner, events, error };
}

describe('actual workspace watcher reconciliation', () => {
  it('descends through literal glob prefixes before the recursive segment', async () => {
    const { scanner, events } = fixture({ pattern: 'novel-helper/outline/**/*' });
    await scanner.scan();
    await mkdir(join(directory, 'novel-helper/outline'), { recursive: true });
    const path = 'novel-helper/outline/fixed_outline.md';
    await writeFile(join(directory, path), '初始内容');
    await scanner.scan();
    expect(events).toContainEqual({ path, type: 'created' }); events.length = 0;
    await writeFile(join(directory, path), '外部接续后的内容');
    await scanner.scan();
    expect(events).toEqual([{ path, type: 'changed' }]);
  });
  it('seeds existing files silently and detects nested brace globs, same-size edits, moves and deletes', async () => {
    await mkdir(join(directory, 'scripts'));
    await writeFile(join(directory, 'scripts/a.ts'), 'one');
    const { scanner, events, error } = fixture({ pattern: '**/*.{js,ts}' });
    await scanner.scan(); expect(events).toEqual([]);
    await writeFile(join(directory, 'scripts/a.ts'), 'two');
    await utimes(join(directory, 'scripts/a.ts'), new Date(), new Date(Date.now() + 5000));
    await mkdir(join(directory, 'scripts/nested'));
    await writeFile(join(directory, 'scripts/nested/b.js'), 'code');
    await writeFile(join(directory, 'scripts/ignored.txt'), 'text');
    await scanner.scan();
    expect(events).toEqual([{ path: 'scripts/a.ts', type: 'changed' }, { path: 'scripts/nested/b.js', type: 'created' }]);
    events.length = 0;
    await rename(join(directory, 'scripts'), join(directory, 'moved'));
    await scanner.scan();
    expect(events).toEqual(expect.arrayContaining([{ path: 'scripts/a.ts', type: 'deleted' }, { path: 'scripts/nested/b.js', type: 'deleted' }, { path: 'moved/a.ts', type: 'created' }, { path: 'moved/nested/b.js', type: 'created' }]));
    expect(events).toHaveLength(4); expect(error).not.toHaveBeenCalled();
  });
  it('watches a missing base across creation, removal and recreation without opening file contents', async () => {
    const { scanner, events } = fixture({ base: ['novel-helper', 'scripts'], pattern: '**/*.js' });
    await scanner.scan();
    await mkdir(join(directory, 'novel-helper/scripts'), { recursive: true });
    await writeFile(join(directory, 'novel-helper/scripts/a.js'), 'x');
    await scanner.scan(); expect(events).toEqual([{ path: 'a.js', type: 'created' }]); events.length = 0;
    await rm(join(directory, 'novel-helper'), { recursive: true }); await scanner.scan();
    expect(events).toEqual([{ path: 'a.js', type: 'deleted' }]); events.length = 0;
    await mkdir(join(directory, 'novel-helper/scripts'), { recursive: true });
    await writeFile(join(directory, 'novel-helper/scripts/a.js'), 'x');
    await scanner.scan(); expect(events).toEqual([{ path: 'a.js', type: 'created' }]);
  });
  it('uses exact native hints to detect writes even when size and timestamp are unchanged', async () => {
    await mkdir(join(directory, 'scripts'));
    await writeFile(join(directory, 'scripts/a.js'), 'one');
    const file = { kind: 'file', name: 'a.js', path: join(directory, 'scripts/a.js') } satisfies FsEntry;
    const before = await disk.stat(file);
    const { scanner, events } = fixture({ base: ['scripts'], pattern: '*.js', fs: { list: disk.list, stat: () => Promise.resolve(before) } });
    await scanner.scan(); await writeFile(file.path, 'two');
    scanner.hint('scripts/a.js'); await scanner.scan();
    expect(events).toEqual([{ path: 'a.js', type: 'changed' }]);
    events.length = 0; scanner.hint('other/a.js'); await scanner.scan(); expect(events).toEqual([]);
  });
  it('retains the entire last good baseline after permission or scan-limit failures', async () => {
    await writeFile(join(directory, 'a.js'), 'a');
    let blocked = false;
    const { scanner, events, error } = fixture({ maxEntries: 2, fs: { stat: disk.stat, list: async entry => {
      if (blocked) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      return disk.list(entry);
    } } });
    await scanner.scan(); blocked = true;
    await rm(join(directory, 'a.js')); await scanner.scan();
    expect(events).toEqual([]); expect(error).toHaveBeenCalledOnce(); blocked = false;
    await writeFile(join(directory, 'b.js'), 'b'); await writeFile(join(directory, 'c.js'), 'c'); await writeFile(join(directory, 'd.js'), 'd');
    await scanner.scan(); expect(events).toEqual([]); expect(error).toHaveBeenCalledTimes(2);
    await rm(join(directory, 'c.js')); await rm(join(directory, 'd.js')); await scanner.scan();
    expect(events).toEqual([{ path: 'b.js', type: 'created' }, { path: 'a.js', type: 'deleted' }]);
  });
  it.each(['disposed', 'workspace changed'])('drops a late disk scan after %s', async reason => {
    await writeFile(join(directory, 'a.js'), 'a');
    let current = true, blocked: (() => void) | undefined, blocking = false;
    const { scanner, events } = fixture({ current: () => current, fs: { list: async entry => {
      const entries = await disk.list(entry);
      if (blocking) await new Promise<void>(resolve => { blocked = resolve; });
      return entries;
    }, stat: disk.stat } });
    await scanner.scan(); await writeFile(join(directory, 'b.js'), 'b'); blocking = true;
    const pending = scanner.scan(); await vi.waitFor(() => expect(blocked).toBeTypeOf('function'));
    if (reason === 'disposed') scanner.dispose(); else current = false;
    blocked!(); await pending; expect(events).toEqual([]);
  });
  it('serializes overlapping scans and follows up on events received during a pending scan', async () => {
    let release: (() => void) | undefined, blocking = false, active = 0, peak = 0;
    const { scanner, events } = fixture({ fs: { list: async entry => {
      active++; peak = Math.max(peak, active);
      const files = await disk.list(entry);
      if (blocking) { blocking = false; await new Promise<void>(resolve => { release = resolve; }); }
      active--; return files;
    }, stat: disk.stat } });
    await scanner.scan(); blocking = true;
    const first = scanner.scan(); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await writeFile(join(directory, 'a.js'), 'a'); const second = scanner.scan(); release!();
    await Promise.all([first, second]); expect(peak).toBe(1); expect(events).toEqual([{ path: 'a.js', type: 'created' }]);
  });
  it('reports file-to-directory replacement as delete then create and prunes unrelated trees', async () => {
    await mkdir(join(directory, 'irrelevant')); await writeFile(join(directory, 'a.js'), 'a');
    const list = vi.fn(disk.list), { scanner, events } = fixture({ pattern: 'a.js', fs: { list, stat: disk.stat } });
    await scanner.scan(); expect(list.mock.calls.map(call => call[0].name)).not.toContain('irrelevant');
    await rm(join(directory, 'a.js')); await mkdir(join(directory, 'a.js')); await scanner.scan();
    expect(events).toEqual([{ path: 'a.js', type: 'deleted' }, { path: 'a.js', type: 'created' }]);
  });
  it('never walks a directory symlink outside the selected physical root', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'anh-watch-outside-'));
    try {
      await writeFile(join(outside, 'secret.js'), 'external');
      await symlink(outside, join(directory, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
      const { scanner, events, error } = fixture(); await scanner.scan();
      await writeFile(join(outside, 'new.js'), 'external'); await scanner.scan();
      expect(events).toEqual([]); expect(error).not.toHaveBeenCalled();
    } finally { await rm(outside, { recursive: true, force: true }); }
  });
});
