import script from '@anh/compat-core/circle-packing-assets/circle-packing.js?raw';
import style from '@anh/compat-core/circle-packing-assets/circle-packing.css?raw';

export function circlePackingAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const root = '/packages/webview/dist/spa';
  const text = path === `${root}/circle-packing.js` ? script : path === `${root}/circle-packing.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}
