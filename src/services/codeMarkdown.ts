import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import { markdownImageResource, type ResourceMarkdown } from './codeMarkdownResources';

export type CodeMarkdown = string | ResourceMarkdown;
const schemes = /^(?:https?:|mailto:|file:|untitled:|andrea-outline:)/i;

/** Resolve against the document base URI, as MarkdownString does in Code. */
export function resolveCodeMarkdownLink(href: string, markdown: CodeMarkdown): string | undefined {
  if (/^command:/i.test(href)) return href;
  if (schemes.test(href)) return href;
  if (typeof markdown === 'string' || !markdown.baseUri) return undefined;
  try {
    const resolved = new URL(href, markdown.baseUri.toString()).toString();
    return schemes.test(resolved) ? resolved : undefined;
  } catch {
    return undefined;
  }
}

export interface CodeMarkdownLinkHost {
  executeCommand(id: string, ...args: unknown[]): Promise<unknown>;
  openUri(uri: string): Promise<unknown>;
}

export async function openCodeMarkdownLink(
  href: string,
  markdown: CodeMarkdown,
  host: CodeMarkdownLinkHost,
): Promise<boolean> {
  const uri = resolveCodeMarkdownLink(href, markdown);
  if (!uri) return false;
  if (!/^command:/i.test(uri)) {
    await host.openUri(uri);
    return true;
  }
  if (typeof markdown === 'string') return false;
  const match = /^command:([^?#]+)(?:\?([^#]*))?(?:#.*)?$/i.exec(uri);
  if (!match) return false;
  let id: string, args: unknown[];
  try {
    id = decodeURIComponent(match[1]!);
    const trust = markdown.isTrusted;
    if (trust !== true && !(typeof trust === 'object' && trust.enabledCommands.includes(id)))
      return false;
    const value: unknown = match[2] ? JSON.parse(decodeURIComponent(match[2])) : [];
    args = Array.isArray(value) ? value : [value];
  } catch (error) {
    if (error instanceof URIError || error instanceof SyntaxError) return false;
    throw error;
  }
  await host.executeCommand(id, ...args);
  return true;
}

/** Shared UI renderer: plain strings stay literal; HTML is sanitized even when explicitly enabled. */
export function renderCodeMarkdown(markdown: CodeMarkdown): string {
  if (typeof markdown === 'string')
    return MarkdownIt().utils.escapeHtml(markdown).replace(/\r?\n/g, '<br>');
  const parser = new MarkdownIt({ html: markdown.supportHtml === true, linkify: true });
  parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
  const validate = parser.validateLink.bind(parser);
  parser.validateLink = (href) =>
    /^(?:command:|file:)/i.test(href) || validate(href) || /^data:image\/svg\+xml,/i.test(href);
  parser.renderer.rules.link_open = (tokens, index, options, _env, self) => {
    const token = tokens[index]!;
    const href = token.attrGet('href') ?? '';
    token.attrSet('data-code-href', href);
    token.attrSet('href', '#');
    return self.renderToken(tokens, index, options);
  };
  parser.renderer.rules.image = (tokens, index, options, _env, self) => {
    const token = tokens[index]!;
    const src = token.attrGet('src') ?? '';
    const resolved = resolveCodeMarkdownLink(src, markdown);
    const resource = markdownImageResource(src, markdown);
    // Local file resources require a host resource bridge; do not expose file URLs to WebViews.
    if (
      !resource &&
      !/^data:image\/(?:png|gif|jpe?g|webp|svg\+xml)[;,]/i.test(src) &&
      !/^https?:/i.test(resolved ?? '')
    )
      return '';
    token.attrSet('src', resource ?? resolved ?? src);
    token.attrSet('alt', token.content);
    return self.renderToken(tokens, index, options);
  };
  if (markdown.supportThemeIcons) {
    parser.inline.ruler.before('text', 'code-theme-icon', (state, silent) => {
      const match = /^\$\(([\w-]+)(~spin)?\)/.exec(state.src.slice(state.pos));
      if (!match) return false;
      if (!silent) {
        const token = state.push('html_inline', '', 0);
        token.content = `<span aria-hidden="true" class="codicon codicon-${match[1]}${match[2] ? ' codicon-modifier-spin' : ''}"></span>`;
      }
      state.pos += match[0].length;
      return true;
    });
  }
  const html = DOMPurify.sanitize(parser.render(markdown.value), {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'em',
      's',
      'del',
      'a',
      'img',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
      'hr',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'span',
      'div',
    ],
    ALLOWED_ATTR: [
      'href',
      'src',
      'alt',
      'title',
      'class',
      'aria-hidden',
      'data-code-href',
      'start',
      'align',
    ],
  });
  // HTML opt-in follows the same resource policy as Markdown image syntax.
  const fragment = new DOMParser().parseFromString(html, 'text/html');
  for (const image of fragment.querySelectorAll('img')) {
    const src = image.getAttribute('src') ?? '';
    const resource = markdownImageResource(src, markdown);
    const resolved = resolveCodeMarkdownLink(src, markdown);
    if (resource) image.setAttribute('src', resource);
    else if (/^https?:/i.test(resolved ?? '')) image.setAttribute('src', resolved!);
    else if (!/^data:image\/(?:png|gif|jpe?g|webp|svg\+xml|bmp|x-icon|avif)[;,]/i.test(src))
      image.remove();
  }
  return fragment.body.innerHTML;
}
