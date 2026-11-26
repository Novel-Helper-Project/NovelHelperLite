import type { CodeWebviewContent } from './codeWebviews';
import { applyCodeWebviewTheme, readCodeWebviewTheme } from './codeWebviewTheme';
function safeJson(value: unknown) { return JSON.stringify(value ?? null).replace(/</g, '\\u003c'); }
/** Isolated bootstrap captures the parent bridge; extension code receives only the Code API. */
export async function prepareWebviewHtml(panel: CodeWebviewContent, token: string) {
  const revision = panel.render.revision;
  const valid = () => panel.current() && revision === panel.render.revision;
  const document = new DOMParser().parseFromString(panel.webview.html, 'text/html');
  applyCodeWebviewTheme(document, readCodeWebviewTheme());
  const cache = new Map<string, Promise<string>>();
  let totalBytes = 0;
  const resource = (value: string): Promise<string> => {
    if (!value.startsWith('anh-webview-resource:')) return Promise.resolve(value);
    let result = cache.get(value);
    if (!result) {
      result = (async () => {
        try {
          const { bytes, mime } = await panel.readResource(value);
          totalBytes += bytes.length;
          if (!valid() || totalBytes > 32 * 1024 * 1024) return 'about:blank';
          let binary = '';
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          return `data:${mime};base64,${btoa(binary)}`;
        } catch { return 'about:blank'; }
      })(); cache.set(value, result);
    }
    return result;
  };
  for (const element of document.querySelectorAll('[src],link[href]')) {
    const key = element.hasAttribute('src') ? 'src' : 'href';
    element.setAttribute(key, await resource(element.getAttribute(key)!));
  }
  // Original Code pages also embed HTML resource URLs in JSON inside inline scripts.
  // Resolve those before execution, including escaped HTML quotes, using the same root checks and byte budget.
  for (const script of document.querySelectorAll('script:not([src])')) {
    let source = script.textContent ?? '';
    const found = [...new Set(source.match(/anh-webview-resource:\/\/[^\\\s"'<>]+/g) ?? [])];
    for (const uri of found) source = source.split(uri).join(await resource(uri));
    script.textContent = source;
  }
  if (!valid()) throw new Error('Webview changed while loading');
  const bootstrap = document.createElement('script');
  bootstrap.textContent = `(() => {
    const parentWindow = window.parent, secret = ${safeJson(token)};
    const applyTheme = ${applyCodeWebviewTheme.toString()};
    let acquired = false, state = ${safeJson(panel.snapshotState())};
    const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const send = (kind,value) => parentWindow.postMessage({anhWebview:secret,kind,value:copy(value)},'*');
    const local = new Map(Object.entries(${safeJson(panel.snapshotStorage())}));
    const saveLocal = () => send('storage',Object.fromEntries(local));
    Object.defineProperty(window,'localStorage',{value:Object.freeze({
      get length(){return local.size;},key:index=>Array.from(local.keys())[index]??null,
      getItem:key=>local.get(String(key))??null,
      setItem:(key,value)=>{local.set(String(key),String(value));saveLocal();},
      removeItem:key=>{local.delete(String(key));saveLocal();},clear:()=>{local.clear();saveLocal();}
    })});
    const session = new Map();
    Object.defineProperty(window,'sessionStorage',{value:Object.freeze({
      get length(){return session.size;},key:index=>Array.from(session.keys())[index]??null,
      getItem:key=>session.get(String(key))??null,
      setItem:(key,value)=>{session.set(String(key),String(value));},
      removeItem:key=>{session.delete(String(key));},clear:()=>session.clear()
    })});
    Object.defineProperty(window,'acquireVsCodeApi',{value:()=>{
      if(acquired) throw new Error('An instance of the VS Code API has already been acquired');
      acquired=true;
      return Object.freeze({postMessage:value=>send('message',value),getState:()=>state,setState:value=>{state=copy(value);send('state',state);return value;}});
    },writable:false});
    window.addEventListener('message',event=>{
      if(event.source!==parentWindow||!event.data||event.data.anhWebview!==secret)return;
      event.stopImmediatePropagation();
      if(event.data.kind==='theme'){applyTheme(document,event.data.value);return;}
      window.dispatchEvent(new MessageEvent('message',{data:event.data.value}));
    },true);
    document.addEventListener('click',event=>{
      const link=event.target instanceof Element?event.target.closest('a[href]'):null;
      if(link&&/^(?:command|https?|mailto|tel):/i.test(link.getAttribute('href')||'')){event.preventDefault();send('link',link.getAttribute('href'));}
    });
    window.addEventListener('load',()=>send('ready'));
  })();`;
  document.head.prepend(bootstrap);
  return '<!doctype html>\n' + document.documentElement.outerHTML;
}

/** Dynamic HTML patches use the same resource permissions as the initial document. */
export async function prepareWebviewMessage(panel: CodeWebviewContent, message: unknown): Promise<unknown> {
  let total = 0;
  const resources = new Map<string, Promise<string>>();
  const resource = (uri: string) => {
    let result = resources.get(uri);
    if (!result) {
      result = (async () => {
        const { bytes, mime } = await panel.readResource(uri);
        total += bytes.length;
        if (total > 32 * 1024 * 1024) throw new Error('Webview message resources exceed 32 MB');
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return `data:${mime};base64,${btoa(binary)}`;
      })().catch(() => 'about:blank');
      resources.set(uri, result);
    }
    return result;
  };
  const visit = async (value: unknown): Promise<unknown> => {
    if (typeof value === 'string') {
      const found = [...new Set(value.match(/anh-webview-resource:\/\/[^\s"'<>]+/g) ?? [])];
      for (const uri of found) value = (value as string).split(uri).join(await resource(uri));
      return value;
    }
    if (Array.isArray(value)) return Promise.all(value.map(visit));
    if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await visit(item)])));
    return value;
  };
  return visit(message);
}
