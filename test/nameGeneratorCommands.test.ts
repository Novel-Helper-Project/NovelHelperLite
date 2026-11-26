/* eslint-disable @typescript-eslint/require-await -- Mock standard asynchronous editor and transport boundaries. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type * as vscode from 'vscode';
import { NameGeneratorService } from '@anh/compat-core/name-generator';
import { appendRoleToText, includeCreatedRoleFile } from '@anh/compat-core/role-creation';
import { formatRoleNameHash } from '../../andrea-novel-helper/src/compat-core/uuidIdentity';
import { parseJsonRoleData } from '../../andrea-novel-helper/src/compat-core/jsonRoleParser';
import { parseMarkdownRoles, parseTomlRoles, parseDelimitedRoleFile } from '@anh/compat-core';
import { registerPortableNameGenerator, type NameGeneratorHost } from '../../andrea-novel-helper/src/commands/portableNameGenerator';
import { registerPortableSelectionRoleCreation } from '../../andrea-novel-helper/src/commands/portableSelectionRoleCreation';

type Choice = { label?: string; value?: unknown; detail?: string; culture?: string; description?: string };
const state = vi.hoisted(() => ({
  commands: new Map<string, () => Promise<void>>(),
  changes: new Set<() => void>(), root: '/book', failCommand: '',
  values: {} as Record<string, unknown>,
  picks: [] as { items: unknown[]; options: vscode.QuickPickOptions }[],
  pick: undefined as ((items: Choice[], options: vscode.QuickPickOptions, token: vscode.CancellationToken) => unknown) | undefined,
  input: undefined as ((options: vscode.InputBoxOptions, token: vscode.CancellationToken) => unknown) | undefined,
  panels: [] as { webview: { html: string }; dispose: ReturnType<typeof vi.fn>; type: string }[],
  editor: undefined as vscode.TextEditor | undefined,
  nativeFiles: undefined as NameGeneratorHost | undefined,
  clipboard: vi.fn(), errors: vi.fn(), info: vi.fn(), warnings: vi.fn(),
}));
vi.mock('../../andrea-novel-helper/src/Provider/view/tagExplorerView', () => ({
  createNativeRoleCreationFiles: (_root: string, current: () => boolean) => ({ ...state.nativeFiles, isCurrent: current }),
}));
vi.mock('vscode', async () => {
  const { Disposable, EventEmitter } = await import('@anh/compat-core');
  const { CancellationTokenSource } = await import('../src/services/codeRuntimePrimitives');
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  return {
    Disposable, EventEmitter, CancellationTokenSource, Uri: URI,
    ViewColumn: { One: 1 }, ProgressLocation: { Notification: 15 },
    env: { language: 'zh-cn', clipboard: { writeText: state.clipboard } },
    commands: { registerCommand(id: string, action: () => Promise<void>) {
      if (id === state.failCommand || state.commands.has(id)) throw new Error('duplicate command');
      state.commands.set(id, action); return new Disposable(() => { state.commands.delete(id); });
    } },
    workspace: {
      get workspaceFolders() { return state.root ? [{ uri: URI.file(state.root) }] : undefined; },
      getConfiguration: () => ({ get: (key: string, fallback: unknown) => state.values[key] ?? fallback }),
      onDidChangeWorkspaceFolders(listener: () => void) { state.changes.add(listener); return new Disposable(() => { state.changes.delete(listener); }); },
    },
    window: {
      get activeTextEditor() { return state.editor; },
      async showQuickPick(items: Choice[], options: vscode.QuickPickOptions, token: vscode.CancellationToken) {
        state.picks.push({ items, options }); return state.pick?.(items, options, token);
      },
      async showInputBox(options: vscode.InputBoxOptions, token: vscode.CancellationToken) { return state.input?.(options, token); },
      showErrorMessage: state.errors, showInformationMessage: state.info, showWarningMessage: state.warnings,
      async withProgress(_options: unknown, task: (progress: { report(): void }) => unknown) { return task({ report() {} }); },
      createWebviewPanel(type: string) {
        const changes = new EventEmitter<void>();
        const panel = { type, webview: { html: '' }, onDidDispose: changes.event, dispose: vi.fn(() => { changes.fire(); changes.dispose(); }) };
        state.panels.push(panel); return panel;
      },
    },
  };
});

const owned: vscode.Disposable[] = [];
const prefix = 'andrea-novel-helper.';
const hash = (name: string) => formatRoleNameHash(createHash('sha256').update(name).digest('hex'));
function fixture() {
  const service = new NameGeneratorService('zh-cn', async () => ({ faker: { person: { firstName: () => 'Anna', lastName: () => 'River' } } }));
  const files = new Map<string, string>([['project-config.json5', '// keep\n{future:{v:1}, includes:[]}']]);
  const captured: { role: unknown }[] = [];
  const host: NameGeneratorHost = {
    service, isCurrent: () => true,
    files: async () => [...files.keys()].filter(path => path.startsWith('novel-helper/')).map(path => path.slice('novel-helper/'.length)),
    read: async paths => new Map(paths.map(path => [path, files.get(path) ?? null])),
    commit: vi.fn(async (changes, expected, token) => {
      if (token.isCancellationRequested) throw new Error('canceled');
      for (const [path, content] of expected) if ((files.get(path) ?? null) !== content) throw new Error('concurrent content');
      for (const [path, text] of changes) files.set(path, text);
    }),
    text: { includeCreatedRoleFile, appendRoleToText(content, path, role) { captured.push({ role }); return appendRoleToText(content, path, role); } },
    hashName: async name => hash(name), translate: vi.fn(async () => '安娜'), reload: vi.fn(), setPanelIcon: vi.fn(),
  };
  const controller = registerPortableNameGenerator({ subscriptions: owned } as vscode.ExtensionContext, host);
  const run = (command: string) => state.commands.get(prefix + command)!();
  return { host, files, service, controller, run, captured };
}
function defaultPicks(items: Choice[], options: vscode.QuickPickOptions) {
  const placeholder = options.placeHolder ?? '';
  if (placeholder === '选择文化背景设置') return items.find(item => item.value === false);
  if (placeholder.includes('文化背景')) return items.find(item => item.culture === 'en_US');
  if (placeholder.includes('性别')) return items.find(item => item.value === 'female');
  if (placeholder.includes('风格')) return items[0];
  if (placeholder.includes('翻译别名') || placeholder.includes('罗马字转写')) return items.find(item => item.value === false);
  if (placeholder === '选择角色文件或创建新文件') return items.find(item => item.description === '默认角色文件');
  if (placeholder === '选择角色类型') return '主角';
  if (placeholder === '选择要插入的名字版本') return items.find(item => item.value === 'none');
  if (placeholder.includes('选择要创建的角色名字') || placeholder === '选择姓氏' || placeholder === '选择名字') return items[1];
  if (placeholder === '选择如何处理选中的名字') return items.find(item => item.value === 'createRole');
  if (placeholder.includes('生成顺序')) return items.find(item => item.value === 'surname-first');
  if (placeholder === '选择文化背景设置') return items.find(item => item.value === false);
  if (placeholder === '确认最终名字和处理方式') return items.find(item => item.value === 'createRole');
  throw new Error('Unexpected picker: ' + placeholder);
}
function editorFixture(text = '  手机灵感  ') {
  const inserts: string[] = [];
  const selection = { isEmpty: true, start: {}, active: {}, isEqual(other: unknown) { return other === selection; } };
  const document = { version: 1, isClosed: false, getText: () => text };
  const edit = vi.fn(async (build: (builder: { insert(position: unknown, text: string): void }) => void) => {
    build({ insert(_position, text) { inserts.push(text); } }); document.version++; return true;
  });
  const editor = { document, selection, edit } as unknown as vscode.TextEditor; state.editor = editor;
  return { editor, document, selection, inserts, edit };
}
beforeEach(() => {
  vi.clearAllMocks(); state.commands.clear(); state.changes.clear(); state.panels.length = 0; state.picks.length = 0;
  state.root = '/book'; state.failCommand = ''; state.values = {}; state.editor = undefined; state.pick = defaultPicks;
  state.input = options => options.prompt === '输入生成数量' ? '2' : '';
});

describe('shared original Code selected-text library commands', () => {
  const kinds = [
    { kind: 'role', command: 'addRoleFromSelection', label: '角色', setting: 'rolesFile', type: '主角' },
    { kind: 'vocabulary', command: 'addVocabulary', label: '词汇', setting: 'vocabularyFile', type: '词汇' },
    { kind: 'sensitive', command: 'addSensitiveWord', label: '敏感词', setting: 'sensitiveWordsFile', type: '敏感词' },
  ] as const;
  const setup = () => {
    const f = fixture(), editor = editorFixture(); editor.selection.isEmpty = false;
    const controller = registerPortableSelectionRoleCreation({ subscriptions: owned } as vscode.ExtensionContext, f.host);
    state.pick = (items, options) => options.placeHolder?.includes('文件或创建') ? items.find(item => item.description?.startsWith('默认')) : '主角';
    return { ...f, ...editor, controller, runSelection: (command: string) => state.commands.get(`AndreaNovelHelper.${command}`)!() };
  };
  it.each(kinds.flatMap(kind => ['json5', 'ojson5', 'md', 'csv', 'toml'].map(extension => ({ ...kind, extension }))))('writes the original $kind record in $extension and declares the matching resource kind', async ({ kind, command, setting, type, extension }) => {
    const f = setup(), path = `novel-helper/目标.${extension}`; state.values[setting] = path;
    await f.runSelection(command);
    expect(state.errors).not.toHaveBeenCalled(); expect(f.host.reload).toHaveBeenCalledOnce();
    expect(f.captured[0]!.role).toMatchObject({ name: '手机灵感', uuid: hash('手机灵感'), type, ...(kind === 'sensitive' ? { color: '#FF0000' } : {}) });
    const config = (await import('json5')).default.parse(f.files.get('project-config.json5')!);
    expect(config.includes).toContainEqual({ path, kind }); expect(config.future).toEqual({ v: 1 });
    expect(f.files.get('project-config.json5')).toContain('// keep'); expect(f.files.get(path)).toContain('手机灵感');
    expect(f.edit).not.toHaveBeenCalled();
  });
  it.each(kinds)('filters existing $kind libraries by the original filename rules', async ({ command, label }) => {
    const f = setup();
    for (const file of ['角色.json5', '词汇.json5', '敏感词.json5']) f.files.set(`novel-helper/${file}`, '[]');
    state.pick = items => { expect(items.filter(item => item.description === '现有文件').map(item => item.detail)).toEqual([`${label}.json5`]); return undefined; };
    await f.runSelection(command); expect(f.host.commit).not.toHaveBeenCalled();
  });
  it.each([
    ['addRoleFromSelection', '从属'], ['addRoleFromSelection', '角色简介'], ['addRoleFromSelection', '颜色'],
    ['addVocabulary', '词汇简介'], ['addVocabulary', '颜色'], ['addSensitiveWord', '敏感词简介'], ['addSensitiveWord', '颜色'],
  ])('cancels %s at optional %s without creating a file', async (command, prompt) => {
    const f = setup(); state.input = options => options.placeHolder?.includes(prompt) ? undefined : '';
    await f.runSelection(command); expect(f.host.commit).not.toHaveBeenCalled(); expect(f.files.size).toBe(1);
  });
  it.each(['version', 'selection', 'editor', 'closed'])('rejects source %s changes during the selected-text wizard', async change => {
    const f = setup();
    state.input = () => {
      if (change === 'version') f.document.version++;
      if (change === 'selection') f.editor.selection = { ...f.selection, isEqual: () => false } as unknown as vscode.Selection;
      if (change === 'editor') state.editor = undefined;
      if (change === 'closed') f.document.isClosed = true;
      return '';
    };
    await f.runSelection('addVocabulary'); expect(f.host.commit).not.toHaveBeenCalled(); expect(state.errors).toHaveBeenCalledWith(expect.stringContaining('选区已变化'));
  });
  it('rejects a conflicting explicit resource kind instead of relabeling existing data', async () => {
    const f = setup(); f.files.set('project-config.json5', '{includes:[{path:"novel-helper/**",kind:"role"}]}');
    await f.runSelection('addVocabulary'); expect(f.host.commit).not.toHaveBeenCalled(); expect(state.errors).toHaveBeenCalledWith(expect.stringContaining('其他类型'));
  });
  it('does not open library prompts for empty selections or absent editors', async () => {
    const f = setup(); f.document.getText = () => '   ';
    await f.runSelection('addVocabulary'); state.editor = undefined; await f.runSelection('addSensitiveWord');
    expect(state.picks).toEqual([]); expect(f.host.commit).not.toHaveBeenCalled(); expect(state.warnings).toHaveBeenCalledTimes(2);
  });
  it('cancels a pending input on retirement, coalesces duplicate starts and never resumes the old root', async () => {
    const f = setup(); let entered = false;
    state.pick = (_items, _options, token) => new Promise(resolve => { entered = true; token.onCancellationRequested(() => resolve(undefined)); });
    const pending = f.runSelection('addVocabulary'); await vi.waitFor(() => expect(entered).toBe(true));
    await f.runSelection('addSensitiveWord'); expect(state.picks).toHaveLength(1);
    state.changes.forEach(change => change()); await pending; state.pick = defaultPicks;
    await f.runSelection('addRoleFromSelection'); expect(f.host.commit).not.toHaveBeenCalled(); expect(state.errors).not.toHaveBeenCalled();
  });
  it('rolls back partial registration without removing commands owned by another controller', () => {
    const f = setup(); f.controller.dispose();
    state.failCommand = 'AndreaNovelHelper.addVocabulary';
    expect(() => registerPortableSelectionRoleCreation({ subscriptions: owned } as vscode.ExtensionContext, f.host)).toThrow('duplicate command');
    expect([...state.commands.keys()]).toHaveLength(5);
  });
  it('runs the actual native registration adapter with the original SHA-name identity', async () => {
    const f = setup(); f.controller.dispose(); state.nativeFiles = f.host;
    const nativeEntry = '../../andrea-novel-helper/src/commands/nativeSelectionRoleCreation.ts';
    const { registerNativeSelectionRoleCreation } = await import(nativeEntry) as { registerNativeSelectionRoleCreation(this: void, context: vscode.ExtensionContext): unknown };
    registerNativeSelectionRoleCreation({ subscriptions: owned } as vscode.ExtensionContext);
    for (const kind of kinds) await f.runSelection(kind.command);
    expect(state.errors).not.toHaveBeenCalled(); expect(f.host.reload).toHaveBeenCalledTimes(3);
    const json5 = (await import('json5')).default;
    for (const kind of kinds) expect(json5.parse(f.files.get(`novel-helper/${kind.label}库.json5`)!)).toContainEqual(expect.objectContaining({ name: '手机灵感', type: kind.type, uuid: hash('手机灵感') }));
    expect(f.edit).not.toHaveBeenCalled();
  });
});
afterEach(() => { owned.splice(0).reverse().forEach(item => item.dispose()); vi.restoreAllMocks(); });

describe('shared original Code name generation commands', () => {
  it('registers all five original commands and rolls back partial registration', () => {
    const f = fixture(); expect(state.commands.size).toBe(5); f.controller.dispose();
    expect(state.commands.size).toBe(0); expect(state.changes.size).toBe(0);
    state.failCommand = prefix + 'showNameGeneratorStats';
    expect(fixture).toThrow('duplicate command'); expect(state.commands.size).toBe(0); expect(state.changes.size).toBe(0);
  });
  it('keeps regular culture/gender/style/count/surname options and copies selected names', async () => {
    const f = fixture(); const generate = vi.spyOn(f.service, 'generateNames');
    state.pick = (items, options) => {
      if (options.placeHolder === '选择文化背景') return items.find(item => item.culture === 'en_US');
      if (options.placeHolder === '是否包含姓氏') return items.find(item => item.value === false);
      if (options.canPickMany) return items.slice(0, 2);
      if (options.placeHolder === '选择如何处理选中的名字') return items.find(item => item.value === 'clipboard');
      return defaultPicks(items, options);
    };
    await f.run('generateRandomNames');
    expect(generate).toHaveBeenCalledWith({ culture: 'en_US', gender: 'female', style: 'modern', count: 2, includeSurname: false });
    expect(state.clipboard).toHaveBeenCalledWith('Anna\nAnna'); expect(state.errors).not.toHaveBeenCalled();
  });
  it('inserts multiple quick names as one ordered edit and does not save the document', async () => {
    const f = fixture(), editor = editorFixture();
    state.pick = (items, options) => options.canPickMany ? items.slice(0, 2) : items.find(item => item.value === 'insert');
    await f.run('quickGenerateName'); expect(editor.edit).toHaveBeenCalledOnce(); expect(editor.inserts).toEqual(['RiverAnna\nRiverAnna']);
    expect(f.service.getStats().totalGenerated).toBe(5); expect(f.host.commit).not.toHaveBeenCalled();
  });
  it('refuses insertion after changing the original editor or selection/document version', async () => {
    const f = fixture(), editor = editorFixture();
    state.pick = (items, options) => {
      if (options.canPickMany) return [items[0]];
      editor.document.version++; return items.find(item => item.value === 'insert');
    };
    await f.run('quickGenerateName'); expect(editor.edit).not.toHaveBeenCalled(); expect(state.errors).toHaveBeenCalledWith(expect.stringContaining('选区已变化'));
  });
  it('shows the original details/statistics tabs and releases them with the extension', async () => {
    const f = fixture(); state.pick = (items, options) => options.canPickMany ? [items[0]] : items.find(item => item.value === 'details');
    await f.run('quickGenerateName'); await f.run('showNameGeneratorStats');
    expect(state.panels.map(panel => panel.type)).toEqual(['nameDetails', 'nameStats']);
    expect(state.panels[0]!.webview.html).toContain('RiverAnna'); expect(state.panels[1]!.webview.html).toContain('总生成次数:');
    f.controller.dispose(); expect(state.panels.every(panel => panel.dispose.mock.calls.length === 1)).toBe(true);
  });
  it.each(['json5', 'ojson5', 'md', 'csv', 'toml'])('creates an original %s character using one generated batch and declares the resource without losing project fields', async extension => {
    const f = fixture(), path = `novel-helper/角色.${extension}`; state.values.rolesFile = path;
    const generate = vi.spyOn(f.service, 'generateNames');
    await f.run('generateRandomCharacter'); expect(state.errors).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledOnce(); expect(f.service.getStats().totalGenerated).toBe(10);
    const text = f.files.get(path)!; expect(text).toBeTypeOf('string');
    const roles = extension === 'md' ? parseMarkdownRoles(text, path, '', '角色') : extension === 'toml' ? parseTomlRoles(text, path, '', '角色') : extension === 'csv' ? parseDelimitedRoleFile(text, path, '', '角色').roles : parseJsonRoleData((await import('json5')).default.parse(text), '角色');
    expect(roles).toHaveLength(1); expect(roles[0]).toMatchObject({ name: 'Anna River', type: '主角', uuid: hash('Anna River'), origin: 'Andrea Novel Helper - 随机生成', gender: 'female' });
    expect(f.files.get('project-config.json5')).toContain('// keep'); expect(f.files.get('project-config.json5')).toContain('future:{v:1}'); expect(f.files.get('project-config.json5')).toContain(path);
    expect(f.host.reload).toHaveBeenCalledOnce();
  });
  it('runs the original surname-first character workflow and mixed-name metadata', async () => {
    const f = fixture(); const surname = vi.spyOn(f.service, 'generateSurnames'), first = vi.spyOn(f.service, 'generateFirstNames');
    await f.run('generateStepByStepCharacter');
    expect(state.errors).not.toHaveBeenCalled(); expect(surname).toHaveBeenCalledOnce(); expect(first).toHaveBeenCalledOnce();
    expect(f.captured[0]!.role).toMatchObject({ name: 'Anna River', generation_Culture: 'en_US', generation_Origin: '分步生成' });
  });
  it.each(['firstname-first', 'custom-surname', 'custom-firstname'])('keeps the original %s workflow and user-supplied name components', async order => {
    const f = fixture();
    state.pick = (items, options) => options.placeHolder?.includes('生成顺序') ? items.find(item => item.value === order) : defaultPicks(items, options);
    state.input = options => options.prompt === '请输入姓氏' ? 'CustomSurname' : options.prompt === '请输入名字' ? 'CustomFirst' : '';
    await f.run('generateStepByStepCharacter');
    expect(state.errors).not.toHaveBeenCalled();
    expect(f.captured[0]!.role).toMatchObject({ name: order === 'custom-surname' ? 'Anna CustomSurname' : order === 'custom-firstname' ? 'CustomFirst River' : 'Anna River' });
  });
  it.each(['createRole', 'insert'])('uses the confirmed mapped name for %s after mixing cultures', async action => {
    const f = fixture(), editor = editorFixture();
    state.pick = (items, options) => {
      if (options.placeHolder === '选择文化背景设置') return items.find(item => item.value === true);
      if (options.placeHolder === '选择姓氏的文化背景') return items.find(item => item.culture === 'ja');
      if (options.placeHolder === '选择要使用的姓名版本') return items.find(item => item.value === 'mapped');
      if (options.placeHolder === '确认最终名字和处理方式') return items.find(item => item.value === action);
      return defaultPicks(items, options);
    };
    await f.run('generateStepByStepCharacter');
    expect(state.errors).not.toHaveBeenCalled(); expect(f.host.translate).toHaveBeenCalledOnce();
    if (action === 'insert') { expect(editor.inserts).toEqual(['安娜']); expect(f.host.commit).not.toHaveBeenCalled(); }
    else expect(f.captured[0]!.role).toMatchObject({ name: '安娜', uuid: hash('安娜'), aliases: expect.arrayContaining(['RiverAnna']) });
  });
  it('keeps translated and romanized names as aliases and original spelling lookup keys', async () => {
    const f = fixture();
    state.pick = (items, options) => {
      if (options.placeHolder?.includes('文化背景')) return items.find(item => item.culture === 'zh_CN');
      if (options.placeHolder?.includes('翻译别名') || options.placeHolder?.includes('罗马字转写')) return items.find(item => item.value === true);
      if (options.placeHolder === '选择翻译目标语言') return '中文';
      return defaultPicks(items, options);
    };
    f.host.translate = vi.fn(async text => text.includes('罗马字转写') ? 'Ān Nà\nignored explanation' : '安娜\nignored explanation');
    await f.run('generateRandomCharacter');
    expect(state.errors).not.toHaveBeenCalled(); expect(f.host.translate).toHaveBeenCalledTimes(11);
    expect(f.captured[0]!.role).toMatchObject({ aliases: expect.arrayContaining(['安娜', 'Ān Nà']), lookupKeys_spelling: expect.arrayContaining(['Ān Nà', 'An Na', 'AnNa']) });
  });
  it.each(['generateRandomCharacter', 'generateStepByStepCharacter'])('stops %s when the romanization prompt is canceled', async command => {
    const f = fixture();
    state.pick = (items, options) => options.placeHolder?.includes('罗马字转写') ? undefined : options.placeHolder?.includes('文化背景') && options.placeHolder !== '选择文化背景设置' ? items.find(item => item.culture === 'ja') : defaultPicks(items, options);
    await f.run(command); expect(f.host.commit).not.toHaveBeenCalled(); expect(state.errors).not.toHaveBeenCalled();
  });
  it('escapes generated names and statistics labels in the original HTML panels', async () => {
    const f = fixture();
    vi.spyOn(f.service, 'generateNames').mockResolvedValue([{ fullName: '<img src=x onerror=alert(1)>', firstName: '<svg>', culture: 'en_US', gender: 'female', style: 'modern', origin: '<script>' }]);
    vi.spyOn(f.service, 'getStats').mockReturnValue({ totalGenerated: 1, byCulture: { '<img>': 1 }, byGender: {}, byStyle: {} });
    state.pick = (items, options) => options.canPickMany ? [items[0]] : items.find(item => item.value === 'details');
    await f.run('quickGenerateName'); await f.run('showNameGeneratorStats');
    expect(state.panels[0]!.webview.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(state.panels[0]!.webview.html).not.toContain('<img'); expect(state.panels[1]!.webview.html).toContain('&lt;img&gt;');
  });
  it.each(['输入从属标签（可选）', '输入角色简介', '输入十六进制颜色'])('stops at canceled optional prompt "%s" without creating files', async prompt => {
    const f = fixture(); state.input = options => options.placeHolder?.startsWith(prompt) ? undefined : '';
    await f.run('generateRandomCharacter'); expect(f.host.commit).not.toHaveBeenCalled(); expect(f.files.size).toBe(1);
  });
  it('rejects content changed while collecting character details and preserves the external edit', async () => {
    const f = fixture(); state.input = () => { f.files.set('project-config.json5', '{future:99}'); return ''; };
    await f.run('generateRandomCharacter'); expect(f.files.get('project-config.json5')).toBe('{future:99}'); expect(f.files.size).toBe(1);
    expect(state.errors).toHaveBeenCalledWith(expect.stringContaining('concurrent content'));
  });
  it('cancels a pending standard prompt on workspace retirement and does not resume in a returned root', async () => {
    const f = fixture(); let entered = false;
    state.pick = (_items, _options, token) => new Promise(resolve => { entered = true; token.onCancellationRequested(() => resolve(undefined)); });
    const run = f.run('quickGenerateName'); await vi.waitFor(() => expect(entered).toBe(true));
    state.changes.forEach(change => change()); await run;
    expect(state.errors).not.toHaveBeenCalled(); expect(f.host.commit).not.toHaveBeenCalled();
    state.pick = defaultPicks; await f.run('generateRandomCharacter'); expect(f.host.commit).not.toHaveBeenCalled();
  });
  it('merges duplicate starts and cancels pending locale work on unload', async () => {
    const f = fixture(); let release!: (value: never[]) => void;
    const generate = vi.spyOn(f.service, 'generateNames').mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const run = f.run('quickGenerateName'); await f.run('quickGenerateName'); expect(generate).toHaveBeenCalledOnce();
    f.controller.dispose(); release([]); await run;
    expect(state.picks).toEqual([]); expect(state.errors).not.toHaveBeenCalled();
  });
  it('does not start subsequent prompts or write when translation retires', async () => {
    const f = fixture(); let translating = false, signal: AbortSignal | undefined;
    state.pick = (items, options) => options.placeHolder?.includes('翻译别名') ? items.find(item => item.value === true) : options.placeHolder === '选择翻译目标语言' ? '中文' : defaultPicks(items, options);
    f.host.translate = (_text, _target, request) => new Promise((_resolve, reject) => { translating = true; signal = request; request.addEventListener('abort', () => reject(new Error('aborted'))); });
    const pending = f.run('generateRandomCharacter'); await vi.waitFor(() => expect(translating).toBe(true));
    f.controller.cancel(); await pending; expect(signal?.aborted).toBe(true); expect(f.host.commit).not.toHaveBeenCalled(); expect(state.errors).not.toHaveBeenCalled();
  });
  it('keeps generated commands usable without a workspace while refusing character file creation', async () => {
    state.root = ''; const f = fixture(); state.pick = (items, options) => options.canPickMany ? undefined : defaultPicks(items, options);
    await f.run('quickGenerateName'); expect(f.service.getStats().totalGenerated).toBe(5);
    await f.run('generateRandomCharacter'); expect(state.errors).toHaveBeenCalledWith('没有打开的工作区'); expect(f.host.commit).not.toHaveBeenCalled();
  });
});
