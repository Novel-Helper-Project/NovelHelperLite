import { describe, expect, it } from 'vitest';
import {
  getRoleLookupKeys,
  mergeAndResolveRoles,
  parseRoleResource,
} from '../src/services/roleCompatibility';

describe('Code role resource compatibility', () => {
  it('reads array, wrapped, object-map and single-role JSON5 shapes', () => {
    expect(parseRoleResource(`[{ name: '灵梦', type: '主角' }]`, 'roles.ojson5').roles[0]?.name).toBe('灵梦');
    expect(parseRoleResource(`{ roles: [{ name: '魔理沙' }] }`, 'roles.json5').roles[0]?.name).toBe('魔理沙');
    expect(parseRoleResource(`{ 咲夜: { type: '配角', future: 1 } }`, 'roles.ojson5').roles[0]).toMatchObject({ name: '咲夜', future: 1 });
    expect(parseRoleResource(`{ name: '妖梦', aliases: '半灵,庭师' }`, 'one.ojson').roles[0]?.aliases).toEqual(['半灵', '庭师']);
  });

  it('keeps relationship and timeline formats out of role loading', () => {
    expect(parseRoleResource(`{ relationships: [] }`, 'links.rjson5').kind).toBe('relationship');
    expect(parseRoleResource(`{ events: [] }`, 'plot.tjson5').kind).toBe('timeline');
  });

  it('reads Markdown fields, lookup families and unknown fields', () => {
    const [role] = parseRoleResource(`# 博丽灵梦\n\n## 类型\n主角\n\n## 别名\n- 灵梦\n- 红白\n\n## lookupKeys_pinyin\nbolilingmeng\n\n## 自定义字段\n保留`, 'character-gallery.md').roles;
    expect(role).toMatchObject({ name: '博丽灵梦', type: '主角', aliases: ['灵梦', '红白'], 自定义字段: '保留' });
    expect(role && getRoleLookupKeys(role)).toEqual(['bolilingmeng']);
    expect(parseRoleResource('# Alice\n\n## type\nprotagonist\n\n## description\nkept', 'character-gallery.md').roles[0]).toMatchObject({ name: 'Alice', type: 'protagonist', description: 'kept' });
  });

  it('reads quoted CSV, TSV and semicolon role tables', () => {
    const csv = parseRoleResource('名称,类型,别名,自定义\n"爱丽丝","配角","七色,人偶师",保留', 'roles.csv');
    expect(csv.roles[0]).toMatchObject({ name: '爱丽丝', type: '配角', aliases: ['七色', '人偶师'], 自定义: '保留' });
    expect(parseRoleResource('name\ttype\n琪露诺\t配角', 'roles.tsv').roles[0]?.name).toBe('琪露诺');
    expect(parseRoleResource('name;type\n早苗;主角', 'roles.csv').roles[0]?.name).toBe('早苗');
  });

  it('reads TOML arrays and resolves UUID merge plus inheritance', () => {
    const toml = parseRoleResource('[[roles]]\nname = "蕾米莉亚"\ntype = "主角"\naliases = ["大小姐", "红魔"]', 'roles.toml');
    expect(toml.roles[0]?.aliases).toEqual(['大小姐', '红魔']);
    const roles = mergeAndResolveRoles([
      { name: '基础', type: '角色', uuid: 'same', color: '#fff', custom: 1 },
      { name: '别称', type: '角色', uuid: 'same', aliases: ['另一个'] },
      { name: '子代', type: '角色', extends: { uuid: 'same' }, description: '自己的描述' },
    ]);
    expect(roles[0]).toMatchObject({ name: '基础', aliases: ['另一个'], custom: 1 });
    expect(roles[1]).toMatchObject({ name: '子代', color: '#fff', description: '自己的描述', custom: 1 });
  });
});
