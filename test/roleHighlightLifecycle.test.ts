import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type { FsEntry } from '../src/services/filesystem';
const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  warnings: vi.fn(),
  diagnosticValues: new Map<string, readonly vscode.Diagnostic[]>(),
  nextType: 0,
}));
vi.mock('../src/services/roleCompatibility', () => ({ loadRoleLibrarySnapshot: mocks.load }));
vi.mock('vscode', async () => {
  const { EventEmitter, Range, ThemeColor, DecorationRangeBehavior } =
    await import('@anh/compat-core');
  class CancellationTokenSource {
    private cancelled = false;
    private changes = new EventEmitter<void>();
    token = {
      get isCancellationRequested() {
        return false;
      },
      onCancellationRequested: this.changes.event,
    };
    constructor() {
      Object.defineProperty(this.token, 'isCancellationRequested', { get: () => this.cancelled });
    }
    cancel() {
      this.cancelled = true;
      this.changes.fire();
    }
    dispose() {
      this.changes.dispose();
    }
  }
  return {
    Range,
    ThemeColor,
    DecorationRangeBehavior,
    CancellationTokenSource,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    Diagnostic: class {
      constructor(
        public range: vscode.Range,
        public message: string,
        public severity: number,
      ) {}
    },
    workspace: { workspaceFolders: [{}] },
    window: {
      showInformationMessage: mocks.warnings,
      createTextEditorDecorationType: (options: unknown) => ({
        key: String(++mocks.nextType),
        options,
        dispose: vi.fn(),
      }),
    },
    languages: {
      createDiagnosticCollection: () => ({
        set: (uri: vscode.Uri, values: readonly vscode.Diagnostic[]) =>
          mocks.diagnosticValues.set(uri.toString(), values),
        delete: (uri: vscode.Uri) => mocks.diagnosticValues.delete(uri.toString()),
        dispose: () => mocks.diagnosticValues.clear(),
      }),
    },
  };
});
import { Position, Range } from '@anh/compat-core';
import { PortableRoleDecorations } from '../../andrea-novel-helper/src/events/portableRoleDecorations';
import {
  createAnhRoleDecorationsHost,
  invalidateRoleHighlights,
  setRoleHighlightRoot,
} from '../src/anh/roleDecorations';
import { RoleWorkerBridge } from './helpers/roleSearchWorkerBridge';

const controllers: PortableRoleDecorations[] = [],
  hosts: ReturnType<typeof createAnhRoleDecorationsHost>[] = [];
const workspace = (name: string): FsEntry => ({ kind: 'directory', name, path: `/${name}` });
const empty = { roles: [{ name: '正文', type: '主角' }], settings: {}, issues: [] };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function editorFixture(initial = '正文', path = '/book/a.md', language = 'markdown') {
  let text = initial,
    version = 1,
    closed = false;
  const offset = (position: vscode.Position) =>
    text
      .split('\n')
      .slice(0, position.line)
      .reduce((sum, line) => sum + line.length + 1, 0) + position.character;
  const document = {
    uri: { scheme: 'file', fsPath: path, toString: () => `file://${path}` },
    fileName: path,
    languageId: language,
    get version() {
      return version;
    },
    get isClosed() {
      return closed;
    },
    getText: (range?: vscode.Range) =>
      range ? text.slice(offset(range.start), offset(range.end)) : text,
    positionAt(value: number) {
      const lines = text.slice(0, value).split('\n');
      return new Position(lines.length - 1, lines.at(-1)!.length);
    },
    lineAt(line: number) {
      return { text: text.split('\n')[line] ?? '' };
    },
  } as vscode.TextDocument;
  const editor = { document, setDecorations: vi.fn() } as unknown as vscode.TextEditor & {
    setDecorations: ReturnType<typeof vi.fn>;
  };
  return {
    editor,
    document,
    edit(next: string) {
      text = next;
      version++;
    },
    close() {
      closed = true;
    },
    diagnostics: () => mocks.diagnosticValues.get(document.uri.toString()) ?? [],
  };
}
function engine() {
  const host = createAnhRoleDecorationsHost(),
    controller = new PortableRoleDecorations(host);
  hosts.push(host);
  controllers.push(controller);
  host.onDidChangeSources(() => controller.invalidate());
  return { host, controller };
}
beforeEach(() => {
  mocks.load.mockReset();
  mocks.warnings.mockClear();
  mocks.diagnosticValues.clear();
  setRoleHighlightRoot(workspace('book'));
});
afterEach(() => {
  controllers.splice(0).forEach((controller) => controller.dispose());
  hosts.splice(0).forEach((host) => host.dispose());
  setRoleHighlightRoot(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  RoleWorkerBridge.instances = [];
  RoleWorkerBridge.hold = false;
});

describe('shared Code decoration controller on the Lite worker host', () => {
  it('composes role foreground and regex background, uses original tag styles and leaves hover to providers', async () => {
    mocks.load.mockResolvedValue({
      roles: [
        { name: '正文', type: '主角', style: { bold: true }, lookupKeys_boundTags: ['#已绑定'] },
        { name: '背景', type: '正则表达式', regex: '正文', style: { backgroundColor: '#123456' } },
      ],
      settings: {},
      issues: [],
    });
    const { controller } = engine(),
      fixture = editorFixture('正文 #灵感 #abc #已绑定');
    await controller.refresh(fixture.editor);
    const calls = fixture.editor.setDecorations.mock.calls;
    expect(calls).toHaveLength(4); // Bound tags use their role's foreground, alongside the composed body range.
    expect(calls.map(([type]) => type.options)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          color: '#FFD700',
          fontWeight: 'bold',
          backgroundColor: '#123456',
        }),
        expect.objectContaining({
          color: { id: 'textLink.foreground' },
          borderColor: { id: 'editor.wordHighlightBorder' },
        }),
        expect.objectContaining({
          backgroundColor: 'rgba(170, 187, 204, 0.22)',
          border: '1px solid rgba(170, 187, 204, 0.85)',
        }),
      ]),
    );
    expect(calls.flatMap(([, ranges]) => ranges).every((range) => !('hoverMessage' in range))).toBe(
      true,
    );
  });
  it('keeps original sensitive-word severity, line context and fixes metadata, and ignores all repaired values', async () => {
    mocks.load.mockResolvedValue({
      roles: [
        { name: '坏词', type: '敏感词', description: '注意', fixes: ['好词'] },
        { name: '好词', type: '敏感词' },
      ],
      settings: { 'AndreaNovelHelper.sensitiveWords.warningLevel': 'hint' },
      issues: [],
    });
    const { controller } = engine(),
      fixture = editorFixture('第一行\n坏词 好词');
    await controller.refresh(fixture.editor);
    expect(fixture.diagnostics()).toMatchObject([
      {
        source: 'AndreaNovelHelper',
        severity: 3,
        message: '发现敏感词：坏词 注意\n第 2 行: 坏词 好词',
        anhFixs: ['好词'],
        anhSensitiveWord: '坏词',
        range: new Range(1, 0, 1, 2),
      },
    ]);
  });
  it('suppresses sensitive diagnostics in actual definition files and the original spelling dictionary', async () => {
    mocks.load.mockResolvedValue({
      roles: [{ name: '坏词', type: '敏感词', sourcePath: 'novel-helper/敏感词.json5' }],
      settings: {},
      issues: [],
    });
    const { controller } = engine();
    for (const path of ['/book/novel-helper/敏感词.json5', '/book/.vscode/cspell-roles.txt']) {
      const fixture = editorFixture('坏词', path, 'plaintext');
      await controller.refresh(fixture.editor);
      expect(fixture.diagnostics()).toEqual([]);
      expect(fixture.editor.setDecorations).toHaveBeenCalled();
    }
  });
  it('uses Code supported languages and extensions instead of an md/txt component filter', async () => {
    mocks.load.mockResolvedValue({
      ...empty,
      settings: { 'AndreaNovelHelper.supportedFileTypes': ['typescript'] },
    });
    const { controller } = engine(),
      fixture = editorFixture('正文', '/book/a.ts', 'unknown');
    await controller.refresh(fixture.editor);
    expect(fixture.editor.setDecorations).toHaveBeenCalledOnce();
    const unsupported = editorFixture('正文', '/book/a.md', 'markdown');
    await controller.refresh(unsupported.editor);
    expect(unsupported.editor.setDecorations).not.toHaveBeenCalled();
  });
  it('stops expensive work and removes existing decorations and diagnostics above the original huge-file threshold', async () => {
    vi.stubGlobal('Worker', RoleWorkerBridge);
    mocks.load.mockResolvedValue({
      roles: [{ name: '坏词', type: '敏感词' }],
      settings: { 'AndreaNovelHelper.hugeFile.thresholdBytes': 12 },
      issues: [],
    });
    const { controller } = engine(),
      fixture = editorFixture('坏词');
    await controller.refresh(fixture.editor);
    const type = fixture.editor.setDecorations.mock.calls[0]![0];
    expect(fixture.diagnostics()).toHaveLength(1);
    const requests = RoleWorkerBridge.instances[0]!.requests.filter(
      (message) => message.type === 'search',
    ).length;
    fixture.edit('坏词'.repeat(10));
    await controller.refresh(fixture.editor);
    await controller.refresh(fixture.editor);
    expect(type.dispose).toHaveBeenCalledOnce();
    expect(fixture.diagnostics()).toEqual([]);
    expect(mocks.warnings).toHaveBeenCalledOnce();
    expect(
      RoleWorkerBridge.instances[0]!.requests.filter((message) => message.type === 'search'),
    ).toHaveLength(requests);
    fixture.edit('坏词');
    await controller.refresh(fixture.editor);
    expect(fixture.diagnostics()).toHaveLength(1);
  });
  it('does not warn when huge-file warnings are suppressed or scan a disabled workspace', async () => {
    mocks.load.mockResolvedValue({
      ...empty,
      settings: {
        'AndreaNovelHelper.hugeFile.thresholdBytes': 1,
        'AndreaNovelHelper.hugeFile.suppressWarning': true,
      },
    });
    const { controller } = engine(),
      fixture = editorFixture();
    await controller.refresh(fixture.editor);
    expect(mocks.warnings).not.toHaveBeenCalled();
    expect(fixture.editor.setDecorations).not.toHaveBeenCalled();
    mocks.load.mockResolvedValue({
      ...empty,
      settings: { 'AndreaNovelHelper.workspaceDisabled': true },
    });
    invalidateRoleHighlights();
    await controller.refresh(fixture.editor);
    expect(fixture.editor.setDecorations).not.toHaveBeenCalled();
  });
  it('discards old worker responses after editing and applies current NFC UTF-16 offsets once', async () => {
    vi.stubGlobal('Worker', RoleWorkerBridge);
    RoleWorkerBridge.hold = true;
    mocks.load.mockResolvedValue({
      roles: [{ name: 'é', type: '角色', wordSegmentFilter: false }],
      settings: {},
      issues: [],
    });
    const { controller } = engine(),
      fixture = editorFixture('x e\u0301 y');
    const old = controller.refresh(fixture.editor);
    await vi.waitFor(() =>
      expect(
        RoleWorkerBridge.instances[0]?.responses.some((message) => message.type === 'result'),
      ).toBe(true),
    );
    fixture.edit('x e\u0301 y');
    const current = controller.refresh(fixture.editor);
    await vi.waitFor(() =>
      expect(
        RoleWorkerBridge.instances[0]?.responses.filter((message) => message.type === 'result'),
      ).toHaveLength(2),
    );
    for (const response of RoleWorkerBridge.instances[0]!.responses.splice(0).reverse())
      RoleWorkerBridge.instances[0]!.deliver(response);
    await Promise.all([old, current]);
    expect(fixture.editor.setDecorations).toHaveBeenCalledOnce();
    expect(fixture.editor.setDecorations.mock.calls[0]![1]).toEqual([new Range(0, 2, 0, 4)]);
  });
  it('terminates invalidated workers and cannot publish the obsolete source result', async () => {
    vi.stubGlobal('Worker', RoleWorkerBridge);
    RoleWorkerBridge.hold = true;
    mocks.load.mockResolvedValue(empty);
    const { controller } = engine(),
      fixture = editorFixture();
    const old = controller.refresh(fixture.editor);
    await vi.waitFor(() =>
      expect(
        RoleWorkerBridge.instances[0]?.responses.some((message) => message.type === 'result'),
      ).toBe(true),
    );
    invalidateRoleHighlights();
    expect(RoleWorkerBridge.instances[0]!.terminate).toHaveBeenCalledOnce();
    mocks.load.mockResolvedValue({
      ...empty,
      roles: [{ name: '正文', type: '配角', color: '#ff0000' }],
    });
    const current = controller.refresh(fixture.editor);
    await vi.waitFor(() =>
      expect(
        RoleWorkerBridge.instances[1]?.responses.some((message) => message.type === 'result'),
      ).toBe(true),
    );
    RoleWorkerBridge.instances[1]!.release();
    await current;
    RoleWorkerBridge.instances[0]!.release();
    await old;
    expect(fixture.editor.setDecorations).toHaveBeenCalledOnce();
    expect(fixture.editor.setDecorations.mock.calls[0]![0].options.color).toBe('#ff0000');
  });
  it('cannot publish an empty stale plan when an expired library read replaces a worker used by another view', async () => {
    vi.stubGlobal('Worker', RoleWorkerBridge);
    RoleWorkerBridge.hold = true;
    mocks.load.mockResolvedValue(empty);
    const { controller } = engine(),
      first = editorFixture(),
      second = editorFixture('正文', '/book/b.md');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(5000);
    try {
      const old = controller.refresh(first.editor);
      await vi.waitFor(() =>
        expect(
          RoleWorkerBridge.instances[0]?.responses.some((message) => message.type === 'result'),
        ).toBe(true),
      );
      clock.mockReturnValue(8000);
      mocks.load.mockResolvedValue({ ...empty, roles: [] });
      await expect(controller.refresh(second.editor)).resolves.toBe(true);
      await expect(old).resolves.toBe(false);
      expect(first.editor.setDecorations).not.toHaveBeenCalled();
      expect(RoleWorkerBridge.instances[0]!.terminate).toHaveBeenCalledOnce();
    } finally {
      clock.mockRestore();
    }
  });
  it('cancels an in-flight worker immediately while the next edit is still debounced', async () => {
    vi.stubGlobal('Worker', RoleWorkerBridge);
    RoleWorkerBridge.hold = true;
    mocks.load.mockResolvedValue(empty);
    const { controller } = engine(),
      fixture = editorFixture(),
      old = controller.refresh(fixture.editor);
    await vi.waitFor(() =>
      expect(
        RoleWorkerBridge.instances[0]?.responses.some((message) => message.type === 'result'),
      ).toBe(true),
    );
    controller.schedule(fixture.editor, 10000);
    RoleWorkerBridge.instances[0]!.release();
    await old;
    expect(fixture.editor.setDecorations).not.toHaveBeenCalled();
    controller.clear(fixture.editor);
  });
  it('applies cached plans to every split editor, skips identical applications and retains diagnostics until the last view closes', async () => {
    vi.stubGlobal('Worker', RoleWorkerBridge);
    mocks.load.mockResolvedValue({
      roles: [{ name: '正文', type: '敏感词' }],
      settings: {},
      issues: [],
    });
    const { controller } = engine(),
      first = editorFixture(),
      siblingDecorations = vi.fn(),
      sibling = {
        document: first.document,
        setDecorations: siblingDecorations,
      } as unknown as vscode.TextEditor;
    await controller.refresh(first.editor);
    await controller.refresh(sibling);
    await controller.refresh(first.editor);
    expect(first.editor.setDecorations).toHaveBeenCalledOnce();
    expect(siblingDecorations).toHaveBeenCalledOnce();
    expect(
      RoleWorkerBridge.instances[0]!.requests.filter((message) => message.type === 'search'),
    ).toHaveLength(1);
    controller.clear(first.editor);
    expect(first.diagnostics()).toHaveLength(1);
    controller.clear(sibling);
    expect(first.diagnostics()).toEqual([]);
  });
  it('invalidates cached ranges on source changes and never revives a closed document', async () => {
    mocks.load.mockResolvedValue(empty);
    const { controller } = engine(),
      fixture = editorFixture();
    await controller.refresh(fixture.editor);
    fixture.editor.setDecorations.mockClear();
    fixture.close();
    controller.close(fixture.document);
    await controller.refresh(fixture.editor);
    expect(fixture.editor.setDecorations).not.toHaveBeenCalled();
  });
  it('reads extended lookup prefixes through the original workspace settings', async () => {
    mocks.load.mockResolvedValue({
      roles: [{ name: '灯火', type: '角色', mykeys: ['烛光'] }],
      settings: { 'AndreaNovelHelper.extendedLookupKeyPrefixes': ['mykeys'] },
      issues: [],
    });
    const { controller } = engine(),
      fixture = editorFixture('烛光');
    await controller.refresh(fixture.editor);
    expect(fixture.editor.setDecorations.mock.calls[0]![1]).toEqual([new Range(0, 0, 0, 2)]);
  });
  it('discards pending workspace results even when both directories have the same name', async () => {
    const first = deferred<typeof empty>(),
      second = deferred<typeof empty>();
    mocks.load.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { controller } = engine(),
      fixture = editorFixture();
    const old = controller.refresh(fixture.editor);
    setRoleHighlightRoot(workspace('book'));
    const current = controller.refresh(fixture.editor);
    second.resolve(empty);
    await current;
    first.resolve(empty);
    await old;
    expect(fixture.editor.setDecorations).toHaveBeenCalledOnce();
  });
  it('keeps resource load failures visible as original diagnostics without rejecting an update', async () => {
    mocks.load.mockRejectedValue(new Error('invalid project-config.json5'));
    const { controller } = engine(),
      fixture = editorFixture();
    await controller.refresh(fixture.editor);
    expect(fixture.diagnostics()).toMatchObject([
      { source: '角色库加载', message: expect.stringContaining('invalid project-config.json5') },
    ]);
  });
});
