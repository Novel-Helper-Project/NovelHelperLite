import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  parseProjectJson5Text, createDefaultProjectJson5Config, normalizeProjectDefaultLookupKeys,
  resolveProjectDefaultLookupKeys, setExtendedLookupKeyPrefixes,
} from '@anh/compat-core';
import { parseProjectJson5, renderProjectJson5 } from '../src/services/projectCompatibility';
import { readRoleResources } from '../src/services/roleResourceDiscovery';
import {
  getProjectJson5Config, clearProjectJson5ConfigCache, getProjectDefaultRoleLookupKeys,
  getProjectLibraryTarget, applyProjectRoleLookupDefaults,
} from '../../andrea-novel-helper/src/projectConfig/projectJson5Config';
import { clearAllProjectConfigCaches, getProjectKeywordConfig } from '../../andrea-novel-helper/src/projectConfig/projectKeywordConfig';

const state = vi.hoisted(() => ({ root: '', base: '', settings: new Map<string, unknown>() }));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Uri: URI, workspace: {
    get workspaceFolders() { return [{ uri: URI.file(state.root) }]; },
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => state.settings.get(key) ?? fallback }),
  } };
});
vi.mock('src/services/filesystem', async () => ({ default: {
  ...await import('../src/services/filesystem/adapters/node'), getPlatform: () => 'node',
} }));

beforeEach(async () => {
  state.base = state.root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-project-json5-'));
  state.settings.clear(); setExtendedLookupKeyPrefixes([]); clearAllProjectConfigCaches();
});
afterEach(async () => { clearAllProjectConfigCaches(); setExtendedLookupKeyPrefixes([]); await fs.rm(state.base, { recursive: true, force: true }); });
const write = (content: string) => fs.writeFile(path.join(state.root, 'project-config.json5'), content);

describe('Code-owned JSON5 runtime configuration in native and Lite hosts', () => {
  it('shares the parser and reads paths, discovery options and unknown data without rewriting the source', async () => {
    const text = `{
      // keep this comment and custom data
      rolesFile: '  设定\\\\角色.ojson5  ', resourceDiscovery: 'explicit', autoDiscovery: true,
      includes: ['设定\\\\角色.ojson5', {path:'设定/角色.ojson5',kind:'auto'}, {path:'目录',kind:'vocabulary',recursive:false}],
      excludes: '目录\\\\草稿/**', futureOption: {enabled:true},
    }`;
    await write(text);
    expect(parseProjectJson5).toBe(parseProjectJson5Text);
    const lite = parseProjectJson5(text), native = getProjectJson5Config(state.root);
    expect(lite).toEqual(native);
    expect(lite).toMatchObject({ rolesFile: '设定/角色.ojson5', resourceDiscovery: 'explicit', autoDiscovery: false,
      includes: [{path:'设定/角色.ojson5',kind:'auto'}, {path:'目录',kind:'vocabulary',recursive:false}],
      excludes: ['目录/草稿/**'], extra: {futureOption:{enabled:true}} });
    expect(getProjectLibraryTarget('rolesFile', state.root)).toBe('设定/角色.ojson5');
    expect(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8')).toBe(text);
  });

  it('canonicalizes built-in aliases, current-project prefix families and Unicode duplicates on the first read', async () => {
    const text = `{ extendedLookupKeyPrefixes:['RefKeys','refkeys'],
      defaultRoleLookupKeys:['日文','pinyin','查询键：英语','lookupKey_romanized','refkeys_author','Café','Café',17] }`;
    await write(text);
    const expected = ['lookupKeys_日文','lookupKeys_pinyin','lookupKeys_英语','lookupKeys_romanized','refkeys_author','lookupKeys_Café'];
    expect(getProjectJson5Config(state.root).defaultRoleLookupKeys).toEqual(expected);
    expect(parseProjectJson5(text).defaultRoleLookupKeys).toEqual(expected);
    expect(getProjectDefaultRoleLookupKeys(state.root)).toEqual(expected);
    expect(parseProjectJson5(text).extendedLookupKeyPrefixes).toEqual(['refkeys']);
  });

  it('keeps Code array entries literal while splitting a string value using the native separators', () => {
    expect(normalizeProjectDefaultLookupKeys(['日文,英语', 'searchKeys', 'spelling', false])).toEqual(['lookupKeys_日文,英语','lookupKeys_spelling']);
    expect(normalizeProjectDefaultLookupKeys('日文，英语;spell\n拼音')).toEqual(['lookupKeys_日文','lookupKeys_英语','lookupKeys_spelling','lookupKeys_pinyin']);
  });

  it('merges project and settings defaults in Code order and preserves existing role field values', async () => {
    const text = `{extendedLookupKeyPrefixes:['refkeys'],defaultRoleLookupKeys:['日文','refkeys_author']}`;
    await write(text);
    const settings = ['拼音','refkeys_editor','查询键:英语','日文']; state.settings.set('defaultRoleLookupKeys', settings);
    const expected = ['lookupKeys_日文','refkeys_author','lookupKeys_pinyin','refkeys_editor','lookupKeys_英语'];
    expect(getProjectDefaultRoleLookupKeys(state.root)).toEqual(expected);
    expect(resolveProjectDefaultLookupKeys(parseProjectJson5(text), settings)).toEqual(expected);
    const role = { name: '安娜', lookupKeys_日文: ['アンナ'], refkeys_author: ['原键'] };
    expect(applyProjectRoleLookupDefaults(role, state.root)).toMatchObject({
      lookupKeys_日文: ['アンナ'], refkeys_author: ['原键'], lookupKeys_pinyin: [], refkeys_editor: [], lookupKeys_英语: [],
    });
  });

  it('does not inherit a previous workspace prefix, including a return to a cached workspace', async () => {
    const a = state.root; await write(`{extendedLookupKeyPrefixes:['refkeys'],defaultRoleLookupKeys:['refkeys_author']}`);
    expect(getProjectJson5Config(a).defaultRoleLookupKeys).toEqual(['refkeys_author']);
    const b = path.join(state.base, '另一个工程'); await fs.mkdir(b); state.root = b;
    await write(`{defaultRoleLookupKeys:['refkeys_author']}`);
    expect(getProjectJson5Config(b).defaultRoleLookupKeys).toEqual(['lookupKeys_refkeys_author']);
    state.root = a; expect(getProjectJson5Config(a).defaultRoleLookupKeys).toEqual(['refkeys_author']);
    setExtendedLookupKeyPrefixes(['alien']);
    expect(parseProjectJson5(`{defaultRoleLookupKeys:['alien_author']}`).defaultRoleLookupKeys).toEqual(['lookupKeys_alien_author']);
  });

  it.each([
    ['{}', 'marker'], ['{autoDiscovery:true}', 'all'], ['{autoDiscovery:false}', 'explicit'],
    ["{resourceDiscovery:'marker',autoDiscovery:true}", 'marker'],
    ["{resourceDiscovery:'all',autoDiscovery:false}", 'all'],
    ["{resourceDiscovery:'invalid',autoDiscovery:false}", 'explicit'],
  ])('uses the native discovery precedence for %s', async (text, mode) => {
    await write(text); const lite = parseProjectJson5(text);
    expect(lite).toEqual(getProjectJson5Config(state.root));
    expect(lite.resourceDiscovery).toBe(mode); expect(lite.autoDiscovery).toBe(mode === 'all');
  });

  it('uses shared whole-line keyword comments in actual Lite resource discovery', async () => {
    const text = `{autoDiscovery:true,characterFileKeywords:['// ignore,phantom','cast，人物表']}`;
    await write(text); await fs.mkdir(path.join(state.root, 'novel-helper'));
    for (const name of ['cast','phantom']) await fs.writeFile(path.join(state.root, `novel-helper/${name}.json5`), '[]');
    expect(getProjectKeywordConfig(state.root).characterFileKeywords).toEqual(['cast','人物表']);
    expect(parseProjectJson5(text).characterFileKeywords).toEqual(['cast','人物表']);
    const root = { kind:'directory' as const, name:'小说', path:state.root };
    expect((await readRoleResources(root)).files.map(file => file.path)).toEqual(['novel-helper/cast.json5']);
  });

  it('preserves escaped lookup strings and explicit discovery options when rendering a parsed configuration', () => {
    const config = parseProjectJson5(`{rolesFile:"设定/作者的'角色.json5",defaultRoleLookupKeys:['作者\\\\日文'],
      resourceDiscovery:'explicit',includes:['设定/*.json5'],excludes:['设定/草稿/**'],future:{keep:true}}`);
    const result = parseProjectJson5(renderProjectJson5(config));
    expect(result.defaultRoleLookupKeys).toEqual(['lookupKeys_作者\\日文']);
    expect(result.rolesFile).toBe(config.rolesFile);
    expect(result.resourceDiscovery).toBe('explicit'); expect(result.includes).toEqual(config.includes);
    expect(result.excludes).toEqual(config.excludes); expect(result.extra).toEqual(config.extra);
  });

  it.each(['null','[]','42','"invalid"','{invalid:'])('surfaces invalid Lite input %s while keeping the native fallback and source intact', async text => {
    await write(text);
    expect(() => parseProjectJson5(text)).toThrow();
    expect(getProjectJson5Config(state.root)).toEqual(createDefaultProjectJson5Config());
    expect(await fs.readFile(path.join(state.root, 'project-config.json5'), 'utf8')).toBe(text);
    clearProjectJson5ConfigCache();
  });
});
