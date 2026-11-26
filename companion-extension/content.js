const PAGE_SOURCE = 'anh-lite-page';
const COMPANION_SOURCE = 'anh-lite-companion';
const COMPANION_VERSION = '1.0.0';

function postToPage(payload) {
  window.postMessage({ source: COMPANION_SOURCE, ...payload }, window.location.origin);
}

// Announce presence so ANH Lite detects the companion immediately on page load.
postToPage({ type: 'git-companion-ready', version: COMPANION_VERSION });

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || typeof data !== 'object' || data.source !== PAGE_SOURCE) return;

  if (data.type === 'git-companion-ping') {
    postToPage({
      type: 'git-companion-pong',
      requestId: data.requestId,
      version: COMPANION_VERSION,
    });
    return;
  }

  if (data.type === 'git-http-request' && typeof data.requestId === 'string') {
    chrome.runtime.sendMessage(
      {
        type: 'git-http-request',
        url: data.url,
        method: data.method,
        headers: data.headers,
        bodyBase64: data.bodyBase64,
      },
      (response) => {
        if (chrome.runtime.lastError) {
          postToPage({
            type: 'git-http-response',
            requestId: data.requestId,
            ok: false,
            error: chrome.runtime.lastError.message || '伴随扩展通信失败',
          });
          return;
        }
        postToPage({
          type: 'git-http-response',
          requestId: data.requestId,
          ...(response || { ok: false, error: '扩展未返回响应' }),
        });
      },
    );
  }
});
