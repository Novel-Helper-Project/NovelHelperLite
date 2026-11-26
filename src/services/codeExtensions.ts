import type * as vscode from 'vscode';
import { Disposable, EventEmitter } from '@anh/compat-core';
import { codeConfigurationRegistry } from './codeConfigurationRegistry';
import { registerExtensionSnippets } from './codeSnippetRegistry';
import { registerCodeKeybindings } from './codeKeybindings';

export type PortableExtensionModule = {
  activate(context: vscode.ExtensionContext): unknown;
  deactivate?(): unknown;
};
export type PortableExtensionDescriptor = {
  id: string;
  packageJSON: Record<string, unknown>;
  extensionUri: vscode.Uri;
  load: () => Promise<PortableExtensionModule>;
  createContext: (extension: vscode.Extension<unknown>) => Promise<vscode.ExtensionContext>;
  mountContributions?: () => { dispose(): unknown };
  readResource?: (relativePath: string) => Promise<string>;
};
type RecordEntry = {
  descriptor: PortableExtensionDescriptor;
  extension: vscode.Extension<unknown>;
  active: boolean;
  disposed?: boolean;
  deactivation?: Promise<void>;
  activation?: Promise<unknown>;
  context?: vscode.ExtensionContext;
  module?: PortableExtensionModule;
  activationEntered?: boolean;
  contributions?: { dispose(): unknown };
  exports: unknown;
};
const entries = new Map<string, RecordEntry>();
const changes = new EventEmitter<void>();
async function clear(entry: RecordEntry) {
  const failures: unknown[] = [];
  for (const disposable of (entry.context?.subscriptions.splice(0) ?? []).reverse()) {
    try {
      await disposable.dispose();
    } catch (error) {
      failures.push(error);
    }
  }
  try {
    await entry.contributions?.dispose();
  } catch (error) {
    failures.push(error);
  }
  delete entry.context;
  delete entry.module;
  delete entry.activationEntered;
  delete entry.contributions;
  entry.active = false;
  entry.exports = undefined;
  if (failures.length) console.error('Extension cleanup failed', failures);
}
async function stopModule(entry: RecordEntry) {
  if (!entry.activationEntered) return;
  entry.activationEntered = false;
  await entry.module?.deactivate?.();
}
async function activate(entry: RecordEntry) {
  if (entry.disposed) throw new Error('Extension has been unregistered');
  if (entry.deactivation) await entry.deactivation;
  if (entry.disposed) throw new Error('Extension has been unregistered');
  if (entry.active) return entry.exports;
  if (entry.activation) return entry.activation;
  entry.activation = (async () => {
    try {
      entry.context = await entry.descriptor.createContext(entry.extension);
      if (entry.descriptor.mountContributions)
        entry.contributions = entry.descriptor.mountContributions();
      entry.module = await entry.descriptor.load();
      entry.activationEntered = true;
      entry.exports = await entry.module.activate(entry.context);
      entry.active = true;
      changes.fire(undefined);
      return entry.exports;
    } catch (error) {
      // A failed activate can already own async services. Stop those while its
      // host adapters and subscriptions still exist, preserving the original error.
      try { await stopModule(entry); }
      catch (cleanupError) { console.error('Extension deactivation failed', cleanupError); }
      await clear(entry);
      changes.fire(undefined);
      throw error;
    } finally {
      delete entry.activation;
    }
  })();
  return entry.activation;
}
function deactivate(entry: RecordEntry): Promise<void> {
  if (entry.deactivation) return entry.deactivation;
  entry.deactivation = (async () => {
    if (entry.activation) await entry.activation.catch(() => undefined);
    try {
      await stopModule(entry);
    } finally {
      await clear(entry);
      changes.fire(undefined);
    }
  })().finally(() => {
    delete entry.deactivation;
  });
  return entry.deactivation;
}
export async function deactivatePortableExtension(id: string) {
  const entry = entries.get(id.toLowerCase());
  if (entry) await deactivate(entry);
}
export function registerPortableExtension(descriptor: PortableExtensionDescriptor): Disposable {
  const id = descriptor.id.toLowerCase();
  if (entries.has(id)) throw new Error(`Extension already registered: ${id}`);
  const configuration = codeConfigurationRegistry.registerManifest(id, descriptor.packageJSON);
  let snippets: ReturnType<typeof registerExtensionSnippets>;
  let keybindings: ReturnType<typeof registerCodeKeybindings>;
  try {
    snippets = registerExtensionSnippets(id, descriptor.packageJSON, descriptor.readResource);
    try { keybindings = registerCodeKeybindings(id, descriptor.packageJSON); }
    catch (error) { snippets.dispose(); throw error; }
  } catch (error) { configuration.dispose(); throw error; }
  const entry = { descriptor, active: false, exports: undefined } as RecordEntry;
  entry.extension = {
    id: descriptor.id,
    packageJSON: descriptor.packageJSON,
    extensionUri: descriptor.extensionUri,
    extensionPath: descriptor.extensionUri.fsPath,
    extensionKind: 1,
    get isActive() {
      return entry.active;
    },
    get exports() {
      return entry.exports;
    },
    activate: () => activate(entry),
  };
  entries.set(id, entry);
  changes.fire(undefined);
  return new Disposable(() => {
    entry.disposed = true;
    configuration.dispose();
    snippets.dispose();
    keybindings.dispose();
    changes.fire(undefined);
    void deactivate(entry)
      .catch((error) => console.error('Extension deactivation failed', error))
      .finally(() => {
        if (entries.get(id) === entry) entries.delete(id);
        changes.fire(undefined);
      });
  });
}
export const extensions = {
  get all() {
    return [...entries.values()].filter((entry) => !entry.disposed).map((entry) => entry.extension);
  },
  getExtension<T = unknown>(id: string): vscode.Extension<T> | undefined {
    const entry = entries.get(id.toLowerCase());
    return entry?.disposed ? undefined : (entry?.extension as vscode.Extension<T> | undefined);
  },
  onDidChange: changes.event,
};
