import Fs, { type FsEntry } from './filesystem';
import {
  CODE_NOTES_PATHS,
  loadNotesOutlineTree,
  sanitizeMarkdownName,
} from './notesOutlineCompatibility';
import { resolveProjectEntry, writeProjectText } from './projectCompatibility';

export const NOTE_TEMPLATES = [
  { id: 'idea', label: '灵感', body: '' },
  { id: 'scene', label: '场景', body: '## 画面\n\n\n## 冲突\n\n\n## 转折\n\n' },
  { id: 'dialogue', label: '对白', body: '## 人物\n\n\n## 对白\n\n\n## 潜台词\n\n' },
  { id: 'checklist', label: '待办', body: '- [ ] \n- [ ] \n- [ ] \n' },
] as const;

export interface NoteCard {
  entry: FsEntry;
  relativePath: string;
  title: string;
  content: string;
  preview: string;
  modified: number;
  error?: string;
}

export function noteTitle(content: string, fallback: string): string {
  return /^#\s+(.+)$/mu.exec(content)?.[1]?.trim() || fallback.replace(/\.md$/iu, '');
}

export function notePreview(content: string): string {
  return content
    .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '')
    .replace(/^#\s+.*$/mu, '')
    .trim()
    .slice(0, 280);
}

export async function loadNoteCards(root: FsEntry): Promise<NoteCard[]> {
  const tree = await loadNotesOutlineTree(root, 'notes');
  const cards: NoteCard[] = [];
  const visit = async (nodes: typeof tree): Promise<void> => {
    for (const node of nodes) {
      if (node.kind === 'directory') {
        await visit(node.children || []);
        continue;
      }
      try {
        const content = await Fs.readText(node.entry);
        const stat = await Fs.stat(node.entry);
        cards.push({
          entry: node.entry,
          relativePath: node.relativePath,
          title: noteTitle(content, node.label),
          content,
          preview: notePreview(content),
          modified: stat.modified || 0,
        });
      } catch (error) {
        cards.push({
          entry: node.entry,
          relativePath: node.relativePath,
          title: node.label,
          content: '',
          preview: '',
          modified: 0,
          error: String(error),
        });
      }
    }
  };
  await visit(tree);
  return cards;
}

export function filterNoteCards(
  cards: NoteCard[],
  query: string,
  pins: readonly string[],
  sort: 'recent' | 'title',
): NoteCard[] {
  const words = query.trim().normalize('NFC').toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  return cards
    .filter((card) => {
      const text = `${card.title}\n${card.content}\n${card.relativePath}`
        .normalize('NFC')
        .toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(
      (a, b) =>
        Number(pins.includes(b.relativePath)) - Number(pins.includes(a.relativePath)) ||
        (sort === 'recent' ? b.modified - a.modified : 0) ||
        a.title.localeCompare(b.title, 'zh-CN') ||
        a.relativePath.localeCompare(b.relativePath, 'zh-CN'),
    );
}


/** Plain Markdown in Code's notes directory; never serialize a Lite-specific note database. */
export function captureNote(
  root: FsEntry,
  title: string,
  body: string,
  now = new Date(),
): Promise<FsEntry> {
  const save = async () => {
    if (!title.trim() && !body.trim()) throw new Error('先写下一点灵感再保存');
    const heading =
      (title.trim() || body.trim().split(/\r?\n/u)[0] || '灵感')
        .replace(/^#+\s*/u, '')
        .replace(/[\r\n]/gu, ' ')
        .slice(0, 80) || '灵感';
    const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((value) => String(value).padStart(2, '0'))
      .join('-');
    const base = sanitizeMarkdownName(`${stamp} ${heading}`).slice(0, -3);
    let name = `${base}.md`;
    let suffix = 2;
    while (await resolveProjectEntry(root, `${CODE_NOTES_PATHS.notes}/${name}`))
      name = `${base}-${suffix++}.md`;
    return writeProjectText(
      root,
      `${CODE_NOTES_PATHS.notes}/${name}`,
      `# ${heading}\n\n${body}${body.endsWith('\n') ? '' : '\n'}`,
    );
  };
  return withWorkspaceMutation(save);
}
import { withWorkspaceMutation } from './workspaceMutation';
