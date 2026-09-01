import { describe, expect, it } from 'vitest';
import {
  createNoteMarkdown,
  createOutlineMarkdown,
  getTrackedOutlineRelativePath,
  isIgnoredTrackedPath,
  parseWcignore,
  sanitizeFolderName,
  sanitizeMarkdownName,
} from '../src/services/notesOutlineCompatibility';

describe('Code notes and outline compatibility', () => {
  it('uses the Code tracked-outline mapping without changing source extensions', () => {
    expect(getTrackedOutlineRelativePath('第一卷/第一章.md', false)).toBe('第一卷/第一章_outline.md');
    expect(getTrackedOutlineRelativePath('novel-helper/角色/人物.ojson5', false)).toBe(
      'novel-helper/角色/人物_outline.md',
    );
    expect(getTrackedOutlineRelativePath('第一卷', true)).toBe('第一卷/第一卷_dir_outline.md');
  });

  it('matches Code filename sanitation and templates', () => {
    expect(sanitizeMarkdownName('../灵感:开场')).toBe('灵感-开场.md');
    expect(sanitizeFolderName('../第一卷?')).toBe('第一卷-');
    expect(createNoteMarkdown('灵感.md')).toBe('# 灵感\n\n');
    expect(createOutlineMarkdown('第一章.md', false)).toBe('# 📄文件大纲\n文件：第一章.md\n\n');
  });

  it('filters Code internal paths and wcignore rules from tracked outlines', () => {
    const rules = parseWcignore('draft/**\n*.tmp\n# disabled\n');
    expect(isIgnoredTrackedPath('.git/config', false, rules)).toBe(true);
    expect(isIgnoredTrackedPath('novel-helper/notes/idea.md', false, rules)).toBe(true);
    expect(isIgnoredTrackedPath('chapter.tmp', false, rules)).toBe(true);
    expect(isIgnoredTrackedPath('正文/第一章.md', false, rules)).toBe(false);
  });
});
