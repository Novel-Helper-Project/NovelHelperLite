import script from '@anh/compat-core/patchouli-preview/preview.js?raw';
import style from '@anh/compat-core/patchouli-preview/preview.css?raw';

const assetRoot = '/packages/webview/dist/spa';
export function patchouliAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const text = path === `${assetRoot}/preview.js` ? script : path === `${assetRoot}/preview.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}

