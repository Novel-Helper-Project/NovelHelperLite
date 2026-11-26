import { describe, expect, it, vi } from 'vitest';
import { NameGeneratorService } from '@anh/compat-core/name-generator';
import {
  buildGeneratedRoleCard,
  normalizeRoleGenerationOptions,
} from '@anh/compat-core/generated-roles';
import { loadFakerLocale } from '../../andrea-novel-helper/src/compat-core/nameGeneratorLocales';

describe('Original Code name generation core', () => {
  it('lazily loads the requested locale and counts each emitted name exactly once', async () => {
    const load = vi.fn((locale: string) => {
      expect(locale).toBeTypeOf('string');
      return Promise.resolve({
        faker: { person: { firstName: () => '名', lastName: () => '姓' } },
      });
    });
    const service = new NameGeneratorService('zh-cn', load);
    expect(load).not.toHaveBeenCalled();
    expect(service.getSupportedCultures().find((item) => item.code === 'ja')?.displayName).toBe(
      '日语',
    );
    const names = await service.generateNames({ culture: 'zh_CN', gender: 'female', count: 5 });
    expect(names).toHaveLength(5);
    expect(names.every((name) => name.fullName === '姓名' && name.gender === 'female')).toBe(true);
    expect(service.getStats()).toMatchObject({
      totalGenerated: 5,
      byCulture: { zh_CN: 5 },
      byGender: { female: 5 },
    });
    const japanese = await service.generateNames({ culture: 'ja', count: 1 });
    expect(japanese[0]).toMatchObject({ fullName: '姓名', alternativeFullName: '姓 名' });
    expect(load.mock.calls.map((call) => call[0])).toContain('ja');
    service.resetStats();
    expect(service.getStats().totalGenerated).toBe(0);
  });
  it('uses the original fantasy syllables without a dictionary and the documented default Chinese locale', async () => {
    const load = vi.fn((locale: string) => {
      expect(locale).toBe('zh_CN');
      return Promise.resolve({
        faker: { person: { firstName: () => '三', lastName: () => '张' } },
      });
    });
    const service = new NameGeneratorService('en', load);
    const fantasy = await service.generateNames({
      culture: 'fantasy',
      style: 'high-fantasy',
      count: 4,
    });
    expect(fantasy).toHaveLength(4);
    expect(fantasy.every((name) => name.culture === 'fantasy' && name.fullName.length)).toBe(true);
    expect(load).not.toHaveBeenCalled();
    expect((await service.generateNames())[0]).toMatchObject({
      fullName: '张三',
      culture: 'zh_CN',
    });
  });
  it('loads real Chinese, Japanese and European Faker data through the shared literal import table', async () => {
    const service = new NameGeneratorService('en', loadFakerLocale);
    for (const culture of ['zh_CN', 'ja', 'en_US', 'fr', 'ru']) {
      const names = await service.generateNames({ culture, count: 2, gender: 'female' });
      expect(names).toHaveLength(2);
      expect(names.every((name) => name.fullName && name.origin === `Faker (${culture})`)).toBe(
        true,
      );
      if (culture === 'zh_CN')
        expect(names.every((name) => /\p{Script=Han}/u.test(name.fullName))).toBe(true);
      if (culture === 'ja')
        expect(names.every((name) => name.alternativeFullName?.includes(' '))).toBe(true);
    }
    expect(service.getStats().totalGenerated).toBe(10);
  });
  it('uses the original role fields, name identity input and spelling keys in both hosts', () => {
    const options = normalizeRoleGenerationOptions({
      count: Infinity,
      gender: 'invalid',
      color: ' #f00 ',
      affiliation: ' 阵营 ',
    });
    expect(options).toMatchObject({ count: 5, gender: 'any', color: '#f00', affiliation: '阵营' });
    expect(normalizeRoleGenerationOptions({ count: 200.5 }).count).toBe(20);
    const card = buildGeneratedRoleCard(
      {
        fullName: 'Éva Smith',
        firstName: 'Éva',
        lastName: 'Smith',
        culture: 'en_US',
        gender: 'female',
        style: 'modern',
        origin: 'Faker (en_US)',
        original: 'Éva',
        translation: 'Éva Smith',
      },
      options,
      'same-name-hash',
    );
    expect(card.base).toMatchObject({
      uuid: 'same-name-hash',
      name: 'Éva Smith',
      type: '配角',
      affiliation: '阵营',
      color: '#f00',
      aliases: ['Éva'],
    });
    expect(card.base.lookupKeys_spelling).toContain('evasmith');
    expect(card.base.lookupKeys_romanized).toEqual(card.base.lookupKeys_spelling);
    expect(card.custom).toMatchObject({
      generation_culture: 'en_US',
      generation_origin: 'Faker (en_US)',
    });
  });
});
