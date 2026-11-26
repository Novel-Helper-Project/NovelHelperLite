import { describe, expect, it } from 'vitest';
// @ts-expect-error Monaco's internal ESM converter has no published declarations.
import { offsetEditFromContentChanges as converter } from 'monaco-editor/esm/vs/editor/common/model/textModelStringEdit.js';

type Change = { rangeOffset: number; rangeLength: number; text: string };
const convert = converter as (changes: Change[], lengths?: number[]) => { apply(text: string): string };
const applyBatch = (text: string, changes: Change[]) => changes.reduce(
  (text, change) => text.slice(0, change.rangeOffset) + change.text + text.slice(change.rangeOffset + change.rangeLength), text,
);

describe('Monaco deferred content batches', () => {
  it('composes the real text/EOL undo shape instead of treating overlapping batches as one edit', () => {
    const before = '# 写作灵感\r\n\r\n回家继续写作。\r\n';
    const text = [{ rangeOffset: 2, rangeLength: 4, text: '手机灵感' }];
    const intermediate = applyBatch(before, text), after = intermediate.replaceAll('\r\n', '\n');
    const changes = [...text, { rangeOffset: 0, rangeLength: intermediate.length, text: after }];
    expect(() => convert(changes)).toThrow('disjoint'); // Original upstream consumer path.
    expect(convert(changes, [1, 1]).apply(before)).toBe(after);
  });

  it('preserves descending offsets and equal-position insertion order inside each simultaneous batch', () => {
    const before = 'abcdef\n中文😀\n', changes = [
      { rangeOffset: 8, rangeLength: 2, text: '角色' },
      { rangeOffset: 2, rangeLength: 0, text: '乙' },
      { rangeOffset: 2, rangeLength: 0, text: '甲' },
      { rangeOffset: 0, rangeLength: 1, text: 'A' },
    ];
    expect(convert(changes).apply(before)).toBe(applyBatch(before, changes));
    const intermediate = applyBatch(before, changes), final = intermediate.replaceAll('\n', '\r\n');
    expect(convert([...changes, { rangeOffset: 0, rangeLength: intermediate.length, text: final }], [4, 1]).apply(before)).toBe(final);
  });

  it('composes multiple coordinate spaces including empty batches and edits after an EOL replacement', () => {
    const before = 'a\nb\n';
    const batches: Change[][] = [[], [{ rangeOffset: 0, rangeLength: 1, text: 'long\n标题' }]];
    const intermediate = batches.reduce(applyBatch, before);
    batches.push([{ rangeOffset: 0, rangeLength: intermediate.length, text: intermediate.replaceAll('\n', '\r\n') }]);
    batches.push([{ rangeOffset: 0, rangeLength: 0, text: '# ' }], []);
    expect(convert(batches.flat(), batches.map(batch => batch.length)).apply(before)).toBe(batches.reduce(applyBatch, before));
  });

  it('handles growing and shrinking edits, Unicode and both EOL directions across sequential batches', () => {
    for (const eol of ['\n', '\r\n']) for (const replacement of ['', '新', '新章节\n第二行😀', '𠮷'.repeat(32)]) {
      const before = ['标题', '中😀文', '', '末尾'].join(eol);
      const batch = [{ rangeOffset: before.length - 2, rangeLength: 2, text: replacement }, { rangeOffset: 0, rangeLength: 2, text: replacement }];
      const intermediate = applyBatch(before, batch), final = intermediate.replace(/\r\n|\n/g, eol === '\n' ? '\r\n' : '\n');
      expect(convert([...batch, { rangeOffset: 0, rangeLength: intermediate.length, text: final }], [2, 1]).apply(before)).toBe(final);
    }
  });

  it('retains ordinary and empty events without partition metadata', () => {
    expect(convert([]).apply('unchanged')).toBe('unchanged');
    const change = [{ rangeOffset: 1, rangeLength: 2, text: 'changed' }];
    expect(convert(change, [1]).apply('abcd')).toBe('achangedd');
  });
});
