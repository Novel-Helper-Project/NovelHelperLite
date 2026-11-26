import { describe, expect, it, vi } from 'vitest';
import { analyzeText, analyzeTextCooperatively, estimateWritingSize, needsWritingCalibration, readLargeWritingOptions } from '@anh/compat-core';
import { AnhWritingCounter } from '../src/anh/writingCount';

describe('Code large document counts', () => {
  it('retains native thresholds, byte sizing and calibration cadence', () => {
    const options = readLargeWritingOptions({ get: (_key, fallback) => fallback });
    expect(options).toEqual({ largeThresholdBytes: 65536, largeApproximate: true, largeAccurateEveryChanges: 80, largeAccurateEveryMs: 60000 });
    expect(estimateWritingSize('中𠮷')).toBe(7);
    expect(estimateWritingSize('a'.repeat(100001))).toBe(200002);
    expect(needsWritingCalibration(79, 1000, 60999, options)).toBe(false);
    expect(needsWritingCalibration(80, 1000, 1001, options)).toBe(true);
    expect(needsWritingCalibration(1, 1000, 61000, options)).toBe(true);
  });

  it('cooperative fallback exactly matches Code across surrogate, Han and ASCII word boundaries', async () => {
    const text = '中𠮷〇hello_world'.repeat(80) + '\r\n 123😀，！ naïve cafe\u0301 𰀀\ud800_';
    const yieldTask = vi.fn(() => Promise.resolve());
    for (const chunk of [2, 3, 7, 32, 32768])
      expect(await analyzeTextCooperatively(text, undefined, yieldTask, chunk)).toEqual(analyzeText(text));
    expect(yieldTask.mock.calls.length).toBeGreaterThan(10);
    const cancel = new AbortController();
    await expect(analyzeTextCooperatively(text, cancel.signal, () => { cancel.abort(); return Promise.resolve(); }, 2)).rejects.toThrow();
    expect(await analyzeTextCooperatively('')).toEqual(analyzeText(''));
    await expect(analyzeTextCooperatively(text, { aborted: true } as AbortSignal)).rejects.toThrow('Writing count canceled');
  });

  it('uses captured unsaved text and ignores canceled worker results', async () => {
    const sent: { id: number; text: string }[] = [];
    const worker = { onmessage: undefined as unknown, onerror: undefined as unknown, onmessageerror: undefined as unknown,
      postMessage: (value: { id: number; text: string }) => sent.push(value), terminate: vi.fn() };
    const counter = new AnhWritingCounter(() => worker as unknown as Worker);
    const cancel = new AbortController();
    const first = counter.analyze('尚未保存', cancel.signal);
    const rejected = expect(first).rejects.toThrow();
    cancel.abort();
    await rejected;
    const second = counter.analyze('尚未保存新段落');
    const receive = worker.onmessage as (event: unknown) => void;
    receive({ data: { id: sent[0]!.id, stats: analyzeText('旧结果') } });
    expect(sent[1]!.text).toBe('尚未保存新段落');
    receive({ data: { id: sent[1]!.id, stats: analyzeText(sent[1]!.text) } });
    expect(await second).toEqual(analyzeText('尚未保存新段落'));
    counter.dispose();
    expect(worker.terminate).toHaveBeenCalledOnce();
    await expect(counter.analyze('卸载后')).rejects.toThrow();
  });

  it('falls back exactly on startup/runtime failure and cancels pending work on unload', async () => {
    const text = '你好 hello😀，'.repeat(8000);
    const noWorker = new AnhWritingCounter(() => { throw new Error('unavailable'); });
    expect(await noWorker.analyze(text)).toEqual(analyzeText(text));
    const aborting = noWorker.analyze(text);
    const aborted = expect(aborting).rejects.toThrow();
    noWorker.dispose();
    await aborted;

    const worker = { onmessage: undefined as unknown, onerror: undefined as unknown, onmessageerror: undefined as unknown,
      postMessage: vi.fn(), terminate: vi.fn() };
    const counter = new AnhWritingCounter(() => worker as unknown as Worker);
    const result = counter.analyze(text);
    (worker.onerror as () => void)();
    expect(await result).toEqual(analyzeText(text));
    counter.dispose();
  });
});
