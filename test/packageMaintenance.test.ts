/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Async standard-host fixtures and spy assertions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
import JSON5 from 'json5';
import {
  registerPortablePackageMaintenance,
  formatExternalScanReportMarkdown,
  countPackageHelperEntries,
  updateProjectJson5IncludesText,
  type ExternalRoleFolderScanReport,
  type PackageMaintenanceHost,
} from '@anh/compat-core/package-maintenance';
import type { ProjectResourceInclude } from '@anh/compat-core';

const control = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  folders: new Set<() => void>(),
  files: new Map<string, number>(),
  settings: new Map<string, unknown>(),
  pick: vi.fn(),
  openDialog: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  status: vi.fn(),
  openDoc: vi.fn(),
  showDoc: vi.fn(),
  execute: vi.fn(),
  progressCancel: false,
  progressSteps: [] as Array<{ message?: string; increment?: number }>,
  beforeProgressCommand: undefined as (() => Promise<void>) | undefined,
}));

vi.mock('vscode', async () => {
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    Disposable,
    EventEmitter,
    Uri: URI,
    FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    ProgressLocation: { SourceControl: 1, Window: 10, Notification: 15 },
    TreeItem: class { constructor(public label: unknown, public collapsibleState: number) {} },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ThemeIcon: class { constructor(public id: string) {} },
    commands: {
      registerCommand(id: string, run: (...args: unknown[]) => Promise<unknown>) {
        if (control.commands.has(id)) throw new Error('collision');
        control.commands.set(id, run);
        return new Disposable(() => control.commands.delete(id));
      },
      async executeCommand(id: string, ...args: unknown[]) {
        control.execute(id, ...args);
        if (control.commands.has(id)) return control.commands.get(id)!(...args);
        if (id === 'AndreaNovelHelper.circlePacking.getRoleReferenceData') {
          return { items: [{ count: 7 }, { count: 5 }] };
        }
        await control.beforeProgressCommand?.();
        return undefined;
      },
    },
    workspace: {
      onDidChangeWorkspaceFolders(listener: () => void) {
        control.folders.add(listener);
        return new Disposable(() => control.folders.delete(listener));
      },
      getConfiguration: (section: string) => ({
        get: (key: string, fallback: unknown) => control.settings.get(`${section}.${key}`) ?? fallback,
      }),
      openTextDocument: control.openDoc,
      fs: {
        async stat(uri: vscode.Uri) {
          const type = control.files.get(uri.path);
          if (type === undefined) throw Object.assign(new Error('missing'), { code: 'FileNotFound' });
          return { type };
        },
        async readDirectory(uri: vscode.Uri) {
          const prefix = uri.path.replace(/\/$/, '') + '/';
          return [...control.files]
            .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
            .map(([p, type]) => [p.slice(prefix.length), type] as [string, number]);
        },
      },
    },
    window: {
      showQuickPick: control.pick,
      showOpenDialog: control.openDialog,
      showInformationMessage: control.info,
      showWarningMessage: control.warning,
      showErrorMessage: control.error,
      setStatusBarMessage: control.status,
      showTextDocument: control.showDoc,
      async withProgress(
        _options: vscode.ProgressOptions,
        task: (progress: vscode.Progress<{ message?: string; increment?: number }>, token: vscode.CancellationToken) => Promise<unknown>,
      ) {
        const token = {
          get isCancellationRequested() { return control.progressCancel; },
          onCancellationRequested: () => new Disposable(() => {}),
        } as vscode.CancellationToken;
        return task({
          report(value) { control.progressSteps.push(value); },
        }, token);
      },
    },
  };
});

const owned: vscode.Disposable[] = [];

function sampleReport(overrides: Partial<ExternalRoleFolderScanReport> = {}): ExternalRoleFolderScanReport {
  return {
    generatedAt: '2026-11-24T10:00:00.000Z',
    workspaceRoots: ['/book'],
    ignoredDirectories: ['node_modules', '.git'],
    markerKeywords: ['角色', 'role'],
    legacyInitEnabled: true,
    totalCandidateFiles: 6,
    matchedLegacyInitFiles: 1,
    matchedMarkerFiles: 0,
    externalFolderCount: 1,
    externalFolders: ['/book/外部库'],
    sampleMatchedFiles: ['/book/外部库/__init__.ojson5'],
    durationMs: 12,
    ...overrides,
  };
}

function fixture() {
  let current = true;
  let includes: ProjectResourceInclude[] = [{ path: '外部库', kind: 'role', recursive: true }];
  let report = sampleReport();
  const host: PackageMaintenanceHost = {
    root: URI.file('/book'),
    isCurrent: () => current,
    getExternalScanReport: vi.fn(() => report),
    rescanExternalFolders: vi.fn((_showStatus, check) => {
      check();
      report = sampleReport({ externalFolderCount: includes.length ? 1 : 0, externalFolders: includes.length ? ['/book/外部库'] : [] });
      return report;
    }),
    refreshAfterRescan: vi.fn(),
    getRelationshipStatistics: vi.fn(() => ({
      totalRoles: 3,
      totalRelationships: 2,
      relationshipsByType: new Map([['师徒', 2]]),
    })),
    readIncludes: vi.fn(() => [...includes]),
    updateIncludes: vi.fn((updater, check) => {
      check();
      includes = updater([...includes]);
    }),
    revealResource: vi.fn(),
  };
  const context = { subscriptions: owned } as unknown as vscode.ExtensionContext;
  const registration = registerPortablePackageMaintenance(context, host);
  return {
    host,
    registration,
    getIncludes: () => includes,
    setIncludes: (next: ProjectResourceInclude[]) => { includes = next; },
    retire: () => { current = false; },
    run: (id: string) => control.commands.get(id)!(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  control.files.clear();
  control.settings.clear();
  control.progressCancel = false;
  control.progressSteps = [];
  control.beforeProgressCommand = undefined;
  for (const dir of ['/book', '/book/novel-helper', '/book/novel-helper/子包', '/book/外部库', '/book/资料']) {
    control.files.set(dir, 2);
  }
  control.files.set('/book/novel-helper/角色.ojson5', 1);
  control.files.set('/book/novel-helper/子包/设定.md', 1);
  control.files.set('/book/外部库/__init__.ojson5', 1);
  control.files.set('/book/资料/词条.md', 1);
  control.openDoc.mockImplementation(async (options: { content?: string; language?: string }) => ({ ...options }));
  control.showDoc.mockResolvedValue(undefined);
});

afterEach(() => {
  owned.splice(0).reverse().forEach(item => item.dispose());
  control.commands.clear();
  expect(control.folders.size).toBe(0);
});

describe('lossless project-config.json5 includes updater and scan report formatter', () => {
  it('preserves BOM, CRLF, comments, unknown fields and literal spellings while updating includes', () => {
    const source = '\uFEFF{\r\n  // 保留工程注释\r\n  resourceDiscovery: "marker",\r\n  futureFlag: { count: 0x10, keep: true },\r\n  includes: [\r\n    { path: "外部库", kind: "role", recursive: true },\r\n  ],\r\n}\r\n';
    const added = updateProjectJson5IncludesText(source, current => [...current, { path: '资料\\词条.md', kind: 'vocabulary' }]);
    expect(added.text.startsWith('\uFEFF')).toBe(true);
    expect(added.text).toContain('// 保留工程注释');
    expect(added.text).toContain('\r\n');
    expect(added.text).toContain('0x10');
    expect(JSON5.parse(added.text.replace(/^\uFEFF/, ''))).toEqual({
      resourceDiscovery: 'marker',
      futureFlag: { count: 16, keep: true },
      includes: [
        { path: '外部库', kind: 'role', recursive: true },
        { path: '资料/词条.md', kind: 'vocabulary' },
      ],
    });
    const removed = updateProjectJson5IncludesText(added.text, current => current.filter(item => item.path !== '外部库'));
    expect(removed.text).toContain('// 保留工程注释');
    expect(JSON5.parse(removed.text.replace(/^\uFEFF/, '')).includes).toEqual([{ path: '资料/词条.md', kind: 'vocabulary' }]);
  });

  it('creates valid JSON5 when missing and refuses corrupted or non-object JSON5 without clobbering', () => {
    const created = updateProjectJson5IncludesText(null, () => [{ path: '外部库', kind: 'role', recursive: true }]);
    expect(JSON5.parse(created.text)).toEqual({ includes: [{ path: '外部库', kind: 'role', recursive: true }] });
    expect(() => updateProjectJson5IncludesText('{ broken', items => items)).toThrow();
    expect(() => updateProjectJson5IncludesText('["not-object"]', items => items)).toThrow('顶层必须是对象');
  });

  it('formats Code original Markdown scan report with database and external scan metrics', () => {
    const markdown = formatExternalScanReportMarkdown(sampleReport(), {
      dbBackend: 'json',
      totalRoles: 3,
      totalRelationships: 2,
      relationshipsByType: new Map([['师徒', 2]]),
    });
    expect(markdown).toContain('# 资源扫描报告');
    expect(markdown).toContain('- 数据库类型: `JSON 文件`');
    expect(markdown).toContain('- 已加载角色数: 3');
    expect(markdown).toContain('- 已加载关系数: 2');
    expect(markdown).toContain('  - 师徒: 2');
    expect(markdown).toContain('- 候选文件数: 6');
    expect(markdown).toContain('- 命中 legacy __init__.ojson5: 1');
    expect(markdown).toContain('### 外部资源目录（全量 1）');
    expect(markdown).toContain('- `/book/外部库/__init__.ojson5`');
  });
});

describe('shared original package reference maintenance and external resource management', () => {
  it('shows reference stats, runs original maintenance commands with progress, and honors cancellation', async () => {
    const f = fixture();
    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[], options: vscode.QuickPickOptions) => {
      expect(options.placeHolder).toBe('当前统计：3 个角色，12 个引用');
      return items[0];
    });
    await f.run('AndreaNovelHelper.showReferenceMaintenance');
    expect(control.execute).toHaveBeenCalledWith('AndreaNovelHelper.fileTracking.cleanAbsolutePaths');
    expect(control.info).toHaveBeenLastCalledWith('引用维护操作完成: $(database) 清理数据库中的绝对路径');

    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1]);
    await f.run('AndreaNovelHelper.showReferenceMaintenance');
    expect(control.execute).toHaveBeenCalledWith('AndreaNovelHelper.roleUsage.rebuildIndex');

    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[2]);
    control.beforeProgressCommand = async () => { control.progressCancel = true; };
    control.info.mockClear();
    await f.run('AndreaNovelHelper.showReferenceMaintenance');
    expect(control.execute).toHaveBeenCalledWith('AndreaNovelHelper.openRoleHeatmap');
    expect(control.info).not.toHaveBeenCalled();
    expect(control.error).not.toHaveBeenCalled();
  });

  it('rescans external folders and opens the scan report with actual metrics', async () => {
    const f = fixture();
    control.settings.set('AndreaNovelHelper.database.backend', 'sqlite');
    await f.run('AndreaNovelHelper.package.rescanExternalFolders');
    expect(control.status).toHaveBeenCalledWith('$(search) 外部资源重扫完成：1 个目录', 3000);
    expect(f.host.refreshAfterRescan).toHaveBeenCalledOnce();
    expect(control.info).toHaveBeenLastCalledWith('外部资源扫描完成：1 个目录');

    await f.run('AndreaNovelHelper.package.showExternalScanReport');
    expect(control.openDoc).toHaveBeenCalledWith(expect.objectContaining({ language: 'markdown' }));
    const content = (control.openDoc.mock.calls[0]![0] as { content: string }).content;
    expect(content).toContain('- 数据库类型: `sqlite`');
    expect(content).toContain('- 外部资源目录数: 1');
    expect(control.showDoc).toHaveBeenCalledWith(expect.anything(), { preview: false });
  });

  it('counts novel-helper entries safely without following symlinks and adds/lists/reveals/removes includes', async () => {
    const f = fixture();
    control.files.set('/book/novel-helper/link', 66);
    expect(await countPackageHelperEntries(URI.file('/book'), () => {})).toEqual({ dirs: 1, files: 2 });

    // Add directory include
    control.pick
      .mockImplementationOnce(async (items: vscode.QuickPickItem[], options: vscode.QuickPickOptions) => {
        expect(options.placeHolder).toBe('外部：1 个目录 | 内部：1 个目录、2 个文件');
        return items[1];
      })
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[2]); // vocabulary
    control.openDialog.mockResolvedValueOnce([URI.file('/book/资料')]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(f.getIncludes()).toContainEqual({ path: '资料', kind: 'vocabulary', recursive: true });
    expect(control.info).toHaveBeenLastCalledWith('已添加资源 include: 资料');

    // Reject workspace root and outside workspace and symlinks
    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1]);
    control.openDialog.mockResolvedValueOnce([URI.file('/book')]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(control.warning).toHaveBeenLastCalledWith('不能直接包含工作区根目录，请选择具体文件或子目录');

    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1]);
    control.openDialog.mockResolvedValueOnce([URI.file('/outside/file.md')]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(control.warning).toHaveBeenLastCalledWith('资源 include 目前只支持工作区根目录下的文件或目录');

    control.files.set('/book/escaped', 65);
    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1]);
    control.openDialog.mockResolvedValueOnce([URI.file('/book/escaped')]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(control.error.mock.calls.at(-1)?.[0]).toContain('符号链接');
    control.error.mockClear();

    // List -> reveal existing include
    control.pick
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[2])
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[0])
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[0]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(f.host.revealResource).toHaveBeenCalledOnce();

    // List -> remove include
    control.pick
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[2])
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1])
      .mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(f.getIncludes()).toEqual([{ path: '外部库', kind: 'role', recursive: true }]);
    expect(control.info).toHaveBeenLastCalledWith('已移除资源 include: 资料');

    // Report action inside manage menu runs scan report command
    control.openDoc.mockClear();
    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[3]);
    await f.run('AndreaNovelHelper.showExternalResourceManage');
    expect(control.openDoc).toHaveBeenCalledOnce();
    expect(control.error).not.toHaveBeenCalled();
  });

  it('retires pending prompts on workspace roundtrip and cleans partial command collisions', async () => {
    const f = fixture();
    let release!: (value: unknown) => void;
    control.pick.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const pending = f.run('AndreaNovelHelper.showReferenceMaintenance');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    for (const listener of control.folders) { listener(); listener(); }
    release({ action: 'rebuildIndex', label: '$(refresh) 重建角色引用索引' });
    await pending;
    expect(control.execute).not.toHaveBeenCalledWith('AndreaNovelHelper.roleUsage.rebuildIndex');
    expect(control.error).not.toHaveBeenCalled();

    // Fresh invocation after roundtrip succeeds
    control.pick.mockImplementationOnce(async (items: vscode.QuickPickItem[]) => items[1]);
    await f.run('AndreaNovelHelper.showReferenceMaintenance');
    expect(control.execute).toHaveBeenCalledWith('AndreaNovelHelper.roleUsage.rebuildIndex');

    // Partial registration collision cleanup
    f.registration.dispose();
    const external = vi.fn();
    control.commands.set('AndreaNovelHelper.package.showExternalScanReport', external);
    expect(() => fixture()).toThrow('collision');
    expect([...control.commands.keys()]).toEqual(['AndreaNovelHelper.package.showExternalScanReport']);
    expect(control.folders.size).toBe(0);
    control.commands.clear();
    const clean = fixture();
    clean.registration.dispose();
    expect(control.commands.size).toBe(0);
  });
});
