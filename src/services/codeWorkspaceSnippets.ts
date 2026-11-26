import { watch } from 'vue';
import type * as vscode from 'vscode';
import { Disposable } from '@anh/compat-core';
import { watchResourceChanges } from '@anh/compat-core/resource-watcher';
import { useWorkspaceStore } from 'src/stores/workspace';
import { workspace, Uri, RelativePattern, FileType } from './codeApi';
import { codeSnippetRegistry, type CodeSnippetFile } from './codeSnippetRegistry';

/** Code workspace snippets live directly under .vscode, shared by every device. */
export function bindCodeWorkspaceSnippets() {
  const store = useWorkspaceStore();
  let cleanup = () => {};
  const stop = watch([() => store.state.rootEntry, () => store.state.workspaceId], () => {
    cleanup();
    const root = store.state.rootEntry, id = store.state.workspaceId;
    if (!root) { cleanup = () => {}; return; }
    let disposed = false;
    const current = () => !disposed && store.state.rootEntry === root && store.state.workspaceId === id;
    const directory = Uri.joinPath(Uri.file(root.path || root.name), '.vscode');
    const source = codeSnippetRegistry.register({ id: `workspace:${id}`, label: root.name, priority: 20,
      async read() {
        let entries: [string, vscode.FileType][];
        try { entries = await workspace.fs.readDirectory(directory); }
        catch (error) { if (error instanceof Error && 'code' in error && error.code === 'FileNotFound') return []; throw error; }
        const files: CodeSnippetFile[] = []; let total = 0;
        for (const [name, kind] of entries.sort((a, b) => a[0].localeCompare(b[0]))) {
          if (!current()) return [];
          if (Number(kind) !== Number(FileType.File) || !name.endsWith('.code-snippets')) continue;
          if (files.length >= 512) throw new Error('Workspace snippet file limit exceeded');
          const uri = Uri.joinPath(directory, name), stat = await workspace.fs.stat(uri);
          if (stat.size > 1024 * 1024) throw new Error(`Snippet file exceeds 1 MiB: ${name}`);
          const bytes = await workspace.fs.readFile(uri); total += bytes.byteLength;
          if (bytes.byteLength > 1024 * 1024 || total > 8 * 1024 * 1024) throw new Error('Workspace snippets exceed size limit');
          files.push({ path: `.vscode/${name}`, text: new TextDecoder().decode(bytes) });
        }
        return current() ? files : [];
      },
      report: error => { if (current()) console.warn('[Lite Editor snippets]', String(error)); },
    });
    const watcher = watchResourceChanges({ pattern: () => new RelativePattern(directory, '*.code-snippets'), current,
      refresh: () => { source.invalidate(); return Promise.resolve(); }, report: error => { if (current()) console.warn('[Lite Editor snippets]', String(error)); } });
    cleanup = () => { disposed = true; watcher.dispose(); source.dispose(); };
  }, { immediate: true, flush: 'sync' });
  return new Disposable(() => { stop(); cleanup(); });
}
