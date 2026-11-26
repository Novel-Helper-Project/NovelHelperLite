import script from '@anh/compat-core/settings-pages-assets/settings-pages.js?raw';
import style from '@anh/compat-core/settings-pages-assets/settings-pages.css?raw';

export function settingsPagesAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const root = '/packages/webview/dist/spa';
  const text = path === `${root}/settings-pages.js` ? script : path === `${root}/settings-pages.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}
