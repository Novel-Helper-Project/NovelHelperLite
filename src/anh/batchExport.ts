/** ANH's original panel/controller; Lite supplies only workspace directory access. */
import { watch } from 'vue';
import type * as vscode from 'vscode';
import { registerPortableBatchExport } from '@anh/compat-core/typst';
import template from '../../../andrea-novel-helper/media/batch-export.html?raw';
import { Uri, Disposable, FileType, workspace, window as codeWindow } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhProjectTextFile } from './projectTextFile';

export function registerAnhBatchExport(context: vscode.ExtensionContext) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let retired = false;
  const current = () => !retired && store.state.rootEntry === root && store.state.workspaceId === id;
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => { retired = true; }, { flush: 'sync' });
  context.subscriptions.push(new Disposable(() => { retired = true; stop(); }));
  return registerPortableBatchExport(context, {
    isCurrent: current, html: () => Promise.resolve(template), formats: ['txt'], templates: () => [],
    maxFiles: 2000, maxFileBytes: 2 * 1024 * 1024,
    async pickDirectory() {
      const folder = workspace.workspaceFolders?.[0];
      if (!root || !folder || !current()) throw new Error('请先打开工作区');
      const path = await codeWindow.showInputBox({ title: '选择导出目录', prompt: '输入工程内已有目录的相对路径，使用 . 表示根目录', value: '.', ignoreFocusOut: true,
        validateInput: value => value === '.' || !!value.trim() && !/^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(value) && !value.replace(/\\/g, '/').split('/').some(part => !part || part === '.' || part === '..' || [...part].some(character => character.charCodeAt(0) < 32)) ? undefined : '请输入工程内的相对目录路径',
      });
      if (path === undefined || !current()) return;
      const uri = path === '.' ? folder.uri : Uri.joinPath(folder.uri, ...path.replace(/\\/g, '/').split('/'));
      const info = await workspace.fs.stat(uri);
      if (!current()) return;
      if (!(info.type & FileType.Directory)) throw new Error('请选择已有的目录');
      return uri;
    },
    async writeText(uri, text, expected, live) {
      if (!current() || !live()) throw new Error('导出操作已取消');
      const file = createAnhProjectTextFile(workspace.asRelativePath(uri), { isCurrent: () => current() && live() });
      await file.write(text, expected);
    },
  });
}
