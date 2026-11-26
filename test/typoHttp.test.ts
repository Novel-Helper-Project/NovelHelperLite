import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
const state = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));
vi.mock('../src/services/codeApi', () => ({ workspace: { getConfiguration: () => ({ get: (key: string, fallback: unknown) => state.config[key] ?? fallback }) } }));
import { createPortableTypoHttp } from '@anh/compat-core/client-llm';
let server: Server | undefined;
beforeEach(() => { state.config = { 'typo.batchSize': 2 }; });
afterEach(async () => { if (server) await new Promise<void>((resolve, reject) => { server!.close(error => error ? reject(error) : resolve()); server!.closeAllConnections(); }); server = undefined; });
describe('original Code typo HTTP protocol on a portable host', () => {
  it('uses real loopback HTTP, original UUID/roles and maps chunk-local indexes globally', async () => {
    const requests: { texts: string[]; doc_uuid: string; known_roles: string[] }[] = [];
    server = createServer((request, response) => { let input = ''; request.on('data', part => { input += String(part); }); request.on('end', () => {
      expect(request.url).toBe('/correct'); const body = JSON.parse(input) as typeof requests[number]; requests.push(body);
      response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ corrections: body.texts.map((source, index) => ({ index, source, target: source, errors: [] })).reverse() }));
    }); });
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve)); const address = server.address(); if (!address || typeof address === 'string') throw new Error('address missing');
    state.config['typo.service.baseUrl'] = `http://127.0.0.1:${address.port}`;
    const result = await createPortableTypoHttp().detectTyposBatchHttp(['一🌙', '二', '三'], { docUuid: 'original-code-uuid', roleNames: ['角色'] });
    expect(requests.map(body => body.texts)).toEqual([['一🌙', '二'], ['三']]); expect(requests.every(body => body.doc_uuid === 'original-code-uuid' && body.known_roles[0] === '角色')).toBe(true);
    expect(result.map(value => value?.index)).toEqual([0, 1, 2]); expect(result.map(value => value?.source)).toEqual(['一🌙', '二', '三']);
  });
  it('retains original server LLM fields and endpoint', async () => {
    Object.assign(state.config, { 'typo.mode': 'llm', 'typo.llm.model': 'original-model', 'typo.llm.apiKey': 'fake-key', 'typo.llm.apiBase': 'https://fixture.invalid/v1' });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"corrections":[]}'));
    await createPortableTypoHttp({ fetch: fetcher }).detectTyposBatchHttp(['原文'], { docUuid: 'uuid', roleNames: ['角色'] });
    const [url, init] = fetcher.mock.calls[0]!; expect(url).toBe('http://127.0.0.1:8001/correct/llm'); expect(JSON.parse(init!.body as string)).toEqual({ texts: ['原文'], model: 'original-model', api_key: 'fake-key', api_base: 'https://fixture.invalid/v1', doc_uuid: 'uuid', known_roles: ['角色'] });
  });
  it('rejects transport failure rather than reporting a successful clean scan', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('unavailable', { status: 503 }));
    await expect(createPortableTypoHttp({ fetch: fetcher }).detectTyposBatchHttp(['附进'])).rejects.toThrow('HTTP 503');
  });
  it('rejects a successful HTTP response with an incompatible body instead of caching a clean scan', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"error":"wrong endpoint"}'));
    await expect(createPortableTypoHttp({ fetch: fetcher }).detectTyposBatchHttp(['附进'])).rejects.toThrow('缺少 corrections');
  });
  it('forwards cancellation into actual fetch and does not issue later chunks', async () => {
    const stop = new AbortController(), entered = Promise.withResolvers<void>(); let signal: AbortSignal | null | undefined;
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, init) => { signal = init?.signal; entered.resolve(); return new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))); });
    const operation = createPortableTypoHttp({ fetch: fetcher }).detectTyposBatchHttp(['一', '二', '三'], { signal: stop.signal });
    const rejected = expect(operation).rejects.toMatchObject({ name: 'AbortError' }); await entered.promise; stop.abort(); await rejected; expect(fetcher).toHaveBeenCalledOnce(); expect(signal!.aborted).toBe(true);
  });
  it('honors timeout and refuses a retired workspace before fetching', async () => {
    state.config['typo.timeoutMs'] = 10;
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')))));
    await expect(createPortableTypoHttp({ fetch: fetcher }).detectTyposBatchHttp(['一'])).rejects.toMatchObject({ name: 'AbortError' });
    fetcher.mockClear(); await expect(createPortableTypoHttp({ fetch: fetcher, isCurrent: () => false }).detectTyposBatchHttp(['一'])).rejects.toMatchObject({ name: 'AbortError' }); expect(fetcher).not.toHaveBeenCalled();
  });
});
