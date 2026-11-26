import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { TextStats } from '@anh/compat-core';
import { analyzeText, extractRoleCountText } from '@anh/compat-core';
import type { WordCountCacheMetadata } from '../../andrea-novel-helper/src/compat-core/wordCountCache';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
const state = vi.hoisted(() => ({ root: '' }));
vi.mock('vscode', async () => ({
  Disposable: (await import('@anh/compat-core')).Disposable,
  Uri: (await import('monaco-editor/esm/vs/base/common/uri.js')).URI,
  workspace: {
    get workspaceFolders() { return [{ uri: { fsPath: state.root } }]; },
    getConfiguration: () => ({ get: (_key: string, fallback: unknown) => _key === 'wordCount.maxWorkers' ? 1 : fallback }),
  },
}));
const source = '../../andrea-novel-helper/src/utils/WordCount/verifiedWordCountCache.ts';
const { countStableWritingFile, sha256WritingFile } = await import(source) as {
  countStableWritingFile(this: void, file: string, calculate: () => Promise<TextStats>): Promise<{ stats: TextStats; hash: string; mtime: number; size: number }>;
  sha256WritingFile(this: void, file: string): Promise<string>;
};
const adapterSource = '../../andrea-novel-helper/src/utils/WordCount/nativeWordCountCache.ts';
const { readNativeWordCountCache } = await import(adapterSource) as {
  readNativeWordCountCache(this: void, file: string, meta: WordCountCacheMetadata, guard?: { shouldCountByGitOnly(uri: { fsPath: string }): Promise<boolean> }): Promise<TextStats | undefined>;
};
const counterSource = '../../andrea-novel-helper/src/utils/WordCount/asyncWordCounter.ts';
type CountResult = { stats: TextStats; hash?: string; mtime?: number; size?: number };
const counterModule = await import(counterSource) as {
  setWordCounterContext(context: vscode.ExtensionContext): void;
  setWordCounterGitGuard(guard: { shouldCountByGitOnly(): Promise<boolean> }): void;
  countAndAnalyzeOffThread(file: string, hint?: { mtime: number; size: number }, force?: boolean): Promise<CountResult>;
  getAsyncWordCounter(): { dispose(): void };
  persistentCacheClientObject?: { getMetaFromCache(file: string): WordCountCacheMetadata | null; getMeta(file: string): Promise<WordCountCacheMetadata | null> };
};
let directory: string, file: string;
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-stable-count-'));
  file = path.join(directory, '手机 灵感.txt');
  state.root = directory;
  await fs.writeFile(file, '手机 hello');
});
afterEach(async () => {
  counterModule.getAsyncWordCounter().dispose();
  vi.restoreAllMocks();
  await fs.rm(directory, { recursive: true, force: true });
});

describe('native Code count provenance and worker', () => {
  it('closes the actual worker through extension subscriptions without letting old contexts close a new session', async () => {
    const extensionUri = URI.file(fileURLToPath(new URL('../../andrea-novel-helper', import.meta.url)));
    const previous = { extensionUri, subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    const current = { extensionUri, subscriptions: [] as vscode.Disposable[] } as unknown as vscode.ExtensionContext;
    counterModule.setWordCounterContext(previous);
    await counterModule.countAndAnalyzeOffThread(file, undefined, true);
    counterModule.setWordCounterContext(current);
    previous.subscriptions[0]!.dispose();
    expect((await counterModule.countAndAnalyzeOffThread(file, undefined, true)).stats).toEqual(analyzeText('手机 hello'));
    const terminate = vi.spyOn(Worker.prototype, 'terminate');
    current.subscriptions[0]!.dispose();
    await Promise.all(terminate.mock.results.map(result => result.value as Promise<number>));
    expect(terminate).toHaveBeenCalledOnce();
    await expect(counterModule.countAndAnalyzeOffThread(file, undefined, true)).rejects.toThrow('retired');
  });
  it('falls back from real failed cache/count workers without waiting forever or starting a restart loop', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    counterModule.setWordCounterContext({ extensionUri: URI.file(directory), subscriptions: [] } as unknown as vscode.ExtensionContext);
    const result = await counterModule.countAndAnalyzeOffThread(file);
    expect(result.stats).toEqual(analyzeText('手机 hello'));
    expect(result.hash).toBe(await sha256WritingFile(file));
    const warningCount = warnings.mock.calls.length;
    expect(warningCount).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(warnings).toHaveBeenCalledTimes(warningCount);
  });
  it('does not respawn the actual worker after disposal, rejects retired work, and permits explicit reactivation', async () => {
    const context = { extensionUri: URI.file(fileURLToPath(new URL('../../andrea-novel-helper', import.meta.url))), subscriptions: [] } as unknown as vscode.ExtensionContext;
    counterModule.setWordCounterContext(context);
    await counterModule.countAndAnalyzeOffThread(file, undefined, true);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const terminate = vi.spyOn(Worker.prototype, 'terminate');
    counterModule.getAsyncWordCounter().dispose();
    await Promise.all(terminate.mock.results.map(result => result.value as Promise<number>));
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(warnings).not.toHaveBeenCalled();
    expect(terminate).toHaveBeenCalledTimes(1);
    await expect(counterModule.countAndAnalyzeOffThread(file, undefined, true)).rejects.toThrow('retired');
    counterModule.setWordCounterContext(context);
    expect((await counterModule.countAndAnalyzeOffThread(file, undefined, true)).stats).toEqual(analyzeText('手机 hello'));
  });
  it('forces actual native counting and falls back from unknown Git/cache state', async () => {
    counterModule.setWordCounterContext({ extensionUri: URI.file(fileURLToPath(new URL('../../andrea-novel-helper', import.meta.url))), subscriptions: [] } as unknown as vscode.ExtensionContext);
    const result = await countStableWritingFile(file, async () => analyzeText(await fs.readFile(file, 'utf8')));
    const metadata = { ...result, wordCountStats: { ...result.stats, total: 999 }, wordCountStatsHash: result.hash,
      fileExtension: '.txt', wordCountStatsExtension: '.txt' };
    const cached = vi.spyOn(counterModule.persistentCacheClientObject!, 'getMetaFromCache').mockReturnValue(metadata);
    const guard = vi.fn(() => Promise.resolve(false));
    counterModule.setWordCounterGitGuard({ shouldCountByGitOnly: guard });
    expect((await counterModule.countAndAnalyzeOffThread(file)).stats.total).toBe(999);
    cached.mockClear();
    expect(await counterModule.countAndAnalyzeOffThread(file, undefined, true)).toEqual(result);
    expect(cached).not.toHaveBeenCalled();
    guard.mockResolvedValue(true);
    expect((await counterModule.countAndAnalyzeOffThread(file)).stats).toEqual(result.stats);
    guard.mockRejectedValue(new Error('Git unavailable'));
    expect((await counterModule.countAndAnalyzeOffThread(file)).stats).toEqual(result.stats);
    cached.mockImplementation(() => { throw new Error('cache unavailable'); });
    expect((await counterModule.countAndAnalyzeOffThread(file)).stats).toEqual(result.stats);
    cached.mockReturnValue(metadata);
    guard.mockImplementation(() => { state.root = path.join(directory, 'other'); return Promise.resolve(false); });
    await expect(counterModule.countAndAnalyzeOffThread(file)).rejects.toThrow('retired');
  });
  it('binds counts to raw file SHA256 and the observed stat', async () => {
    const result = await countStableWritingFile(file, async () => analyzeText(await fs.readFile(file, 'utf8')));
    expect(result.stats).toEqual(analyzeText('手机 hello'));
    expect(result.hash).toBe(createHash('sha256').update(await fs.readFile(file)).digest('hex'));
    expect(await sha256WritingFile(file)).toBe(result.hash);
    expect(result.size).toBe((await fs.stat(file)).size);
    const meta = { ...result, wordCountStats: result.stats, wordCountStatsHash: result.hash,
      fileExtension: '.txt', wordCountStatsExtension: '.txt' };
    const shouldCountByGitOnly = vi.fn(() => Promise.resolve(false));
    expect(await readNativeWordCountCache(file, meta, { shouldCountByGitOnly })).toEqual(result.stats);
    expect(shouldCountByGitOnly.mock.calls).toHaveLength(1);
    expect(await readNativeWordCountCache(file, meta)).toBeUndefined();
    await fs.writeFile(file, '回家 world');
    expect(await readNativeWordCountCache(file, meta, { shouldCountByGitOnly })).toBeUndefined();
  });
  it('refuses to bind a count when bytes change during counting, even if size and mtime are restored', async () => {
    const original = await fs.stat(file);
    await expect(countStableWritingFile(file, async () => {
      await fs.writeFile(file, '回家 world');
      await fs.utimes(file, original.atime, original.mtime);
      return analyzeText('手机 hello');
    })).rejects.toThrow('内容已改变');
  });
  it('propagates failed reads/calculations instead of publishing a zero cache', async () => {
    await expect(countStableWritingFile(file, () => Promise.reject(new Error('count failed')))).rejects.toThrow('count failed');
    await fs.unlink(file);
    await expect(sha256WritingFile(file)).rejects.toThrow();
  });
  it('runs the emitted native worker with no VS Code runtime and hashes role/general source bytes', async () => {
    const role = path.join(directory, '人物.ojson5'), roleText = '[{name:"小明",description:"来自远方",uuid:"excluded-id"}]';
    await fs.writeFile(role, roleText);
    const worker = new Worker(fileURLToPath(new URL('../../andrea-novel-helper/out/workers/wordCountWorker.js', import.meta.url)));
    const results = new Map<number, { stats: TextStats; hash: string; error?: string }>();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Native worker timed out')), 10000);
        worker.on('error', reject);
        worker.on('exit', code => { if (results.size !== 2) reject(new Error(`Worker exited early: ${code}`)); });
        worker.on('message', (message: { type: string; id: number; stats: TextStats; hash: string; error?: string }) => {
          if (message.type === 'ready') {
            worker.postMessage({ type: 'count', id: 1, filePath: file });
            worker.postMessage({ type: 'count', id: 2, filePath: role });
          } else if (message.type === 'countResult') {
            if (message.error) { reject(new Error(message.error)); return; }
            results.set(message.id, message);
            if (results.size === 2) resolve();
          }
        });
      });
      expect(results.get(1)?.stats).toEqual(analyzeText('手机 hello'));
      expect(results.get(2)?.stats).toEqual(analyzeText(extractRoleCountText(roleText)!));
      expect(results.get(1)?.hash).toBe(await sha256WritingFile(file));
      expect(results.get(2)?.hash).toBe(await sha256WritingFile(role));
    } finally { clearTimeout(timeout); await worker.terminate(); }
  }, 15000);
});
