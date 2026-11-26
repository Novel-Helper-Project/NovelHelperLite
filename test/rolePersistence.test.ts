import { describe, expect, it } from 'vitest';
import JSON5 from 'json5';
import { appendRoleToText, includeCreatedRoleFile } from '@anh/compat-core/role-creation';
import { updateRoleUuidText } from '@anh/compat-core/role-uuid-text';
import { parseJsonRoleData } from '../../andrea-novel-helper/src/compat-core/jsonRoleParser';

const role = { name: '新角色', type: '角色', uuid: 'new' };
describe('Shared JSON5 role persistence', () => {
  it('writes UUIDs by the original loader identity across dictionary scalars and nested name fallback', () => {
    const source = '\uFEFF// 📝 Code 与手机\r\n{安娜:\'不是"角色名\',旁注:"安娜",父:{子角色列表:{小宁:{na\\u006de:"",data:0x0F}}},constructor:{name:"保留"}}\r\n';
    const updated = updateRoleUuidText(source, 'roles.ojson5', [
      { name: '安娜', type: '角色', uuid: 'anna' }, { name: '小宁', type: '角色', uuid: 'ning' },
    ]);
    const roles = parseJsonRoleData(JSON5.parse(updated), '角色');
    expect(roles.map(role => [role.name, role.uuid])).toEqual([
      ['安娜', 'anna'], ['旁注', undefined], ['父', undefined], ['小宁', 'ning'], ['保留', undefined],
    ]);
    expect(updated).toContain('旁注:"安娜"'); expect(updated).toContain('na\\u006de:""');
    expect(updated).toContain('data:0x0F'); expect(updated).toContain('constructor:{name:"保留"}');
    expect(updated.startsWith('\uFEFF// 📝 Code 与手机\r\n')).toBe(true); expect(updated.endsWith('\r\n')).toBe(true);
    expect(source).not.toContain('uuid:');
  });
  it('appends to original containers without rewriting special numbers or comments', () => {
    const record =
      '{name:"旧角色",type:"角色", uuid:"old", /* field */ data:[Infinity,NaN,-0,0xFF,1e3,null]}';
    for (const body of [
      `[${record}]`,
      `{roles:[${record}], version:0xAB}`,
      `{characters:[${record}]}`,
      `{旧角色:${record}}`,
      record,
    ]) {
      const source = `\uFEFF// keep\r\n${body}\r\n`;
      const updated = appendRoleToText(source, 'roles.ojson5', role);
      const parsed = JSON5.parse(updated.replace(/^\uFEFF/, ''));
      expect(updated).toContain(record);
      expect(
        updated.startsWith('\uFEFF// keep\r\n') || updated.startsWith('\uFEFF[\r\n// keep\r\n'),
      ).toBe(true);
      const original = Array.isArray(parsed)
        ? parsed[0]
        : (parsed.roles?.[0] ?? parsed.characters?.[0] ?? parsed.旧角色);
      expect(original.data).toEqual([Infinity, NaN, -0, 255, 1000, null]);
      expect(updated).toContain('new');
    }
  });
  it('inserts a resource declaration before auto rules, preserving future values', () => {
    const source =
      '\uFEFF// keep\r\n{future:[NaN,Infinity,-0,0xCA], includes:[/* keep rule */{path:"novel-helper",kind:"auto",custom:NaN}]}\r\n';
    const updated = includeCreatedRoleFile(source, 'novel-helper/角色.json5');
    expect(updated).toContain('future:[NaN,Infinity,-0,0xCA]');
    expect(updated).toContain('/* keep rule */');
    const data = JSON5.parse(updated.replace(/^\uFEFF/, ''));
    expect(data.includes.map((item: { kind: string }) => item.kind)).toEqual(['role', 'auto']);
    expect(Number.isNaN(data.includes[1].custom)).toBe(true);
    expect(includeCreatedRoleFile(updated, 'novel-helper/角色.json5')).toBe(updated);
  });
  it('writes UUIDs inside nested original nodes without materializing or corrupting other fields', () => {
    const source =
      '\uFEFF// keep\r\n{characters:[{name:"父", children:[{name:"子", /* keep child */ future:[Infinity,NaN,-0,0xDD]}]}],v:1e3}\r\n';
    const updated = updateRoleUuidText(source, 'roles.json5', [
      { name: '子', uuid: 'child', type: '角色' },
    ]);
    expect(updated).toContain('/* keep child */');
    expect(updated).toContain('future:[Infinity,NaN,-0,0xDD]');
    expect(updated).toContain('v:1e3');
    expect(updated.startsWith('\uFEFF// keep\r\n')).toBe(true);
    const data = JSON5.parse(updated.replace(/^\uFEFF/, ''));
    expect(data.characters[0].children[0].uuid).toBe('child');
    expect(data.characters[0]).not.toHaveProperty('uuid');
    expect(
      updateRoleUuidText(updated, 'roles.json5', [{ name: '子', uuid: 'child', type: '角色' }]),
    ).toBe(updated);
  });
});
