// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
vi.mock('monaco-editor', () => ({
  Uri: {
    file: (path: string) => ({
      toString: () => 'file:///' + path.replace(/\\/g, '/').replace(/^\//, ''),
    }),
  },
}));
import { buildRoleMarkdownContent } from '@anh/compat-core';
import { MarkdownString } from '../src/services/codeRuntimePrimitives';
import { codeViewWelcomeBlocks } from '../src/services/codeViewWelcome';
import { buildAnhRoleMarkdown } from '../src/anh/roleMarkdown';
import {
  openCodeMarkdownLink,
  renderCodeMarkdown,
  resolveCodeMarkdownLink,
} from '../src/services/codeMarkdown';

function render(markdown: string | vscode.MarkdownString) {
  const node = document.createElement('div');
  node.innerHTML = renderCodeMarkdown(markdown);
  return node;
}
describe('Lite Editor MarkdownString rendering', () => {
  it('renders standalone welcome links as buttons and only trusts parsed command links outside code', () => {
    const blocks = codeViewWelcomeBlocks('欢迎 **写作**，也可[刷新](command:extension.refresh)。\n\n[创建 $(add)](command:extension.create?%5B%22book%22%5D "新工程")\n\n```md\n[示例](command:never.run)\n```\n\n    [缩进](command:never.indented)');
    expect(blocks.map(block => block.kind)).toEqual(['markdown', 'button', 'markdown']);
    expect(blocks[1]).toMatchObject({ kind: 'button', href: 'command:extension.create?%5B%22book%22%5D', label: '创建 $(add)', tooltip: '新工程' });
    expect(blocks[0]?.markdown.isTrusted).toEqual({ enabledCommands: ['extension.refresh'] });
    expect(blocks[1]?.markdown.isTrusted).toEqual({ enabledCommands: ['extension.create'] });
    expect(blocks[2]?.markdown.isTrusted).toEqual({ enabledCommands: [] });
    expect(render(blocks[0]!.markdown).querySelector('strong')?.textContent).toBe('写作');
    const unsafe = codeViewWelcomeBlocks('<script>alert(1)</script>\n[坏](javascript:alert(1))');
    expect(unsafe.every(block => block.kind === 'markdown')).toBe(true);
    expect(render(unsafe[0]!.markdown).querySelector('script')).toBeNull();
  });
  it('renders Code-owned role details, styles, Chinese lists, paths and SVG swatches without Node globals', () => {
    const role = {
      name: '安娜',
      type: '主角',
      aliases: ['Anna'],
      fixs: ['安娜·李'],
      affiliation: '北方',
      description: '一、冷静\n二、勇敢',
      sourcePath: 'C:\\book\\人物.md',
      packagePath: 'novel-helper/roles',
      style: {
        color: '#123456',
        backgroundColor: '#456789',
        bold: true,
        italic: true,
        strikethrough: true,
        underline: true,
      },
      生平: '**出生**于北城',
      lookupKeys_boundTags: ['角色/安娜'],
    };
    const before = structuredClone(role);
    const markdown = buildAnhRoleMarkdown(role, '#987654');
    expect(markdown.value).toBe(
      buildRoleMarkdownContent(role, { defaultColor: '#987654', boundTags: ['角色/安娜'] }),
    );
    expect(markdown.isTrusted).toBeUndefined();
    expect(markdown.baseUri?.toString()).toBe('file:///C:/book/人物.md');
    const node = render(markdown);
    expect([...node.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      '冷静',
      '勇敢',
    ]);
    for (const text of [
      '别名',
      'Anna',
      '修复',
      '安娜·李',
      '人物.md',
      '绑定标签 / 外部别名',
      '角色/安娜',
      '前景色',
      '背景色',
      '粗体',
      '斜体',
      '删除线',
      '下划线',
      '出生',
    ]) {
      expect(node.textContent).toContain(text);
    }
    expect(node.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/);
    expect(decodeURIComponent(node.querySelector('img')!.getAttribute('src')!)).toContain(
      'fill="#FFD700"',
    );
    expect(role).toEqual(before);
  });
  it('keeps strings literal and handles theme icons only when enabled, outside code and escaped text', () => {
    expect(render('**名字** <script>x</script>\n换行').querySelector('strong')).toBeNull();
    expect(render('**名字** <script>x</script>\n换行').textContent).toContain('<script>x</script>');
    const source = '前缀 $(book) 后缀 `$(book)` \\$(book) $(sync~spin)';
    const node = render(new MarkdownString(source, true));
    expect(node.querySelectorAll('.codicon')).toHaveLength(2);
    expect(node.querySelector('.codicon-sync.codicon-modifier-spin')).not.toBeNull();
    expect(node.querySelector('code')?.textContent).toBe('$(book)');
    expect(render(new MarkdownString(source)).querySelector('.codicon')).toBeNull();
  });
  it('sanitizes explicitly enabled HTML and blocks executable links without losing normal Markdown', () => {
    const markdown = new MarkdownString(
      '<script>attack()</script><img src=x onerror="attack()"><svg onload="attack()"></svg><b>保留</b>\n\n[危险](javascript:alert(1)) **强调**',
    );
    markdown.supportHtml = true;
    const node = render(markdown);
    expect(
      node.querySelector('script, svg, [onerror], [onload], a[href^="javascript:"]'),
    ).toBeNull();
    expect(node.textContent).toContain('保留');
    expect(node.querySelector('strong')?.textContent).toBe('强调');
    expect(render(new MarkdownString('<b>字面 HTML</b>')).textContent).toContain(
      '<b>字面 HTML</b>',
    );
  });
  it('resolves base URIs and routes links through host APIs with an explicit command allowlist', async () => {
    const host = {
      executeCommand: vi.fn().mockResolvedValue(undefined),
      openUri: vi.fn().mockResolvedValue(undefined),
    };
    const markdown = new MarkdownString('[打开](../chapter.md)');
    markdown.baseUri = { toString: () => 'file:///book/roles/人物.md' } as vscode.Uri;
    expect(resolveCodeMarkdownLink('../chapter.md', markdown)).toBe('file:///book/chapter.md');
    expect(await openCodeMarkdownLink('../chapter.md', markdown, host)).toBe(true);
    expect(host.openUri).toHaveBeenCalledWith('file:///book/chapter.md');
    const uri = 'command:anh.open?' + encodeURIComponent(JSON.stringify(['人物', 2]));
    expect(
      render(new MarkdownString(`[命令](${uri})`))
        .querySelector('a')
        ?.getAttribute('data-code-href'),
    ).toBe(uri);
    expect(await openCodeMarkdownLink(uri, markdown, host)).toBe(false);
    markdown.isTrusted = { enabledCommands: ['anh.open'] };
    expect(await openCodeMarkdownLink(uri, markdown, host)).toBe(true);
    expect(host.executeCommand).toHaveBeenCalledWith('anh.open', '人物', 2);
    expect(await openCodeMarkdownLink('command:anh.other', markdown, host)).toBe(false);
    expect(await openCodeMarkdownLink('command:anh.open?%ZZ', markdown, host)).toBe(false);
    expect(await openCodeMarkdownLink('javascript:alert(1)', markdown, host)).toBe(false);
    expect(await openCodeMarkdownLink('data:text/html,attack', markdown, host)).toBe(false);
    expect(await openCodeMarkdownLink('https://example.org', markdown, host)).toBe(true);
    expect(await openCodeMarkdownLink('command:anh.open', 'plain text', host)).toBe(false);
  });
});
