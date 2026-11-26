import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { analyzeText } from '@anh/compat-core';
const fixture = vi.hoisted(() => ({
  doc: undefined as vscode.TextDocument | undefined,
  values: {} as Record<string, unknown>,
  events: new Map<string, { fire(value: unknown): void }>(),
  items: [] as { text: string; tooltip?: unknown; show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[],
  host: {} as Record<string, unknown>,
  commands: new Map<string, () => unknown>(),
}));
vi.mock('vscode', async () => {
  const core = await import('@anh/compat-core');
  const { MarkdownString } = await import('../src/services/codeRuntimePrimitives');
  const event = (name: string) => {
    const emitter = new core.EventEmitter<unknown>();
    fixture.events.set(name, emitter);
    return emitter.event;
  };
  return {
    ...core, MarkdownString, StatusBarAlignment: { Left: 1, Right: 2 },
    window: {
      state: { focused: true },
      get activeTextEditor() { return fixture.doc ? { document: fixture.doc } : undefined; },
      createStatusBarItem: () => {
        const item = { text: '', show: vi.fn(), hide: vi.fn(), dispose: vi.fn() };
        fixture.items.push(item); return item;
      },
      showWarningMessage: vi.fn(), showInformationMessage: vi.fn(),
      onDidChangeActiveTextEditor: event('active'), onDidChangeWindowState: event('focus'),
    },
    workspace: {
      getWorkspaceFolder: () => ({ uri: {} }),
      getConfiguration: () => ({ get: (key: string, fallback: unknown) => fixture.values[key] ?? fallback }),
      onDidOpenTextDocument: event('open'), onDidCloseTextDocument: event('close'),
      onDidSaveTextDocument: event('save'), onDidChangeTextDocument: event('change'),
      onDidChangeConfiguration: event('config'), onDidChangeWorkspaceFolders: event('root'),
    },
    commands: {
      executeCommand: () => Promise.resolve(fixture.host), registerCommand: (id: string, run: () => unknown) => {
        fixture.commands.set(id, run); return { dispose() { fixture.commands.delete(id); } };
      },
    },
  };
});
vi.mock('../../andrea-novel-helper/src/context/effectiveDocument', () => ({
  getEffectiveSourceDocument: () => fixture.doc,
  onDidChangeSourceDocument: () => ({ dispose() {} }),
}));
vi.mock('../../andrea-novel-helper/src/typeset/milestoneNotifications', () => ({ celebrateMilestones: vi.fn() }));
import { registerLiteWritingStats } from '../../andrea-novel-helper/src/lite/writingStats';

let text = '', version = 1;
let controller: ReturnType<typeof registerLiteWritingStats> | undefined;
const crossing = vi.fn(() => Promise.resolve([] as number[]));
const requests: { text: string; signal: AbortSignal; resolve(stats: ReturnType<typeof analyzeText>): void }[] = [];
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const change = (inserted: string) => {
  text += inserted; version++;
  fixture.events.get('change')!.fire({ document: fixture.doc, contentChanges: [{ text: inserted, rangeLength: 0 }] });
};
beforeEach(() => {
  fixture.commands.clear();
  vi.useFakeTimers(); vi.setSystemTime(1000);
  fixture.items.length = 0; requests.length = 0; crossing.mockReset(); crossing.mockResolvedValue([]); version = 1;
  text = '中'.repeat(30000);
  fixture.values = { 'largeFile.thresholdBytes': 20, 'largeFile.accurateEveryChanges': 2, 'largeFile.accurateEveryMs': 5000, imeDebounceMs: 10, 'milestone.targets': [30001] };
  fixture.doc = { getText: () => text, get version() { return version; }, isClosed: false, fileName: '/book/章.md',
    languageId: 'markdown', uri: { scheme: 'file', toString: () => 'file:///book/chapter.md' } } as vscode.TextDocument;
  fixture.host = {
    analyzeText: (snapshot: string, signal: AbortSignal) => new Promise(resolve => requests.push({ text: snapshot, signal, resolve })),
    readStats: () => Promise.resolve({ totalMillis: 0, charsAdded: 0, lastSeen: 0, buckets: [], sessions: [] }),
    recordMilestones: crossing, flushActivity: vi.fn(async () => {}), dispose: vi.fn(),
  };
  controller = registerLiteWritingStats({ subscriptions: [] } as unknown as vscode.ExtensionContext);
});
afterEach(async () => { await controller?.deactivate(); controller = undefined; vi.useRealTimers(); });

describe('portable large writing statistics controller', () => {
  it('exposes the same live session clock to the original dashboard and retires its command on shutdown', async () => {
    await settle(); requests[0]!.resolve(analyzeText(text)); await settle();
    const runtime = fixture.commands.get('_anh.core.timeStatsRuntime')!;
    expect(runtime()).toMatchObject({ filePath: '/book/章.md' });
    change('灵感'); await settle();
    const active = runtime() as { sessionStart: number; isIdle: boolean };
    expect(active.sessionStart).toBeGreaterThan(0); expect(active.isIdle).toBe(false);
    fixture.events.get('focus')!.fire({ focused: false }); await settle();
    expect(runtime()).toMatchObject({ sessionStart: 0 });
    await controller!.deactivate(); expect(fixture.commands.has('_anh.core.timeStatsRuntime')).toBe(false);
    expect(runtime()).toMatchObject({ filePath: undefined, sessionStart: 0 });
  });
  it('awaits accepted writing commits before disposing its host and shares one shutdown promise', async () => {
    await settle(); requests[0]!.resolve(analyzeText(text)); await settle();
    let release!: () => void;
    const pending = new Promise<void>(yes => { release = yes; });
    fixture.host.flushActivity = vi.fn(() => pending);
    change('手机灵感');
    const closing = controller!.deactivate();
    expect(controller!.deactivate()).toBe(closing);
    await settle();
    expect(fixture.host.flushActivity).toHaveBeenCalled();
    expect(fixture.host.dispose).not.toHaveBeenCalled();
    release(); await closing;
    expect(fixture.host.dispose).toHaveBeenCalledOnce();
  });

  it('opens with an approximate placeholder, establishes a non-achievement baseline, then calibrates only at the configured cadence', async () => {
    expect(fixture.items[0]!.text).toContain('≈');
    await settle();
    expect(requests).toHaveLength(1);
    requests[0]!.resolve(analyzeText(requests[0]!.text)); await settle();
    expect(fixture.items[0]!.text).toContain('30000字');
    expect(fixture.items[0]!.text).not.toContain('≈'); expect(crossing).not.toHaveBeenCalled();
    change('新'); await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(1); expect(fixture.items[0]!.text).toContain('≈30001字');
    change('章'); await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(2);
    requests[1]!.resolve(analyzeText(requests[1]!.text)); await settle();
    expect(crossing).toHaveBeenCalledWith(fixture.doc, 30000, 30002, [30001], expect.any(Function));
    expect(fixture.items[0]!.text).not.toContain('≈');
  });

  it('rejects obsolete results, saves the current unsaved buffer, and cancels a retired workspace', async () => {
    await settle();
    const original = requests[0]!;
    change('手机灵感'); await vi.advanceTimersByTimeAsync(10);
    original.resolve(analyzeText(original.text)); await settle();
    expect(fixture.items[0]!.text).toContain('≈'); expect(crossing).not.toHaveBeenCalled();
    fixture.events.get('save')!.fire(fixture.doc); await settle();
    expect(requests.at(-1)!.text).toBe(text);
    requests.at(-1)!.resolve(analyzeText(text)); await settle();
    expect(fixture.items[0]!.text).toContain('30004字');
    expect(fixture.items[0]!.text).not.toContain('≈');
    change('新段'); fixture.events.get('save')!.fire(fixture.doc); await settle();
    const pending = requests.at(-1)!;
    fixture.events.get('root')!.fire({}); await settle();
    expect(pending.signal.aborted).toBe(true);
    const previous = fixture.items[0]!.text;
    pending.resolve(analyzeText(pending.text)); await settle();
    expect(fixture.items[0]!.text).toBe(previous);
  });

  it('calibrates after elapsed time and treats background changes as a new baseline', async () => {
    await settle(); requests[0]!.resolve(analyzeText(text)); await settle();
    change('新'); await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(6000);
    expect(requests).toHaveLength(2);
    requests[1]!.resolve(analyzeText(text)); await settle();
    fixture.events.get('focus')!.fire({ focused: false }); await settle();
    change('后台新增'); await settle();
    requests.at(-1)!.resolve(analyzeText(text)); await settle();
    expect(crossing).toHaveBeenCalledTimes(1);
  });

  it('retries a crossing interrupted by typing instead of losing the achievement', async () => {
    await settle(); requests[0]!.resolve(analyzeText(text)); await settle();
    let release!: () => void;
    crossing.mockImplementationOnce(() => new Promise<number[]>(resolve => { release = () => resolve([]); }));
    change('新'); change('章'); await vi.advanceTimersByTimeAsync(10);
    requests.at(-1)!.resolve(analyzeText(text)); await settle();
    expect(crossing).toHaveBeenCalledOnce();
    change('节'); release(); await settle();
    fixture.events.get('save')!.fire(fixture.doc); await settle();
    requests.at(-1)!.resolve(analyzeText(text)); await settle();
    expect(crossing).toHaveBeenLastCalledWith(fixture.doc, 30000, 30003, [30001], expect.any(Function));
  });

  it('honors exact mode on every stable edit and suppresses settings recalibration achievements', async () => {
    await settle(); requests[0]!.resolve(analyzeText(text)); await settle();
    fixture.values['largeFile.approximate'] = false;
    fixture.events.get('config')!.fire({ affectsConfiguration: (key: string) => key === 'AndreaNovelHelper.timeStats.largeFile' });
    await settle();
    requests.at(-1)!.resolve(analyzeText(text)); await settle();
    expect(crossing).not.toHaveBeenCalled();
    change('新'); await vi.advanceTimersByTimeAsync(10);
    expect(requests.at(-1)!.text).toBe(text);
    requests.at(-1)!.resolve(analyzeText(text)); await settle();
    expect(fixture.items[0]!.text).not.toContain('≈');
    expect(crossing).toHaveBeenCalledWith(fixture.doc, 30000, 30001, [30001], expect.any(Function));
  });
});
