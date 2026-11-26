import MarkdownIt from 'markdown-it';
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { MarkdownString } from './codeRuntimePrimitives';

export type ResourceMarkdown = vscode.MarkdownString & Pick<monaco.IMarkdownString, 'uris'>;
export interface CodeMarkdownResourceHost {
  readFile(uri: string): Promise<Uint8Array>;
  stat?(uri: string): Promise<{ size: number }>;
  /** Monaco resolves raw Markdown paths before consulting its `uris` mapping. */
  renderedImageUri?(src: string, markdown: vscode.MarkdownString): string;
  /** Capture once, before any asynchronous reads. */
  captureScope(): () => boolean;
}
let host: CodeMarkdownResourceHost | undefined;
export function setCodeMarkdownResourceHost(value: CodeMarkdownResourceHost) {
  const previous = host;
  host = value;
  return {
    dispose() {
      if (host === value) host = previous;
    },
  };
}
export function captureMarkdownResourceScope() {
  return host?.captureScope() ?? (() => true);
}
const emptyImage = {
  scheme: 'data',
  path: 'image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=',
};
const maxImageBytes = 8 * 1024 * 1024;
const maxTotalBytes = 16 * 1024 * 1024;
const mimeTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
};

/** Same base-file/base-directory rule used by Code and Monaco. */
export function resolveMarkdownImage(
  src: string,
  markdown: vscode.MarkdownString,
): string | undefined {
  try {
    // Absolute Windows paths are file resources, not custom URI schemes.
    const path = src.replace(/\\/g, '/');
    if (/^[A-Za-z]:\//.test(path)) return new URL(`file:///${path}`).toString();
    if (/^\\\\/.test(src)) return new URL(`file:${path}`).toString();
    return new URL(path, markdown.baseUri?.toString()).toString();
  } catch {
    return undefined;
  }
}

function imageSources(markdown: vscode.MarkdownString): string[] {
  if (!markdown.value.includes('![') && !(markdown.supportHtml && /<img\b/i.test(markdown.value)))
    return [];
  const parser = new MarkdownIt({ html: markdown.supportHtml === true });
  // Marked (Monaco) retains raw Unicode and percent escapes. Keep those keys as well as URL keys.
  parser.normalizeLink = (href) => href;
  const validate = parser.validateLink.bind(parser);
  parser.validateLink = (href) => /^file:/i.test(href) || validate(href);
  const result = new Set<string>();
  const visit = (tokens: ReturnType<typeof parser.parse>) => {
    for (const token of tokens) {
      if (token.type === 'image') result.add(token.attrGet('src') ?? '');
      if (
        markdown.supportHtml &&
        token.type.startsWith('html_') &&
        typeof DOMParser !== 'undefined'
      ) {
        const fragment = new DOMParser().parseFromString(token.content, 'text/html');
        for (const image of fragment.querySelectorAll('img[src]'))
          result.add(image.getAttribute('src')!);
      }
      if (token.children) visit(token.children);
    }
  };
  visit(parser.parse(markdown.value, {}));
  return [...result];
}

/** Block local URLs synchronously while a host read is pending. Source Markdown stays unchanged. */
export function maskCodeMarkdownImages(
  markdown: vscode.MarkdownString,
  resourceHost = host,
): ResourceMarkdown {
  const uris = Object.create(null) as NonNullable<monaco.IMarkdownString['uris']>;
  for (const src of imageSources(markdown)) {
    const resolved = resolveMarkdownImage(src, markdown);
    if (!/^(?:https?:|data:image\/)/i.test(resolved ?? src)) {
      uris[src] = emptyImage;
      if (resolved) uris[resolved] = emptyImage;
      const rendered = resourceHost?.renderedImageUri?.(src, markdown);
      if (rendered) uris[rendered] = emptyImage;
    }
  }
  return Object.keys(uris).length
    ? Object.assign(new MarkdownString(), markdown, { uris })
    : markdown;
}

export function markedStringMarkdown(
  value: vscode.MarkedString | vscode.MarkdownString,
): vscode.MarkdownString {
  if (typeof value === 'string') return new MarkdownString(value);
  if ('language' in value) {
    const markdown = new MarkdownString().appendCodeblock(value.value, value.language);
    markdown.value = markdown.value.slice(1, -1);
    return markdown;
  }
  return value;
}

/** Read through workspace.fs only: never open a binary as a text model or expose file:// to WebViews.
 * Data URIs are owned by the returned Markdown value, so closing a result releases them without a
 * global Blob URL cache. Reads and result size are bounded; failed/missing resources stay masked.
 */
export async function prepareCodeMarkdownImages(
  markdown: vscode.MarkdownString,
  alive: () => boolean = () => true,
  resourceHost = host,
): Promise<ResourceMarkdown> {
  const result = maskCodeMarkdownImages(markdown, resourceHost);
  if (!result.uris || !resourceHost || !alive()) return result;
  const current = resourceHost.captureScope();
  const valid = () => alive() && current();
  let total = 0,
    count = 0;
  const cache = new Map<string, monaco.UriComponents>();
  for (const src of imageSources(markdown)) {
    if (!valid()) return maskCodeMarkdownImages(markdown, resourceHost);
    const resolved = resolveMarkdownImage(src, markdown);
    if (!resolved || !/^file:/i.test(resolved)) continue;
    const url = new URL(resolved);
    url.hash = '';
    url.search = '';
    const key = url.toString();
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      continue;
    }
    const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
    const mime = extension ? mimeTypes[extension] : undefined;
    if (!mime) continue;
    let image = cache.get(key);
    if (!image) {
      if (++count > 32) continue;
      try {
        const size = (await resourceHost.stat?.(key))?.size;
        if (!valid()) return maskCodeMarkdownImages(markdown, resourceHost);
        if (size !== undefined && (size > maxImageBytes || total + size > maxTotalBytes)) continue;
        const bytes = await resourceHost.readFile(key);
        if (!valid()) return maskCodeMarkdownImages(markdown, resourceHost);
        total += bytes.byteLength;
        if (bytes.byteLength > maxImageBytes || total > maxTotalBytes) continue;
        let binary = '';
        for (let start = 0; start < bytes.length; start += 0x8000)
          binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
        image = { scheme: 'data', path: `${mime};base64,${btoa(binary)}` };
        cache.set(key, image);
      } catch {
        continue;
      }
    }
    result.uris[src] = image;
    result.uris[resolved] = image;
    const rendered = resourceHost.renderedImageUri?.(src, markdown);
    if (rendered) result.uris[rendered] = image;
  }
  return valid() ? result : maskCodeMarkdownImages(markdown, resourceHost);
}

export function markdownImageResource(src: string, markdown: ResourceMarkdown): string | undefined {
  const resolved = resolveMarkdownImage(src, markdown);
  const resource = markdown.uris?.[resolved ?? src] ?? markdown.uris?.[src];
  return resource?.scheme === 'data' && resource.path?.startsWith('image/')
    ? `data:${resource.path}`
    : undefined;
}
