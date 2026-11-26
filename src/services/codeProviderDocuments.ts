/** Text-document lifecycle for extension-owned files, independent of ANH/project persistence. */
import type * as vscode from 'vscode';
import { watch } from 'vue';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { getMonacoDocument } from './monacoDocuments';
import {
  assertFileSystem, captureFileSystem, providerFilesystem, FileSystemError, FileType, FilePermission,
  onDidChangeProviderFiles, onDidRetireFileSystem, sameProviderResource, watchProvider,
} from './codeFileSystems';

const store = useWorkspaceStore();
type Binding = {
  file: OpenFile; uri: vscode.Uri; registration: ReturnType<typeof captureFileSystem>;
  revision: number; dispose(): void; valid(): boolean;
  relocate(uri: vscode.Uri): void;
};
const bindings = new Map<number, Binding>();
const pending = new Map<string, { registration: ReturnType<typeof captureFileSystem>; root: typeof store.state.rootEntry; id: string | null; job: Promise<OpenFile> }>();
const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

export async function openProviderDocument(initialUri: vscode.Uri): Promise<OpenFile> {
  let uri = initialUri;
  const key = uri.toString();
  const registration = captureFileSystem(uri), root = store.state.rootEntry, id = store.state.workspaceId;
  const previous = pending.get(key);
  if (previous?.registration === registration && previous.root === root && previous.id === id) return previous.job;
  const current = () => {
    assertFileSystem(registration);
    if (store.state.rootEntry !== root || store.state.workspaceId !== id) throw FileSystemError.Unavailable('工作区已切换');
  };
  const job = (async () => {
    const stat = await providerFilesystem.stat(uri); current();
    if (!(stat.type & FileType.File)) throw FileSystemError.FileIsADirectory(uri);
    let baseline = await providerFilesystem.readFile(uri); current();
    const content = new TextDecoder('utf-8', { fatal: true }).decode(baseline);
    let watcher = watchProvider(uri, { recursive: false, excludes: [] });
    let file: OpenFile;
    const valid = () => {
      try { current(); return store.state.openFiles.some(value => value.uid === file.uid); }
      catch { return false; }
    };
    try {
      current();
      const loaded = store.loadDocument({ path: key, resourceUri: key, name: uri.path.split('/').at(-1) || uri.authority || key,
        content, savedContent: content, isReadonly: registration.readonly || !!(stat.permissions && stat.permissions & FilePermission.Readonly),
        onSave: async text => {
          current();
          if (!valid() || file.isReadonly) throw FileSystemError.NoPermissions(uri);
          const info = await providerFilesystem.stat(uri); current();
          if (info.permissions && info.permissions & FilePermission.Readonly) {
            file.isReadonly = true; throw FileSystemError.NoPermissions(uri);
          }
          const disk = await providerFilesystem.readFile(uri); current();
          const encoded = new TextEncoder().encode(text);
          const bom = baseline[0] === 0xef && baseline[1] === 0xbb && baseline[2] === 0xbf;
          const bytes = bom ? new Uint8Array(encoded.length + 3) : encoded;
          if (bom) { bytes.set([0xef, 0xbb, 0xbf]); bytes.set(encoded, 3); }
          if (!equalBytes(disk, baseline) && !equalBytes(disk, bytes)) throw FileSystemError.Unavailable('文件已在提供器中变化，请先比较当前缓冲区');
          if (!valid() || file.isReadonly) throw FileSystemError.NoPermissions(uri);
          await providerFilesystem.writeFile(uri, bytes); current();
          if (!valid()) throw FileSystemError.Unavailable('文档已关闭');
          baseline = bytes.slice();
        } });
      if (!loaded) throw FileSystemError.Unavailable('无法打开提供器文档');
      file = loaded;
      const binding: Binding = { file, uri, registration, revision: 0, dispose: () => watcher.dispose(), valid,
        relocate(next) {
          current();
          if (captureFileSystem(next) !== registration) throw FileSystemError.Unavailable('不能跨提供器迁移文档');
          const nextWatch = watchProvider(next, { recursive: false, excludes: [] });
          watcher.dispose(); watcher = nextWatch; binding.revision++;
          uri = next; binding.uri = next;
          file.resourceUri = next.toString(); file.path = next.toString(); file.name = next.path.split('/').at(-1) || file.name;
        },
      };
      bindings.set(file.uid, binding);
      // Each reload checks its request, provider, workspace and buffer identity before publishing.
      reloads.set(binding, async () => {
        const revision = ++binding.revision, before = file.content, saved = file.savedContent;
        if (!valid()) return;
        const model = getMonacoDocument(file, /\.typ$/i.test(file.name) ? 'typst' : /\.(md|markdown)$/i.test(file.name) ? 'markdown' : 'plaintext');
        const version = model.getVersionId();
        try {
          const stat = await providerFilesystem.stat(uri);
          if (!valid() || binding.revision !== revision) return;
          file.isReadonly = registration.readonly || !!(stat.permissions && stat.permissions & FilePermission.Readonly);
          if (before !== saved) return;
          const bytes = await providerFilesystem.readFile(uri);
          if (!valid() || binding.revision !== revision || model.isDisposed() || model.getVersionId() !== version || file.content !== before || file.savedContent !== saved) return;
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          baseline = bytes;
          file.content = text; store.markFileSaved(file, text);
          getMonacoDocument(file, model.getLanguageId());
        } catch { /* Deleted/unavailable files retain their buffer and reject conflicting saves. */ }
      });
      return file;
    } catch (error) { watcher.dispose(); throw error; }
  })();
  pending.set(key, { registration, root, id, job });
  try { return await job; } finally { if (pending.get(key)?.job === job) pending.delete(key); }
}
export function relocateProviderDocument(file: OpenFile, uri: vscode.Uri): void {
  const binding = bindings.get(file.uid);
  if (!binding) throw FileSystemError.Unavailable('提供器文档已关闭');
  binding.relocate(uri);
}
const reloads = new WeakMap<Binding, () => Promise<void>>();
/** Await the provider snapshot when reopening a resource after extension-generated changes. */
export async function refreshProviderDocument(file: OpenFile) {
  const binding = bindings.get(file.uid);
  if (binding?.valid()) await reloads.get(binding)?.();
}
onDidChangeProviderFiles(({ registration, events }) => {
  for (const binding of bindings.values()) if (binding.registration === registration && events.some(event =>
    sameProviderResource(registration, event.uri, binding.uri, true))) void reloads.get(binding)?.();
});
onDidRetireFileSystem(registration => {
  for (const binding of bindings.values()) if (binding.registration === registration) {
    binding.revision++; binding.file.isReadonly = true; binding.dispose();
  }
});
watch(() => store.state.openFiles.map(file => file.uid), ids => {
  const open = new Set(ids);
  for (const [uid, binding] of bindings) if (!open.has(uid)) {
    binding.revision++; binding.dispose(); bindings.delete(uid); reloads.delete(binding);
  }
}, { flush: 'sync' });
