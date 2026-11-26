import { toRaw } from 'vue';
import type { Directory as CapDirectory } from '@capacitor/filesystem';
import { storage } from './storage';
import Fs, { type FsEntry, type FsPlatform } from './filesystem';

const LAST_WORKSPACE_KEY = 'workspace.last';
const HANDLE_DB_NAME = 'workspace-handle-store';
const HANDLE_STORE_NAME = 'handles';
const HANDLE_RECORD_KEY = 'workspace-last-handle';
const HANDLE_DB_VERSION = 1;

function canUseIndexedDB(): boolean {
    return typeof window !== 'undefined' && 'indexedDB' in window;
}

function openHandleDatabase(): Promise<IDBDatabase | null> {
    if (!canUseIndexedDB()) {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        const request = window.indexedDB.open(HANDLE_DB_NAME, HANDLE_DB_VERSION);

        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
                db.createObjectStore(HANDLE_STORE_NAME);
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => {
            console.warn('IndexedDB 访问被阻塞，无法恢复上次打开的文件夹');
        };
    });
}

async function writeHandle(handle: FileSystemDirectoryHandle | null): Promise<void> {
    if (!canUseIndexedDB()) return;

    try {
        const db = await openHandleDatabase();
        if (!db) return;

        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
            const store = tx.objectStore(HANDLE_STORE_NAME);
            const request = handle ? store.put(handle, HANDLE_RECORD_KEY) : store.delete(HANDLE_RECORD_KEY);

            request.onsuccess = () => resolve();
            request.onerror = () => reject(new Error(request.error?.message ?? 'Database write failed'));

            const close = () => db.close();
            tx.oncomplete = close;
            tx.onabort = close;
            tx.onerror = close;
        });
    } catch (error) {
        console.warn('无法保存文件夹句柄，恢复功能可能受限', error);
    }
}

async function readHandle(): Promise<FileSystemDirectoryHandle | null> {
    if (!canUseIndexedDB()) return null;

    try {
        const db = await openHandleDatabase();
        if (!db) return null;

        return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
            const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
            const store = tx.objectStore(HANDLE_STORE_NAME);
            const request = store.get(HANDLE_RECORD_KEY);

            request.onsuccess = () => resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null);
            request.onerror = () => reject(new Error(request.error?.message ?? 'Database read failed'));

            const close = () => db.close();
            tx.oncomplete = close;
            tx.onabort = close;
            tx.onerror = close;
        });
    } catch (error) {
        console.warn('恢复文件夹句柄失败', error);
        return null;
    }
}

export interface PersistedWorkspaceEntry {
    platform: FsPlatform;
    path: string;
    name: string;
    capDirectory?: CapDirectory;
}

export async function persistLastWorkspace(entry: FsEntry): Promise<void> {
    const payload: PersistedWorkspaceEntry = {
        platform: Fs.getPlatform(),
        path: entry.path ?? entry.name ?? '',
        name: entry.name ?? entry.path ?? 'workspace',
        ...(entry.capDirectory ? { capDirectory: entry.capDirectory } : {}),
    };

    try {
        await storage.set(LAST_WORKSPACE_KEY, payload);
    } catch (error) {
        console.warn('无法保存最近打开的文件夹元数据', error);
    }

    const rawHandle = entry.webHandle ? toRaw(entry.webHandle) : null;
    await writeHandle(rawHandle && rawHandle.kind === 'directory' ? rawHandle : null);
}

export async function loadLastWorkspace() {
    try {
        return await storage.get<PersistedWorkspaceEntry>(LAST_WORKSPACE_KEY);
    } catch (error) {
        console.warn('读取最近文件夹信息失败', error);
        return null;
    }
}

export async function getPersistedDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
    return readHandle();
}

export async function clearPersistedWorkspace(): Promise<void> {
    try {
        await storage.remove(LAST_WORKSPACE_KEY);
    } catch (error) {
        console.warn('清除最近文件夹信息失败', error);
    }
    await writeHandle(null);
}

type LocalWorkspaceIdentity = { id: string; handle: FileSystemDirectoryHandle };
let identityQueue: Promise<unknown> = Promise.resolve();
const sessionIdentities: LocalWorkspaceIdentity[] = [];

/** Recover the actual directory capability, never infer a browser folder from its display name. */
export async function getWorkspaceIdentityHandle(id: string): Promise<FileSystemDirectoryHandle | null> {
    const local = sessionIdentities.find(item => item.id === id);
    if (local) return local.handle;
    const db = await openHandleDatabase();
    if (!db) return null;
    try {
        const saved = await new Promise<LocalWorkspaceIdentity[]>((resolve, reject) => {
            const request = db.transaction(HANDLE_STORE_NAME, 'readonly').objectStore(HANDLE_STORE_NAME).get('workspace-identities');
            request.onsuccess = () => resolve((request.result as LocalWorkspaceIdentity[] | undefined) ?? []);
            request.onerror = () => reject(new Error('无法读取工作区目录授权'));
        });
        return saved.find(item => item.id === id)?.handle ?? null;
    } finally { db.close(); }
}

/** Device UI identity: different browser folders can have exactly the same name. */
export function getLocalWorkspaceIdentity(entry: FsEntry): Promise<string> {
    const resolve = async (): Promise<string> => {
        const rawHandle = entry.webHandle ? toRaw(entry.webHandle) : null;
        if (!rawHandle || rawHandle.kind !== 'directory') {
            return `local:${entry.capDirectory ?? 'node'}:${entry.path ?? entry.name}`;
        }
        const handle = rawHandle;
        const db = await openHandleDatabase();
        try {
            const saved = db ? await new Promise<LocalWorkspaceIdentity[]>((resolve, reject) => {
                const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
                const request = tx.objectStore(HANDLE_STORE_NAME).get('workspace-identities');
                request.onsuccess = () => resolve((request.result as LocalWorkspaceIdentity[] | undefined) ?? []);
                request.onerror = () => reject(new Error(request.error?.message ?? '无法读取本设备工作区标识'));
            }) : [];
            for (const item of [...sessionIdentities, ...saved]) {
                try {
                    if (await handle.isSameEntry(item.handle)) return item.id;
                } catch { /* An old, revoked handle must not block a different workspace. */ }
            }
            const item = { id: `${db ? 'web' : 'session'}:${crypto.randomUUID()}`, handle };
            sessionIdentities.push(item);
            if (db) await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
                tx.objectStore(HANDLE_STORE_NAME).put([...saved, item], 'workspace-identities');
                tx.oncomplete = () => resolve();
                tx.onabort = tx.onerror = () => reject(new Error('无法保存本设备工作区标识'));
            });
            return item.id;
        } finally { db?.close(); }
    };
    const next = identityQueue.then(resolve, resolve);
    identityQueue = next.then(() => undefined, () => undefined);
    return next;
}
