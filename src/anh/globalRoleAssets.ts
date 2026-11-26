import script from '@anh/compat-core/global-role-panel-assets/global-role-panel.js?raw';
import style from '@anh/compat-core/global-role-panel-assets/global-role-panel.css?raw';

export function globalRoleAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const root = '/packages/webview/dist/spa';
  const text = path === `${root}/global-role-panel.js` ? script : path === `${root}/global-role-panel.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}
