import { describe, expect, it, vi } from 'vitest';
import { Directory } from '@capacitor/filesystem';
vi.mock('src/services/storage', () => ({ storage: {} }));
vi.mock('src/services/filesystem', () => ({ default: {} }));
import { getLocalWorkspaceIdentity } from '../src/services/workspacePersistence';

describe('device note workspace identity', () => {
  it('keeps two browser folders with identical names separate and recognizes a reselected handle', async () => {
    const handle = (identity: string) =>
      ({
        kind: 'directory' as const,
        name: 'book',
        identity,
        isSameEntry: async (other: { identity: string }) => identity === other.identity,
      }) as unknown as FileSystemDirectoryHandle;
    const root = (identity: string) => ({
      kind: 'directory' as const,
      name: 'book',
      path: 'book',
      webHandle: handle(identity),
    });
    const a = await getLocalWorkspaceIdentity(root('a'));
    const b = await getLocalWorkspaceIdentity(root('b'));
    expect(a).not.toBe(b);
    expect(await getLocalWorkspaceIdentity(root('a'))).toBe(a);
  });

  it('separates Android bases even when their relative workspace paths are equal', async () => {
    const root = { kind: 'directory' as const, name: 'book', path: 'book' };
    const a = await getLocalWorkspaceIdentity({ ...root, capDirectory: Directory.External });
    const b = await getLocalWorkspaceIdentity({ ...root, capDirectory: Directory.ExternalStorage });
    expect(a).not.toBe(b);
    expect(await getLocalWorkspaceIdentity({ ...root, capDirectory: Directory.External })).toBe(a);
  });
});
