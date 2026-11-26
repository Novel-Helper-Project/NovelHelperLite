declare module 'wa-sqlite/dist/wa-sqlite.mjs' {
  export default function SQLiteESMFactory(options?: {
    locateFile?: (path: string, prefix?: string) => string;
    wasmBinary?: Uint8Array;
  }): Promise<unknown>;
}

declare module 'wa-sqlite/dist/wa-sqlite.wasm?url' {
  const url: string;
  export default url;
}

declare module 'wa-sqlite/src/sqlite-api.js' {
  export * from 'wa-sqlite';
}

declare module 'wa-sqlite/src/VFS.js' {
  export const SQLITE_OK: number;
  export const SQLITE_IOERR: number;
  export const SQLITE_IOERR_SHORT_READ: number;
  export const SQLITE_CANTOPEN: number;
  export const SQLITE_NOTFOUND: number;
  export const SQLITE_OPEN_READONLY: number;
  export const SQLITE_OPEN_READWRITE: number;
  export const SQLITE_OPEN_CREATE: number;
  export const SQLITE_OPEN_DELETEONCLOSE: number;

  export class Base {
    mxPathName: number;
    xClose(fileId: number): number;
    xRead(fileId: number, pData: Uint8Array, iOffset: number): number;
    xWrite(fileId: number, pData: Uint8Array, iOffset: number): number;
    xTruncate(fileId: number, iSize: number): number;
    xSync(fileId: number, flags: number): number;
    xFileSize(fileId: number, pSize64: DataView): number;
    xLock(fileId: number, flags: number): number;
    xUnlock(fileId: number, flags: number): number;
    xCheckReservedLock(fileId: number, pResOut: DataView): number;
    xFileControl(fileId: number, op: number, pArg: DataView): number;
    xSectorSize(fileId: number): number;
    xDeviceCharacteristics(fileId: number): number;
    xOpen(name: string | null, fileId: number, flags: number, pOutFlags: DataView): number;
    xDelete(name: string, syncDir: number): number;
    xAccess(name: string, flags: number, pResOut: DataView): number;
  }
}
