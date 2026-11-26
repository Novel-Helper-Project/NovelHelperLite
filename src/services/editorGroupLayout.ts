export type SplitDirection = 'left' | 'right' | 'up' | 'down';
export type EditorLayoutNode =
  | { kind: 'group'; id: string }
  | {
      kind: 'split';
      id: string;
      axis: 'horizontal' | 'vertical';
      ratio: number;
      first: EditorLayoutNode;
      second: EditorLayoutNode;
    };
export type LayoutRect = { x: number; y: number; width: number; height: number };
export function groupIds(node: EditorLayoutNode): string[] {
  return node.kind === 'group' ? [node.id] : [...groupIds(node.first), ...groupIds(node.second)];
}
export function splitLayout(
  node: EditorLayoutNode,
  target: string,
  groupId: string,
  splitId: string,
  direction: SplitDirection,
): EditorLayoutNode {
  if (node.kind === 'split')
    return {
      ...node,
      first: splitLayout(node.first, target, groupId, splitId, direction),
      second: splitLayout(node.second, target, groupId, splitId, direction),
    };
  if (node.id !== target) return node;
  const added: EditorLayoutNode = { kind: 'group', id: groupId };
  const before = direction === 'left' || direction === 'up';
  return {
    kind: 'split',
    id: splitId,
    axis: direction === 'left' || direction === 'right' ? 'horizontal' : 'vertical',
    ratio: 0.5,
    first: before ? added : node,
    second: before ? node : added,
  };
}
export function removeLayoutGroup(node: EditorLayoutNode, id: string): EditorLayoutNode | null {
  if (node.kind === 'group') return node.id === id ? null : node;
  const first = removeLayoutGroup(node.first, id),
    second = removeLayoutGroup(node.second, id);
  return first && second ? { ...node, first, second } : (first ?? second);
}
export function setLayoutRatio(node: EditorLayoutNode, id: string, ratio: number): void {
  if (node.kind === 'group') return;
  if (node.id === id && Number.isFinite(ratio)) node.ratio = Math.min(0.92, Math.max(0.08, ratio));
  else {
    setLayoutRatio(node.first, id, ratio);
    setLayoutRatio(node.second, id, ratio);
  }
}
export function layoutGeometry(node: EditorLayoutNode) {
  const groups: { id: string; rect: LayoutRect }[] = [];
  const dividers: {
    id: string;
    axis: 'horizontal' | 'vertical';
    ratio: number;
    bounds: LayoutRect;
    rect: LayoutRect;
  }[] = [];
  function visit(node: EditorLayoutNode, box: LayoutRect) {
    if (node.kind === 'group') {
      groups.push({ id: node.id, rect: box });
      return;
    }
    const horizontal = node.axis === 'horizontal',
      ratio = node.ratio;
    dividers.push({
      id: node.id,
      axis: node.axis,
      ratio,
      bounds: box,
      rect: horizontal
        ? { x: box.x + box.width * ratio, y: box.y, width: 0, height: box.height }
        : { x: box.x, y: box.y + box.height * ratio, width: box.width, height: 0 },
    });
    visit(node.first, {
      ...box,
      width: horizontal ? box.width * ratio : box.width,
      height: horizontal ? box.height : box.height * ratio,
    });
    visit(node.second, {
      x: box.x + (horizontal ? box.width * ratio : 0),
      y: box.y + (horizontal ? 0 : box.height * ratio),
      width: horizontal ? box.width * (1 - ratio) : box.width,
      height: horizontal ? box.height : box.height * (1 - ratio),
    });
  }
  visit(node, { x: 0, y: 0, width: 1, height: 1 });
  return { groups, dividers };
}
export function minimumLayoutSize(node: EditorLayoutNode): { width: number; height: number } {
  if (node.kind === 'group') return { width: 240, height: 180 };
  const a = minimumLayoutSize(node.first),
    b = minimumLayoutSize(node.second);
  // Account for unequal ratios, keeping every leaf usable on a phone by scrolling.
  return node.axis === 'horizontal'
    ? {
        width: Math.max(a.width / node.ratio, b.width / (1 - node.ratio)),
        height: Math.max(a.height, b.height),
      }
    : {
        width: Math.max(a.width, b.width),
        height: Math.max(a.height / node.ratio, b.height / (1 - node.ratio)),
      };
}
