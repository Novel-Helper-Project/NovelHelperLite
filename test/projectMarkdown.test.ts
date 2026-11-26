import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { parseProjectMarkdown, parseProjectMarkdownKeywords } from '@anh/compat-core';
import { parseAnhProject } from '../src/services/projectCompatibility';
import { readRoleResources } from '../src/services/roleResourceDiscovery';
import { ProjectConfigManager } from '../../andrea-novel-helper/src/projectConfig/projectConfigManager';
import { clearAllProjectConfigCaches, getProjectKeywordConfig } from '../../andrea-novel-helper/src/projectConfig/projectKeywordConfig';

const state = vi.hoisted(() => ({ root: '' }));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return { Uri: URI, workspace: {
    get workspaceFolders() { return [{ uri: URI.file(state.root) }]; },
    getConfiguration: () => ({ get: (_key: string, fallback?: unknown) => fallback }),
  } };
});
vi.mock('src/services/filesystem', async () => ({ default: {
  ...await import('../src/services/filesystem/adapters/node'), getPlatform: () => 'node',
} }));

const uuid = '11111111-2222-4333-8444-555555555555';
const created = '2025-01-02T03:04:05.000Z', updated = '2026-11-21T00:00:00.000Z';
const metadata = `## 项目UUID\n${uuid}\n## created\n${created}\n## updated\n${updated}\n`;
beforeEach(async () => { state.root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-project-parser-')); });
afterEach(async () => { clearAllProjectConfigCaches(); vi.useRealTimers(); await fs.rm(state.root, { recursive: true, force: true }); });

describe('original Code project Markdown through native and Lite readers', () => {
  it('uses the last nonempty alias in document order and preserves native tag/comment delimiters', async () => {
    const text = `# ignored title\n## name\n旧名称\n## 项目名称\n中文名称\n## NAME\n最终名称\n## 项目名称\n\n## 作者\n旧作者\n## AUTHOR\n新作者\n## tags\n小说, 悬疑, 小说\n// 忽略整行, 不能成为标签\n中文，逗号;分号\n` + metadata;
    await fs.writeFile(path.join(state.root, 'anhproject.md'), text);
    const native = await new ProjectConfigManager(state.root).readConfig(), lite = parseAnhProject(text);
    expect(lite).toEqual(native);
    expect(lite).toMatchObject({ name: '最终名称', author: '新作者', uuid, tags: ['小说', '悬疑', '中文，逗号;分号'] });
    expect(lite.createdAt.toISOString()).toBe(created); expect(lite.updatedAt.toISOString()).toBe(updated);
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(text);
  });

  it('keeps Code CRLF, blank-line, indentation and literal heading recognition rules', async () => {
    const text = ('\ufeff# 小说\n## name\n换行项目\n## summary\n首段\n\n    保留缩进\n\n尾段\n##\tname\n不是新标题\n## 未知字段\n未来数据\n' + metadata).replace(/\n/g, '\r\n');
    await fs.writeFile(path.join(state.root, 'anhproject.md'), text);
    const native = await new ProjectConfigManager(state.root).readConfig(), lite = parseAnhProject(text);
    expect(lite).toEqual(native);
    expect(lite.summary).toBe('首段\r\n    保留缩进\r\n尾段\r\n##\tname\r\n不是新标题');
    expect(lite.name).toBe('换行项目');
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(text);
  });

  it('uses Code canonical-heading-first keyword discovery even when a later metadata alias differs', async () => {
    const text = `## 角色文件关键词\ncanonical\n// 忽略整行, phantom\ncanonical；人物库\n## 角色关键词\nlegacy\n` + metadata;
    await fs.writeFile(path.join(state.root, 'anhproject.md'), text);
    await fs.writeFile(path.join(state.root, 'project-config.json5'), '{resourceDiscovery:"all"}');
    await fs.mkdir(path.join(state.root, 'novel-helper'));
    for (const name of ['canonical', 'legacy', 'phantom']) await fs.writeFile(path.join(state.root, `novel-helper/${name}.json5`), '[]');
    const native = getProjectKeywordConfig(state.root);
    expect(native.characterFileKeywords).toEqual(['canonical', '人物库']);
    expect(parseProjectMarkdownKeywords(text)).toEqual(native);
    // Metadata and resource selection historically have distinct precedence rules in Code.
    expect((await new ProjectConfigManager(state.root).readConfig())?.characterFileKeywords).toEqual(['legacy']);
    expect(parseAnhProject(text).characterFileKeywords).toEqual(['legacy']);
    const root = { kind: 'directory' as const, name: '小说', path: state.root };
    expect((await readRoleResources(root)).files.map(file => file.path)).toEqual(['novel-helper/canonical.json5']);
  });

  it('honors empty and repeated keyword headings using the native effective-reader precedence', async () => {
    const text = `## 角色关键词\nlegacy\n## 角色文件关键词\nold\n## 角色文件关键词\n\n` + metadata;
    await fs.writeFile(path.join(state.root, 'anhproject.md'), text);
    expect(getProjectKeywordConfig(state.root).characterFileKeywords).toEqual([]);
    expect(parseProjectMarkdownKeywords(text).characterFileKeywords).toEqual([]);
    expect(parseAnhProject(text).characterFileKeywords).toEqual(['old']);
  });

  it('retains Code invalid dates and never invents a replacement UUID for an existing identity', async () => {
    const text = `## uuid\n${uuid}\n## created\n不是日期\n## updated\n${updated}\n`;
    await fs.writeFile(path.join(state.root, 'anhproject.md'), text);
    const native = await new ProjectConfigManager(state.root).readConfig(), lite = parseAnhProject(text);
    expect(lite).toEqual(native);
    expect(Number.isNaN(lite.createdAt.getTime())).toBe(true);
    const createUuid = vi.fn(() => 'should-not-be-used');
    expect(parseProjectMarkdown(text, { createUuid }).uuid).toBe(uuid); expect(createUuid).not.toHaveBeenCalled();
  });

  it('keeps missing metadata defaults host-injected and performs no disk repair on read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(updated));
    const text = '# 空工程\n## 未知章节\n保留原文\n';
    await fs.writeFile(path.join(state.root, 'anhproject.md'), text);
    const native = await new ProjectConfigManager(state.root).readConfig(), lite = parseAnhProject(text);
    expect({ ...lite, uuid: '' }).toEqual({ ...native, uuid: '' });
    expect(lite.uuid).toMatch(/^[\da-f-]{36}$/i);
    expect(lite).toMatchObject({ name: '未命名项目', author: '作者', tags: [], description: '' });
    const createUuid = vi.fn(() => uuid);
    expect(parseProjectMarkdown(text, { createUuid, now: new Date(updated) }).uuid).toBe(uuid);
    expect(createUuid).toHaveBeenCalledOnce();
    expect(await fs.readFile(path.join(state.root, 'anhproject.md'), 'utf8')).toBe(text);
  });
});
