import { describe, expect, it } from 'vitest';
import {
  analyzeText,
  computeZhEnCount,
  countWordsMixed,
  mergeStats,
  collectNewMilestones,
  parseMilestoneTargets,
  milestoneMessage,
  formatWritingStatus,
} from '@anh/compat-core';
import { MarkdownString } from '../src/services/codeRuntimePrimitives';

describe('Code-owned writing counts and milestones', () => {
  it('counts full Han script, ASCII words, Unicode whitespace and punctuation identically in both count APIs', () => {
    const text = '中𠮷〇Hello_world 123，\t😀！';
    const stats = analyzeText(text);
    expect(stats).toEqual({
      cjkChars: 3,
      words: 2,
      asciiChars: 16,
      nonWSChars: 20,
      nonWSNoPunct: 17,
      total: 5,
    });
    expect(computeZhEnCount(text)).toEqual({ zhChars: 3, enWords: 2, total: 5, full: stats });
    expect(countWordsMixed(text)).toBe(5);
    expect(mergeStats(stats, analyzeText('甲'))).toMatchObject({ cjkChars: 4, total: 6 });
  });
  it('only celebrates upward first crossings and keeps persisted achievements through deletion and retyping', () => {
    const achieved = new Set([2]);
    expect(collectNewMilestones(1, 6, [2, 5, 5, 10], achieved)).toEqual([5]);
    expect(collectNewMilestones(6, 1, [2, 5], achieved)).toEqual([]);
    expect(collectNewMilestones(1, 6, [2, 5], achieved)).toEqual([]);
    expect(collectNewMilestones(20, 21, [2, 5, 10], achieved)).toEqual([]);
    expect(parseMilestoneTargets('5000，1000,1000')).toEqual([1000, 5000]);
    for (const bad of ['', '2oops', '1.2', '-1', '0', '3,', '9007199254740992'])
      expect(() => parseMilestoneTargets(bad)).toThrow();
    const targets = [10, 5];
    expect(milestoneMessage('章.md', targets, 11).message).toContain('5、10');
    expect(targets).toEqual([10, 5]);
  });
  it('uses the original Code status modes, units, speed conversion and tooltip', () => {
    const stats = analyzeText('你好 hello！');
    const values: Record<string, unknown> = { 'statusBar.mode': 'compact' };
    const config = { get: <T>(key: string, fallback?: T): T => (values[key] ?? fallback) as T };
    const snapshot = {
      filePath: 'chapter.md',
      fullStats: stats,
      displayTotal: stats.total,
      approxFlag: false,
      effectiveMillis: 60000,
      isIdle: true,
      currentSessionStart: 0,
      bucketSizeMs: 60000,
      timestamp: 180000,
      fsEntry: {
        totalMillis: 60000,
        charsAdded: 30,
        lastSeen: 1000,
        buckets: [{ start: 120000, end: 180000, charsAdded: 30 }],
        sessions: [{ start: 0, end: 60000 }],
      },
    };
    expect(formatWritingStatus(snapshot, config).text).toContain('总计 3字（词计）');
    values.primaryUnit = 'includePunct';
    expect(formatWritingStatus(snapshot, config).text).toContain('总计 8字（含标点）');
    values.primaryUnit = 'nonWSNoPunct';
    expect(formatWritingStatus(snapshot, config).text).toContain('总计 7字（不含标点）');
    values['statusBar.mode'] = 'semi';
    values['statusBar.speedUnit'] = 'cph';
    expect(formatWritingStatus(snapshot, config).text).toContain('1800 CPH');
    values['statusBar.mode'] = 'detailed';
    expect(formatWritingStatus(snapshot, config).tooltip).toContain('**会话数**：1');
  });
  it('supports standard MarkdownString chaining and keeps plain text and nested code fences literal', () => {
    const markdown = new MarkdownString('', true)
      .appendText('[正文](command:run)\n下一行')
      .appendMarkdown('**加粗**')
      .appendCodeblock('```\ntext', 'md');
    expect(markdown.value).toContain('\\[正文\\]\\(command:run\\)  \n下一行');
    expect(markdown.value).toContain('````md\n```\ntext\n````');
    expect(markdown.supportThemeIcons).toBe(true);
    expect(markdown.isTrusted).toBeUndefined();
  });
});
