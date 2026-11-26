import { describe, expect, it } from 'vitest';
import {
  GlobalRelationshipManager, createRoleRelationshipEnhancer, createRelationshipQueryService,
  buildRoleMarkdownContent, type Role, type RoleRelationship,
} from '@anh/compat-core';

function fixture() {
  const roles: Role[] = [{ name: '安娜', uuid: 'a', type: '主角' }, { name: '贝拉', uuid: 'b', type: '配角' },
    { name: '路人', type: '角色', 关系设定: '作者原字段' }];
  const manager = new GlobalRelationshipManager();
  for (const role of roles) if (role.uuid) manager.setRoleMapping(role.uuid, role.name);
  const add = (changes: Partial<RoleRelationship> = {}) => manager.addRelationship({
    sourceRole: '安娜', targetRole: '贝拉', type: '朋友', literalValue: '共同旅行',
    metadata: { sourceRoleUuid: 'a', targetRoleUuid: 'b' }, ...changes,
  });
  return { roles, manager, add, enhancer: createRoleRelationshipEnhancer(manager) };
}

describe('Code relationship enhancement and queries', () => {
  it('keeps original numbered properties, endpoint direction, parallel order and Markdown display', () => {
    const { roles, add, enhancer } = fixture();
    add(); add({ type: '盟友', literalValue: '互相守护' });
    expect(enhancer.enhanceAllRolesWithRelationships(roles)).toEqual({ totalRoles: 3, enhancedRoles: 2, totalRelationshipProperties: 4 });
    expect(roles[0]).toMatchObject({ '关系-1（朋友）': '和:贝拉 + 共同旅行', '关系-2（盟友）': '和:贝拉 + 互相守护' });
    expect(roles[1]).toMatchObject({ '关系-1（朋友）': '和:安娜 + 共同旅行', '关系-2（盟友）': '和:安娜 + 互相守护' });
    expect(roles[2]).toEqual({ name: '路人', type: '角色', 关系设定: '作者原字段' });
    expect(buildRoleMarkdownContent(roles[0]!)).toContain('**关系-1（朋友）**: 和:贝拉 + 共同旅行');
  });

  it('uses metadata UUID before duplicate names and falls back to mapped names for legacy edges', () => {
    const { roles, manager, add, enhancer } = fixture();
    manager.setRoleMapping('duplicate', '安娜');
    roles.push({ name: '安娜', uuid: 'duplicate', type: '角色' });
    add();
    add({ type: '旧格式', metadata: {} });
    enhancer.enhanceAllRolesWithRelationships(roles);
    expect(roles[0]?.['关系-1（朋友）']).toBe('和:贝拉 + 共同旅行');
    expect(roles[0]?.['关系-2（旧格式）']).toBeUndefined();
    expect(roles[3]?.['关系-1（旧格式）']).toBe('和:贝拉 + 共同旅行');
    expect(roles[3]?.['关系-1（朋友）']).toBeUndefined();
  });

  it('honors original prefix, literal and connector options and retains the legacy grouped API', () => {
    const { roles, add, enhancer } = fixture(); add();
    enhancer.enhanceAllRolesWithRelationships(roles, { keyPrefix: '社交', includeLiteralValue: false });
    expect(roles[0]?.['社交-1（朋友）']).toBe('和:贝拉');
    enhancer.enhanceAllRolesWithRelationships(roles, { relationshipConnector: '/' });
    expect(roles[0]?.['社交-1（朋友）']).toBeUndefined();
    expect(roles[0]?.['关系-1（朋友）']).toBe('和:贝拉 / 共同旅行');
    expect(enhancer.generateRelationshipProperties(roles[0]!, { includeType: false, valueSeparator: '=', relationshipConnector: '/' }))
      .toEqual({ '关系 = 关系对象角色（贝拉） / 共同旅行)': '关系对象角色（贝拉） / 共同旅行' });
    expect(enhancer.generateRelationshipProperties(roles[2]!)).toEqual({});
  });

  it('rebuilds after rename, removed relationships and a removed UUID without leaving stale properties', () => {
    const { roles, manager, add, enhancer } = fixture(); const id = add();
    enhancer.enhanceAllRolesWithRelationships(roles);
    enhancer.enhanceAllRolesWithRelationships(roles);
    expect(Object.keys(roles[0]!).filter(key => key.startsWith('关系-'))).toHaveLength(1);
    manager.removeRelationship(id);
    add({ type: '旅伴', targetRole: '新名字' });
    manager.setRoleMapping('b', '新名字'); roles[1]!.name = '新名字';
    enhancer.enhanceAllRolesWithRelationships(roles);
    expect(roles[0]?.['关系-1（朋友）']).toBeUndefined();
    expect(roles[0]?.['关系-1（旅伴）']).toBe('和:新名字 + 共同旅行');
    delete roles[0]!.uuid;
    manager.clear(); enhancer.enhanceAllRolesWithRelationships(roles);
    expect(Object.keys(roles[0]!).filter(key => key.startsWith('关系-'))).toEqual([]);
    expect(Object.keys(roles[1]!).filter(key => key.startsWith('关系-'))).toEqual([]);
  });

  it('cleans only generated properties and restores original values that collided with derived keys', () => {
    const { roles, add, enhancer } = fixture();
    const authored = { future: [null, false, 0] };
    roles[0]!['关系-1（朋友）'] = authored; roles[0]!.关系备注 = '作者笔记'; add();
    const original = Object.getOwnPropertyDescriptor(roles[0]!, '关系-1（朋友）');
    enhancer.enhanceAllRolesWithRelationships(roles);
    expect(roles[0]?.['关系-1（朋友）']).toBe('和:贝拉 + 共同旅行');
    enhancer.clearRelationshipProperties(roles);
    expect(Object.getOwnPropertyDescriptor(roles[0]!, '关系-1（朋友）')).toEqual(original);
    expect(roles[0]?.['关系-1（朋友）']).toBe(authored);
    expect(roles[0]?.关系备注).toBe('作者笔记');
    expect(roles[2]?.关系设定).toBe('作者原字段');
    expect(roles[1]?.['关系-1（朋友）']).toBeUndefined();
  });

  it('preserves later host edits and isolates simultaneous workspace ownership', () => {
    const first = fixture(), second = fixture(); first.add();
    first.enhancer.enhanceAllRolesWithRelationships(first.roles);
    second.enhancer.enhanceAllRolesWithRelationships(second.roles);
    expect(second.roles[0]?.['关系-1（朋友）']).toBeUndefined();
    second.enhancer.clearRelationshipProperties(first.roles);
    expect(first.roles[0]?.['关系-1（朋友）']).toBe('和:贝拉 + 共同旅行');
    first.roles[0]!['关系-1（朋友）'] = '用户后来修改';
    first.enhancer.clearRelationshipProperties(first.roles);
    expect(first.roles[0]?.['关系-1（朋友）']).toBe('用户后来修改');
    expect(second.manager.getAllRelationships()).toEqual([]);
  });

  it('queries source/target UUIDs, names and types with fresh role sources and detached aliases', () => {
    const { roles, manager, add } = fixture(); add();
    const query = createRelationshipQueryService(manager, () => roles);
    const byName = query.queryByRoleName;
    expect(byName('安娜')?.statistics).toEqual({ totalCount: 1, asSourceCount: 1, asTargetCount: 0, relationshipTypes: ['朋友'] });
    expect(query.queryByRoleUuid('b').asTarget).toHaveLength(1);
    expect(query.getRelationshipsBetweenUuids('b', 'a')).toHaveLength(1);
    expect(query.queryByRelationshipType('朋友')).toHaveLength(1);
    expect(query.getAllRelationshipTypes()).toEqual(['朋友']);
    expect(query.isValidRoleUuid('a')).toBe(true); expect(query.isValidRoleUuid('absent')).toBe(false);
    roles[0]!.name = '新名字';
    expect(byName('安娜')).toBeNull(); expect(byName('新名字')?.roleUuid).toBe('a');
    expect(byName('路人')).toBeNull(); expect(query.queryByRoleUuid('missing').allRelationships).toEqual([]);
  });

  it('preserves original statistics, case insensitive search and bounded cyclic network queries', () => {
    const { roles, manager, add } = fixture(); add();
    roles.push({ name: 'Carol', uuid: 'c', type: '角色' }); manager.setRoleMapping('c', 'Carol');
    add({ sourceRole: '贝拉', targetRole: 'Carol', type: '师生', literalValue: 'MAGIC', metadata: { sourceRoleUuid: 'b', targetRoleUuid: 'c' } });
    add({ sourceRole: 'Carol', targetRole: '安娜', type: '盟友', metadata: { sourceRoleUuid: 'c', targetRoleUuid: 'a' } });
    const query = createRelationshipQueryService(manager, () => roles);
    expect(query.searchRelationships('magic')).toHaveLength(1);
    expect(query.searchRelationships('朋友')).toHaveLength(1);
    expect(query.getRelationshipStatistics()).toMatchObject({ totalRelationships: 3, totalRoles: 3, relationshipsByType: { 朋友: 1, 师生: 1, 盟友: 1 } });
    expect(query.getRelationshipNetwork('a', 0).nodes).toEqual([{ uuid: 'a', name: '安娜', depth: 0 }]);
    const network = query.getRelationshipNetwork('a', 2);
    expect(new Set(network.nodes.map(node => node.uuid))).toEqual(new Set(['a', 'b', 'c']));
    expect(network.relationships).toHaveLength(3);
    expect(query.getRelationshipNetwork('missing').nodes).toEqual([]);
  });
});
