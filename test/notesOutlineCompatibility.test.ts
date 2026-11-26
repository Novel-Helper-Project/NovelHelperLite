import { describe, expect, it, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import {
  createNoteMarkdown,
  createOutlineMarkdown,
  getTrackedOutlineRelativePath,
  isIgnoredTrackedPath,
  parseWcignore,
  sanitizeFolderName,
  sanitizeMarkdownName,
} from '../src/services/notesOutlineCompatibility';
import { isTrackedSourceFile, parseWcignoreLine } from '@anh/compat-core';
import { WcignoreManager } from '../../andrea-novel-helper/src/utils/wcignoreManager';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('Code notes and outline compatibility', () => {
  it('uses the Code tracked-outline mapping without changing source extensions', () => {
    expect(getTrackedOutlineRelativePath('第一卷/第一章.md', false)).toBe(
      '第一卷/第一章_outline.md',
    );
    expect(getTrackedOutlineRelativePath('novel-helper/角色/人物.ojson5', false)).toBe(
      'novel-helper/角色/人物_outline.md',
    );
    expect(getTrackedOutlineRelativePath('第一卷', true)).toBe('第一卷/第一卷_dir_outline.md');
    expect(getTrackedOutlineRelativePath(' 开场.md', false)).toBe(' 开场_outline.md');
  });

  it('matches Code filename sanitation and templates', () => {
    expect(sanitizeMarkdownName('../灵感:开场')).toBe('灵感-开场.md');
    expect(sanitizeFolderName('../第一卷?')).toBe('第一卷-');
    expect(createNoteMarkdown('灵感.md')).toBe('# 灵感\n\n');
    expect(createOutlineMarkdown('第一章.md', false)).toBe('# 📄文件大纲\n> 文件：第一章.md\n');
  });

  it('filters Code internal paths and wcignore rules from tracked outlines', () => {
    const rules = parseWcignore('draft/**\n*.tmp\n# disabled\n');
    expect(isIgnoredTrackedPath('.git/config', false, rules)).toBe(true);
    expect(isIgnoredTrackedPath('novel-helper/notes/idea.md', false, rules)).toBe(true);
    expect(isIgnoredTrackedPath('chapter.tmp', false, rules)).toBe(true);
    expect(isIgnoredTrackedPath('正文/第一章.md', false, rules)).toBe(false);
    expect(isIgnoredTrackedPath('😀.tmp', false, parseWcignore('?.tmp'))).toBe(false);
  });

  it('reads quoted, escaped and inline comments through the real Code ignore manager', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'anh-wcignore-parity-'));
    const content = [
      '"草稿 # 一/" # comment',
      '设定\\#备份/',
      "'我的 便签/'",
      '# disabled',
      '正文/*.tmp',
      '正文/*.tmp',
    ].join('\n');
    try {
      await writeFile(join(directory, '.wcignore'), content);
      const code = new WcignoreManager(directory)
        .parseCurrentRules()
        .filter((rule) => rule.enabled)
        .map((rule) => rule.pattern);
      expect(parseWcignore(content).map((rule) => rule.pattern)).toEqual(code);
      expect(code).toEqual(['草稿 # 一/', '设定#备份/', '我的 便签/', '正文/*.tmp']);
      expect(parseWcignoreLine(undefined)).toBeNull();
      expect(isIgnoredTrackedPath('草稿 # 一/章节.md', false, parseWcignore(content))).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('uses Code source discovery and the configured outline root', () => {
    expect(isTrackedSourceFile('novel-helper/角色/人物.ojson5')).toBe(true);
    expect(isTrackedSourceFile('正文/人物.ojson5')).toBe(false);
    expect(isTrackedSourceFile('正文/章节.md')).toBe(true);
    expect(isIgnoredTrackedPath('设定/大纲/正文.md', false, [], '设定/大纲')).toBe(true);
    expect(isIgnoredTrackedPath('.资料/正文.md', false, [])).toBe(false);
    expect(getTrackedOutlineRelativePath('../outside.md', false)).toBeNull();
    expect(createOutlineMarkdown('第一卷', true)).toBe('# 📁目录大纲\n> 目录：第一卷\n');
  });
});
