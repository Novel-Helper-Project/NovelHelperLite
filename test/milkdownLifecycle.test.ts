import { describe, expect, it, vi } from 'vitest';
import { startMilkdownLifecycle } from '../src/services/milkdownLifecycle';

describe('Milkdown initialization and teardown', () => {
  it('waits for initialization before destroying an immediately closed view, once', async () => {
    let finish!: () => void;
    const creating = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const editor = { create: vi.fn(() => creating), destroy: vi.fn(async () => {}) };
    const lifecycle = startMilkdownLifecycle(editor);
    const closing = lifecycle.dispose();
    expect(lifecycle.dispose()).toBe(closing);
    await Promise.resolve();
    expect(editor.create).toHaveBeenCalledOnce();
    expect(editor.destroy).not.toHaveBeenCalled();
    finish();
    await closing;
    await lifecycle.dispose();
    expect(editor.destroy).toHaveBeenCalledOnce();
  });

  it('cleans up a failed initialization while preserving the failure for its caller', async () => {
    const reason = new Error('schema failed');
    const editor = {
      create: vi.fn(() => Promise.reject(reason)),
      destroy: vi.fn(async () => {}),
    };
    const lifecycle = startMilkdownLifecycle(editor);
    const failed = expect(lifecycle.ready).rejects.toBe(reason);
    await lifecycle.dispose();
    await failed;
    expect(editor.destroy).toHaveBeenCalledOnce();
  });

  it('keeps an older view cleanup independent from a new view', async () => {
    let finish!: () => void;
    const old = {
      create: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      destroy: vi.fn(async () => {}),
    };
    const current = { create: vi.fn(async () => {}), destroy: vi.fn(async () => {}) };
    const previous = startMilkdownLifecycle(old);
    const closing = previous.dispose();
    const next = startMilkdownLifecycle(current);
    await next.ready;
    finish();
    await closing;
    expect(old.destroy).toHaveBeenCalledOnce();
    expect(current.destroy).not.toHaveBeenCalled();
    await next.dispose();
    expect(current.destroy).toHaveBeenCalledOnce();
  });
});
