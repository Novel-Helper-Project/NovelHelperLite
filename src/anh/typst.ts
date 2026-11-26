/** ANH's template resources and workspace I/O; Liquid and render policy remain Code-owned. */
import type * as vscode from 'vscode';
import { Liquid } from 'liquidjs';
import { createTypstRenderService, discoverTypstTemplates, resolveTypstTemplatePath, registerTypstSourceCommand, TypstMemoryProvider, getObsidianInlineRenderOptions, type TemplatePack, type TypstPath } from '@anh/compat-core/typst';
import { Uri, RelativePattern, Disposable, FileType, FileSystemError, workspace, window as codeWindow, commands } from 'src/services/codeApi';
import { watchResourceChanges } from '@anh/compat-core/resource-watcher';
import { useWorkspaceStore } from 'src/stores/workspace';
import type { AnhScriptController } from './scriptController';

const bundled = import.meta.glob<string>('../../../andrea-novel-helper/templates/typst/**/*.{json,liquid}', { query: '?raw', import: 'default', eager: true });

export function registerAnhTypst(context: vscode.ExtensionContext, scripts: AnhScriptController) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, workspaceId = store.state.workspaceId;
  let disposed = false;
  const valid = () => !disposed && store.state.rootEntry === root && store.state.workspaceId === workspaceId;
  const assertCurrent = () => { if (!valid()) throw new Error('Typst 工作区已切换或扩展已卸载'); };
  const output = codeWindow.createOutputChannel('ANH: Typst Source');
  const memory = new TypstMemoryProvider();
  const memoryRegistration = workspace.registerFileSystemProvider('andrea-typst', memory, { isCaseSensitive: true });
  context.subscriptions.push(new Disposable(() => { memoryRegistration.dispose(); memory.dispose(); }));
  const builtinRoot = Uri.joinPath(context.extensionUri, 'templates', 'typst');
  const resources = new Map<string, string>(), directories = new Map<string, Set<string>>();
  for (const [path, text] of Object.entries(bundled)) {
    const relative = path.split('/templates/typst/')[1]!;
    resources.set(Uri.joinPath(builtinRoot, relative).toString(), text);
    const parts = relative.split('/');
    for (let i = 0; i < parts.length; i++) {
      const key = Uri.joinPath(builtinRoot, ...parts.slice(0, i)).toString();
      if (!directories.has(key)) directories.set(key, new Set());
      directories.get(key)!.add(parts[i]!);
    }
  }
  const resource = (value: string) => /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? Uri.parse(value) : Uri.file(value);
  const location = (uri: vscode.Uri) => uri.scheme === 'file' ? uri.fsPath : uri.toString();
  const path: TypstPath = {
    join: (base = '', ...parts) => {
      if (!/^(?:[a-z][a-z\d+.-]*:\/\/|[A-Za-z]:[\\/]|[\\/])/i.test(base)) {
        const result: string[] = [];
        for (const part of [base, ...parts].join('/').replace(/\\/g, '/').split('/')) {
          if (!part || part === '.') continue;
          if (part === '..' && result.length && result.at(-1) !== '..') result.pop();
          else result.push(part);
        }
        return result.join('/') || '.';
      }
      return location(Uri.joinPath(resource(base), ...parts));
    },
    dirname: value => location(Uri.joinPath(resource(value), '..')),
    basename: (value, suffix) => { const name = resource(value).path.split('/').at(-1) ?? ''; return suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name; },
    isAbsolute: value => /^(?:[a-z][a-z\d+.-]*:\/\/|[A-Za-z]:[\\/]|[\\/])/i.test(value),
  };
  const internal = (uri: vscode.Uri) => uri.scheme === builtinRoot.scheme && uri.authority === builtinRoot.authority;
  const stat = async (value: string) => {
    assertCurrent(); const uri = resource(value);
    if (internal(uri)) {
      if (resources.has(uri.toString())) return { type: FileType.File, size: new TextEncoder().encode(resources.get(uri.toString())).length };
      if (directories.has(uri.toString())) return { type: FileType.Directory, size: 0 };
      throw FileSystemError.FileNotFound(uri);
    }
    const result = await workspace.fs.stat(uri); assertCurrent(); return result;
  };
  const maybeStat = async (value: string) => {
    try { return await stat(value); }
    catch (error) { if (error instanceof Error && 'code' in error && error.code === 'FileNotFound') return undefined; throw error; }
  };
  const files = {
    exists: async (value: string) => !!await maybeStat(value),
    isFile: async (value: string) => (await maybeStat(value))?.type === FileType.File,
    isDirectory: async (value: string) => (await maybeStat(value))?.type === FileType.Directory,
    async names(value: string) {
      assertCurrent(); const uri = resource(value);
      if (internal(uri)) {
        const entries = directories.get(uri.toString());
        if (!entries) throw FileSystemError.FileNotFound(uri);
        return [...entries].sort();
      }
      const result = await workspace.fs.readDirectory(uri); assertCurrent(); return result.map(([name]) => name);
    },
    async readText(value: string) {
      const info = await stat(value);
      if (info.size > 2 * 1024 * 1024) throw new Error('Typst 模板单文件超过 2 MiB');
      const uri = resource(value);
      if (internal(uri)) return resources.get(uri.toString())!;
      const bytes = await workspace.fs.readFile(uri); assertCurrent();
      if (bytes.byteLength > 2 * 1024 * 1024) throw new Error('Typst 模板单文件超过 2 MiB');
      return new TextDecoder().decode(bytes);
    },
    async mkdir(value: string) { assertCurrent(); await workspace.fs.createDirectory(resource(value)); assertCurrent(); },
    async copy(source: string, target: string) { assertCurrent(); const bytes = await workspace.fs.readFile(resource(source)); assertCurrent(); await workspace.fs.writeFile(resource(target), bytes); assertCurrent(); },
  };
  let packs: TemplatePack[] = [];
  const configuredPath = (key: string, fallback: string) => {
    assertCurrent(); const folder = workspace.workspaceFolders?.[0];
    if (!folder) throw new Error('请先打开工作区');
    const value = workspace.getConfiguration('andrea.typst').get<string>(key, fallback);
    if (typeof value !== 'string') throw new Error(`Typst ${key} 必须为字符串`);
    return resolveTypstTemplatePath(value, folder.uri.fsPath, fallback, path);
  };
  const templatesDir = () => configuredPath('templatesDir', 'templates/typst');
  const render = createTypstRenderService({
    path, files,
    createEngine: engineRoot => new Liquid({ root: engineRoot, extname: '.liquid', parseLimit: 2 * 1024 * 1024, renderLimit: 2000, memoryLimit: 16 * 1024 * 1024,
      fs: {
        exists: value => files.exists(value), readFile: value => files.readText(value),
        existsSync: () => { throw new Error('Synchronous template I/O is unavailable'); },
        readFileSync: () => { throw new Error('Synchronous template I/O is unavailable'); },
        resolve: (dir, file, ext) => {
          const entry = /\.[^/\\]+$/.test(file) ? file : file + ext;
          return path.isAbsolute(entry) ? entry : path.join(dir, entry);
        },
        dirname: value => path.dirname(value), sep: '/',
        contains: (base, file) => {
          const a = resource(base), b = resource(file), prefix = a.path.replace(/\/$/, '');
          return Promise.resolve(a.scheme === b.scheme && a.authority === b.authority && (b.path === prefix || b.path.startsWith(prefix + '/')));
        },
      } }),
    resolveTemplate: name => packs.find(pack => pack.name === name) ?? null,
    defaultRenderer: () => workspace.getConfiguration('andrea.typst').get<string>('defaultRenderer', 'internal'),
    renderer: id => scripts.registry.getTypstRenderer(id),
    renderRegistered: (input, id) => scripts.renderTypst(input, id),
    emit: (name, payload) => scripts.emit(name, payload),
    inlineOptions: getObsidianInlineRenderOptions,
  });
  let scanGeneration = 0;
  const refresh = async () => {
    const generation = ++scanGeneration;
    assertCurrent(); await scripts.whenReady(); assertCurrent();
    const discovered = await discoverTypstTemplates([builtinRoot.toString(), configuredPath('externalTemplatesDir', 'novel-helper/templates/typst')], files, path);
    assertCurrent();
    if (generation !== scanGeneration) throw new Error('Typst 模板扫描已被新请求替代');
    packs = discovered;
  };
  const renderCurrent = async (template: string, fallback: string, ctx: unknown) => {
    assertCurrent();
    const result = await render.renderFromTemplate(template, fallback, ctx, { appendLine: text => { if (valid()) output.appendLine(text); } });
    assertCurrent(); return result;
  };
  registerTypstSourceCommand(context, {
    isCurrent: valid, path, refresh, templates: () => packs, templatesDir,
    needsTemplate: () => scripts.registry.getTypstRendererTemplateMode(workspace.getConfiguration('andrea.typst').get<string>('defaultRenderer', 'internal')) !== 'none',
    render: renderCurrent,
  }, memory);
  context.subscriptions.push(output, new Disposable(() => { disposed = true; packs = []; }), commands.registerCommand('andrea.typst.refreshTemplates', refresh));
  context.subscriptions.push(watchResourceChanges({
    pattern: () => root ? new RelativePattern(resource(configuredPath('externalTemplatesDir', 'novel-helper/templates/typst')), '**/{template.json,*.liquid}') : undefined,
    refresh, current: valid, configuration: ['andrea.typst.externalTemplatesDir'],
    report: error => { if (valid()) output.appendLine(`[Typst template watcher] ${String(error)}`); },
  }));
  return { refresh, templates: () => packs, renderFromTemplate: renderCurrent, templatesDir, memory };
}
