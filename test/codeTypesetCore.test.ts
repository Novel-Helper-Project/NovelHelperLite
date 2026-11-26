import { describe, expect, it } from 'vitest';
import {
  createConfiguration,
  formatTypesetDocument,
  planTypesetEnter,
  resolveTypesetSettings,
  TYPESET_SETTING_KEYS,
} from '@anh/compat-core';
const defaults = createConfiguration({});
const settings = (overrides: Record<string, unknown> = {}) =>
  resolveTypesetSettings({
    ...Object.fromEntries(TYPESET_SETTING_KEYS.map((key) => [key, defaults.get(key)])),
    ...overrides,
  });
function apply(text: string, selections: number[], markdown = false) {
  const plan = planTypesetEnter(
    text,
    selections.map((active) => ({ anchor: active, active })),
    settings(),
    markdown,
  );
  if (!plan) return null;
  for (const edit of [...plan.edits].reverse())
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  return { text, cursors: plan.cursors };
}
describe('shared Code / Lite writing assistance', () => {
  it('formats Chinese prose and dialogue, honoring custom indentation and paragraph spacing', () => {
    const result = formatTypesetDocument(
      '第一段。  \n“第二段！”\n\n\n第三段。',
      settings({ 'andrea.typeset.firstLineIndentSpaces': 2 }),
      'addBlanks',
    );
    expect(result).toBe('  第一段。\n\n  “第二段！”\n\n  第三段。');
    expect(
      formatTypesetDocument(
        result,
        settings({ 'andrea.typeset.firstLineIndentSpaces': 2 }),
        'addBlanks',
      ),
    ).toBe(result);
  });
  it('preserves frontmatter, fenced code and display math verbatim, including whitespace', () => {
    const input =
      '---\r\nname: test  \r\n\r\n---\r\n正文。\r\n\r\n~~~~ts\r\n  a  \r\n\r\n\r\n b\r\n~~~~\r\n\r\n$$\r\n a  \r\n\r\n b\r\n$$\r\n';
    const result = formatTypesetDocument(input, settings(), 'addBlanks');
    expect(result).toContain('---\r\nname: test  \r\n\r\n---');
    expect(result).toContain('~~~~ts\r\n  a  \r\n\r\n\r\n b\r\n~~~~');
    expect(result).toContain('$$\r\n a  \r\n\r\n b\r\n$$');
    expect(formatTypesetDocument(result, settings(), 'addBlanks')).toBe(result);
  });
  it('leaves indentation intact when disabled and keeps native Markdown structures', () => {
    const opts = settings({ 'andrea.typeset.indentFirstTwoSpaces': false });
    expect(formatTypesetDocument('  正文。  \n\n  第二段。', opts)).toBe('  正文。\n\n  第二段。');
    expect(
      formatTypesetDocument('# 标题\n- 条目。\n- 下项。\n| 列 |', settings(), 'addBlanks'),
    ).toBe('# 标题\n- 条目。\n- 下项。\n| 列 |');
    expect(
      formatTypesetDocument('正文', settings({ 'AndreaNovelHelper.workspaceDisabled': true })),
    ).toBe('正文');
  });
  it('does not split arbitrary sentences within a line', () => {
    expect(
      formatTypesetDocument(
        '一句。另一句。',
        settings({ 'andrea.typeset.indentFirstTwoSpaces': false }),
        'addBlanks',
      ),
    ).toBe('一句。另一句。');
  });
  it('uses custom punctuation rules and supports repeated formatting', () => {
    const opts = settings({
      'andrea.typeset.addBlanks.sentenceEnders': ['~'],
      'andrea.typeset.indentFirstTwoSpaces': false,
    });
    const result = formatTypesetDocument('第一段~\n第二段。\n第三段', opts, 'addBlanks');
    expect(result).toBe('第一段~\n\n第二段。\n第三段');
    expect(formatTypesetDocument(result, opts, 'addBlanks')).toBe(result);
  });
  it('recognizes Chinese closing quotes from the registered Code defaults', () => {
    expect(
      formatTypesetDocument(
        '“甲。”\n乙。',
        settings({ 'andrea.typeset.indentFirstTwoSpaces': false }),
        'addBlanks',
      ),
    ).toBe('“甲。”\n\n乙。');
  });
  it('remaps multiple cursors after one batch and trims before inserting', () => {
    expect(apply('甲。  \n乙。', [4, 7])).toEqual({
      text: '甲。\n\n    \n乙。\n\n    ',
      cursors: [8, 17],
    });
  });
  it('exits a quote, preserving selection order with another cursor making a paragraph', () => {
    const result = apply('“甲”\n乙。', [2, 6]);
    expect(result?.text).toBe('“甲”\n乙。\n\n    ');
    expect(result?.cursors).toEqual([3, 12]);
  });
  it('delegates lists, fenced code, middle-of-line, selections and blank lines to native Enter', () => {
    for (const text of ['- 项目', '> 引用', '```\ncode', '~~~\ncode', '---\na: b', '$$\nx'])
      expect(apply(text, [text.length], true)).toBeNull();
    expect(apply('甲乙', [1])).toBeNull();
    expect(apply('  ', [2])).toBeNull();
    expect(planTypesetEnter('甲乙', [{ anchor: 0, active: 2 }], settings(), false)).toBeNull();
  });
  it('uses the model CRLF preference before the first newline, including cursor offsets', () => {
    const plan = planTypesetEnter('甲。  ', [{ anchor: 4, active: 4 }], settings(), false, '\r\n');
    expect(plan?.edits).toEqual([{ start: 2, end: 4, text: '\r\n\r\n    ' }]);
    expect(plan?.cursors).toEqual([10]);
  });
  it('retains an existing LF document even when the new-model preference is CRLF', () => {
    const plan = planTypesetEnter('甲\n乙。', [{ anchor: 4, active: 4 }], settings(), false, '\r\n');
    expect(plan?.edits[0]?.text).toBe('\n\n    '); expect(plan?.cursors).toEqual([10]);
  });
  it('preserves CRLF and respects disabled indentation during smart Enter', () => {
    const plan = planTypesetEnter(
      '甲\r\n乙',
      [{ anchor: 4, active: 4 }],
      settings({
        'andrea.typeset.indentFirstTwoSpaces': false,
        'andrea.typeset.blankLinesBetweenParas': 2,
      }),
      false,
    );
    expect(plan?.edits[0]?.text).toBe('\r\n\r\n\r\n');
  });
});
