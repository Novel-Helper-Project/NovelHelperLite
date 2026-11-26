// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { patchouliBlockOffset, patchouliRoleTargets } from '../../andrea-novel-helper/packages/webview/src/components/patchouliRoleTargets';

describe('original Patchouli source-line highlight targets', () => {
  it('colors nested source wrappers only once instead of shifting descendant offsets', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div data-line="4"><pre data-line="4" data-md-offset="0">安娜继续写作</pre><pre data-line="4" data-md-offset="6">安娜继续写作</pre></div>';
    const targets = patchouliRoleTargets(root, 4);
    expect(targets.map(block => block.tagName)).toEqual(['PRE', 'PRE']);
    for (const block of targets) {
      const range = document.createRange(); range.setStart(block.firstChild!, 0); range.setEnd(block.firstChild!, 2);
      const span = document.createElement('span'); span.className = 'anh-role-color'; range.surroundContents(span);
    }
    expect([...root.querySelectorAll('.anh-role-color')].map(span => span.textContent)).toEqual(['安娜', '安娜']);
    expect(root.querySelector('.anh-role-color .anh-role-color')).toBeNull();
    expect(root.textContent).toBe('安娜继续写作安娜继续写作');
  });
  it('retains independent line fragments and their absolute source offsets across pages', () => {
    const root = document.createElement('div');
    root.innerHTML = '<section data-line="2"><div data-line="2"><pre data-line="2" data-md-offset="72">安娜</pre></div></section><pre data-line="2" data-md-offset="144">北城</pre><pre data-line="3">另一行</pre>';
    expect(patchouliRoleTargets(root, 2).map(block => [block.getAttribute('data-md-offset'), block.textContent])).toEqual([['72', '安娜'], ['144', '北城']]);
    expect(patchouliRoleTargets(root, 3).map(block => block.textContent)).toEqual(['另一行']);
    expect(patchouliRoleTargets(root, 99)).toEqual([]);
  });
  it('adds consumed page text when PRE inherits its source line from a wrapper', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div data-line="3" data-md-offset="144"><pre data-md-split-offset="63">落，安娜继续写作。</pre></div><div data-line="3" data-md-offset="216"><pre>安娜</pre></div>';
    expect(patchouliRoleTargets(root, 3).map(patchouliBlockOffset)).toEqual([207, 216]);
    // The role begins at absolute source offset 209, two characters into the
    // continuation. Using the unsplit 144 would silently miss this role.
    const block = patchouliRoleTargets(root, 3)[0]!;
    expect(block.textContent.slice(209 - patchouliBlockOffset(block), 211 - patchouliBlockOffset(block))).toBe('安娜');
  });
});
