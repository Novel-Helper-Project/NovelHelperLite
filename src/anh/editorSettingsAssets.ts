import script from '@anh/compat-core/editor-settings-assets/editor-settings-enhanced.js?raw';
import style from '@anh/compat-core/editor-settings-assets/editor-settings-enhanced.css?raw';

export function editorSettingsAsset(path: string): { bytes: Uint8Array; mime: string } | undefined {
  const root = '/packages/webview/dist/spa';
  const text = path === `${root}/editor-settings-enhanced.js` ? script : path === `${root}/editor-settings-enhanced.css` ? style : undefined;
  return text === undefined ? undefined : { bytes: new TextEncoder().encode(text), mime: path.endsWith('.js') ? 'text/javascript' : 'text/css' };
}
