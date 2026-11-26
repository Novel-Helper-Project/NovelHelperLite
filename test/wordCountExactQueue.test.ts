import { describe, expect, it, vi } from 'vitest';
import { WordCountTaskQueue } from '../../andrea-novel-helper/src/compat-core/wordCountTaskQueue';
import { WordCountExactQueue } from '../../andrea-novel-helper/src/compat-core/wordCountExactQueue';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe('Code-owned physical exact scheduling', () => {
  it('holds the serial slot across retirement even when the underlying count pool has spare slots', async () => {
    const blocker = gate(), started: string[] = [], completed: string[] = [];
    let generation = 0, pending = new Set(['old']), active = 0, peak = 0;
    const files = new WordCountTaskQueue(async file => {
      started.push(file); peak = Math.max(peak, ++active);
      try { if (file === 'old') await blocker.promise; } finally { active--; }
    }, { concurrency: 4 });
    const exact = new WordCountExactQueue({
      key: file => file,
      capture: (file, signal) => {
        const captured = generation, capturedPending = pending;
        return {
          check() { signal.throwIfAborted(); if (captured !== generation) throw new Error('retired'); },
          pending: () => capturedPending.has(file),
          count: () => files.enqueueUntilSettled(file, true),
          completed: () => { capturedPending.delete(file); completed.push(file); },
        };
      },
    });
    const old = exact.enqueue('old');
    await vi.waitFor(() => expect(started).toEqual(['old']));
    generation++; pending = new Set(['next']); files.reset(); exact.reset();
    const next = exact.enqueue('next');
    await expect(old).rejects.toThrow('retired');
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(started).toEqual(['old']); expect(exact.activeCount).toBe(1); expect(files.activeCount).toBe(1);
    blocker.release(); await next; await exact.whenIdle(); await files.whenIdle();
    expect(peak).toBe(1); expect(started).toEqual(['old', 'next']); expect(completed).toEqual(['next']);
  });
  it('coalesces canonical paths, retains failed estimates for retry and skips already exact files', async () => {
    const blocker = gate(), pending = new Set(['chapter']), completed = vi.fn();
    const count = vi.fn().mockImplementationOnce(async () => { await blocker.promise; throw new Error('source failed'); }).mockResolvedValue(undefined);
    const exact = new WordCountExactQueue({
      key: file => file.toLowerCase(), capture: (file, signal) => ({
        check: () => signal.throwIfAborted(), pending: () => pending.has(file.toLowerCase()), count,
        completed: () => { pending.delete(file.toLowerCase()); completed(); },
      }),
    });
    const first = exact.enqueue('Chapter');
    expect(exact.enqueue('chapter')).toBe(first);
    await Promise.resolve(); blocker.release(); await expect(first).rejects.toThrow('source failed');
    expect(pending.has('chapter')).toBe(true); expect(completed).not.toHaveBeenCalled();
    await exact.enqueue('chapter'); await exact.enqueue('Chapter'); await exact.whenIdle();
    expect(count).toHaveBeenCalledTimes(2); expect(completed).toHaveBeenCalledOnce(); expect(pending.size).toBe(0);
  });
  it('disposes queued work immediately, retains actual execution and publishes no late completion', async () => {
    const blocker = gate(), count = vi.fn(() => blocker.promise), completed = vi.fn();
    const exact = new WordCountExactQueue({
      key: file => file, capture: (_file, signal) => ({
        check: () => signal.throwIfAborted(), pending: () => true, count, completed,
      }),
    });
    const first = exact.enqueue('first'), queued = exact.enqueue('queued'); await Promise.resolve();
    exact.dispose(); await expect(first).rejects.toThrow('retired'); await expect(queued).rejects.toThrow('retired');
    await expect(exact.enqueue('never')).rejects.toThrow('disposed'); expect(exact.activeCount).toBe(1);
    blocker.release(); await exact.whenIdle(); expect(count).toHaveBeenCalledOnce(); expect(completed).not.toHaveBeenCalled();
  });
});
