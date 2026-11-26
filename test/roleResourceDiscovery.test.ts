import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { FsEntry } from '../src/services/filesystem/types';
import { readRoleResources } from '../src/services/roleResourceDiscovery';
import { loadRoleLibrarySnapshot } from '../src/services/roleCompatibility';
import { getCodeProjectStatus } from '../src/services/projectCompatibility';
import { collectRoleHighlightCandidates } from '../src/services/roleHighlightCore';
import { codeConfiguration, ConfigurationTarget } from '../src/services/codeConfiguration';

let root: FsEntry;
beforeEach(async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
  });
  root = { kind: 'directory', name: 'book', path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-role-contract-')) };
});
afterEach(async () => {
  await codeConfiguration.getConfiguration('AndreaNovelHelper', { root: null })
    .update('lookupKeys.autoGeneratePinyin', undefined, ConfigurationTarget.Global);
  vi.unstubAllGlobals();
  await fs.rm(root.path!, { recursive: true, force: true });
});
async function write(relative: string, content: string) {
  const target = path.join(root.path!, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}
const names = async () => (await readRoleResources(root)).files.map(file => `${file.path}:${file.type}`).sort();

describe('Code resource contracts on an actual filesystem', () => {
  it('generates lookup keys before merging and after inheritance without modifying any library format', async () => {
    await write('.vscode/settings.json', '{"AndreaNovelHelper.lookupKeys.autoGeneratePinyin":true,"AndreaNovelHelper.lookupKeys.autoGenerateRomanized":true}');
    const source = '// retain\r\n{roles:[{name:"张三",uuid:"same",lookupKeys_pinyin:["Custom"],future:Infinity},{name:"李四",uuid:"same"},{name:"继承者",super:"张三"}]}\r\n';
    await write('novel-helper/roles.ojson5', source);
    const extras = new Map([
      ['novel-helper/characters.md', '# 王五\n\n## 类型\n配角\n'],
      ['novel-helper/characters.csv', 'name,type,uuid\n赵六,角色,csv-role'],
      ['novel-helper/characters.toml', '[[roles]]\nname="孙七"\ntype="角色"\nuuid="toml-role"\n'],
      ['novel-helper/characters.txt', '周八\n'],
    ]);
    for (const [path, text] of extras) await write(path, text);
    const { roles } = await loadRoleLibrarySnapshot(root);
    const merged = roles.find(role => role.uuid === 'same')!;
    expect(merged.lookupKeys_pinyin).toEqual(expect.arrayContaining(['Custom', 'zhangsan']));
    // Code's merger retains the base role's populated lookup arrays.
    expect(merged.lookupKeys_pinyin).not.toContain('lisi');
    expect(roles.find(role => role.name === '继承者')?.lookupKeys_pinyin).toContain('jichengzhe');
    for (const [name, key] of [['王五', 'wangwu'], ['赵六', 'zhaoliu'], ['孙七', 'sunqi'], ['周八', 'zhouba']]) {
      expect(roles.find(role => role.name === name)?.lookupKeys_pinyin).toContain(key);
    }
    expect(roles.some(role => role.lookupKeys_romanized?.length)).toBe(true);
    expect(await fs.readFile(path.join(root.path!, 'novel-helper/roles.ojson5'), 'utf8')).toBe(source);
    for (const [relative, text] of extras) expect(await fs.readFile(path.join(root.path!, relative), 'utf8')).toBe(text);
  });
  it('uses the device user setting while allowing another workspace to explicitly disable generation', async () => {
    await codeConfiguration.getConfiguration('AndreaNovelHelper', { root: null })
      .update('lookupKeys.autoGeneratePinyin', true, ConfigurationTarget.Global);
    await write('novel-helper/roles.ojson5', '[{name:"张三"}]');
    expect((await loadRoleLibrarySnapshot(root)).roles[0]?.lookupKeys_pinyin).toContain('zhangsan');
    await write('.vscode/settings.json', '{"AndreaNovelHelper.lookupKeys.autoGeneratePinyin":false}');
    expect((await loadRoleLibrarySnapshot(root)).roles[0]?.lookupKeys_pinyin).toBeUndefined();
    expect(await fs.readFile(path.join(root.path!, 'novel-helper/roles.ojson5'), 'utf8')).toBe('[{name:"张三"}]');
  });
  it('recognizes an includes-only workspace and respects recursive, excludes, kind and root boundaries', async () => {
    await write('anhproject.md', '# 小说\n## UUID\nstable-book\n');
    await write('project-config.json5', `{
      resourceDiscovery: 'explicit',
      includes: [{path:'cast',recursive:false}, {path:'outline/**/*.md',kind:'vocabulary'},
        {path:'root.md',kind:'sensitive'}, '.', '../outside.md'], excludes:['outline/draft/**'],
    }`);
    for (const file of ['cast/direct.md', 'cast/nested/deep.md', 'outline/a.md', 'outline/draft/hidden.md', 'root.md', 'loose.ojson5']) {
      await write(file, '# 某角色\n\n## 类型\n角色\n');
    }
    expect(await names()).toEqual(['cast/direct.md:角色', 'outline/a.md:词汇', 'root.md:敏感词']);
    expect((await getCodeProjectStatus(root)).initialized).toBe(true);
  });

  it('keeps marker discovery opt-in and honors .anh-ignore without hiding explicitly included files', async () => {
    await write('project-config.json5', `{ includes:['blocked/roles.ojson5'] }`);
    await write('marked/__init__.ojson5', '{}');
    await write('marked/roles.ojson5', '[]');
    await write('unmarked/roles.ojson5', '[]');
    await write('blocked/.anh-ignore', '');
    await write('blocked/__init__.ojson5', '{}');
    await write('blocked/roles.ojson5', '[]');
    await write('blocked/other-role.md', '# 隐藏');
    expect(await names()).toEqual(['blocked/roles.ojson5:角色', 'marked/roles.ojson5:角色']);
  });

  it('uses Code external marker keywords, legacy autoDiscovery and Markdown marker settings', async () => {
    await write('project-config.json5', `{ autoDiscovery:true }`);
    await write('.vscode/settings.json', `{
      'AndreaNovelHelper.externalFolder.markerKeywords':['特殊标记'],
      'AndreaNovelHelper.externalFolder.enableMdLibraryNameMarkers':false,
    }`);
    await write('external/特殊标记.txt', '');
    await write('external/custom.csv', 'name,type\n阿宁,主角');
    await write('disabled/hero_character.md', '这不是角色文档');
    const result = await readRoleResources(root);
    expect(result.externalFolders).toContain('external');
    // Disabling the extra Markdown marker does not disable Code's independent role-name detector.
    expect(result.externalFolders).toContain('disabled');
    expect(result.files.map(file => file.path)).toContain('external/custom.csv');
  });

  it('loads complex roles and bound/custom lookup keys while isolating a broken resource without rewriting originals', async () => {
    await write('project-config.json5', `{resourceDiscovery:'explicit', includes:['设定/*.ojson5'], extendedLookupKeyPrefixes:['refkeys']}`);
    const original = `{
      roles: [{ name:'家族', uuid:'family', 子角色列表:{ 阿宁:{uuid:'child',aliases:'小宁,阿宁',refkeys:['AN']}} },
        {name:'基础',uuid:'base',color:'#fff',description:'基础描述'},
        {name:'继承者',super:'基础'}, {name:'派生者',derivedFrom:'基础'},
        {name:'显式派生',derivedFrom:'基础',inherit:true}, {name:'组合者',includes:'基础'}],
      unknown: 'preserved',
    }`;
    await write('设定/角色.ojson5', original);
    await write('设定/broken.ojson5', '{nope:');
    await write('novel-helper/.anh-fsdb/tag-role-bindings.json', JSON.stringify({ version:1,
      bindings: { child: { tag:'#阿宁', roleUuid:'child' }, base: {tag:'#基础',roleUuid:'base'} } }));
    const { roles, issues } = await loadRoleLibrarySnapshot(root);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe('设定/broken.ojson5');
    expect(roles.find(role => role.name === '阿宁')).toMatchObject({ parentRole:'家族', parentRoleUuid:'family', aliases:['小宁','阿宁'] });
    expect(roles.find(role => role.name === '继承者')?.color).toBe('#fff');
    expect(roles.find(role => role.name === '继承者')?.lookupKeys_boundTags).toBeUndefined();
    expect(roles.find(role => role.name === '派生者')?.color).toBeUndefined();
    expect(roles.find(role => role.name === '显式派生')?.color).toBe('#fff');
    expect(roles.find(role => role.name === '组合者')?.color).toBeUndefined();
    expect(collectRoleHighlightCandidates('AN #阿宁', roles, {enableWordSegmentFilter:false})
      .filter(hit => hit.matchSource === 'lookup').map(hit => hit.pattern)).toEqual(['AN','#阿宁']);
    expect(await fs.readFile(path.join(root.path!, '设定/角色.ojson5'), 'utf8')).toBe(original);
  });
});
