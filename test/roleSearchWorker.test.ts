import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnhRoleSearch } from '../src/anh/roleSearch';
import {
  RoleSearchWorkerClient,
  RoleSearchWorkerError,
  collectRoleHighlightCandidates,
  type Role,
  type RoleSearchWorkerResponse,
  type RoleSearchWorkerRequest,
} from '@anh/compat-core';
import { RoleWorkerBridge } from './helpers/roleSearchWorkerBridge';

beforeEach(() => {
  RoleWorkerBridge.instances = [];
  RoleWorkerBridge.hold = false;
  vi.stubGlobal('Worker', RoleWorkerBridge);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const roles: Role[] = [
  {
    name: '阿宁',
    type: '角色',
    aliases: ['小宁'],
    fixes: ['阿甯'],
    mykeys: ['烛光'],
    wordSegmentFilter: false,
  },
  { name: 'é', type: '角色', wordSegmentFilter: false },
  { name: '数值', type: '正则表达式', regex: '[0-9]+', priority: 0 },
];
const options = { extendedLookupKeyPrefixes: ['mykeys'] };
describe('ANH browser worker transport', () => {
  it('uses the Code worker protocol and restores original role references and full metadata', async () => {
    const full = roles.map((role) => ({
      ...role,
      future: { keep: true },
      sourcePath: 'original.json5',
    }));
    const searcher = new AnhRoleSearch(full, options);
    try {
      const text = '小宁、阿甯、烛光、e\u0301、123';
      const actual = await searcher.search(text);
      expect(actual).toEqual(collectRoleHighlightCandidates(text, full, options));
      expect(actual[0]?.role).toBe(full[0]);
      const worker = RoleWorkerBridge.instances[0]!;
      expect(worker.options.type).toBe('module');
      const build = worker.requests.find((message) => message.type === 'build')!;
      if (build.type === 'build') expect(build.roles[0]).not.toHaveProperty('future');
      expect(actual[0]?.role.future).toEqual({ keep: true });
    } finally {
      searcher.dispose();
    }
    expect(RoleWorkerBridge.instances[0]!.terminate).toHaveBeenCalledOnce();
  });
  it('uses the same synchronous index if worker construction or startup is unavailable', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('blocked');
        }
      },
    );
    const fallback = new AnhRoleSearch(roles, options);
    expect(await fallback.search('阿甯 e\u0301')).toEqual(
      collectRoleHighlightCandidates('阿甯 e\u0301', roles, options),
    );
    fallback.dispose();
    vi.stubGlobal('Worker', RoleWorkerBridge);
    RoleWorkerBridge.hold = true;
    const failed = new AnhRoleSearch(roles, options);
    const request = failed.search('烛光');
    RoleWorkerBridge.instances[0]!.dispatchEvent(new Event('error'));
    expect(await request).toEqual(collectRoleHighlightCandidates('烛光', roles, options));
    failed.dispose();
  });
  it('falls back both split requests after one worker startup failure and preserves each original role', async () => {
    RoleWorkerBridge.hold = true;
    const searcher = new AnhRoleSearch(roles, options);
    try {
      const requests = [searcher.search('小宁'), searcher.search('烛光')];
      RoleWorkerBridge.instances[0]!.dispatchEvent(new Event('error'));
      const results = await Promise.all(requests);
      expect(results).toEqual(
        ['小宁', '烛光'].map((text) => collectRoleHighlightCandidates(text, roles, options)),
      );
      expect(results.every((result) => result[0]?.role === roles[0])).toBe(true);
      expect(RoleWorkerBridge.instances[0]!.terminate).toHaveBeenCalledOnce();
    } finally {
      searcher.dispose();
    }
  });
  it('does not fall back a failed startup after its host is retired or its request is canceled', async () => {
    RoleWorkerBridge.hold = true;
    const retired = new AnhRoleSearch(roles, options),
      canceled = new AnhRoleSearch(roles, options);
    const abort = new AbortController();
    const retiredRequest = expect(retired.search('小宁')).rejects.toMatchObject({
      code: 'disposed',
    });
    const canceledRequest = expect(canceled.search('烛光', abort.signal)).rejects.toMatchObject({
      code: 'aborted',
    });
    RoleWorkerBridge.instances[0]!.dispatchEvent(new Event('error'));
    RoleWorkerBridge.instances[1]!.dispatchEvent(new Event('error'));
    retired.dispose();
    abort.abort();
    await retiredRequest;
    await canceledRequest;
    canceled.dispose();
  });
  it('cancels pending work and ignores late responses after disposal', async () => {
    RoleWorkerBridge.hold = true;
    const searcher = new AnhRoleSearch(roles, options);
    const controller = new AbortController();
    const pending = searcher.search('小宁', controller.signal);
    const rejection = expect(pending).rejects.toMatchObject({ code: 'aborted' });
    controller.abort();
    await rejection;
    const another = searcher.search('阿甯');
    const disposed = expect(another).rejects.toMatchObject({ code: 'disposed' });
    searcher.dispose();
    await disposed;
    RoleWorkerBridge.instances[0]!.release();
    await expect(searcher.search('阿甯')).rejects.toMatchObject({ code: 'disposed' });
  });
  it('terminates a timed-out worker without repeating the same search on the UI thread', async () => {
    vi.useFakeTimers();
    RoleWorkerBridge.hold = true;
    const searcher = new AnhRoleSearch(roles, options);
    const pending = expect(searcher.search('小宁')).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(30000);
    await pending;
    expect(RoleWorkerBridge.instances[0]!.terminate).toHaveBeenCalledOnce();
    await expect(searcher.search('小宁')).rejects.toMatchObject({ code: 'timeout' });
    expect(vi.getTimerCount()).toBe(0);
    searcher.dispose();
  });
});

it('invalidates rebuilt requests, ignores obsolete replies and removes request timers and transport listeners', async () => {
  vi.useFakeTimers();
  const sent: RoleSearchWorkerRequest[] = [];
  let receive!: (response: RoleSearchWorkerResponse) => void;
  const removeMessages = vi.fn(),
    removeErrors = vi.fn(),
    terminate = vi.fn();
  const client = new RoleSearchWorkerClient(
    {
      postMessage: (message) => sent.push(message),
      onMessage: (listener) => {
        receive = listener;
        return { dispose: removeMessages };
      },
      onError: () => ({ dispose: removeErrors }),
      dispose: terminate,
    },
    100,
  );
  client.build(roles, options);
  const old = client.search('old');
  const invalidated = expect(old).rejects.toBeInstanceOf(RoleSearchWorkerError);
  client.build(roles, options);
  await invalidated;
  const current = client.search('new');
  const requests = sent.filter((message) => message.type === 'search');
  const oldRequest = requests[0]!,
    currentRequest = requests[1]!;
  receive({
    type: 'result',
    revision: oldRequest.revision,
    id: oldRequest.id,
    matches: [{ end: 2, pats: ['old'] }],
  });
  expect(vi.getTimerCount()).toBe(1);
  receive({
    type: 'result',
    revision: currentRequest.revision,
    id: currentRequest.id,
    matches: [],
  });
  await expect(current).resolves.toEqual({ matches: [] });
  expect(vi.getTimerCount()).toBe(0);
  client.dispose();
  client.dispose();
  expect(removeMessages).toHaveBeenCalledOnce();
  expect(removeErrors).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});
