import script from '@anh/compat-core/role-relationship-graph-assets/role-relationship-graph.js?raw';
import style from '@anh/compat-core/role-relationship-graph-assets/role-relationship-graph.css?raw';

export function relationshipGraphAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const root = '/packages/webview/dist/spa';
  const text = path === `${root}/role-relationship-graph.js` ? script : path === `${root}/role-relationship-graph.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}
