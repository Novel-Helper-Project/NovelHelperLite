import {
  GIT_SHADOW_CONFIG_PATH,
  parseGitShadowConfigText,
  serializeGitShadowConfig,
  type GitShadowConfigDocument,
} from '@anh/compat-core';

const IDB_NAME = 'anh-lite-git-shadow-config-v1';
const IDB_STORE = 'configs';

function openShadowDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readIndexedDbShadowGitConfig(key: string): Promise<GitShadowConfigDocument | null> {
  const db = await openShadowDb();
  if (!db) return null;
  try {
    const raw = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return typeof raw === 'string' ? parseGitShadowConfigText(raw) : null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function writeIndexedDbShadowGitConfig(key: string, doc: GitShadowConfigDocument): Promise<void> {
  const db = await openShadowDb();
  if (!db) return;
  try {
    const payload = serializeGitShadowConfig(doc);
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Best-effort browser persistence.
  } finally {
    db.close();
  }
}

export async function deleteIndexedDbShadowGitConfig(key: string): Promise<void> {
  const db = await openShadowDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore cleanup errors.
  } finally {
    db.close();
  }
}

/**
 * Reads the allowlisted Git shadow config stored in `novel-helper/.anh-fsdb/git-config.json`.
 */
export async function readWorkspaceShadowGitConfig(
  root: FileSystemDirectoryHandle,
): Promise<GitShadowConfigDocument | null> {
  try {
    const parts = GIT_SHADOW_CONFIG_PATH.split('/');
    const fileName = parts.pop();
    if (!fileName) return null;
    let dir = root;
    for (const segment of parts) {
      dir = await dir.getDirectoryHandle(segment);
    }
    const fh = await dir.getFileHandle(fileName);
    const file = await fh.getFile();
    return parseGitShadowConfigText(await file.text());
  } catch {
    return null;
  }
}

/**
 * Persists allowlisted Git shadow config into `novel-helper/.anh-fsdb/git-config.json`
 * ONLY when the workspace already contains a `novel-helper/` directory (so bare non-ANH
 * folders are never polluted with untracked files).
 */
export async function writeWorkspaceShadowGitConfig(
  root: FileSystemDirectoryHandle,
  doc: GitShadowConfigDocument,
): Promise<boolean> {
  try {
    const novelHelperDir = await root.getDirectoryHandle('novel-helper');
    const fsdbDir = await novelHelperDir.getDirectoryHandle('.anh-fsdb', { create: true });
    const fh = await fsdbDir.getFileHandle('git-config.json', { create: true });
    const writable = await fh.createWritable();
    await writable.write(serializeGitShadowConfig(doc));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}
