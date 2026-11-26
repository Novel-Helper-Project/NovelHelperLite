/* eslint-disable @typescript-eslint/require-await -- Protocol mocks intentionally expose async Code interfaces. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
const state = vi.hoisted(() => ({
  config: {} as Record<string, unknown>, listeners: new Set<(event: { affectsConfiguration: (section: string) => boolean }) => void>(),
  logs: [] as string[], disposedLogs: 0,
}));
vi.mock('../src/services/codeApi', () => ({
  workspace: {
    getConfiguration: () => ({ get: (name: string, fallback: unknown) => state.config[name] ?? fallback }),
    onDidChangeConfiguration: (listener: (event: { affectsConfiguration: (section: string) => boolean }) => void) => {
      state.listeners.add(listener); return { dispose: () => state.listeners.delete(listener) };
    },
  },
  window: { createOutputChannel: () => ({ append: (text: string) => state.logs.push(text), appendLine: (text: string) => state.logs.push(text), dispose: () => state.disposedLogs++ }) },
}));
import { createPortableClientLLM, getClientCfg, type ClientLLMHost } from '@anh/compat-core/client-llm';
let clients: ReturnType<typeof createPortableClientLLM>[] = [], servers: Server[] = [];
const make = (host: ClientLLMHost = {}) => { const client = createPortableClientLLM(host); clients.push(client); return client; };
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const response = (text = '译文') => json({ choices: [{ message: { content: text } }] });
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const changed = () => state.listeners.forEach(listener => listener({ affectsConfiguration: section => section === 'AndreaNovelHelper.typo.clientLLM' }));
beforeEach(() => {
  state.config = { 'typo.clientLLM.enabled': true, 'typo.clientLLM.apiKey': 'unit-secret', 'typo.clientLLM.apiBase': 'http://localhost/v1', 'typo.clientLLM.model': 'deepseek-v3' };
  state.logs = []; state.disposedLogs = 0;
});
afterEach(async () => {
  clients.forEach(client => client.dispose()); clients = [];
  await Promise.all(servers.map(server => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }))); servers = [];
  expect(state.listeners.size).toBe(0);
});

describe('shared original Code LLM provider protocol', () => {
  it('preserves explicit false and zero configuration values', () => {
    state.config['typo.clientLLM.customThinkingEnabledValue'] = false; state.config['typo.clientLLM.geminiThinkingBudget'] = 0;
    expect(getClientCfg()).toMatchObject({ customThinkingEnabledValue: false, geminiThinkingBudget: 0 });
  });
  it.each([
    ['glm', true, 'parameter', { thinking: { type: 'enabled' } }],
    ['glm', false, 'parameter', { thinking: { type: 'disabled' } }],
    ['deepseek', false, 'parameter', { extra_body: { enable_thinking: false } }],
    ['qwen', false, 'parameter', { extra_body: { enable_thinking: false } }],
    ['qwen', false, 'suffix', { model: 'deepseek-v3/no_think' }],
    ['gemini', false, 'parameter', { reasoning_effort: 'none' }],
    ['custom', true, 'parameter', { thinking: false }],
  ])('uses original %s preset (thinking=%s, method=%s)', async (provider, enabled, method, params) => {
    Object.assign(state.config, { 'typo.clientLLM.thinkingProvider': provider, 'typo.clientLLM.enableThinking': enabled, 'typo.clientLLM.qwenThinkingMethod': method,
      'typo.clientLLM.customThinkingEnabled': true, 'typo.clientLLM.customThinkingEnabledValue': false });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response('Hello\n\n世界🌙'));
    expect(await make({ fetch: fetcher }).translateTextWithClientLLM('你好\n\n世界🌙', '英文')).toBe('Hello\n\n世界🌙');
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('http://localhost/v1/chat/completions');
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer unit-secret' });
    const body = JSON.parse(init!.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ ...params, stream: true, temperature: 0 });
    expect(body.messages).toEqual([{ role: 'system', content: '你是一个翻译助手。将用户文本翻译为英文，保留原有段落与换行。不要输出任何解释或前后缀，只输出翻译后的纯文本。' }, { role: 'user', content: '你好\n\n世界🌙' }]);
  });
  it('uses Gemini native camelCase protocol and keeps thought text out of translated prose', async () => {
    Object.assign(state.config, { 'typo.clientLLM.thinkingProvider': 'gemini', 'typo.clientLLM.geminiApiFormat': 'native', 'typo.clientLLM.enableThinking': true,
      'typo.clientLLM.geminiThinkingBudget': 0, 'typo.debug.llmTrace': true });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ candidates: [{ content: { parts: [{ text: 'internal thought', thought: true }, { text: '译文🌙' }, { text: '\n第二段' }] } }] }));
    expect(await make({ fetch: fetcher }).translateTextWithClientLLM('原文', '英文')).toBe('译文🌙\n第二段');
    const [url, init] = fetcher.mock.calls[0]!; expect(url).toBe('http://localhost/v1/models/deepseek-v3:generateContent');
    expect(init!.headers).toEqual({ 'Content-Type': 'application/json', 'x-goog-api-key': 'unit-secret' });
    expect(JSON.parse(init!.body as string)).toMatchObject({ generationConfig: { thinkingConfig: { thinkingBudget: 0, includeThoughts: true } },
      systemInstruction: { parts: [{ text: expect.stringContaining('翻译助手') as unknown }] }, contents: [{ role: 'user', parts: [{ text: '原文' }] }] });
    expect(state.logs.join('')).not.toContain('unit-secret');
  });
  it('reads real UTF-8 SSE bytes across chunks and consumes the last event without a newline', async () => {
    const payload = 'data: {"choices":[{"delta":{"reasoning_content":"思考"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"译文🌙"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"\\n末尾"}}]}';
    const server = createServer((request, output) => {
      request.resume(); output.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const bytes = Buffer.from(payload); let index = 0;
      const pump = () => { if (index >= bytes.length) { output.end(); return; } output.write(bytes.subarray(index, index + 7)); index += 7; setImmediate(pump); }; pump();
    }); servers.push(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('missing loopback address');
    state.config['typo.clientLLM.apiBase'] = `http://127.0.0.1:${address.port}/v1`;
    expect(await make().translateTextWithClientLLM('原文🌙', '英文')).toBe('译文🌙\n末尾');
  });
  it('supports multiline SSE data and stops/cancels the reader at DONE', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":\ndata: [{"delta":{"content":"正文"}}]}\n\ndata: [DONE]\n\ndata: {"choices":[{"delta":{"content":"不应进入"}}]}\n\n')); }, cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body));
    expect(await make({ fetch: fetcher }).translateTextWithClientLLM('原文', '英文')).toBe('正文'); expect(cancel).toHaveBeenCalledOnce();
  });
  it('uses the original typo prompt, JSON contract, role names, partials and sentence indexes', async () => {
    const correction = { index: 1, source: '附进', target: '附近', errors: [['附进', '附近', 0, 0.9]] }, partial = vi.fn();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response('```json\n'+ JSON.stringify({ corrections: [correction] }) +'\n```'));
    const client = make({ readPrompt: () => Promise.resolve('Code 原提示词'), fetch: fetcher });
    expect(await client.detectTyposBatch(['原文', '附进'], { docUuid: 'Code-UUID', roleNames: ['角色🌙'], onPartial: partial })).toEqual([null, correction]);
    const body = JSON.parse(fetcher.mock.calls[0]![1]!.body as string) as { messages: { content: string }[] };
    expect(body.messages[0]!.content).toBe('Code 原提示词'); expect(JSON.parse(body.messages[1]!.content)).toMatchObject({ doc_uuid: 'Code-UUID', texts: ['原文', '附进'], known_roles: ['角色🌙'], separator: '\n—— 段落分隔 ——\n' });
    expect(partial).toHaveBeenCalledWith([correction]);
  });
  it('never treats malformed SSE or thought-only responses as replacement text', async () => {
    for (const value of [new Response('data: invalid\n\ndata: [DONE]\n\n'), response('')]) {
      const client = make({ fetch: vi.fn<typeof fetch>().mockResolvedValue(value) });
      await expect(client.translateTextWithClientLLM('原文', '英文')).rejects.toThrow('空响应');
    }
  });
  it('redacts provider errors and never copies credentials to output', async () => {
    const client = make({ fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response('bad unit-secret', { status: 401 })) });
    await expect(client.translateTextWithClientLLM('原文', '英文')).rejects.toThrow('bad [REDACTED]'); expect(state.logs.join('')).not.toContain('unit-secret');
  });
  it('requires the original enabled setting unless the original caller explicitly opts out', async () => {
    state.config['typo.clientLLM.enabled'] = false; const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response()); const client = make({ fetch: fetcher });
    await expect(client.translateTextWithClientLLM('原文', '英文')).rejects.toThrow('disabled'); expect(fetcher).not.toHaveBeenCalled();
    expect(await client.translateTextWithClientLLM('原文', '英文', { requireEnabled: false })).toBe('译文');
  });
  it.each(['external', 'stop', 'config', 'dispose', 'workspace'] as const)('cancels %s with a real reader and publishes no late partial', async reason => {
    let live = true, signal: AbortSignal | null | undefined; const external = new AbortController(), cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"reasoning_content":"wait"}}]}\n\n')); }, cancel });
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => { signal = init?.signal; return new Response(body); });
    const client = make({ fetch: fetcher, isCurrent: () => live }), promise = client.translateTextWithClientLLM('原文', '英文', { signal: external.signal });
    const rejected = expect(promise).rejects.toMatchObject({ name: 'AbortError' }); await tick();
    if (reason === 'external') external.abort(); else if (reason === 'stop') client.abortAll(); else if (reason === 'config') changed(); else if (reason === 'dispose') client.dispose(); else { live = false; client.abortAll(); }
    await rejected; expect(signal!.aborted).toBe(true); expect(cancel).toHaveBeenCalled();
  });
  it('times out a pending network operation', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError'))); }));
    await expect(make({ fetch: fetcher, timeoutMs: 15 }).translateTextWithClientLLM('原文', '英文')).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('cancels delayed prompt loading before sending any writing to a server', async () => {
    let resolve!: (text: string) => void; const prompt = new Promise<string>(done => { resolve = done; }); const fetcher = vi.fn<typeof fetch>();
    const client = make({ readPrompt: () => prompt, fetch: fetcher }), result = client.detectTyposBatch(['原文']);
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' }); client.dispose(); resolve('原提示'); await rejected; expect(fetcher).not.toHaveBeenCalled();
  });
});
