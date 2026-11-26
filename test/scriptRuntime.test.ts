import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScriptRuntime, type ScriptWorkerPort } from '../src/anh/scriptRuntime';
import type { ScriptWorkerInput, ScriptWorkerResponse } from '../src/anh/scriptProtocol';
import type { ScriptFileSystemHandler } from '@anh/compat-core/script-filesystem';
const runtimes: ScriptRuntime[] = [];
afterEach(() => {
  runtimes.splice(0).forEach((runtime) => runtime.dispose());
  vi.useRealTimers();
});
function fixture(hostCall?: ScriptFileSystemHandler, timeout = 100) {
  const sent: ScriptWorkerInput[] = [];
  const terminate = vi.fn();
  const worker: ScriptWorkerPort = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => sent.push(message),
    terminate,
  };
  const output = vi.fn(),
    runtime = new ScriptRuntime(output, () => worker, timeout, hostCall);
  runtimes.push(runtime);
  const reply = (data: ScriptWorkerResponse) =>
    worker.onmessage?.({ data } as MessageEvent<ScriptWorkerResponse>);
  return { runtime, worker, sent, reply, output, terminate };
}
describe('script worker ownership', () => {
  it('authorizes document saving only for its own invocation and keeps retained handles out of later requests', async () => {
    const f = fixture(undefined, 2000), save = vi.fn(() => Promise.resolve({ saved: false, document: {} as never }));
    const first = f.runtime.request({ type: 'invoke', callback: 1, input: {}, context: {}, documentSaveHandle: 'first' },
      { documentSave: { handle: 'first', save } });
    await Promise.resolve();
    f.reply({ type: 'saveDocument', id: 50, requestId: f.sent[0]!.id, handle: 'wrong' });
    await vi.waitFor(() => expect(f.sent).toContainEqual(expect.objectContaining({ type: 'hostResult', id: 50, error: expect.objectContaining({ message: expect.stringContaining('expired') }) })));
    expect(save).not.toHaveBeenCalled();
    f.reply({ type: 'saveDocument', id: 51, requestId: f.sent[0]!.id, handle: 'first' });
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    f.reply({ type: 'result', id: f.sent[0]!.id, result: 'first done' }); await first;
    const second = f.runtime.request({ type: 'run', path: 'unprivileged.js', context: {}, args: {} });
    await vi.waitFor(() => expect(f.sent.filter(item => !('type' in item))).toHaveLength(2));
    const request = f.sent.findLast(item => !('type' in item))!;
    f.reply({ type: 'saveDocument', id: 52, requestId: request.id, handle: 'first' });
    await vi.waitFor(() => expect(f.sent).toContainEqual(expect.objectContaining({ type: 'hostResult', id: 52, error: expect.anything() })));
    expect(save).toHaveBeenCalledOnce(); f.reply({ type: 'result', id: request.id, result: 'done' }); await second;
  });
  it('routes only the current request to the filesystem host and preserves structured errors', async () => {
    let ownership: Parameters<ScriptFileSystemHandler>[1] | undefined;
    const host = vi.fn<ScriptFileSystemHandler>((call, context) => {
      ownership = context;
      if (call.args[0] === 'missing')
        return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
      return Promise.resolve('real disk');
    });
    const f = fixture(host, 2000);
    const task = f.runtime.request({ type: 'run', path: 'read.js', context: {}, args: {} });
    await Promise.resolve();
    f.reply({
      type: 'hostCall',
      id: 30,
      requestId: 999,
      call: { method: 'readFile', args: ['wrong'] },
    });
    expect(host).not.toHaveBeenCalled();
    f.reply({
      type: 'hostCall',
      id: 31,
      requestId: f.sent[0]!.id,
      call: { method: 'readFile', args: ['actual'] },
    });
    await vi.waitFor(() =>
      expect(f.sent).toContainEqual({ type: 'hostResult', id: 31, result: 'real disk' }),
    );
    const session = ownership!.session;
    f.reply({
      type: 'hostCall',
      id: 32,
      requestId: f.sent[0]!.id,
      call: { method: 'readFile', args: ['missing'] },
    });
    await vi.waitFor(() =>
      expect(f.sent).toContainEqual({
        type: 'hostResult',
        id: 32,
        error: { message: 'not found', code: 'ENOENT' },
      }),
    );
    expect(ownership!.session).toBe(session);
    f.reply({ type: 'result', id: f.sent[0]!.id, result: 'complete' });
    expect(await task).toBe('complete');
    expect(() => ownership!.assertCurrent()).toThrow(/expired/);
    f.reply({
      type: 'hostCall',
      id: 33,
      requestId: f.sent[0]!.id,
      call: { method: 'writeFile', args: ['late', 'x'] },
    });
    expect(host).toHaveBeenCalledTimes(2);
  });
  it('retires delayed host requests on unload and never posts a late response or mutates through an expired owner', async () => {
    let finish: (() => void) | undefined;
    const mutate = vi.fn();
    const f = fixture(async (_call, context) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      context.assertCurrent();
      mutate();
    }, 2000);
    const task = f.runtime.request({ type: 'run', path: 'write.js', context: {}, args: {} }),
      rejected = expect(task).rejects.toThrow(/disposed/);
    await Promise.resolve();
    f.reply({
      type: 'hostCall',
      id: 44,
      requestId: f.sent[0]!.id,
      call: { method: 'writeFile', args: ['a.md', 'x'] },
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    f.runtime.dispose();
    finish!();
    await rejected;
    await Promise.resolve();
    await Promise.resolve();
    expect(mutate).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(1);
  });
  it('serializes requests and rejects in-flight and queued work on unload', async () => {
    const f = fixture();
    const first = f.runtime.request({ type: 'init', sources: [] }),
      next = f.runtime.request({ type: 'run', path: 'x.js', context: {}, args: {} });
    const failure = expect(next).rejects.toThrow(/disposed/);
    await Promise.resolve();
    expect(f.sent).toHaveLength(1);
    f.reply({ type: 'result', id: f.sent[0]!.id, result: 'ready' });
    expect(await first).toBe('ready');
    const stale = f.worker.onmessage!;
    f.runtime.dispose();
    await failure;
    stale({
      data: { type: 'output', output: { operation: 'appendLine', text: 'late' } },
    } as MessageEvent<ScriptWorkerResponse>);
    expect(f.output).not.toHaveBeenCalled();
    expect(f.terminate).toHaveBeenCalledOnce();
  });
  it('terminates an unresponsive worker and requires reload after a guest timeout', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const pending = f.runtime.request({ type: 'run', path: 'loop.js', context: {}, args: {} });
    const failed = expect(pending).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(101);
    await failed;
    expect(f.terminate).toHaveBeenCalledOnce();
    await expect(f.runtime.request({ type: 'init', sources: [] })).rejects.toThrow(/disposed/);
    const g = fixture(),
      run = g.runtime.request({ type: 'run', path: 'loop.js', context: {}, args: {} });
    const rejected = expect(run).rejects.toThrow(/timed out/);
    await Promise.resolve();
    g.reply({ type: 'result', id: g.sent[0]!.id, error: 'Script execution timed out' });
    await rejected;
    expect(g.terminate).toHaveBeenCalledOnce();
  });
  it('keeps ordinary guest errors recoverable but terminates an encoded fatal error before queued work', async () => {
    const f = fixture();
    const first = f.runtime.request({ type: 'run', path: 'test.js', context: {}, args: {} });
    await Promise.resolve();
    f.reply({
      type: 'result',
      id: f.sent[0]!.id,
      result: { error: 'ordinary error', registrations: [] },
    });
    expect(await first).toEqual({ error: 'ordinary error', registrations: [] });
    expect(f.terminate).not.toHaveBeenCalled();
    const fatal = f.runtime.request({ type: 'run', path: 'test.js', context: {}, args: {} });
    const queued = f.runtime.request({ type: 'run', path: 'test.js', context: {}, args: {} });
    const failed = expect(fatal).rejects.toThrow(/interrupted/),
      cancelled = expect(queued).rejects.toThrow(/disposed/);
    await Promise.resolve();
    f.reply({
      type: 'result',
      id: f.sent[1]!.id,
      result: { error: 'interrupted', registrations: [] },
    });
    await failed;
    await cancelled;
    expect(f.sent).toHaveLength(2);
    expect(f.terminate).toHaveBeenCalledOnce();
  });
});
