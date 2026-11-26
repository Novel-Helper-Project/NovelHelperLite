import { describe, expect, it, vi } from 'vitest';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import { PortableObsidianProjectIndex, type ObsidianIndexHost } from '../../andrea-novel-helper/src/language/portableObsidianIndex';
vi.mock('vscode', async () => ({ Position: (await import('@anh/compat-core')).Position }));

function fixture() {
  const state = { current: true, tag: '#old', mtime: 1, beforeWrite: undefined as (() => void | Promise<void>) | undefined };
  const writeCache = vi.fn(async () => { await state.beforeWrite?.(); }), changed = vi.fn();
  const host: ObsidianIndexHost = {
    isCurrent: () => state.current, files: () => Promise.resolve([URI.file('/book/chapter.md')]),
    relative: uri => uri.path.slice('/book/'.length), uri: path => URI.file('/book/' + path), key: path => path,
    accepts: () => true, stat: () => Promise.resolve({ size: 10, mtimeMs: state.mtime }),
    scan: () => Promise.resolve({ headings: [], wikiLinks: [], tags: [{ tag: state.tag, isColor: false, line: 0, character: 0 }] }),
    readCache: () => Promise.resolve(null), writeCache, changed,
  };
  const index = new PortableObsidianProjectIndex(host);
  return { state, host, index, writeCache, changed };
}
describe('Code Obsidian queries under editor and OS event bursts', () => {
  it('waits for a stable latest index after separate editor and native invalidations during cache publication', async () => {
    const { state, index, writeCache } = fixture();
    let edits = 0;
    state.beforeWrite = () => { if (++edits <= 2) { state.tag = '#edit-' + edits; state.mtime++; index.invalidate(); } };
    expect(await index.getTags()).toEqual(['#edit-2']);
    expect(await index.getTags()).toEqual(['#edit-2']);
    expect(writeCache).toHaveBeenCalledTimes(3); index.dispose();
  });
  it('shares in-flight scans between concurrent queries and explicit refreshes without losing a new revision', async () => {
    const { state, index, writeCache } = fixture();
    let release: (() => void) | undefined;
    state.beforeWrite = () => new Promise<void>(resolve => { release = resolve; });
    const first = index.getTags(); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    state.tag = '#new'; state.mtime++; const refresh = index.refresh(), second = index.getTags();
    state.beforeWrite = undefined; release!();
    expect(await first).toEqual(['#new']); expect(await second).toEqual(['#new']); await refresh;
    expect(writeCache).toHaveBeenCalledTimes(2); index.dispose();
  });
  it('stops rebuilding after extension ownership expires and never publishes the late cache', async () => {
    const { state, index, changed } = fixture();
    state.beforeWrite = () => { state.current = false; index.invalidate(); };
    expect(await index.getTags()).toEqual([]); expect(changed).not.toHaveBeenCalled(); index.dispose();
  });
  it('preserves a forced rescan requested by a concurrent caller even when metadata did not change', async () => {
    const { state, host, index } = fixture();
    expect(await index.getTags()).toEqual(['#old']);
    let release: (() => void) | undefined;
    const files = host.files.bind(host);
    host.files = vi.fn().mockImplementationOnce(() => new Promise<Awaited<ReturnType<typeof files>>>(resolve => { release = () => resolve([URI.file('/book/chapter.md')]); })).mockImplementation(files);
    index.invalidate(); const query = index.getTags();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    state.tag = '#same-metadata'; const refreshed = index.refresh(); release!();
    expect(await query).toEqual(['#same-metadata']); await refreshed; index.dispose();
  });
  it('keeps queries bounded during continuous writes and recovers when the filesystem settles', async () => {
    const { state, index } = fixture();
    state.beforeWrite = () => { state.mtime++; state.tag = '#version-' + state.mtime; index.invalidate(); };
    expect(await index.getTags()).toEqual([]);
    state.beforeWrite = undefined;
    expect(await index.getTags()).toEqual([state.tag]); index.dispose();
  });
});
