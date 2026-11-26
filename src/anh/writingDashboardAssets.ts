import script from '@anh/compat-core/writing-dashboard-assets/writing-dashboard.js?raw';
import style from '@anh/compat-core/writing-dashboard-assets/writing-dashboard.css?raw';

export function writingDashboardAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const root = '/packages/webview/dist/spa';
  const text = path === `${root}/writing-dashboard.js` ? script : path === `${root}/writing-dashboard.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}
