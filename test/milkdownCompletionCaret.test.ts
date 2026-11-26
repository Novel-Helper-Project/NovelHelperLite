import { describe, expect, it } from 'vitest';
import {
  buildMilkdownPositionMap,
  mdRangeToPmRange,
  pmPosToMdOffset,
  type MilkdownDocLike,
  type MilkdownTextNodeLike,
} from '../src/services/milkdownPositionMap';

function makeDoc(nodes: Array<{ pos: number; node: MilkdownTextNodeLike }>, size: number): MilkdownDocLike {
  return {
    content: { size },
    descendants(cb) {
      for (const item of nodes) {
        cb(item.node, item.pos);
      }
    },
  };
}

describe('milkdownPositionMap image alignment & completion range', () => {
  it('skips Markdown image syntax so a short typed prefix after an image maps to the real paragraph', () => {
    const markdown = '第一段文本\n\n![多萝西截图](assets/dorothy_media.png)\n\nd';
    const doc = makeDoc(
      [
        { pos: 1, node: { isText: true, text: '第一段文本' } },
        { pos: 8, node: { type: { name: 'image' } } },
        { pos: 11, node: { isText: true, text: 'd' } },
      ],
      13,
    );

    const map = buildMilkdownPositionMap(doc, markdown);
    const dOffsetInMd = markdown.lastIndexOf('d');
    expect(pmPosToMdOffset(map, 12)).toBe(dOffsetInMd + 1);
    expect(mdRangeToPmRange(map, dOffsetInMd, dOffsetInMd + 1)).toEqual({ from: 11, to: 12 });
  });
});
