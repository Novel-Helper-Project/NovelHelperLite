const COMPANION_VERSION = '1.0.0';

function base64ToUint8Array(base64) {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes) {
  if (!bytes.byteLength) return '';
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function sanitizeHeaders(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== 'string') continue;
    const lower = key.toLowerCase();
    // Skip browser-forbidden headers; keep Authorization, Content-Type, Accept, Git-Protocol, etc.
    if (lower === 'host' || lower === 'origin' || lower === 'referer' || lower === 'user-agent' || lower === 'content-length') {
      continue;
    }
    out[key] = value;
  }
  return out;
}

async function handleGitHttpRequest(payload) {
  const url = typeof payload.url === 'string' ? payload.url.trim() : '';
  if (!url) throw new Error('Missing Git HTTP request URL');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }

  const originPattern = `${parsed.origin}/*`;
  const hasPermission = await chrome.permissions.contains({ origins: [originPattern] });
  if (!hasPermission) {
    throw new Error(
      `ANH Lite Git Companion 尚未获得 ${parsed.origin} 的访问权限。请点击浏览器右上角扩展图标，授权该 Git 服务器域名后重试。`,
    );
  }

  const method = typeof payload.method === 'string' ? payload.method.toUpperCase() : 'GET';
  const headers = sanitizeHeaders(payload.headers);
  const bodyBytes = typeof payload.bodyBase64 === 'string' && payload.bodyBase64
    ? base64ToUint8Array(payload.bodyBase64)
    : undefined;

  const response = await fetch(url, {
    method,
    headers,
    ...(bodyBytes && method !== 'GET' && method !== 'HEAD' ? { body: bodyBytes } : {}),
  });

  const responseHeaders = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });
  const responseBytes = new Uint8Array(await response.arrayBuffer());

  return {
    ok: true,
    url: response.url || url,
    statusCode: response.status,
    statusMessage: response.statusText || '',
    headers: responseHeaders,
    bodyBase64: uint8ArrayToBase64(responseBytes),
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'git-companion-ping') {
    sendResponse({ ok: true, version: COMPANION_VERSION });
    return false;
  }

  if (message.type === 'git-http-request') {
    handleGitHttpRequest(message)
      .then((res) => sendResponse(res))
      .catch((error) => {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    return true;
  }

  return false;
});
