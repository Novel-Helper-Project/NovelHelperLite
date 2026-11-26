import MarkdownIt from 'markdown-it';
import { MarkdownString } from './codeRuntimePrimitives';

const parser = new MarkdownIt({ html: false });
export function codeViewWelcomeCommand(href: string): string | undefined {
  const match = /^command:([^?#]+)(?:[?#]|$)/i.exec(href);
  try { return match ? decodeURIComponent(match[1]!) : undefined; }
  catch { return undefined; }
}
function markdown(value: string) {
  const content = new MarkdownString(value, true), enabledCommands = new Set<string>();
  const walk = (tokens: ReturnType<typeof parser.parse>) => {
    for (const token of tokens) {
      if (token.type === 'link_open') {
        const id = codeViewWelcomeCommand(token.attrGet('href') ?? '');
        if (id) enabledCommands.add(id);
      }
      if (token.children) walk(token.children);
    }
  };
  walk(parser.parse(value, {}));
  content.isTrusted = { enabledCommands: [...enabledCommands] };
  return content;
}
export type CodeViewWelcomeBlock =
  | { kind: 'markdown'; markdown: MarkdownString }
  | { kind: 'button'; markdown: MarkdownString; href: string; label: string; tooltip: string };

/** Code renders a standalone Markdown link as a welcome button; ordinary text stays Markdown. */
export function codeViewWelcomeBlocks(contents: string): CodeViewWelcomeBlock[] {
  const blocks: CodeViewWelcomeBlock[] = [], lines: string[] = [];
  const flush = () => { if (lines.some(line => line.trim())) blocks.push({ kind: 'markdown', markdown: markdown(lines.join('\n')) }); lines.length = 0; };
  let fence: string | undefined;
  for (const line of contents.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && /^ {0,3}(?:`+|~+)\s*$/.test(line)) fence = undefined;
      lines.push(line); continue;
    }
    const tokens = !fence && !/^(?: {4}|\t)/.test(line) ? parser.parse(line.trim(), {}) : [];
    const children = tokens.length === 3 && tokens[0]?.type === 'paragraph_open' ? tokens[1]?.children : undefined;
    if (children?.[0]?.type === 'link_open' && children.at(-1)?.type === 'link_close'
      && children.slice(1, -1).every(token => !['link_open', 'link_close', 'image', 'softbreak', 'hardbreak'].includes(token.type))) {
      flush();
      blocks.push({ kind: 'button', markdown: markdown(line.trim()), href: children[0].attrGet('href') ?? '',
        label: children.slice(1, -1).map(token => token.content).join(''), tooltip: children[0].attrGet('title') ?? '' });
    } else lines.push(line);
  }
  flush(); return blocks;
}
