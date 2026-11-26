// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { MarkdownString } from '../src/services/codeRuntimePrimitives';
import {
  maskCodeMarkdownImages,
  prepareCodeMarkdownImages,
  markdownImageResource,
  resolveMarkdownImage,
} from '../src/services/codeMarkdownResources';
import { renderCodeMarkdown } from '../src/services/codeMarkdown';

function markdown(value: string, base = 'file:///book/roles/人物.md') {
  const result = new MarkdownString(value, true);
  result.baseUri = { toString: () => base } as vscode.Uri;
  result.isTrusted = { enabledCommands: ['role.open'] };
  return result;
}
function host() {
  let current = true;
  return {
    readFile: vi.fn(() => Promise.resolve(new Uint8Array([137, 80, 78, 71]))),
    stat: vi.fn(() => Promise.resolve({ size: 4 })),
    captureScope: () => () => current,
    switch: () => {
      current = false;
    },
  };
}
describe('workspace Markdown image resources', () => {
  it('loads inline, reference and HTML images once, preserves Markdown and trust, ignores fenced examples', async () => {
    const source = markdown(
      '![头像](../images/头像%20一.png "标题")\n\n![同一张][avatar]\n\n[avatar]: ../images/头像%20一.png\n\n<img src="../images/头像%20一.png" onerror="attack()">\n\n```md\n![例子](ignore.png)\n```',
    );
    source.supportHtml = true;
    const io = { ...host(), renderedImageUri: vi.fn((src: string) => `editor:${src}`) },
      result = await prepareCodeMarkdownImages(source, undefined, io);
    expect(io.readFile).toHaveBeenCalledTimes(1);
    expect(io.renderedImageUri).toHaveBeenCalledWith('../images/头像%20一.png', source);
    expect(result.uris?.['editor:../images/头像%20一.png']).toMatchObject({
      scheme: 'data',
      path: 'image/png;base64,iVBORw==',
    });
    expect(io.readFile).toHaveBeenCalledWith(
      'file:///book/images/%E5%A4%B4%E5%83%8F%20%E4%B8%80.png',
    );
    expect(source).not.toHaveProperty('uris');
    expect(result.value).toBe(source.value);
    expect(result.baseUri).toBe(source.baseUri);
    expect(result.isTrusted).toBe(source.isTrusted);
    const node = document.createElement('div');
    node.innerHTML = renderCodeMarkdown(result);
    expect(node.querySelectorAll('img')).toHaveLength(3);
    for (const image of node.querySelectorAll('img'))
      expect(image.getAttribute('src')).toBe('data:image/png;base64,iVBORw==');
    expect(node.querySelector('[onerror]')).toBeNull();
    expect(node.querySelector('code')?.textContent).toContain('![例子](ignore.png)');
  });
  it('handles native file URLs, Windows paths, base directories and UTF paths', async () => {
    const source = markdown(
      '![a](file:///C:/book/pic.png) ![b](C:/book/pic.png) ![c](../pic.png#preview)',
      'file:///C:/book/roles/人物.md',
    );
    const io = host(),
      result = await prepareCodeMarkdownImages(source, undefined, io);
    expect(io.readFile).toHaveBeenCalledTimes(1);
    for (const path of ['file:///C:/book/pic.png', 'C:/book/pic.png', '../pic.png#preview'])
      expect(markdownImageResource(path, result)).toBe('data:image/png;base64,iVBORw==');
    expect(resolveMarkdownImage('图.png', markdown('', 'file:///book/roles/'))).toBe(
      'file:///book/roles/%E5%9B%BE.png',
    );
    expect(resolveMarkdownImage('C:\\book\\图.png', source)).toBe('file:///C:/book/%E5%9B%BE.png');
    expect(resolveMarkdownImage('\\\\server\\book\\图.png', source)).toBe(
      'file://server/book/%E5%9B%BE.png',
    );
  });
  it('keeps local resources masked after missing files, unsupported schemes, unsafe types and invalid URI encoding', async () => {
    const source = markdown(
      '![missing](missing.png) ![html](bad.html) ![outside](outside.png) ![bad](%ZZ.png) ![custom](custom:pic.png) ![remote](https://example.org/pic.png)',
    );
    const io = host();
    io.readFile.mockRejectedValue(new Error('not in workspace'));
    const result = await prepareCodeMarkdownImages(source, undefined, io);
    expect(io.readFile).toHaveBeenCalledTimes(2);
    const node = document.createElement('div');
    node.innerHTML = renderCodeMarkdown(result);
    expect(node.querySelector('img[src^="file:"]')).toBeNull();
    expect(node.querySelector('img[src^="custom:"]')).toBeNull();
    expect(node.querySelector('img[src^="https:"]')?.getAttribute('src')).toBe(
      'https://example.org/pic.png',
    );
    expect(markdownImageResource('missing.png', result)).toMatch(/^data:image\/gif/);
    expect(maskCodeMarkdownImages(new MarkdownString('no images')).uris).toBeUndefined();
  });
  it.each(['scope', 'cancel'] as const)(
    'discards late image bytes after %s changes',
    async (reason) => {
      const source = markdown('![a](pic.png)'),
        io = host();
      let release!: (value: Uint8Array<ArrayBuffer>) => void,
        live = true;
      io.readFile.mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = prepareCodeMarkdownImages(source, () => live, io);
      await vi.waitFor(() => expect(io.readFile).toHaveBeenCalled());
      if (reason === 'scope') io.switch();
      else live = false;
      release(new Uint8Array([1, 2, 3]));
      expect(markdownImageResource('pic.png', await pending)).toMatch(/^data:image\/gif/);
    },
  );
  it('bounds individual and aggregate reads before loading oversized images', async () => {
    const source = markdown('![a](huge.png) ![b](one.png) ![c](two.png) ![d](three.png)'),
      io = host();
    io.stat.mockImplementation((uri?: string) =>
      Promise.resolve({ size: uri?.includes('huge') ? 9 * 1024 * 1024 : 8 * 1024 * 1024 }),
    );
    io.readFile.mockResolvedValue(new Uint8Array(8 * 1024 * 1024));
    const result = await prepareCodeMarkdownImages(source, undefined, io);
    expect(io.readFile).toHaveBeenCalledTimes(2);
    expect(markdownImageResource('huge.png', result)).toMatch(/^data:image\/gif/);
    expect(markdownImageResource('three.png', result)).toMatch(/^data:image\/gif/);
  });
});
