import type * as vscode from 'vscode';
import { storage } from './storage';
import type { StorageInterface } from './storage';

export class CodeMemento implements vscode.Memento {
  private values: Record<string, unknown> = {};
  private pending: Promise<unknown> = Promise.resolve();
  constructor(
    private key: string,
    private persistence: Pick<StorageInterface, 'get' | 'set'> = storage,
  ) {}
  async load() {
    const value: unknown = await this.persistence.get(this.key);
    if (value && typeof value === 'object' && !Array.isArray(value))
      this.values = value as Record<string, unknown>;
    return this;
  }
  keys() {
    return Object.keys(this.values);
  }
  get<T>(key: string): T | undefined;
  get<T>(key: string, fallback: T): T;
  get<T>(key: string, fallback?: T): T | undefined {
    return Object.hasOwn(this.values, key) ? (this.values[key] as T) : fallback;
  }
  update(key: string, value: unknown): Promise<void> {
    const job = this.pending.then(async () => {
      const next = { ...this.values };
      if (value === undefined) delete next[key];
      else
        Object.defineProperty(next, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      const serializable = JSON.parse(JSON.stringify(next)) as Record<string, unknown>;
      await this.persistence.set(this.key, serializable);
      this.values = serializable;
    });
    this.pending = job.catch(() => undefined);
    return job;
  }
}
function unsupported(name: string): never {
  throw new Error(`Lite extension host 尚未实现 ${name}`);
}
export async function createCodeExtensionContext(
  extension: vscode.Extension<unknown>,
  workspaceId: string,
): Promise<vscode.ExtensionContext> {
  const prefix = `lite.extension.${extension.id}`;
  const [globalState, workspaceState] = await Promise.all([
    new CodeMemento(`${prefix}.global`).load(),
    new CodeMemento(`${prefix}.workspace.${encodeURIComponent(workspaceId)}`).load(),
  ]);
  const context = {
    subscriptions: [],
    extension,
    extensionUri: extension.extensionUri,
    extensionPath: extension.extensionPath,
    extensionMode: 1,
    globalState: Object.assign(globalState, {
      setKeysForSync: () => unsupported('globalState.setKeysForSync'),
    }),
    workspaceState,
    asAbsolutePath: (relative: string) => {
      const parts = relative.replace(/\\/g, '/').split('/');
      if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative) || parts.includes('..'))
        throw new Error('Extension resource path must be relative');
      return `${extension.extensionPath.replace(/\/$/, '')}/${parts.filter(Boolean).join('/')}`;
    },
    get secrets() {
      return unsupported('ExtensionContext.secrets');
    },
    get storageUri() {
      return undefined;
    },
    get storagePath() {
      return undefined;
    },
    get globalStorageUri() {
      return unsupported('ExtensionContext.globalStorageUri');
    },
    get globalStoragePath() {
      return unsupported('ExtensionContext.globalStoragePath');
    },
    get logUri() {
      return unsupported('ExtensionContext.logUri');
    },
    get logPath() {
      return unsupported('ExtensionContext.logPath');
    },
    get environmentVariableCollection() {
      return unsupported('ExtensionContext.environmentVariableCollection');
    },
    get languageModelAccessInformation() {
      return unsupported('ExtensionContext.languageModelAccessInformation');
    },
  };
  return context as unknown as vscode.ExtensionContext;
}
