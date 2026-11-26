/**
 * Bidirectional position mapping between a Markdown source string (used by VS Code TextDocument)
 * and a ProseMirror document AST (used by Milkdown Crepe).
 */

export interface MilkdownTextNodeLike {
  readonly isText?: boolean | undefined;
  readonly text?: string | null | undefined;
  readonly type?: { readonly name?: string | undefined } | undefined;
  readonly marks?: readonly { readonly type?: { readonly name?: string | undefined } | undefined }[] | undefined;
}

export interface MilkdownDocLike {
  readonly content: { readonly size: number };
  descendants(
    callback: (node: MilkdownTextNodeLike, pos: number) => boolean | void,
  ): void;
}

export interface MilkdownTextRun {
  pmStart: number;
  pmEnd: number;
  text: string;
  isLink: boolean;
  afterImage?: boolean;
}

export interface MilkdownPositionSegment {
  mdStart: number;
  mdEnd: number;
  pmStart: number;
  pmEnd: number;
}

export interface MilkdownPositionMap {
  readonly markdownLength: number;
  readonly pmDocSize: number;
  readonly segments: readonly MilkdownPositionSegment[];
}

export function collectMilkdownTextNodes(doc: MilkdownDocLike): MilkdownTextRun[] {
  const runs: MilkdownTextRun[] = [];
  let sawImage = false;
  doc.descendants((node, pos) => {
    const typeName = node.type?.name;
    if (typeName === 'image' || typeName === 'image-block') {
      sawImage = true;
      return true;
    }
    if (node.isText && typeof node.text === 'string' && node.text.length > 0) {
      const isLink = !!node.marks?.some((mark) => mark.type?.name === 'link');
      runs.push({
        pmStart: pos,
        pmEnd: pos + node.text.length,
        text: node.text,
        isLink,
        ...(sawImage ? { afterImage: true } : {}),
      });
      sawImage = false;
    }
    return true;
  });
  return runs;
}

function skipLinkTarget(markdown: string, cursor: number): number {
  if (!markdown.startsWith('](', cursor)) return cursor;
  let depth = 1;
  let index = cursor + 2;
  while (index < markdown.length && depth > 0) {
    const ch = markdown.charCodeAt(index);
    if (ch === 92 /* \ */) {
      index += 2;
      continue;
    }
    if (ch === 40 /* ( */) depth++;
    else if (ch === 41 /* ) */) depth--;
    index++;
  }
  return depth === 0 ? index : cursor;
}

function skipNextImageSyntax(markdown: string, cursor: number): number {
  const imgStart = markdown.indexOf('![', cursor);
  if (imgStart === -1 || imgStart - cursor > 1024) return cursor;
  let index = imgStart + 2;
  while (index < markdown.length) {
    const ch = markdown.charCodeAt(index);
    if (ch === 92 /* \ */) {
      index += 2;
      continue;
    }
    if (ch === 93 /* ] */) {
      if (markdown.startsWith('](', index)) {
        return skipLinkTarget(markdown, index);
      }
      return cursor;
    }
    index++;
  }
  return cursor;
}

function pushSegment(
  segments: MilkdownPositionSegment[],
  mdStart: number,
  mdEnd: number,
  pmStart: number,
  pmEnd: number,
) {
  if (mdEnd <= mdStart || pmEnd <= pmStart) return;
  const last = segments[segments.length - 1];
  if (last && last.mdEnd === mdStart && last.pmEnd === pmStart) {
    last.mdEnd = mdEnd;
    last.pmEnd = pmEnd;
    return;
  }
  segments.push({ mdStart, mdEnd, pmStart, pmEnd });
}

export function buildMilkdownPositionMap(
  doc: MilkdownDocLike,
  markdownText: string,
): MilkdownPositionMap {
  const runs = collectMilkdownTextNodes(doc);
  const segments: MilkdownPositionSegment[] = [];
  let mdCursor = 0;

  for (const run of runs) {
    if (run.afterImage) {
      mdCursor = skipNextImageSyntax(markdownText, mdCursor);
    }
    const text = run.text;
    const maxExactGap = Math.max(512, text.length * 4);
    const exactIndex = markdownText.indexOf(text, mdCursor);
    if (exactIndex !== -1 && exactIndex - mdCursor <= maxExactGap) {
      pushSegment(segments, exactIndex, exactIndex + text.length, run.pmStart, run.pmEnd);
      mdCursor = exactIndex + text.length;
      if (run.isLink) {
        mdCursor = skipLinkTarget(markdownText, mdCursor);
      }
      continue;
    }

    // Fallback: character-by-character alignment handling backslash escapes, soft breaks, etc.
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      const searchEnd = Math.min(markdownText.length, mdCursor + 128);
      let found = -1;
      for (let j = mdCursor; j < searchEnd; j++) {
        const mdCh = markdownText[j]!;
        if (mdCh === ch) {
          found = j;
          break;
        }
        // Soft newline in Markdown often parses as a space in ProseMirror.
        if (ch === ' ' && (mdCh === '\n' || mdCh === '\r')) {
          found = j;
          break;
        }
      }
      if (found !== -1) {
        pushSegment(segments, found, found + 1, run.pmStart + i, run.pmStart + i + 1);
        mdCursor = found + 1;
      }
    }
    if (run.isLink) {
      mdCursor = skipLinkTarget(markdownText, mdCursor);
    }
  }

  return {
    markdownLength: markdownText.length,
    pmDocSize: doc.content.size,
    segments,
  };
}

function findSegmentIndexByMd(
  segments: readonly MilkdownPositionSegment[],
  mdOffset: number,
): number {
  let low = 0;
  let high = segments.length - 1;
  let answer = segments.length;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (segments[mid]!.mdEnd > mdOffset) {
      answer = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return answer;
}

export function mdOffsetToPmPos(
  map: MilkdownPositionMap,
  mdOffset: number,
): number | undefined {
  const { segments } = map;
  if (!segments.length) return map.pmDocSize >= 1 ? 1 : 0;
  const clamped = Math.max(0, Math.min(mdOffset, map.markdownLength));
  const idx = findSegmentIndexByMd(segments, clamped);
  if (idx < segments.length) {
    const seg = segments[idx]!;
    if (clamped >= seg.mdStart) {
      return seg.pmStart + (clamped - seg.mdStart);
    }
    // Offset lies in syntax punctuation between segments[idx - 1] and segments[idx].
    if (idx > 0) {
      const prev = segments[idx - 1]!;
      const distPrev = clamped - prev.mdEnd;
      const distNext = seg.mdStart - clamped;
      return distPrev <= distNext ? prev.pmEnd : seg.pmStart;
    }
    return seg.pmStart;
  }
  return segments[segments.length - 1]!.pmEnd;
}

export function mdRangeToPmRange(
  map: MilkdownPositionMap,
  mdStart: number,
  mdEnd: number,
): { from: number; to: number } | undefined {
  const { segments } = map;
  if (!segments.length) return undefined;
  const start = Math.max(0, Math.min(mdStart, map.markdownLength));
  const end = Math.max(start, Math.min(mdEnd, map.markdownLength));
  if (start === end) {
    const pos = mdOffsetToPmPos(map, start);
    return pos !== undefined ? { from: pos, to: pos } : undefined;
  }

  const firstIdx = findSegmentIndexByMd(segments, start);
  if (firstIdx >= segments.length) return undefined;
  const first = segments[firstIdx]!;
  if (first.mdStart >= end) {
    // Range lies strictly inside Markdown syntax characters with no rendered text.
    return undefined;
  }

  const from =
    start >= first.mdStart ? first.pmStart + (start - first.mdStart) : first.pmStart;

  // Walk to the last segment overlapping [start, end).
  let lastIdx = firstIdx;
  while (lastIdx + 1 < segments.length && segments[lastIdx + 1]!.mdStart < end) {
    lastIdx++;
  }
  const last = segments[lastIdx]!;
  const to =
    end <= last.mdEnd ? last.pmStart + (end - last.mdStart) : last.pmEnd;

  if (to < from) return undefined;
  return {
    from: Math.max(0, Math.min(from, map.pmDocSize)),
    to: Math.max(0, Math.min(to, map.pmDocSize)),
  };
}

export function pmPosToMdOffset(map: MilkdownPositionMap, pmPos: number): number {
  const { segments } = map;
  if (!segments.length) return 0;
  let low = 0;
  let high = segments.length - 1;
  let answer = segments.length;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (segments[mid]!.pmEnd >= pmPos) {
      answer = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  if (answer < segments.length) {
    const seg = segments[answer]!;
    if (pmPos >= seg.pmStart) {
      return seg.mdStart + (pmPos - seg.pmStart);
    }
    if (answer > 0) {
      const prev = segments[answer - 1]!;
      return pmPos - prev.pmEnd <= seg.pmStart - pmPos ? prev.mdEnd : seg.mdStart;
    }
    return seg.mdStart;
  }
  return segments[segments.length - 1]!.mdEnd;
}

export function pmSelectionToMdOffsets(
  map: MilkdownPositionMap,
  pmAnchor: number,
  pmHead: number,
): { anchor: number; active: number } {
  return {
    anchor: pmPosToMdOffset(map, pmAnchor),
    active: pmPosToMdOffset(map, pmHead),
  };
}
