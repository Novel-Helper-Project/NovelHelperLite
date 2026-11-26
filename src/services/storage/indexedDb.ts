import type { StorageInterface } from './interface';

const DB_NAME = 'anh-lite-kv-store';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

/**
 * Asynchronous IndexedDB key-value storage adapter for Web.
 * Avoids main-thread blocking from synchronous `localStorage.setItem` / `JSON.stringify`,
 * supports much larger storage quotas, and transparently migrates legacy `localStorage` keys
 * on first read so existing user settings and drafts are preserved.
 */
export class IndexedDbStorageAdapter implements StorageInterface {
  private readonly prefix: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(prefix = 'novel-helper-') {
    this.prefix = prefix;
  }

  private getKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        db.onclose = () => {
          this.dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        this.dbPromise = null;
        reject(new Error(request.error?.message ?? 'Failed to open IndexedDB storage'));
      };
      request.onblocked = () => {
        this.dbPromise = null;
        reject(new Error('IndexedDB storage open blocked'));
      };
    });
    return this.dbPromise;
  }

  private readLegacyLocalStorage<T>(fullKey: string): { found: boolean; value: T | null } {
    if (typeof localStorage === 'undefined') return { found: false, value: null };
    try {
      const raw = localStorage.getItem(fullKey);
      if (raw === null) return { found: false, value: null };
      return { found: true, value: JSON.parse(raw) as T };
    } catch {
      return { found: false, value: null };
    }
  }

  private removeLegacyLocalStorage(fullKey: string): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.removeItem(fullKey);
    } catch {
      // Ignore restricted storage environments.
    }
  }

  async set(key: string, data: unknown): Promise<void> {
    const fullKey = this.getKey(key);
    // Strip Vue reactive proxies/non-cloneable wrappers cleanly via structured-safe clone if needed.
    let valueToStore: unknown = data;
    try {
      if (typeof structuredClone === 'function') {
        valueToStore = structuredClone(data);
      }
    } catch {
      valueToStore = JSON.parse(JSON.stringify(data));
    }

    const db = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(valueToStore, fullKey);
      req.onerror = () => reject(new Error(req.error?.message ?? 'IndexedDB put failed'));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(new Error(tx.error?.message ?? 'IndexedDB transaction aborted'));
      tx.onerror = () => reject(new Error(tx.error?.message ?? 'IndexedDB transaction failed'));
    });
    // Clean up any legacy copy so stale localStorage entries never resurface.
    this.removeLegacyLocalStorage(fullKey);
  }

  async get<T>(key: string): Promise<T | null> {
    const fullKey = this.getKey(key);
    const db = await this.openDatabase();
    const record = await new Promise<{ found: boolean; value: T | null }>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(fullKey);
      req.onsuccess = () => {
        if (req.result === undefined) {
          resolve({ found: false, value: null });
        } else {
          resolve({ found: true, value: req.result as T });
        }
      };
      req.onerror = () => reject(new Error(req.error?.message ?? 'IndexedDB get failed'));
    });

    if (record.found) return record.value;

    // Seamless one-time lazy migration from legacy localStorage.
    const legacy = this.readLegacyLocalStorage<T>(fullKey);
    if (legacy.found) {
      void this.set(key, legacy.value).catch(() => undefined);
      return legacy.value;
    }
    return null;
  }

  async has(key: string): Promise<boolean> {
    const fullKey = this.getKey(key);
    const db = await this.openDatabase();
    const existsInDb = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getKey(fullKey);
      req.onsuccess = () => resolve(req.result !== undefined);
      req.onerror = () => reject(new Error(req.error?.message ?? 'IndexedDB getKey failed'));
    });
    if (existsInDb) return true;
    return typeof localStorage !== 'undefined' && localStorage.getItem(fullKey) !== null;
  }

  async remove(key: string): Promise<void> {
    const fullKey = this.getKey(key);
    const db = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(fullKey);
      req.onerror = () => reject(new Error(req.error?.message ?? 'IndexedDB delete failed'));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(new Error(tx.error?.message ?? 'IndexedDB delete aborted'));
      tx.onerror = () => reject(new Error(tx.error?.message ?? 'IndexedDB delete failed'));
    });
    this.removeLegacyLocalStorage(fullKey);
  }

  async clear(): Promise<void> {
    const db = await this.openDatabase();
    const allKeys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(new Error(req.error?.message ?? 'IndexedDB getAllKeys failed'));
    });

    const matching = allKeys.filter(
      (key): key is string => typeof key === 'string' && key.startsWith(this.prefix),
    );
    if (matching.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const key of matching) store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(new Error(tx.error?.message ?? 'IndexedDB clear aborted'));
        tx.onerror = () => reject(new Error(tx.error?.message ?? 'IndexedDB clear failed'));
      });
    }

    if (typeof localStorage !== 'undefined') {
      try {
        const legacyKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(this.prefix)) legacyKeys.push(k);
        }
        for (const k of legacyKeys) localStorage.removeItem(k);
      } catch {
        // Ignore restricted environments.
      }
    }
  }

  async keys(): Promise<string[]> {
    const db = await this.openDatabase();
    const dbKeys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(new Error(req.error?.message ?? 'IndexedDB getAllKeys failed'));
    });

    const result = new Set<string>();
    for (const key of dbKeys) {
      if (typeof key === 'string' && key.startsWith(this.prefix)) {
        result.add(key.slice(this.prefix.length));
      }
    }
    if (typeof localStorage !== 'undefined') {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(this.prefix)) {
            result.add(k.slice(this.prefix.length));
          }
        }
      } catch {
        // Ignore restricted environments.
      }
    }
    return [...result];
  }
}
