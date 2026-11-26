import { Buffer } from 'buffer';

/**
 * isomorphic-git relies on global `Buffer` (`Buffer.from`, `Buffer.alloc`, `Buffer.concat`,
 * `Buffer.isBuffer`) without importing it. Browsers and Web Workers lack `globalThis.Buffer`,
 * so install the browser polyfill before any Git operation runs.
 */
export function ensureBufferPolyfill(target: { Buffer?: unknown } = globalThis): typeof Buffer {
  if (typeof target.Buffer === 'undefined') {
    target.Buffer = Buffer;
  }
  return target.Buffer as typeof Buffer;
}

ensureBufferPolyfill(globalThis);
