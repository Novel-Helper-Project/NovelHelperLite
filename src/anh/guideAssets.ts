/** Code owns every guide document, script and image; the host only serves bundled resources. */
const texts = import.meta.glob<string>([
  '../../../andrea-novel-helper/media/guide.{html,js}',
  '../../../andrea-novel-helper/media/doc-viewer.{html,js}',
  '../../../andrea-novel-helper/media/wizard.{html,js}',
  '../../../andrea-novel-helper/media/hello.{html,js}',
  '../../../andrea-novel-helper/media/time-stats.{html,js}',
  '../../../andrea-novel-helper/media/recommended-extensions.json',
  '../../../andrea-novel-helper/media/docs/*.html',
], { eager: true, query: '?raw', import: 'default' });
const images = import.meta.glob<string>([
  '../../../andrea-novel-helper/images/**/*',
  '../../../andrea-novel-helper/media/hello-icons/*.svg',
], { eager: true, query: '?url', import: 'default' });
const prefix = '../../../andrea-novel-helper/';

export function resolveAnhAssetUrl(path: string): string {
  const normalized = path.replace(/^\.?\//, '').replace(/\\/g, '/');
  return images[prefix + normalized] ?? '';
}
export function readAnhGuideText(path: string): Promise<string> {
  const text = texts[prefix + path];
  if (text === undefined) return Promise.reject(new Error(`Unknown ANH guide resource: ${path}`));
  return Promise.resolve(text);
}
const guideAssetCache = new Map<string, Promise<{ bytes: Uint8Array; mime: string } | undefined>>();

export function readAnhGuideAsset(path: string): Promise<{ bytes: Uint8Array; mime: string } | undefined> {
  const key = prefix + path.replace(/^\//, '');
  const text = texts[key];
  if (text !== undefined) {
    return Promise.resolve({
      bytes: new TextEncoder().encode(text),
      mime: path.endsWith('.js') ? 'text/javascript' : 'text/html',
    });
  }
  const url = images[key];
  if (url === undefined) return Promise.resolve(undefined);
  let cached = guideAssetCache.get(key);
  if (!cached) {
    cached = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Cannot read ANH image: ${path}`);
        return {
          bytes: new Uint8Array(await response.arrayBuffer()),
          mime: path.endsWith('.svg')
            ? 'image/svg+xml'
            : path.endsWith('.png')
              ? 'image/png'
              : 'application/octet-stream',
        };
      })
      .catch((error) => {
        guideAssetCache.delete(key);
        throw error;
      });
    guideAssetCache.set(key, cached);
  }
  return cached;
}
export function listAnhGuideFiles(directory: string) {
  return Promise.resolve([...Object.keys(texts), ...Object.keys(images)]
    .map(key => key.slice(prefix.length)).filter(path => path.startsWith(directory + '/')));
}
