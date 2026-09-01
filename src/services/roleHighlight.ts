import * as monaco from 'monaco-editor';
import type { FsEntry } from 'src/services/filesystem';
import { loadRoleLibrary, type Role } from './roleCompatibility';
import { resolveRoleHighlightSegments } from './roleHighlightCore';

const DEFAULT_COLORS: Record<string, string> = {
  主角: '#FFD700',
  配角: '#ADD8E6',
  联动角色: '#90EE90',
  正则表达式: '#FFA500',
  敏感词: '#F87171',
  词汇: '#60A5FA',
};

let root: FsEntry | null = null;
let roleCache: { key: string; roles: Role[]; loadedAt: number } | null = null;
const decorationIds = new WeakMap<object, string[]>();
let styleElement: HTMLStyleElement | null = null;
export const ROLE_HIGHLIGHTS_CHANGED_EVENT = 'role-highlights-changed';

function notifyRoleHighlightsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ROLE_HIGHLIGHTS_CHANGED_EVENT));
}

export function setRoleHighlightRoot(entry: FsEntry | null): void {
  root = entry;
  roleCache = null;
  notifyRoleHighlightsChanged();
}

export function invalidateRoleHighlights(): void {
  roleCache = null;
  notifyRoleHighlightsChanged();
}

async function getRoles(): Promise<Role[]> {
  if (!root) return [];
  const key = root.path || root.name;
  if (roleCache && roleCache.key === key && Date.now() - roleCache.loadedAt < 2000) return roleCache.roles;
  const roles = await loadRoleLibrary(root);
  roleCache = { key, roles, loadedAt: Date.now() };
  return roles;
}

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 31 + value.charCodeAt(index)) | 0;
  }
  return result;
}

function roleStyle(role: Role): Record<string, unknown> {
  return role.style && typeof role.style === 'object' ? role.style : {};
}

function ensureStyle(foreground?: Role, background?: Role): string {
  const foregroundStyle = foreground ? roleStyle(foreground) : {};
  const backgroundStyle = background ? roleStyle(background) : {};
  const color =
    (typeof foregroundStyle.color === 'string' ? foregroundStyle.color : undefined) ||
    foreground?.color ||
    DEFAULT_COLORS[foreground?.type || ''] ||
    '#C4B5FD';
  const backgroundColor =
    (typeof backgroundStyle.backgroundColor === 'string' ? backgroundStyle.backgroundColor : undefined) ||
    background?.backgroundColor;
  const signature = JSON.stringify({
    foreground: foreground?.name,
    background: background?.name,
    foregroundStyle,
    color,
    backgroundColor,
  });
  const className = `anh-role-${Math.abs(hash(signature))}`;
  if (!styleElement && typeof document !== 'undefined') {
    styleElement = document.createElement('style');
    styleElement.id = 'anh-role-highlight-styles';
    document.head.appendChild(styleElement);
  }
  if (styleElement && !styleElement.textContent?.includes(`.${className}{`)) {
    const rules = [`.${className}{color:${color}!important;`];
    if (backgroundColor) rules.push(`background-color:${backgroundColor}!important;`);
    if (foregroundStyle.bold) rules.push('font-weight:700;');
    if (foregroundStyle.italic) rules.push('font-style:italic;');
    const decorations = [
      foregroundStyle.underline ? 'underline' : '',
      foregroundStyle.strikethrough ? 'line-through' : '',
    ].filter(Boolean);
    if (decorations.length) rules.push(`text-decoration:${decorations.join(' ')};`);
    rules.push('}');
    styleElement.appendChild(document.createTextNode(rules.join('')));
  }
  return className;
}

export async function applyRoleHighlights(
  editor: monaco.editor.IStandaloneCodeEditor,
  file: { path: string; content: string },
): Promise<void> {
  const old = decorationIds.get(editor) || [];
  const roles = await getRoles();
  if (!roles.length) {
    decorationIds.set(editor, editor.deltaDecorations(old, []));
    return;
  }
  const model = editor.getModel();
  if (!model) return;
  const segments = resolveRoleHighlightSegments(file.content, roles, {
    enableWordSegmentFilter: true,
    autoFilterMaxLength: 1,
  });
  const decorations = segments.map((segment) => ({
    range: monaco.Range.fromPositions(model.getPositionAt(segment.start), model.getPositionAt(segment.end)),
    options: {
      inlineClassName: ensureStyle(segment.foreground, segment.background),
      inlineClassNameAffectsLetterSpacing: false,
    },
  }));
  decorationIds.set(editor, editor.deltaDecorations(old, decorations));
}

export function clearRoleHighlights(editor: monaco.editor.IStandaloneCodeEditor): void {
  const old = decorationIds.get(editor) || [];
  decorationIds.set(editor, editor.deltaDecorations(old, []));
}
