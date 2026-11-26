import { reactive } from 'vue';

export interface CompanionHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: Uint8Array;
}

export interface CompanionHttpResponse {
  url: string;
  statusCode: number;
  statusMessage: string;
  headers: Record<string, string>;
  body: Uint8Array;
}

const PAGE_SOURCE = 'anh-lite-page';
const COMPANION_SOURCE = 'anh-lite-companion';

export const gitCompanionState = reactive({
  available: false,
  version: '',
  checked: false,
});

let listenerBound = false;
let seq = 0;

interface PendingRequest {
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingRequest>();

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (!bytes.byteLength) return '';
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function ensureWindowListener(): void {
  if (listenerBound || typeof window === 'undefined') return;
  listenerBound = true;
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.source !== COMPANION_SOURCE) return;

    if (data.type === 'git-companion-ready' || data.type === 'git-companion-pong') {
      gitCompanionState.available = true;
      gitCompanionState.version = typeof data.version === 'string' ? data.version : '1.0.0';
      gitCompanionState.checked = true;
      if (typeof data.requestId === 'string') {
        const entry = pending.get(data.requestId);
        if (entry) {
          clearTimeout(entry.timer);
          pending.delete(data.requestId);
          entry.resolve({ available: true, version: gitCompanionState.version });
        }
      }
      return;
    }

    if (data.type === 'git-http-response' && typeof data.requestId === 'string') {
      const entry = pending.get(data.requestId);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(data.requestId);
      if (data.ok === true) {
        const rawHeaders =
          data.headers && typeof data.headers === 'object'
            ? (data.headers as Record<string, string>)
            : {};
        entry.resolve({
          url: typeof data.url === 'string' ? data.url : '',
          statusCode: typeof data.statusCode === 'number' ? data.statusCode : 200,
          statusMessage: typeof data.statusMessage === 'string' ? data.statusMessage : '',
          headers: rawHeaders,
          body: base64ToUint8Array(typeof data.bodyBase64 === 'string' ? data.bodyBase64 : ''),
        } satisfies CompanionHttpResponse);
      } else {
        const message = typeof data.error === 'string' ? data.error : '伴随扩展网络请求失败';
        entry.reject(new Error(message));
      }
    }
  });
}

export async function probeGitCompanionExtension(
  timeoutMs = 250,
): Promise<{ available: boolean; version: string }> {
  if (typeof window === 'undefined') {
    gitCompanionState.checked = true;
    return { available: false, version: '' };
  }
  ensureWindowListener();
  if (gitCompanionState.available) {
    return { available: true, version: gitCompanionState.version };
  }
  const requestId = `ping-${Date.now()}-${++seq}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      gitCompanionState.checked = true;
      resolve({ available: gitCompanionState.available, version: gitCompanionState.version });
    }, timeoutMs);
    pending.set(requestId, {
      resolve: (val) => resolve(val as { available: boolean; version: string }),
      reject: () => resolve({ available: false, version: '' }),
      timer,
    });
    window.postMessage({ source: PAGE_SOURCE, type: 'git-companion-ping', requestId }, window.location.origin);
  });
}

export async function requestViaGitCompanion(
  req: CompanionHttpRequest,
  timeoutMs = 60_000,
): Promise<CompanionHttpResponse> {
  if (typeof window === 'undefined') {
    throw new Error('浏览器伴随扩展仅在浏览器环境中可用');
  }
  ensureWindowListener();
  const requestId = `http-${Date.now()}-${++seq}`;
  return new Promise<CompanionHttpResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error('Git 伴随扩展响应超时，请确认扩展已启用并授予目标域名权限'));
    }, timeoutMs);
    pending.set(requestId, {
      resolve: (val) => resolve(val as CompanionHttpResponse),
      reject,
      timer,
    });
    window.postMessage(
      {
        source: PAGE_SOURCE,
        type: 'git-http-request',
        requestId,
        url: req.url,
        method: req.method,
        headers: req.headers,
        bodyBase64: req.body ? uint8ArrayToBase64(req.body) : '',
      },
      window.location.origin,
    );
  });
}
