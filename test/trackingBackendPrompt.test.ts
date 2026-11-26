import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FsEntry } from '../src/services/filesystem';
import {
  AmbiguousTrackingBackendError,
  detectTrackingFormat,
  isAmbiguousTrackingBackendError,
  onAmbiguousTrackingBackend,
  pinTrackingBackend,
  readTrackingBackendSummary,
} from '../src/services/trackingDatabase';

const tempDirs: string[] = [];

function createTempWorkspace(): { root: FsEntry; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'anh-dual-db-'));
  tempDirs.push(dir);
  mkdirSync(join(dir, 'novel-helper', '.anh-fsdb'), { recursive: true });
  writeFileSync(join(dir, 'novel-helper', '.anh-fsdb', 'tracking.db'), Buffer.from('sqlite-placeholder'));
  writeFileSync(join(dir, 'novel-helper', '.anh-fsdb', 'index.json'), JSON.stringify({ version: '1.0.0', entries: [] }));
  return { root: { kind: 'directory', name: 'book', path: dir }, dir };
}

afterEach(() => {
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ambiguous JSON + SQLite tracking backend detection and pinning', () => {
  it('throws AmbiguousTrackingBackendError, notifies listener, and pins user choice while preserving JSONC comments', async () => {
    const { root, dir } = createTempWorkspace();
    mkdirSync(join(dir, '.vscode'), { recursive: true });
    writeFileSync(
      join(dir, '.vscode', 'settings.json'),
      `{\n  // Keep user comment\n  "editor.fontSize": 16\n}\n`,
    );

    const notified = vi.fn();
    const unsub = onAmbiguousTrackingBackend(notified);
    try {
      let caught: unknown;
      try {
        await detectTrackingFormat(root);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AmbiguousTrackingBackendError);
      expect(isAmbiguousTrackingBackendError(caught)).toBe(true);
      expect(notified).toHaveBeenCalledWith(root);

      const summary = await readTrackingBackendSummary(root);
      expect(summary.sqlite.exists).toBe(true);
      expect(summary.json.exists).toBe(true);

      await pinTrackingBackend(root, 'sqlite');
      const updatedSettings = readFileSync(join(dir, '.vscode', 'settings.json'), 'utf8');
      expect(updatedSettings).toContain('// Keep user comment');
      expect(updatedSettings).toContain('"editor.fontSize": 16');
      expect(updatedSettings).toContain('"AndreaNovelHelper.database.backend": "sqlite"');

      await expect(detectTrackingFormat(root)).resolves.toBe('sqlite');
    } finally {
      unsub();
    }
  });

  it('creates .vscode/settings.json cleanly when missing and resolves to json when selected', async () => {
    const { root, dir } = createTempWorkspace();
    await pinTrackingBackend(root, 'json');
    const updatedSettings = readFileSync(join(dir, '.vscode', 'settings.json'), 'utf8');
    expect(updatedSettings).toContain('"AndreaNovelHelper.database.backend": "json"');
    await expect(detectTrackingFormat(root)).resolves.toBe('json');
  });
});
