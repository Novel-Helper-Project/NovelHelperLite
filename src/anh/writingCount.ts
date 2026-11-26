import {
  analyzeTextCooperatively,
  checkWritingCountSignal,
  decodeWritingFile,
  isRoleCountableFile,
  extractRoleCountText,
  type TextStats,
} from '@anh/compat-core';
import { callExtHost, isStructuredCloneableFileHandle } from 'src/host/mainThreadHost';

interface Request {
  resolve(stats: TextStats): void;
  reject(reason: unknown): void;
  clear(): void;
}

/**
 * ANH count transport.
 * Default production path delegates to Lite Editor's framework-managed Extension Host Worker
 * (avoiding scattered ad-hoc workers). An explicit `createWorker` override remains supported for tests.
 */
export class AnhWritingCounter {
  private worker: Worker | undefined;
  private readonly useExtHost: boolean;
  private sequence = 0;
  private readonly pending = new Map<number, Request>();
  private readonly lifetime = new AbortController();
  private readonly fallback = new Set<AbortController>();

  constructor(createWorker?: () => Worker) {
    this.useExtHost = !createWorker;
    if (createWorker) {
      try {
        this.worker = createWorker();
        this.worker.onmessage = (event: MessageEvent<{ id: number; stats: TextStats }>) => {
          const request = this.pending.get(event.data.id);
          if (!request) return;
          this.pending.delete(event.data.id);
          request.clear();
          request.resolve(event.data.stats);
        };
        this.worker.onerror = this.worker.onmessageerror = () => this.failWorker();
      } catch {
        /* Cooperative exact counting is available without workers. */
      }
    }
  }

  private failWorker() {
    this.worker?.terminate();
    this.worker = undefined;
    for (const request of this.pending.values()) {
      request.clear();
      request.reject(new Error('Writing count worker unavailable'));
    }
    this.pending.clear();
  }

  async analyzeHandle(
    handle: FileSystemFileHandle,
    signal?: AbortSignal,
    roleFileName?: string,
  ): Promise<{ stats: TextStats; hash: string; mtime: number; size: number }> {
    checkWritingCountSignal(this.lifetime.signal);
    checkWritingCountSignal(signal);
    if (this.useExtHost && isStructuredCloneableFileHandle(handle)) {
      return await callExtHost(
        'writingCount.analyzeHandle',
        { handle, ...(roleFileName ? { roleFileName } : {}) },
        signal ? { signal } : {},
      );
    }
    const file = await handle.getFile();
    const beforeMtime = file.lastModified ?? 0;
    const beforeSize = file.size ?? 0;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { stats, hash } = await this.analyzeBytes(bytes, signal, roleFileName, { ownBuffer: true });
    const after = await handle.getFile();
    if ((after.lastModified ?? 0) !== beforeMtime || (after.size ?? 0) !== beforeSize) {
      throw new Error('计数期间文件已修改，请刷新重算');
    }
    return { stats, hash, mtime: after.lastModified ?? 0, size: bytes.byteLength };
  }

  async hashHandle(
    handle: FileSystemFileHandle,
    signal?: AbortSignal,
  ): Promise<{ hash: string; mtimeMs: number; size: number }> {
    checkWritingCountSignal(this.lifetime.signal);
    checkWritingCountSignal(signal);
    if (this.useExtHost && isStructuredCloneableFileHandle(handle)) {
      return await callExtHost(
        'writingCount.hashHandle',
        { handle },
        signal ? { signal } : {},
      );
    }
    const file = await handle.getFile();
    const buffer = await file.arrayBuffer();
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
    return { hash, mtimeMs: file.lastModified ?? 0, size: file.size ?? 0 };
  }

  async analyzeBytes(
    bytes: Uint8Array,
    signal?: AbortSignal,
    roleFileName?: string,
    options?: { ownBuffer?: boolean },
  ): Promise<{ stats: TextStats; hash: string }> {
    checkWritingCountSignal(this.lifetime.signal);
    checkWritingCountSignal(signal);
    if (this.useExtHost) {
      try {
        const owned =
          options?.ownBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
            ? bytes
            : bytes.slice();
        return await callExtHost(
          'writingCount.analyzeBytes',
          { bytes: owned, ...(roleFileName ? { roleFileName } : {}) },
          { ...(signal ? { signal } : {}), transfer: [owned.buffer] },
        );
      } catch {
        checkWritingCountSignal(this.lifetime.signal);
        checkWritingCountSignal(signal);
      }
    }
    const text = decodeWritingFile(bytes, (data, encoding) => new TextDecoder(encoding).decode(data));
    const stats = await this.analyze(text, signal, roleFileName);
    const digestBytes =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : bytes.slice().buffer;
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', digestBytes)),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
    return { stats, hash };
  }

  async analyze(text: string, signal?: AbortSignal, roleFileName?: string): Promise<TextStats> {
    checkWritingCountSignal(this.lifetime.signal);
    checkWritingCountSignal(signal);
    if (this.useExtHost) {
      try {
        return await callExtHost(
          'writingCount.analyze',
          { text, ...(roleFileName ? { roleFileName } : {}) },
          signal ? { signal } : {},
        );
      } catch {
        checkWritingCountSignal(this.lifetime.signal);
        checkWritingCountSignal(signal);
      }
    }
    const worker = this.worker;
    if (worker) {
      try {
        return await new Promise<TextStats>((resolve, reject) => {
          const id = ++this.sequence;
          const abort = () => {
            const request = this.pending.get(id);
            if (!request) return;
            this.pending.delete(id);
            request.clear();
            reject(
              signal?.reason instanceof Error ? signal.reason : new Error('Writing count canceled'),
            );
          };
          const timeout = setTimeout(() => this.failWorker(), 30000);
          this.pending.set(id, {
            resolve,
            reject,
            clear: () => {
              clearTimeout(timeout);
              signal?.removeEventListener('abort', abort);
            },
          });
          signal?.addEventListener('abort', abort, { once: true });
          try {
            worker.postMessage({ id, text, roleFileName });
          } catch {
            this.failWorker();
          }
        });
      } catch {
        checkWritingCountSignal(this.lifetime.signal);
        checkWritingCountSignal(signal);
      }
    }
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', abort, { once: true });
    this.fallback.add(controller);
    try {
      const counted =
        roleFileName && isRoleCountableFile(roleFileName)
          ? (extractRoleCountText(text) ?? text)
          : text;
      return await analyzeTextCooperatively(counted, controller.signal);
    } finally {
      this.fallback.delete(controller);
      signal?.removeEventListener('abort', abort);
    }
  }

  dispose() {
    this.lifetime.abort();
    this.failWorker();
    for (const controller of this.fallback) controller.abort();
    this.fallback.clear();
  }
}
