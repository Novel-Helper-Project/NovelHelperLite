import { parse, type ParseError } from 'jsonc-parser';
import { Disposable, normalizeCodeSnippets, type CodeSnippetDefinition } from '@anh/compat-core';

export interface CodeSnippetFile { path: string; text: string; language?: string }
export interface RegisteredCodeSnippet extends CodeSnippetDefinition {
  id: string;
  source: string;
  sourceLabel: string;
  path: string;
}
type Source = {
  id: string;
  label: string;
  priority: number;
  read(): Promise<CodeSnippetFile[]>;
  report?(error: unknown): void;
};
type Entry = { source: Source; revision: number; disposed: boolean; pending?: Promise<RegisteredCodeSnippet[]> };

/** Declarative snippets outlive extension activation and retire only with their source. */
export class CodeSnippetRegistry {
  private entries = new Map<string, Entry>();
  private owners = new WeakMap<RegisteredCodeSnippet, { entry: Entry; revision: number }>();
  register(source: Source) {
    if (this.entries.has(source.id)) throw new Error(`Snippet source already registered: ${source.id}`);
    const entry: Entry = { source, revision: 0, disposed: false };
    this.entries.set(source.id, entry);
    return {
      invalidate: () => { if (!entry.disposed) { entry.revision++; delete entry.pending; } },
      dispose: () => {
        if (entry.disposed) return;
        entry.disposed = true; entry.revision++;
        if (this.entries.get(source.id) === entry) this.entries.delete(source.id);
      },
    };
  }
  private load(entry: Entry): Promise<RegisteredCodeSnippet[]> {
    if (entry.disposed) return Promise.resolve([]);
    if (entry.pending) return entry.pending;
    const revision = entry.revision;
    const current = () => !entry.disposed && entry.revision === revision;
    entry.pending = (async () => {
      const snippets: RegisteredCodeSnippet[] = [];
      try {
        const files = await entry.source.read();
        if (!current()) return entry.disposed ? [] : this.load(entry);
        if (files.length > 512) throw new Error('Snippet file limit exceeded');
        let total = 0;
        for (const file of files) {
          try {
            total += file.text.length;
            if (file.text.length > 1024 * 1024 || total > 8 * 1024 * 1024) throw new Error('Snippet source exceeds size limit');
            const errors: ParseError[] = [];
            const value: unknown = parse(file.text.replace(/^\ufeff/, ''), errors, { allowTrailingComma: true });
            if (errors.length) throw new Error(`Invalid snippet JSONC: ${file.path}`);
            for (const snippet of normalizeCodeSnippets(value, file.language)) {
              const registered = { ...snippet, id: `${entry.source.id}/${file.path}#${snippet.name}`,
                source: entry.source.id, sourceLabel: entry.source.label, path: file.path };
              this.owners.set(registered, { entry, revision }); snippets.push(registered);
            }
          } catch (error) { if (current()) entry.source.report?.(error); }
        }
      } catch (error) { if (current()) entry.source.report?.(error); }
      return current() ? snippets : entry.disposed ? [] : this.load(entry);
    })();
    return entry.pending;
  }
  async list(language: string, refresh = false): Promise<RegisteredCodeSnippet[]> {
    const entries = [...this.entries.values()].sort((a, b) => a.source.priority - b.source.priority || a.source.id.localeCompare(b.source.id));
    if (refresh) for (const entry of entries) { entry.revision++; delete entry.pending; }
    const loaded = await Promise.all(entries.map(entry => this.load(entry)));
    return loaded.flatMap((snippets, index) => entries[index]!.disposed ? [] : snippets)
      .filter(snippet => !snippet.scopes.length || snippet.scopes.includes(language));
  }
  has(snippet: RegisteredCodeSnippet): boolean {
    const owner = this.owners.get(snippet);
    return !!owner && this.entries.get(snippet.source) === owner.entry && !owner.entry.disposed && owner.revision === owner.entry.revision;
  }
}
export const codeSnippetRegistry = new CodeSnippetRegistry();

export function registerExtensionSnippets(id: string, manifest: Record<string, unknown>, read?: (path: string) => Promise<string>) {
  const contributes = manifest.contributes as { snippets?: unknown } | undefined;
  if (!Array.isArray(contributes?.snippets) || !contributes.snippets.length) return new Disposable(() => {});
  const descriptors = contributes.snippets as unknown[];
  const source = codeSnippetRegistry.register({
    id: `extension:${id}`, label: typeof manifest.displayName === 'string' ? manifest.displayName : id, priority: 30,
    async read() {
      if (!read) throw new Error(`Extension ${id} has no snippet resource loader`);
      const files: CodeSnippetFile[] = [];
      for (const value of descriptors) {
        if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string') throw new Error('Invalid contributed snippet descriptor');
        const path = value.path.replace(/\\/g, '/').replace(/^\.\//, '');
        if (!path || path.startsWith('/') || path.split('/').some(part => part === '..' || part === '') || /^[a-z][a-z\d+.-]*:/i.test(path)) throw new Error('Snippet resource must be extension-relative');
        const language = 'language' in value && typeof value.language === 'string' ? value.language : undefined;
        files.push({ path, text: await read(path), ...(language ? { language } : {}) });
      }
      return files;
    },
    report: error => console.warn('[Lite Editor snippets]', String(error)),
  });
  return new Disposable(() => source.dispose());
}
