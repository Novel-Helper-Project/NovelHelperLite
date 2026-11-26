import { describe, expect, it } from 'vitest';
import { collectRoleHighlightCandidates, resolveRoleHighlightSegments } from '../src/services/roleHighlightCore';
import type { Role } from '../src/services/roleCompatibility';

describe('Code role highlight compatibility', () => {
  it('matches names, aliases, fixes and lookup keys with Aho-Corasick', () => {
    const role: Role = { name: '博丽灵梦', type: '主角', aliases: ['灵梦'], fixes: ['博麗靈夢'], lookupKeys_pinyin: ['bolilingmeng'], wordSegmentFilter: false };
    const text = '博丽灵梦、灵梦、博麗靈夢、bolilingmeng';
    expect(collectRoleHighlightCandidates(text, [role]).map((item) => text.slice(item.start, item.end))).toEqual(['博丽灵梦', '灵梦', '灵梦', '博麗靈夢', 'bolilingmeng']);
  });

  it('maps NFC matches back to original UTF-16 offsets', () => {
    const text = 'x e\u0301 y';
    const [candidate] = collectRoleHighlightCandidates(text, [{ name: 'é', type: '角色', wordSegmentFilter: false }]);
    expect(candidate && text.slice(candidate.start, candidate.end)).toBe('e\u0301');
  });

  it('uses Code short-word segment filtering semantics', () => {
    const text = '森林里有林。';
    const matches = collectRoleHighlightCandidates(text, [{ name: '林', type: '角色' }]);
    expect(matches.map((item) => text.slice(item.start, item.end))).toEqual(['林']);
  });

  it('prefers priority and then the longer literal candidate', () => {
    const roles: Role[] = [
      { name: '灵梦', type: '角色', priority: 2, wordSegmentFilter: false },
      { name: '博丽灵梦', type: '角色', priority: 2, wordSegmentFilter: false },
      { name: '博丽', type: '角色', priority: 1, wordSegmentFilter: false },
    ];
    expect(resolveRoleHighlightSegments('博丽灵梦', roles).map((item) => [item.start, item.end, item.foreground?.name])).toEqual([[0, 2, '博丽'], [2, 4, '灵梦']]);
  });

  it('resolves foreground and background independently', () => {
    const roles: Role[] = [
      { name: '博丽灵梦', type: '主角', priority: 2, backgroundColor: '#eee', wordSegmentFilter: false },
      { name: '灵梦', type: '敏感词', priority: 1, backgroundColor: '#f00', wordSegmentFilter: false },
    ];
    expect(resolveRoleHighlightSegments('博丽灵梦', roles).map((item) => [item.start, item.end, item.foreground?.name, item.background?.name])).toEqual([[0, 2, undefined, '博丽灵梦'], [2, 4, '灵梦', '灵梦']]);
  });

  it('keeps role source metadata out of matching decisions', () => {
    const role: Role = {
      name: '示例人物',
      type: '主角',
      color: '#ff1e40',
      sourcePath: '/novel-helper/character-gallery.md',
    };
    expect(resolveRoleHighlightSegments('# 示例人物', [role])).toMatchObject([
      { start: 2, end: 6, foreground: role },
    ]);
  });
});
