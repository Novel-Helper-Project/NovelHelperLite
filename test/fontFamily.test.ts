import { describe, it, expect } from 'vitest';
import { parseFontFamily, serializeFontFamily, normalizeSystemFontList } from '@anh/compat-core';

describe('Code font-family serialization', () => {
  it('round trips punctuation, Unicode, quotes and literal backslashes', () => {
    const fonts = ['中文 字体', "Font's", 'A,B', 'literal\\name', 'monospace'];
    expect(parseFontFamily(serializeFontFamily(fonts))).toEqual(fonts);
    expect(parseFontFamily('First, first, "中文 字体", monospace')).toEqual([
      'First',
      '中文 字体',
      'monospace',
    ]);
  });
  it('cleans native font names and deduplicates quoted entries', () => {
    expect(normalizeSystemFontList(["'Quoted Font'", 'Quoted Font', '"另一字体"', ''])).toEqual([
      'Quoted Font',
      '另一字体',
    ]);
  });
});
