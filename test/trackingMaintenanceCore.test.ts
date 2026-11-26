/* eslint-disable @typescript-eslint/require-await -- Portable filesystem doubles expose async contracts. */
import { describe, expect, it, vi } from 'vitest';
import { createTrackedMetadata, planTrackingPathRepair, recoverTrackingWorkspacePath, rebuildTrackingWritingSummaries, trackingPathIsInside, isAbsoluteTrackingPath, trackingMarkdownHeading, writingDayKey, type FileMetadata } from '@anh/compat-core';
const meta = (uuid: string, filePath: string, updatedAt = 1): FileMetadata => ({ ...createTrackedMetadata({ uuid, filePath, size: 1, mtime: 1, hash: '' }, updatedAt), future: { keep: true } } as FileMetadata);

describe('Code-owned tracking repair plans', () => {
  it('recovers old Windows roots using the longest workspace suffix, preferring metadata paths', async () => {
    const exists = vi.fn(async (value: string) => ['/mobile/Chapters/Start.md', '/mobile/Start.md'].includes(value));
    const paths = { resolve: (value: string) => value, isInside: (value: string) => value.startsWith('/mobile/'), joinSuffix: (parts: string[]) => '/mobile/' + parts.join('/'), exists };
    expect(await recoverTrackingWorkspacePath('C:\\old\\Book\\Chapters\\Start.md', undefined, paths)).toBe('/mobile/Chapters/Start.md');
    expect(await recoverTrackingWorkspacePath('/old/Start.md', meta('u', '/mobile/Missing.md'), paths)).toBe('/mobile/Missing.md');
    expect(await recoverTrackingWorkspacePath('/unrelated/not-there', undefined, paths)).toBeUndefined();
    expect(trackingPathIsInside('C:\\Book\\a.md', 'c:/book', true)).toBe(true);
    expect(trackingPathIsInside('/book-other/a.md', '/book')).toBe(false);
    expect(['C:\\Book\\a', '\\\\server\\share', '/book/a'].every(isAbsoluteTrackingPath)).toBe(true);
    expect(isAbsoluteTrackingPath('Chapters/a.md')).toBe(false);
  });
  it('preserves histories and input metadata while collapsing aliases and selecting original conflict precedence', async () => {
    const first = { ...meta('first', '/book/a.md', 1), writingStats: { totalMillis: 10, charsAdded: 2, charsDeleted: 0, sessionsCount: 1, averageCPM: 1, lastActiveTime: 1 } };
    const second = meta('second', '/book/a.md', 20), files = new Map<string, FileMetadata>([['first', first], ['second', second]]);
    const plan = await planTrackingPathRepair([['C:/old/a.md', 'first'], ['a.md', 'first'], ['broken', 'second']], {
      load: async uuid => files.get(uuid), recover: async () => '/book/a.md', build: async () => undefined,
      key: value => value.replace('/book/', ''), stored: value => '/book/' + value, exists: async () => true,
    });
    expect(plan.result).toEqual({ scanned: 3, repaired: 2, removed: 2, conflicts: 1, canonicalMappings: 1 });
    expect([...plan.mappings]).toEqual([['a.md', 'second']]); expect(plan.metadata.get('first')).toMatchObject({ writingStats: first.writingStats, future: { keep: true } });
    expect(first.filePath).toBe('/book/a.md'); expect(plan.metadata.get('first')).not.toBe(first);
  });
  it('reconstructs only missing metadata under its original UUID and stops before publication on cancellation', async () => {
    let alive = true;
    const host = { load: async () => undefined, recover: async () => '/book/a.md', build: vi.fn(async (uuid: string, path: string) => meta(uuid, path)), key: (value: string) => value.replace('/book/', ''), stored: (value: string) => '/book/' + value, exists: async () => true, check: () => { if (!alive) throw new Error('retired'); } };
    const plan = await planTrackingPathRepair([['old', 'original-uuid']], host); expect(plan.metadata.get('original-uuid')?.uuid).toBe('original-uuid');
    host.build.mockImplementation(async (uuid, path) => { alive = false; return meta(uuid, path); });
    await expect(planTrackingPathRepair([['old', 'same']], host)).rejects.toThrow('retired');
    expect(trackingMarkdownHeading('### lower\r\n# Main 🌙\r\n# Later')).toEqual({ maxHeading: 'Main 🌙', headingLevel: 1 });
  });
  it('rebuilds project and file summaries once per UUID, retaining future fields but removing stale summaries', () => {
    const now = new Date(2026, 10, 20, 12).getTime(), day = writingDayKey(now);
    const first = { ...meta('a', 'Chapters/a.md'), writingStats: { totalMillis: 60000, charsAdded: 50, charsDeleted: 3, lastActiveTime: now, sessionsCount: 1, averageCPM: 50, buckets: [{ start: day + 60000, end: day + 120000, charsAdded: 50 }], sessions: [{ start: day, end: day + 60000 }], achievedMilestones: [10] } };
    const original = rebuildTrackingWritingSummaries([['a', first]], { now });
    const prior = { ...original.project, totalMillisAll: 999999, future: { keep: true }, today: { ...original.project.today, vendor: 7 } };
    const files = new Map([['a', { ...original.files.get('a')!, custom: 'keep' }], ['stale', { ...original.files.get('a')!, uuid: 'stale' }]]);
    const next = rebuildTrackingWritingSummaries([['a', first], ['a', first], ['b', meta('b', 'b.md')]], { now, project: prior, files });
    expect(next.project).toMatchObject({ totalMillisAll: 60000, filesWithWritingStats: 1, future: { keep: true }, today: { chars: 50, millis: 60000, avgCPM: 50, peakCPM: 50, vendor: 7 } });
    expect(next.project.heatmap[day]).toBe(50); expect([...next.files.keys()]).toEqual(['a']); expect(next.files.get('a')).toMatchObject({ path: 'Chapters/a.md', charsDeleted: 3, custom: 'keep' });
    expect(prior.totalMillisAll).toBe(999999); expect(first.writingStats.achievedMilestones).toEqual([10]);
  });
});
