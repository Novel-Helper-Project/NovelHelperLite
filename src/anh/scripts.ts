import type * as vscode from 'vscode';
import { watch } from 'vue';
import { Uri, RelativePattern, workspace, window as codeWindow, EventEmitter, Disposable, FileType } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { registerPortableScriptTree } from '@anh/compat-core/script-tree';
import { buildActiveScriptDocument } from '@anh/compat-core/plain-text';
import { AnhScriptController, ScriptSessionExpiredError } from './scriptController';
import type { ScriptSource } from './scriptProtocol';
import { createAnhScriptFileSystem } from './scriptFileSystem';
import { watchResourceChanges } from '@anh/compat-core/resource-watcher';
import { saveCodeTextDocument } from 'src/services/codeTextDocuments';

export function registerAnhScripts(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), rootEntry = store.state.rootEntry, workspaceId = store.state.workspaceId;
  const output = codeWindow.createOutputChannel('ANH Scripts');
  const changes = new EventEmitter<void>();
  let disposed = false;
  const scriptsRootSetting = () => workspace.getConfiguration('AndreaNovelHelper').get<string>('scripts.root', 'novel-helper/scripts');
  let lastScriptsRoot = scriptsRootSetting();
  const valid = () => !disposed && store.state.rootEntry === rootEntry && store.state.workspaceId === workspaceId;
  const assertCurrent = () => { if (!valid()) throw new Error('脚本工作区已切换'); };
  const root = () => {
    const folder = workspace.workspaceFolders?.[0];
    if (!folder || !valid()) return undefined;
    const configured = scriptsRootSetting();
    if (typeof configured !== 'string') throw new Error('脚本目录设置必须为字符串');
    const path = configured.replace(/\\/g, '/');
    if (!path || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.split('/').some(part => part === '..'))
      throw new Error('Lite 脚本目录必须位于当前工程内，请使用相对路径');
    return Uri.joinPath(folder.uri, path);
  };
  const activeContext = () => {
    assertCurrent();
    return { activeDoc: buildActiveScriptDocument(codeWindow.activeTextEditor?.document, codeWindow.visibleTextEditors,
      path => path.replace(/\\/g, '/').split('/').at(-1) || path) };
  };
  const controller = new AnhScriptController({
    hostCall: createAnhScriptFileSystem(),
    saveDocument: saveCodeTextDocument,
    valid, context: activeContext, rootDir: () => root()?.fsPath ?? '',
    async readSources() {
      const directory = root();
      if (!directory) return [];
      const result: ScriptSource[] = [], queue = [{ uri: directory, path: '' }];
      let bytes = 0;
      while (queue.length) {
        assertCurrent();
        const current = queue.shift()!;
        let entries: [string, vscode.FileType][];
        try { entries = await workspace.fs.readDirectory(current.uri); }
        catch (error) { if (!current.path && error instanceof Error && 'code' in error && error.code === 'FileNotFound') return []; throw error; }
        assertCurrent();
        for (const [name, type] of entries.sort((a, b) => a[0].localeCompare(b[0]))) {
          if (name === '.git' || name === 'node_modules') continue;
          const uri = Uri.joinPath(current.uri, name), path = current.path ? `${current.path}/${name}` : name;
          if (Number(type) === FileType.Directory) {
            if (queue.length >= 512 || path.split('/').length > 32) throw new Error('脚本目录层级或数量超出限制');
            queue.push({ uri, path });
          } else if (Number(type) === FileType.File && /\.(js|ts)$/i.test(name)) {
            if (result.length >= 128) throw new Error('Lite 单工程最多加载 128 个脚本');
            const stat = await workspace.fs.stat(uri);
            if (stat.size > 1024 * 1024) throw new Error(`脚本过大：${path}`);
            const data = await workspace.fs.readFile(uri);
            assertCurrent();
            bytes += data.byteLength;
            if (bytes > 4 * 1024 * 1024) throw new Error('脚本源码总量超出 4 MiB 限制');
            result.push({ path, code: new TextDecoder().decode(data) });
          }
        }
      }
      return result;
    },
    output(event) {
      if (!valid()) return;
      if (event.operation === 'append') output.append(event.text);
      else if (event.operation === 'appendLine') output.appendLine(event.text);
      else if (event.operation === 'clear') output.clear();
      else if (event.operation === 'show') output.show(true);
    },
    warning: message => { void codeWindow.showWarningMessage(message); },
    defaultProcessor: () => workspace.getConfiguration('AndreaNovelHelper').get<string>('scripts.defaultPlainTextProcessor', 'internal'),
    defaultRenderer: () => workspace.getConfiguration('andrea.typst').get<string>('defaultRenderer', 'internal'),
  });
  const reload = async () => {
    await controller.reload();
    if (valid()) changes.fire();
  };
  const report = (error: unknown) => { if (valid() && !(error instanceof ScriptSessionExpiredError)) output.appendLine(`[script] ${String(error)}`); };
  const insideRoot = (uri: vscode.Uri) => {
    const directory = root();
    return directory && uri.scheme === directory.scheme && uri.authority === directory.authority && uri.path.startsWith(directory.path.replace(/\/$/, '') + '/');
  };
  registerPortableScriptTree(context, {
    root, reload, isCurrent: valid, onDidChange: changes.event,
    async run(uri) {
      assertCurrent();
      const directory = root();
      if (!directory || !insideRoot(uri)) throw new Error('只能运行当前工程脚本目录内的脚本');
      const path = uri.path.slice(directory.path.replace(/\/$/, '').length + 1);
      await controller.refreshSources();
      const result = await controller.run(path);
      assertCurrent();
      output.appendLine(`[Result] ${path}`);
      output.appendLine(typeof result === 'string' ? result : JSON.stringify(result));
      output.show(true);
      return result;
    },
    async pickPlainTextProcessor(includeInternal = true) {
      await controller.whenReady();
      const items = [ ...(includeInternal ? [{ label: '内置纯文本导出', description: 'internal', id: 'internal' }] : []),
        ...controller.registry.listPlainTextProcessors().map(p => ({ label: p.label, description: p.id, detail: p.description ?? '', id: p.id })) ];
      const picked = await codeWindow.showQuickPick(items, { title: '选择纯文本处理器' });
      assertCurrent();
      return !Array.isArray(picked) ? picked?.id : undefined;
    },
    async pickTypstRenderer(includeInternal = true) {
      await controller.whenReady();
      const items = [ ...(includeInternal ? [{ label: '内置 Liquid 模板渲染器', description: 'internal', id: 'internal' }] : []),
        ...controller.registry.listTypstRenderers().map(p => ({ label: p.label, description: p.id, detail: p.description ?? '', id: p.id })) ];
      const picked = await codeWindow.showQuickPick(items, { title: '选择 Typst 渲染器' });
      assertCurrent();
      return !Array.isArray(picked) ? picked?.id : undefined;
    },
    renderPlainTextWithProcessor: (doc, fallback, id) => controller.renderPlainTextWithProcessor(doc, fallback, id),
  });
  context.subscriptions.push(
    watchResourceChanges({
      pattern: () => { const directory = root(); return directory ? new RelativePattern(directory, '**/*') : undefined; },
      refresh: async () => {
        const next = scriptsRootSetting();
        if (next !== lastScriptsRoot) { lastScriptsRoot = next; await reload(); }
        else { await controller.refreshSources(); if (valid()) changes.fire(); }
      },
      current: valid, report, configuration: ['AndreaNovelHelper.scripts.root'],
    }),
    new Disposable(watch(
      [() => store.state.rootEntry, () => store.state.workspaceId],
      () => { disposed = true; controller.dispose(); changes.fire(); },
      { flush: 'sync' },
    )),
    new Disposable(() => { disposed = true; controller.dispose(); output.dispose(); changes.dispose(); }),
    workspace.onDidSaveTextDocument(doc => {
      void (async () => {
        if (insideRoot(doc.uri)) await controller.refreshSources();
        await controller.emit('documentSaved', { uri: doc.uri.toString(), fileName: doc.fileName, languageId: doc.languageId, text: doc.getText() });
      })().catch(report);
    }),
  );
  void reload().catch(report);
  return controller;
}
