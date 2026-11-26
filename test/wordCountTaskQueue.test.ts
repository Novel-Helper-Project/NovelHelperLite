import { describe, expect, it, vi } from 'vitest';
import { WordCountTaskQueue } from '../../andrea-novel-helper/src/compat-core/wordCountTaskQueue';

function gate<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}

describe('Code-owned count task scheduling', () => {
  it('separates immediate retirement from physical completion for enclosing schedulers', async () => {
    const blocker = gate<number>(); let settled = false;
    const queue = new WordCountTaskQueue(() => blocker.promise, { concurrency: 1 });
    const consumer = queue.enqueue('chapter'), completion = queue.enqueueUntilSettled('chapter');
    void completion.finally(() => { settled = true; }).catch(() => {});
    await Promise.resolve(); queue.reset();
    await expect(consumer).rejects.toThrow('retired'); expect(settled).toBe(false); expect(queue.activeCount).toBe(1);
    blocker.resolve(42); await expect(completion).rejects.toThrow('retired');
    await queue.whenIdle(); expect(settled).toBe(true); expect(queue.activeCount).toBe(0);
  });
  it('settles cancelled pending completion immediately even behind an older running same-key task', async () => {
    const blocker = gate<number>();
    const queue = new WordCountTaskQueue((_file, force) => force ? Promise.resolve(2) : blocker.promise, { concurrency: 1 });
    const first = queue.enqueue('chapter'); await Promise.resolve();
    const forced = queue.enqueueUntilSettled('chapter', true);
    queue.reset(); await expect(first).rejects.toThrow('retired'); await expect(forced).rejects.toThrow('retired');
    const replacement = queue.enqueueUntilSettled('chapter', true);
    blocker.resolve(1); expect(await replacement).toBe(2); await queue.whenIdle();
    queue.dispose(); await expect(queue.enqueueUntilSettled('disposed')).rejects.toThrow('disposed');
  });
  it('lowers dispatch limits without releasing retired I/O and raises them for already queued work', async () => {
    const old = gate<number>(), fresh = gate<number>(); let active = 0;
    const started: string[] = [];
    const queue = new WordCountTaskQueue(async file => {
      active++; started.push(file);
      try { return await (file.startsWith('old') ? old.promise : fresh.promise); }
      finally { active--; }
    }, { concurrency: 4 });
    const originals = Array.from({ length: 4 }, (_, i) => queue.enqueue(`old-${i}`));
    await Promise.resolve(); expect(active).toBe(4);
    queue.reset(); queue.setConcurrency(1);
    const replacements = Array.from({ length: 4 }, (_, i) => queue.enqueue(`new-${i}`));
    await Promise.resolve(); expect(active).toBe(4); expect(started).toHaveLength(4);
    old.resolve(1); await Promise.allSettled(originals);
    await vi.waitFor(() => expect(started).toHaveLength(5)); expect(active).toBe(1);
    queue.setConcurrency(4);
    await vi.waitFor(() => expect(active).toBe(4)); expect(started).toHaveLength(8);
    fresh.resolve(2); expect(await Promise.all(replacements)).toEqual([2, 2, 2, 2]);
    await queue.whenIdle(); expect(active).toBe(0);
  });
  it('bounds actual concurrent I/O, deduplicates paths and drains all work', async () => {
    let active = 0, peak = 0;
    const gates = Array.from({ length: 7 }, () => gate<number>());
    const execute = vi.fn(async (file: string) => {
      peak = Math.max(peak, ++active);
      try { return await gates[Number(file)]!.promise; } finally { active--; }
    });
    const queue = new WordCountTaskQueue(execute, { concurrency: 2 });
    const requests = gates.map((_, index) => queue.enqueue(String(index)));
    expect(queue.enqueue('0')).toBe(requests[0]);
    await Promise.resolve();
    expect(queue.activeCount).toBe(2); expect(execute).toHaveBeenCalledTimes(2);
    for (const [index, blocker] of gates.entries()) blocker.resolve(index);
    expect(await Promise.all(requests)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    await queue.whenIdle(); expect(queue.size).toBe(0); expect(peak).toBe(2);
  });
  it('upgrades queued work to force without allocating a duplicate', async () => {
    const execute = vi.fn((_file: string, force: boolean) => Promise.resolve(force));
    const queue = new WordCountTaskQueue(execute, { concurrency: 1 });
    const ordinary = queue.enqueue('chapter');
    expect(queue.enqueue('chapter', true)).toBe(ordinary);
    expect(await ordinary).toBe(true);
    expect(execute).toHaveBeenCalledOnce();
  });
  it('follows a running ordinary count with one forced count and never overlaps the same path', async () => {
    const blocker = gate<boolean>(), events: string[] = [];
    const queue = new WordCountTaskQueue(async (file, force) => {
      events.push(`${file}:${force}`);
      return force || await blocker.promise;
    }, { concurrency: 4 });
    const ordinary = queue.enqueue('chapter'); await Promise.resolve();
    const forced = queue.enqueue('chapter', true);
    expect(forced).not.toBe(ordinary);
    expect(queue.enqueue('chapter', true)).toBe(forced);
    const unrelated = queue.enqueue('other', true);
    expect(await unrelated).toBe(true);
    expect(events).toEqual(['chapter:false', 'other:true']);
    blocker.resolve(false); expect(await ordinary).toBe(false); expect(await forced).toBe(true);
    expect(events).toEqual(['chapter:false', 'other:true', 'chapter:true']);
  });
  it('invalidates running work and holds its actual slot until I/O finishes', async () => {
    const blocker = gate<number>(), started: string[] = [];
    let firstSignal!: AbortSignal;
    const queue = new WordCountTaskQueue((file, _force, signal) => {
      started.push(file); firstSignal ??= signal;
      return started.length === 1 ? blocker.promise : Promise.resolve(2);
    }, { concurrency: 1 });
    const old = queue.enqueue('chapter'); await Promise.resolve();
    queue.invalidate('chapter');
    await expect(old).rejects.toThrow('retired'); expect(firstSignal.aborted).toBe(true);
    const fresh = queue.enqueue('chapter');
    await Promise.resolve(); expect(started).toEqual(['chapter']); expect(queue.size).toBe(2);
    blocker.resolve(1); expect(await fresh).toBe(2); await queue.whenIdle();
    expect(started).toEqual(['chapter', 'chapter']);
  });
  it('cancels queued/running work on reset, permits new work, and protects late results', async () => {
    const blocker = gate<number>();
    const queue = new WordCountTaskQueue(file => file === 'running' ? blocker.promise : Promise.resolve(3), { concurrency: 1 });
    const running = queue.enqueue('running'), queued = queue.enqueue('queued'); await Promise.resolve();
    queue.reset();
    await expect(running).rejects.toThrow('retired'); await expect(queued).rejects.toThrow('retired');
    const next = queue.enqueue('new');
    blocker.resolve(999); expect(await next).toBe(3); await queue.whenIdle();
    expect(queue.size).toBe(0);
  });
  it('does not start queued work after disposal and settles all waiters after in-flight I/O', async () => {
    const blocker = gate<number>(), execute = vi.fn(() => blocker.promise);
    const queue = new WordCountTaskQueue(execute, { concurrency: 1 });
    const running = queue.enqueue('running'), queued = queue.enqueue('queued'); await Promise.resolve();
    const idle = queue.whenIdle();
    queue.dispose(); queue.dispose();
    await expect(running).rejects.toThrow('retired'); await expect(queued).rejects.toThrow('retired');
    await expect(queue.enqueue('after')).rejects.toThrow('disposed');
    blocker.resolve(1); await idle;
    expect(execute).toHaveBeenCalledOnce(); expect(queue.size).toBe(0);
  });
  it('isolates execution failures and continues the next task', async () => {
    const queue = new WordCountTaskQueue(file => file === 'failed' ? Promise.reject(new Error('disk error')) : Promise.resolve(7), { concurrency: 1 });
    await expect(queue.enqueue('failed')).rejects.toThrow('disk error');
    expect(await queue.enqueue('next')).toBe(7); await queue.whenIdle();
  });
  it('normalizes platform keys and selectively retires only the requested subtree', async () => {
    const blocker = gate<number>();
    const queue = new WordCountTaskQueue(() => blocker.promise, { concurrency: 1, key: file => file.toLowerCase() });
    const running = queue.enqueue('Book/Chapter'); await Promise.resolve();
    expect(queue.enqueue('book/chapter')).toBe(running);
    const subtree = queue.enqueue('Book/Notes/idea'), sibling = queue.enqueue('Book/Notes2/kept');
    queue.invalidateWhere(file => file.startsWith('Book/Notes/'));
    await expect(subtree).rejects.toThrow('retired'); expect(queue.has('book/notes2/kept')).toBe(true);
    blocker.resolve(8); expect(await running).toBe(8); expect(await sibling).toBe(8);
  });
  it.each([0, -1, 1.5, NaN, Infinity])('rejects invalid concurrency %s', concurrency => {
    expect(() => new WordCountTaskQueue(() => Promise.resolve(), { concurrency })).toThrow('positive integer');
  });
});
