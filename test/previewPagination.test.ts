// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';
import script from '../../andrea-novel-helper/media/preview.js?raw';
/** Execute the original reader's page patch function against real DOM nodes. */
const start = script.indexOf('function buildPatchedPageHTML(');
const end = script.indexOf('function bumpUi()', start);
const patch = runInNewContext(`${script.slice(start, end)}; buildPatchedPageHTML;`, { document }) as (page: number, from: number, to: number, html: string) => string;
describe('Code reader pagination regression', () => {
  it('inserts a nested text or list block once and preserves adjacent source blocks', () => {
    document.body.innerHTML = '<div class="anh-page" data-page="0"><div data-line="0"><pre>前文</pre></div><div data-line="1"><pre>旧文</pre></div><div data-line="2"><pre>后文</pre></div></div>';
    const html = patch(0, 1, 1, '<div data-line="1"><pre>手机记录的灵感。<span>安娜</span></pre></div>');
    const result = document.createElement('div'); result.innerHTML = html;
    expect(result.textContent).toBe('前文手机记录的灵感。安娜后文');
    expect(result.children).toHaveLength(3); expect(result.querySelectorAll('pre')).toHaveLength(3);
    const again = patch(0, 1, 1, '<div data-line="1" data-md-kind="list"><pre><span>•甲</span>\n<span>•乙</span></pre></div>');
    result.innerHTML = again; expect(result.querySelectorAll('pre')).toHaveLength(3);
  });
});
