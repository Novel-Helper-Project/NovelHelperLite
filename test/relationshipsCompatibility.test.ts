import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { GlobalRelationshipManager, RoleRelationshipGraphDataProvider } from '@anh/compat-core';
import { loadRoleLibrarySnapshot, parseRoleResource } from '../src/services/roleCompatibility';
import type { FsEntry } from '../src/services/filesystem';

let root: FsEntry;
beforeEach(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-relations-')) };
});
afterEach(async () => { vi.unstubAllGlobals(); await fs.rm(root.path!, { recursive: true, force: true }); });
async function write(relative: string, content: string) {
  const target = path.join(root.path!, relative);
  await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, content);
}
describe('Original Code relationship workspaces in Lite', () => {
  it('distinguishes named relationship JSON5 from role libraries', () => {
    for (const name of ['关系.json5', 'relationship.json5', 'all.rjson5', 'legacy.rjson']) {
      expect(parseRoleResource('[{from:"安娜",to:"贝拉"}]', name).kind).toBe('relationship');
      expect(parseRoleResource('[{from:"安娜",to:"贝拉"}]', name).roles).toEqual([]);
    }
  });
  it('reads both canvas and list tables plus original generated links without modifying any project bytes', async () => {
    const files = new Map([
      ['project-config.json5', '{resourceDiscovery:"explicit"}'],
      ['novel-helper/character-gallery.ojson5', '{roles:[{name:"安娜",uuid:"anna",type:"主角"},{name:"贝拉",uuid:"bella",type:"配角",parentRole:"安娜"},{name:"继承者",uuid:"heir",super:"贝拉"}]}'],
      ['novel-helper/nested/canvas.rjson5', '// canvas\r\n{nodes:[{id:"n1",text:"旧名",data:{text:"安娜",roleUuid:"anna"}},{id:"n2",text:"贝拉",data:{roleUuid:"bella"}}],lines:[{id:"line",from:"n1",to:"n2",text:"相识",data:{type:"朋友",strength:0,isDirectional:false}}],future:{n:Infinity}}'],
      ['novel-helper/关系.json5', '// list\n{relationships:[{from:"anna",to:"bella",type:"旅行",metadata:{future:[null,false]}}]}'],
    ]);
    for (const [relative, source] of files) await write(relative, source);
    const library = await loadRoleLibrarySnapshot(root);
    expect(library.issues).toEqual([]);
    expect(library.roles.map(role => role.name)).toEqual(['安娜', '贝拉', '继承者']);
    // Code's lineage merge also inherits Bella's containment parent onto the heir.
    expect(library.relationships).toHaveLength(5);
    expect(library.roles[0]).toMatchObject({ '关系-1（朋友）': '和:贝拉 + 相识', '关系-2（旅行）': '和:贝拉 + 旅行' });
    expect(library.roles[2]?.['关系-1（包含）']).toBe('和:安娜 + 包含');
    expect(library.relationships).toContainEqual(expect.objectContaining({
      sourceRole: '安娜', targetRole: '继承者', type: '包含',
    }));
    expect(library.relationships).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceRole: '安娜', targetRole: '贝拉', type: '朋友', metadata: expect.objectContaining({ sourceRoleUuid: 'anna', isDirectional: false, strength: 0 }) }),
      expect.objectContaining({ type: '旅行', metadata: expect.objectContaining({ future: [null, false] }) }),
      expect.objectContaining({ type: '包含', metadata: expect.objectContaining({ generatedBy: 'roleContainment' }) }),
      expect.objectContaining({ type: '继承', metadata: expect.objectContaining({ generatedBy: 'roleInheritance' }) }),
    ]));
    const manager = new GlobalRelationshipManager(); manager.addRelationships(library.relationships);
    const graph = new RoleRelationshipGraphDataProvider(library.roles, manager).getGraphData();
    expect(graph.stats.roleCount).toBe(3);
    expect(graph.stats.relationshipEdgeCount).toBe(5);
    for (const [relative, source] of files) expect(await fs.readFile(path.join(root.path!, relative), 'utf8')).toBe(source);
  });
  it('loads explicit external tables and reports malformed tables without losing valid roles or relationships', async () => {
    await write('project-config.json5', '{includes:["external/关系.rjson5"]}');
    await write('novel-helper/roles.ojson5', '[{name:"安娜",uuid:"anna"},{name:"贝拉",uuid:"bella"}]');
    await write('external/关系.rjson5', '[{from:"anna",to:"bella",label:"外部"}]');
    await write('novel-helper/broken.rjson5', '{not valid');
    await write('novel-helper/timeline.tjson5', '{events:[{name:"不应成为角色"}]}');
    await write('external/hidden.rjson5', '[{from:"anna",to:"bella",type:"未包含"}]');
    const result = await loadRoleLibrarySnapshot(root);
    expect(result.roles.map(role => role.name)).toEqual(['安娜', '贝拉']);
    expect(result.relationships).toHaveLength(1);
    expect(result.relationships[0]?.literalValue).toBe('外部');
    expect(result.issues).toEqual([expect.objectContaining({ path: 'novel-helper/broken.rjson5' })]);
  });
  it('does not retain relations after a table is removed or a different workspace is loaded', async () => {
    await write('novel-helper/roles.ojson5', '[{name:"安娜",uuid:"a"},{name:"贝拉",uuid:"b"}]');
    await write('novel-helper/table.rjson5', '[{from:"a",to:"b",type:"朋友"}]');
    const before = await loadRoleLibrarySnapshot(root);
    expect(before.relationships).toHaveLength(1);
    expect(before.roles[0]?.['关系-1（朋友）']).toBe('和:贝拉 + 朋友');
    await fs.unlink(path.join(root.path!, 'novel-helper/table.rjson5'));
    const after = await loadRoleLibrarySnapshot(root);
    expect(after.relationships).toHaveLength(0);
    expect(after.roles[0]?.['关系-1（朋友）']).toBeUndefined();
    await write('novel-helper/table.rjson5', '[{from:"a",to:"b",type:"朋友"}]');
    const other = { ...root, name: 'other', path: path.join(root.path!, 'other') };
    await fs.mkdir(other.path);
    expect((await loadRoleLibrarySnapshot(other)).relationships).toEqual([]);
    expect((await loadRoleLibrarySnapshot(root)).relationships).toHaveLength(1);
  });
});
