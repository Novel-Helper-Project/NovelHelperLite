/**
 * 文件保存工具函数
 * 处理不同平台的文件保存逻辑
 */

import Fs from './filesystem';
import type { FsEntry } from './filesystem/types';
import type { OpenFile } from 'src/stores/workspace';
import { useWorkspaceStore } from 'src/stores/workspace';
import { codeDocumentSaved } from './codeDocumentSignals';
import { invalidateRoleHighlights } from './roleHighlight';
import { withWorkspaceMutation } from './workspaceMutation';
import { readProjectText, writeProjectText } from './projectCompatibility';
import { toRaw } from 'vue';
import { workspaceRelativePath } from './workspacePaths';
import { prepareWorkspaceSave } from './workspaceSaveParticipants';
import { callExtHost, isStructuredCloneableFileHandle } from 'src/host/mainThreadHost';

function notifyFileSaved(): void {
  invalidateRoleHighlights();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('workspace-files-changed'));
}

function resolveFsTarget(file: OpenFile): { dir: FsEntry; name: string } | null {
  const entry = file.fsEntry;
  if (!entry || entry.kind !== 'file') return null;

  const normalizedPath = (entry.path ?? file.path ?? '').replace(/\\/g, '/');
  const parts = normalizedPath.split('/').filter(Boolean);
  const fileName = entry.name || file.name || parts.pop() || '';
  if (!fileName) return null;
  const dirParts = parts.slice(0, -1); // 去掉文件名,保留目录路径
  const dirPath = dirParts.join('/');
  const dirName = dirParts[dirParts.length - 1] || '';

  const dirEntry: FsEntry = {
    kind: 'directory',
    name: dirName || 'root',
    path: dirPath,
    // 保留原始的 handle/目录信息,否则 Web 模式无法写入
    ...(entry.capDirectory ? { capDirectory: entry.capDirectory } : {}),
    ...(entry.webHandle ? { webHandle: entry.webHandle } : {}),
    ...(file.handle ? { webHandle: file.handle } : {}),
  };
  return { dir: dirEntry, name: fileName };
}

/**
 * 保存文件
 * @param file 要保存的文件对象
 * @param content 文件内容,如果不提供则使用 file.content
 */
export function saveFile(file: OpenFile, content?: string, assertCurrent: () => void = () => {}): Promise<void> {
  assertCurrent();
  if (file.webviewId) return Promise.reject(new Error('Webview panels are not text documents'));
  // A tab carries local view state; saving always targets its canonical document.
  file = useWorkspaceStore().state.openFiles.find(document => document.uid === file.uid) ?? file;
  if (file.isReadonly) return Promise.reject(new Error('文档为只读'));
  const text = content ?? file.content;
  const participants = prepareWorkspaceSave(file);
  if (file.resourceUri) {
    // A FileSystemProvider owns its storage transaction and may itself write
    // workspace files. Holding that same gate while calling it deadlocks.
    return (async () => {
      assertCurrent();
      if (file.isReadonly) throw new Error('文档为只读');
      await writeFileContent(file, text);
      await withWorkspaceMutation(async token => { assertCurrent(); await participants(token); });
    })();
  }
  return withWorkspaceMutation(async token => {
    // Optional callers can retire queued saves before any physical write begins.
    assertCurrent();
    if (file.isReadonly) throw new Error('文档为只读');
    await writeFileContent(file, text);
    await participants(token);
  });
}

async function writeFileContent(file: OpenFile, content?: string): Promise<void> {
  const markFileSaved = (savedFile: OpenFile, text: string) => {
    useWorkspaceStore().markFileSaved(savedFile, text);
    codeDocumentSaved.fire(savedFile.uid);
  };
  const contentToSave = content ?? file.content;

  if (file.workspaceRoot && file.fsEntry && !file.isSettings) {
    // Resolve again by the current path: a Web move may invalidate the old handle,
    // and note callbacks created before a rename still close over their old path.
    const path = workspaceRelativePath(file.workspaceRoot, file.path);
    const disk = await readProjectText(file.workspaceRoot, path);
    if (disk === null) throw new Error('文件已被移动或删除，请刷新工作区');
    if (file.savedContent !== undefined && disk !== file.savedContent && disk !== contentToSave) throw new Error('文件已被其他程序修改，请保留当前文字后比较磁盘版本');
    const entry = await writeProjectText(file.workspaceRoot, path, contentToSave);
    file.fsEntry = entry;
    if (entry.webHandle?.kind === 'file') file.handle = entry.webHandle;
    markFileSaved(file, contentToSave);
    notifyFileSaved();
    return;
  }

  // 如果有自定义保存回调(例如设置文件),优先使用
  if (file.onSave) {
    try {
      await file.onSave(contentToSave);
      markFileSaved(file, contentToSave);
      if (!file.resourceUri) notifyFileSaved();
      return;
    } catch (error) {
      console.error('保存失败:', error);
      throw error;
    }
  }

  // 优先使用 File System Access API(Web 模式下有 handle 时直接交由 Extension Host Worker 异步写入)
  if (file.handle && file.handle.kind === 'file') {
    try {
      const rawHandle = toRaw(file.handle);
      if (isStructuredCloneableFileHandle(rawHandle)) {
        await callExtHost('webFs.writeFileHandle', { handle: rawHandle, content: contentToSave });
      } else {
        const writable = await rawHandle.createWritable();
        await writable.write(contentToSave);
        await writable.close();
      }
      markFileSaved(file, contentToSave);
      notifyFileSaved();
      return;
    } catch (error) {
      console.error('使用 FileSystemHandle 保存失败:', error);
      throw error;
    }
  }

  // 备用:使用统一的 Fs 封装(Capacitor 等平台)
  const fsTarget = resolveFsTarget(file);
  if (fsTarget) {
    try {
      await Fs.writeText(fsTarget.dir, fsTarget.name, contentToSave);
      markFileSaved(file, contentToSave);
      notifyFileSaved();
      return;
    } catch (error) {
      console.error('使用 Fs 写入失败:', error);
      throw error;
    }
  }

  throw new Error('无法保存文件:没有可用的保存目标');
}
