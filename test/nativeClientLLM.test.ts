/* eslint-disable @typescript-eslint/require-await -- Mock async Code resource and detector hosts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type { PortableClientLLM, TypoApiResult, TypoDetectorContext } from '@anh/compat-core/client-llm';
const state = vi.hoisted(() => ({ enabled: true, events: new Set<(event: { affectsConfiguration: () => boolean }) => void>(), reads: vi.fn(), fallback: vi.fn() }));
vi.mock('../src/services/codeApi', () => ({
  Uri: { joinPath: (uri: { toString(): string }, ...parts: string[]) => ({ toString: () => `${uri.toString()}/${parts.join('/')}` }) },
  Disposable: class { constructor(public dispose: () => void) {} },
  ConfigurationTarget: { Global: 1 },
  workspace: {
    getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === 'typo.clientLLM.enabled' ? state.enabled : fallback, update: vi.fn() }),
    onDidChangeConfiguration: (listener: (event: { affectsConfiguration: () => boolean }) => void) => { state.events.add(listener); return { dispose() { state.events.delete(listener); } }; },
    fs: { readFile: (uri: { toString(): string }) => state.reads(uri.toString()) },
  },
  window: { showErrorMessage: () => Promise.resolve(undefined), createOutputChannel: () => ({ dispose() {} }) },
}));
vi.mock('../../andrea-novel-helper/src/typo/typoHttp', () => ({ detectTyposBatchHttp: (...args: unknown[]) => state.fallback(...args) }));
// Execute the actual native entry in Vitest. Its Node-only graph is typechecked by
// Code's own tsconfig; do not pull the entire native extension into Lite's browser types.
const { registerClientLLMDetector } = await vi.importActual<{
  registerClientLLMDetector(this: void, context: vscode.ExtensionContext): PortableClientLLM;
}>('../../andrea-novel-helper/src/typo/typoClientLLM');
type Detector = (sentences: string[], context?: TypoDetectorContext) => Promise<(TypoApiResult | null)[]>;
const { detectTyposBatch, setTypoDetectorBatch } = await vi.importActual<{
  detectTyposBatch: Detector;
  setTypoDetectorBatch(this: void, detector: Detector | null): { dispose(): void };
}>('../../andrea-novel-helper/src/typo/typoDetector');
let subscriptions: vscode.Disposable[][] = [];
function activate(name = 'extension') {
  const subs: vscode.Disposable[] = []; subscriptions.push(subs);
  const client = registerClientLLMDetector({ subscriptions: subs, extensionUri: { toString: () => `file:///${name}` } } as unknown as vscode.ExtensionContext);
  return { client, subs };
}
beforeEach(() => {
  state.enabled = true; state.reads.mockReset().mockResolvedValue(new TextEncoder().encode('Code 原文件提示词')); state.fallback.mockReset().mockResolvedValue([null]);
});
afterEach(() => { subscriptions.flat().reverse().forEach(item => item.dispose()); subscriptions = []; setTypoDetectorBatch(null); expect(state.events.size).toBe(0); vi.unstubAllGlobals(); });
const changed = () => [...state.events].forEach(listener => listener({ affectsConfiguration: () => true }));

describe('native Code wrapper uses the portable client with original detector registration', () => {
  it('loads the original extension prompt through workspace.fs and the real shared protocol', async () => {
    const correction = { index: 0, source: '附进', target: '附近', errors: [['附进', '附近', 0, 1]] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ corrections: [correction] }) } }] }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher); activate();
    expect(await detectTyposBatch(['附进'])).toEqual([correction]); expect(state.reads).toHaveBeenCalledWith('file:///extension/resources/typo_llm_prompt.txt');
    const body = JSON.parse(fetcher.mock.calls[0]![1]!.body as string) as { messages: { content: string }[] }; expect(body.messages[0]!.content).toBe('Code 原文件提示词'); expect(state.fallback).not.toHaveBeenCalled();
  });
  it('disabling and unloading release the native detector and retain the HTTP fallback', async () => {
    const { client, subs } = activate(); const detect = vi.spyOn(client, 'detectTyposBatch').mockResolvedValue([null]);
    await detectTyposBatch(['first']); expect(detect).toHaveBeenCalledOnce(); state.enabled = false; changed(); await detectTyposBatch(['second']); expect(state.fallback).toHaveBeenCalledOnce();
    state.enabled = true; changed(); await detectTyposBatch(['third']); expect(detect).toHaveBeenCalledTimes(2); subs.reverse().forEach(item => item.dispose()); await detectTyposBatch(['fourth']); expect(state.fallback).toHaveBeenCalledTimes(2);
  });
  it('retired contexts cannot steal or remove a newer detector on config changes', async () => {
    const old = activate('old'), latest = activate('new'); const oldRun = vi.spyOn(old.client, 'detectTyposBatch').mockResolvedValue([null]), newRun = vi.spyOn(latest.client, 'detectTyposBatch').mockResolvedValue([null]);
    changed(); await detectTyposBatch(['current']); old.subs.forEach(item => item.dispose()); await detectTyposBatch(['after old disposal']); expect(oldRun).not.toHaveBeenCalled(); expect(newRun).toHaveBeenCalledTimes(2); expect(state.fallback).not.toHaveBeenCalled();
  });
  it('releasing an old setter does not remove another host detector', async () => {
    const owned = setTypoDetectorBatch(async () => [null]), newer = vi.fn().mockResolvedValue([null]); setTypoDetectorBatch(newer); owned.dispose(); await detectTyposBatch(['current']); expect(newer).toHaveBeenCalledOnce();
  });
  it('does not fabricate stub corrections when the actual HTTP service fails', async () => {
    setTypoDetectorBatch(null); state.fallback.mockRejectedValueOnce(new Error('HTTP unavailable'));
    await expect(detectTyposBatch(['附进'])).rejects.toThrow('HTTP unavailable');
  });
});
