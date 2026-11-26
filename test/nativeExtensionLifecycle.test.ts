import { expect, it, vi } from 'vitest';

const main = vi.hoisted(() => ({ activate: vi.fn<(context: unknown) => Promise<void>>(), deactivate: vi.fn<() => Promise<void>>() }));
vi.mock('../../andrea-novel-helper/src/activate', () => ({ activate: main.activate, deactivate: main.deactivate }));
const source = '../../andrea-novel-helper/src/';
const { activate, deactivate } = await import(source + 'extension.ts') as { activate: (context: unknown) => Promise<void>; deactivate: () => Promise<void> };

it('returns asynchronous activation so the Code host can wait before stopping the extension', async () => {
  let resolve!: () => void;
  const pending = new Promise<void>(yes => { resolve = yes; });
  main.activate.mockReturnValue(pending);
  const context = { subscriptions: [] };
  expect(activate(context)).toBe(pending);
  expect(main.activate).toHaveBeenCalledWith(context);
  resolve(); await pending;
});

it('propagates main activation failures to the Code extension host', async () => {
  const reason = new Error('Activation failed'); main.activate.mockRejectedValue(reason);
  await expect(activate({})).rejects.toBe(reason);
});

it('returns the real main deactivation promise to the Code extension host', async () => {
  let resolve!: () => void;
  const pending = new Promise<void>(yes => { resolve = yes; });
  main.deactivate.mockReturnValue(pending);
  const result = deactivate();
  expect(result).toBe(pending);
  resolve(); await result;
});

it('propagates final persistence failures to the Code extension host', async () => {
  const reason = new Error('Final database save failed');
  main.deactivate.mockRejectedValue(reason);
  await expect(deactivate()).rejects.toBe(reason);
});
