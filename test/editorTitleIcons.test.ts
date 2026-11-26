import { describe, expect, it, vi } from 'vitest';
import { CODE_EDITOR_CONTRIBUTIONS } from '@anh/compat-core';

vi.mock('monaco-editor', () => ({
  Uri: {
    parse: (v: string) => ({ toString: () => v, path: v }),
    file: (v: string) => ({ toString: () => `file://${v}`, path: v }),
  },
  editor: { defineTheme: vi.fn(), setTheme: vi.fn(), getModel: vi.fn(), createModel: vi.fn() },
}));

import { resolveAnhAssetUrl } from 'src/anh/guideAssets';
import { commands } from 'src/services/codeApi';
import { registerEditorContributions, resolveEditorTitle } from 'src/services/codeMenus';
import type { OpenFile } from 'src/stores/workspace';

describe('editor title icon resolution', () => {
  it('resolves all relative SVG icons referenced by Code contributions', () => {
    const iconPaths = [
      'images/preview_light.svg',
      'images/preview_dark.svg',
      'images/comments_light.svg',
      'images/comments_dark.svg',
      'images/checklist_light.svg',
      'images/checklist_dark.svg',
      'images/anh_logo_dark.svg',
    ];
    for (const path of iconPaths) {
      expect(resolveAnhAssetUrl(path), `missing asset for ${path}`).toBeTruthy();
    }
  });

  it('resolves non-empty icons for every primary markdown editor/title action', () => {
    const disposables = [
      registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS, { resolveIcon: resolveAnhAssetUrl }),
      ...[
        'myPreview.open',
        'myPreview.openPatchouli',
        'andrea.comments.open',
        'AndreaNovelHelper.openDoubleOutline',
        'AndreaNovelHelper.openOutlinePicker',
        'AndreaNovelHelper.openTypstPreview',
      ].map((id) => commands.registerCommand(id, () => undefined)),
    ];
    try {
      const mdFile: OpenFile = {
        uid: 1,
        path: '/book/chapter1.md',
        name: 'chapter1.md',
        content: '# Chapter 1',
        savedContent: '# Chapter 1',
        handle: null,
        mime: 'text/markdown',
        isImage: false,
      };
      for (const dark of [true, false]) {
        const { primary } = resolveEditorTitle(mdFile, { dark });
        const byCommand = new Map(primary.map((item) => [item.command, item]));
        for (const id of [
          'myPreview.open',
          'myPreview.openPatchouli',
          'andrea.comments.open',
          'AndreaNovelHelper.openDoubleOutline',
          'AndreaNovelHelper.openOutlinePicker',
          'AndreaNovelHelper.openTypstPreview',
        ]) {
          expect(byCommand.get(id)?.icon, `missing icon for ${id} (dark=${dark})`).toBeTruthy();
        }
      }
    } finally {
      disposables.forEach((d) => d.dispose());
    }
  });
});
