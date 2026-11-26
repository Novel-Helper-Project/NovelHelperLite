import { describe, expect, it } from 'vitest';
import {
  getGeneratedLookupKeyCandidates,
  applyGeneratedLookupKeys,
  mergeGeneratedCandidates,
} from '@anh/compat-core/role-lookup-generation';

describe('Code-owned lookup generation', () => {
  it('derives pinyin only from Han segments, deduplicating aliases and initials', () => {
    const candidates = getGeneratedLookupKeyCandidates(
      { name: '张三', aliases: ['张三', 'Alice张三サン', 'Alice'] },
      'pinyin',
    );
    expect(candidates.map((item) => item.value)).toEqual(['zhang san', 'zhangsan', 'zs']);
    expect(candidates.every((item) => item.detail.includes('张三'))).toBe(true);
    expect(getGeneratedLookupKeyCandidates({ name: 'Alice' }, 'pinyin')).toEqual([]);
    expect(getGeneratedLookupKeyCandidates({}, 'romanized')).toEqual([]);
  });
  it('keeps mixed-script hypotheses grouped and transliterates non-Chinese names', () => {
    const mixed = getGeneratedLookupKeyCandidates({ name: 'Alice张三サン' }, 'romanized');
    expect(mixed).toContainEqual(
      expect.objectContaining({ group: '混合文本 · 分段转写', value: 'alice zhang san san' }),
    );
    expect(mixed).toContainEqual(
      expect.objectContaining({ group: '混合文本 · 汉字段拼音', value: 'zhang san' }),
    );
    const kana = getGeneratedLookupKeyCandidates({ name: 'サクラ' }, 'romanized');
    expect(kana).toContainEqual(
      expect.objectContaining({ group: '日语假名转写', value: 'sakura' }),
    );
    expect(
      getGeneratedLookupKeyCandidates({ name: 'Алексей' }, 'romanized').some(
        (item) => item.value === 'aleksey',
      ),
    ).toBe(true);
    const candidate = { group: 'A', value: 'same', label: 'first', detail: '' };
    expect(
      mergeGeneratedCandidates([candidate, candidate, { ...candidate, group: 'B' }]),
    ).toHaveLength(2);
  });
  it('honors explicit original settings and retains existing key spelling', () => {
    const role = { name: '张三', lookupKeys_pinyin: ['Custom', 'ZHANG SAN'] };
    expect(applyGeneratedLookupKeys(role, { pinyin: false, romanized: false })).toBe(role);
    expect(role).not.toHaveProperty('lookupKeys_romanized');
    applyGeneratedLookupKeys(role, { pinyin: true, romanized: false });
    expect(role.lookupKeys_pinyin).toEqual(['Custom', 'ZHANG SAN', 'zhangsan', 'zs']);
  });
});
