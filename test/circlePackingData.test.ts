/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Mock asynchronous host boundaries and inspect spies. */
import { describe, expect, it, vi } from 'vitest';
import { collectCirclePackingFiles, PortableCirclePackingDataProvider, type CirclePackingDataHost, type CirclePackingSnapshot, type CirclePackingTreeNode } from '../../andrea-novel-helper/src/compat-core/circlePackingData';

function fixture() {
  let retired = false;
  const snapshot: CirclePackingSnapshot = {
    roles: [{ name: '安娜', type: '主角', uuid: 'hero', color: '#abcdef' }, { name: '龙', type: '配角', sourcePath: '/book/roles.json5' }, { name: '空', type: '配角' }],
    documents: [
      { fsPath: '/book/b.md', roles: [{ key: 'uuid:hero', occurrences: 2 }, { key: 'name:龙|src:/book/roles.json5', occurrences: 1 }] },
      { fsPath: '/book/a.md', roles: [{ key: 'uuid:hero', occurrences: 3 }] },
      { fsPath: '/book/hidden.md', roles: [{ key: 'uuid:hero', occurrences: 1 }] },
    ],
    files: [{ fsPath: '/book/a.md', label: 'a.md', order: 0, wordCount: 8 }, { fsPath: '/book/b.md', label: 'b.md', order: 1, wordCount: 5 }],
  };
  const host: CirclePackingDataHost = { assertCurrent() { if (retired) throw new Error('retired'); }, capture: vi.fn(async () => snapshot) };
  return { host, snapshot, provider: new PortableCirclePackingDataProvider(host), retire() { retired = true; } };
}

describe('Code-owned Circle Packing data', () => {
  it('preserves original keys, totals, metadata, zero chapters and tree ordering in one capture', async () => {
    const f = fixture(), data = await f.provider.getCompleteDataset();
    expect(f.host.capture).toHaveBeenCalledOnce();
    expect(data.roleReferences).toMatchObject({ title: '角色引用分析', timeSeriesConfig: { label: '章节顺序', unit: '次', startTime: 0, endTime: 1 } });
    expect(data.roleReferences.items).toHaveLength(2);
    expect(data.roleReferences.items[0]).toEqual({ id: 'uuid:hero', label: '安娜', count: 6, group: '主角', color: '#abcdef', metadata: { type: '主角', uuid: 'hero', sourcePath: undefined }, timeSeriesData: [{ timestamp: 0, label: 'a.md', value: 3 }, { timestamp: 1, label: 'b.md', value: 2 }] });
    expect(data.roleReferences.items[1]).toMatchObject({ id: 'name:龙|src:/book/roles.json5', timeSeriesData: [{ value: 0 }, { value: 1 }] });
    expect(data.fileTimeline).toEqual({ files: f.snapshot.files, totalFiles: 2 });
  });
  it('exports the same complete JSON structure and does not mutate source objects', async () => {
    const f = fixture(), before = structuredClone(f.snapshot);
    expect(JSON.parse(await f.provider.exportToJson())).toEqual(JSON.parse(JSON.stringify(await f.provider.getCompleteDataset())));
    expect(f.snapshot).toEqual(before);
  });
  it('matches native Windows paths across drive casing and separators but preserves POSIX case', async () => {
    const f = fixture();
    f.snapshot.files = [{ fsPath: 'c:\\Book\\a.md', label: 'a.md', order: 0, wordCount: 5 }, { fsPath: '/Book/a.md', label: 'A', order: 1, wordCount: 2 }];
    f.snapshot.documents = [{ fsPath: 'C:/book/A.md', roles: [{ key: 'uuid:hero', occurrences: 3 }] }, { fsPath: '/book/a.md', roles: [{ key: 'uuid:hero', occurrences: 2 }] }];
    expect((await f.provider.getRoleReferenceDataset()).items[0]?.timeSeriesData?.map(point => point.value)).toEqual([3, 0]);
  });
  it('returns a real empty dataset without demo roles', async () => {
    const f = fixture(); f.snapshot.roles = []; f.snapshot.files = []; f.snapshot.documents = [];
    expect(await f.provider.getCompleteDataset()).toEqual({ roleReferences: { title: '角色引用分析', description: '各角色在不同章节中的出现次数统计', items: [], timeSeriesConfig: { label: '章节顺序', unit: '次', startTime: 0, endTime: 0 } }, fileTimeline: { files: [], totalFiles: 0 } });
  });
  it('yields between batches and keeps the captured data stable across live store mutations', async () => {
    const f = fixture(); f.snapshot.roles = Array.from({ length: 51 }, (_, i) => ({ name: `role${i}`, type: '主角', uuid: 'hero' }));
    f.host.yieldControl = vi.fn(async () => { f.snapshot.roles[50]!.name = 'changed'; f.snapshot.documents[0]!.roles[0]!.occurrences = 100; });
    const data = await f.provider.getCompleteDataset();
    expect(f.host.yieldControl).toHaveBeenCalledOnce(); expect(data.roleReferences.items[50]).toMatchObject({ label: 'role50', count: 6 });
  });
  it('rejects retirement during a batch yield and releases a captured native workspace listener', async () => {
    const f = fixture(), dispose = vi.fn(); f.snapshot.dispose = dispose;
    f.snapshot.roles = Array.from({ length: 51 }, () => ({ name: '安娜', type: '主角', uuid: 'hero' }));
    f.host.yieldControl = async () => { f.retire(); };
    await expect(f.provider.getCompleteDataset()).rejects.toThrow('retired'); expect(dispose).toHaveBeenCalledOnce();
  });
  it('releases successful captures and rejects a retired empty native snapshot', async () => {
    const f = fixture(), dispose = vi.fn(); f.snapshot.dispose = dispose;
    await f.provider.getFileTimelineData(); expect(dispose).toHaveBeenCalledOnce();
    f.snapshot.roles = []; f.snapshot.assertCurrent = () => { throw new Error('roundtrip'); };
    await expect(f.provider.getCompleteDataset()).rejects.toThrow('roundtrip'); expect(dispose).toHaveBeenCalledTimes(2);
  });
  it('propagates data failures instead of returning empty success', async () => {
    const f = fixture(); f.host.capture = async () => { throw new Error('database unavailable'); };
    await expect(f.provider.getCompleteDataset()).rejects.toThrow('database unavailable');
  });
  it('allows a timeline-only request to skip the reference-index scan', async () => {
    const f = fixture(); await f.provider.getFileTimelineData(); expect(f.host.capture).toHaveBeenCalledWith(false);
    await f.provider.getRoleReferenceDataset(); expect(f.host.capture).toHaveBeenLastCalledWith(true);
  });
});

describe('actual ordered word-count tree collection', () => {
  it('walks depth first, ignores creation nodes and uses numeric counts', async () => {
    const folder = { id: 'folder', resourceUri: { fsPath: '/book/dir' }, collapsibleState: 1 };
    const children = vi.fn(async (node?: CirclePackingTreeNode) => node ? [{ resourceUri: { fsPath: '/book/dir/b.md' }, label: '[2] ignored presentation', collapsibleState: 0, getWordCount: (): number => 123 }] : [folder, { id: '__newFile__', collapsibleState: 0 }, { resourceUri: { fsPath: '/book/a.md' }, collapsibleState: 0, getWordCount: (): number => 7 }]);
    const files = await collectCirclePackingFiles({ children, relative: path => path.slice(6), assertCurrent() {} });
    expect(files).toEqual([{ fsPath: '/book/dir/b.md', label: 'dir/b.md', order: 0, wordCount: 123 }, { fsPath: '/book/a.md', label: 'a.md', order: 1, wordCount: 7 }]); expect(children).toHaveBeenCalledTimes(2);
  });
  it('stops after an awaited directory read crosses a workspace change', async () => {
    let retired = false;
    const children = vi.fn(async () => { retired = true; return []; });
    await expect(collectCirclePackingFiles({ children, relative: path => path, assertCurrent() { if (retired) throw new Error('retired'); } })).rejects.toThrow('retired');
    expect(children).toHaveBeenCalledOnce();
  });
  it('does not recurse through duplicate folder paths', async () => {
    const folder = { resourceUri: { fsPath: '/book/cycle' }, collapsibleState: 1 };
    const children = vi.fn(async () => [folder]);
    expect(await collectCirclePackingFiles({ children, relative: path => path, assertCurrent() {} })).toEqual([]); expect(children).toHaveBeenCalledTimes(2);
  });
});
