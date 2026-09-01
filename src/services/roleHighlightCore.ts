import { getRoleMatchKeys, type Role } from './roleCompatibility';

export type RoleHighlightCandidate = {
  start: number;
  end: number;
  priority: number;
  role: Role;
  source: 'literal' | 'regex';
  order: number;
};

export type RoleHighlightSegment = {
  start: number;
  end: number;
  foreground?: Role;
  background?: Role;
};

export type RoleHighlightOptions = {
  enableWordSegmentFilter?: boolean;
  autoFilterMaxLength?: number;
  extendedLookupKeyPrefixes?: string[];
};

type TrieNode = { next: Map<string, number>; fail: number; outputs: string[] };

class AhoCorasick {
  private readonly nodes: TrieNode[] = [{ next: new Map(), fail: 0, outputs: [] }];

  constructor(patterns: readonly string[]) {
    for (const pattern of patterns) this.add(pattern);
    this.buildFailures();
  }

  private add(pattern: string): void {
    let state = 0;
    for (let index = 0; index < pattern.length; index += 1) {
      const character = pattern[index] || '';
      let next = this.nodes[state]?.next.get(character);
      if (next === undefined) {
        next = this.nodes.length;
        this.nodes.push({ next: new Map(), fail: 0, outputs: [] });
        this.nodes[state]?.next.set(character, next);
      }
      state = next;
    }
    const node = this.nodes[state];
    if (node && !node.outputs.includes(pattern)) node.outputs.push(pattern);
  }

  private buildFailures(): void {
    const queue = [...(this.nodes[0]?.next.values() || [])];
    while (queue.length) {
      const state = queue.shift();
      if (state === undefined) continue;
      const node = this.nodes[state];
      if (!node) continue;
      for (const [character, target] of node.next) {
        queue.push(target);
        let failure = node.fail;
        while (failure && !this.nodes[failure]?.next.has(character)) failure = this.nodes[failure]?.fail || 0;
        const failureTarget = this.nodes[failure]?.next.get(character);
        const targetNode = this.nodes[target];
        if (!targetNode) continue;
        targetNode.fail = failureTarget !== undefined && failureTarget !== target ? failureTarget : 0;
        targetNode.outputs.push(...(this.nodes[targetNode.fail]?.outputs || []));
      }
    }
  }

  search(text: string): Array<{ end: number; patterns: string[] }> {
    const result: Array<{ end: number; patterns: string[] }> = [];
    let state = 0;
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index] || '';
      while (state && !this.nodes[state]?.next.has(character)) state = this.nodes[state]?.fail || 0;
      state = this.nodes[state]?.next.get(character) ?? 0;
      const outputs = this.nodes[state]?.outputs || [];
      if (outputs.length) result.push({ end: index + 1, patterns: outputs });
    }
    return result;
  }
}

function normalizeWithOffsets(text: string): {
  text: string;
  toOriginalStart: number[];
  toOriginalEnd: number[];
} {
  const toOriginalStart: number[] = [];
  const toOriginalEnd: number[] = [];
  let normalized = '';
  const segments = Intl.Segmenter
    ? new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text)
    : null;
  if (segments) {
    for (const part of segments) {
      const value = part.segment.normalize('NFC');
      const normalizedStart = normalized.length;
      normalized += value;
      for (let index = normalizedStart; index < normalized.length; index += 1) {
        toOriginalStart[index] = part.index;
        toOriginalEnd[index + 1] = part.index + part.segment.length;
      }
    }
  } else {
    for (let index = 0; index < text.length; index += 1) {
      const value = (text[index] || '').normalize('NFC');
      const normalizedStart = normalized.length;
      normalized += value;
      for (let offset = normalizedStart; offset < normalized.length; offset += 1) {
        toOriginalStart[offset] = index;
        toOriginalEnd[offset + 1] = index + 1;
      }
    }
  }
  toOriginalStart[normalized.length] = text.length;
  toOriginalEnd[0] = 0;
  return { text: normalized, toOriginalStart, toOriginalEnd };
}

function completeWordRanges(text: string): Set<string> {
  const ranges = new Set<string>();
  if (!Intl.Segmenter) return ranges;
  for (const part of new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)) {
    if (part.isWordLike) ranges.add(`${part.index}:${part.index + part.segment.length}`);
  }
  return ranges;
}

function shouldFilterWord(role: Role, pattern: string, options: RoleHighlightOptions): boolean {
  if (options.enableWordSegmentFilter === false) return false;
  if (role.wordSegmentFilter !== undefined) return role.wordSegmentFilter;
  return pattern.length <= Math.max(1, options.autoFilterMaxLength ?? 1);
}

export function collectRoleHighlightCandidates(
  sourceText: string,
  roles: readonly Role[],
  options: RoleHighlightOptions = {},
): RoleHighlightCandidate[] {
  const normalized = normalizeWithOffsets(sourceText);
  const patternRoles = new Map<string, Role[]>();
  for (const role of roles) {
    if (role.regex) continue;
    for (const key of getRoleMatchKeys(role, options.extendedLookupKeyPrefixes)) {
      const pattern = key.trim().normalize('NFC');
      if (!pattern) continue;
      const entries = patternRoles.get(pattern) || [];
      entries.push(role);
      patternRoles.set(pattern, entries);
    }
  }
  const candidates: RoleHighlightCandidate[] = [];
  const wordRanges = completeWordRanges(normalized.text);
  let order = 0;
  if (patternRoles.size) {
    const matcher = new AhoCorasick([...patternRoles.keys()]);
    for (const hit of matcher.search(normalized.text)) {
      for (const pattern of hit.patterns) {
        const normalizedStart = hit.end - pattern.length;
        if (normalizedStart < 0) continue;
        for (const role of patternRoles.get(pattern) || []) {
          if (shouldFilterWord(role, pattern, options) && !wordRanges.has(`${normalizedStart}:${hit.end}`)) continue;
          candidates.push({
            start: normalized.toOriginalStart[normalizedStart] ?? normalizedStart,
            end: normalized.toOriginalEnd[hit.end] ?? hit.end,
            priority: role.priority ?? 999,
            role,
            source: 'literal',
            order: order++,
          });
        }
      }
    }
  }
  for (const role of roles) {
    if (!role.regex) continue;
    let expression: RegExp;
    try {
      const flags = role.regexFlags || 'g';
      expression = new RegExp(role.regex, flags.includes('g') ? flags : `${flags}g`);
    } catch {
      continue;
    }
    let match: RegExpExecArray | null;
    while ((match = expression.exec(sourceText))) {
      if (match[0].length) {
        candidates.push({
          start: match.index,
          end: match.index + match[0].length,
          priority: role.priority ?? 999,
          role,
          source: 'regex',
          order: order++,
        });
      } else expression.lastIndex += 1;
    }
  }
  return candidates;
}

function compareCandidates(a: RoleHighlightCandidate, b: RoleHighlightCandidate): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  const length = b.end - b.start - (a.end - a.start);
  if (length !== 0) return length;
  if (a.source !== b.source) return a.source === 'literal' ? -1 : 1;
  return a.order - b.order;
}

function resolveLayer(candidates: RoleHighlightCandidate[]): Array<{ start: number; end: number; role: Role }> {
  const valid = candidates.filter((candidate) => candidate.end > candidate.start);
  const points = [...new Set(valid.flatMap((candidate) => [candidate.start, candidate.end]))].sort((a, b) => a - b);
  const segments: Array<{ start: number; end: number; role: Role }> = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (start === undefined || end === undefined || end <= start) continue;
    const winner = valid
      .filter((candidate) => candidate.start <= start && candidate.end >= end)
      .sort(compareCandidates)[0];
    if (!winner) continue;
    const previous = segments.at(-1);
    if (previous && previous.end === start && previous.role === winner.role) previous.end = end;
    else segments.push({ start, end, role: winner.role });
  }
  return segments;
}

function hasBackground(role: Role): boolean {
  return !!(role.backgroundColor || (role.style && typeof role.style.backgroundColor === 'string'));
}

export function resolveRoleHighlightSegments(
  sourceText: string,
  roles: readonly Role[],
  options: RoleHighlightOptions = {},
): RoleHighlightSegment[] {
  const candidates = collectRoleHighlightCandidates(sourceText, roles, options);
  const foreground = resolveLayer(candidates);
  const background = resolveLayer(candidates.filter((candidate) => hasBackground(candidate.role)));
  const points = [...new Set([...foreground, ...background].flatMap((segment) => [segment.start, segment.end]))].sort(
    (a, b) => a - b,
  );
  const result: RoleHighlightSegment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (start === undefined || end === undefined || end <= start) continue;
    const foregroundRole = foreground.find((segment) => segment.start <= start && segment.end >= end)?.role;
    const backgroundRole = background.find((segment) => segment.start <= start && segment.end >= end)?.role;
    if (!foregroundRole && !backgroundRole) continue;
    const previous = result.at(-1);
    if (previous && previous.end === start && previous.foreground === foregroundRole && previous.background === backgroundRole) {
      previous.end = end;
    } else {
      result.push({
        start,
        end,
        ...(foregroundRole ? { foreground: foregroundRole } : {}),
        ...(backgroundRole ? { background: backgroundRole } : {}),
      });
    }
  }
  return result;
}
