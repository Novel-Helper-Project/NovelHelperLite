import type * as vscode from 'vscode';
import { registerPortableGuidePage, registerPortableDocViewerPage } from '@anh/compat-core/guide';
import { readAnhGuideAsset, readAnhGuideText, listAnhGuideFiles } from './guideAssets';

export function registerAnhGuidePages(context: vscode.ExtensionContext) {
  const host = {
    readText: readAnhGuideText,
    listFiles: listAnhGuideFiles,
    async readFile(path: string) {
      const asset = await readAnhGuideAsset(path);
      if (!asset) throw new Error(`Unknown ANH guide resource: ${path}`);
      return asset.bytes;
    },
  };
  registerPortableGuidePage(context, host);
  registerPortableDocViewerPage(context, host);
}
