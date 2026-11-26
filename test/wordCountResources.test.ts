import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectExternalResourceMarker,
  scanWordCountResources,
  scanWordCountResourcesSync,
  type WordCountResourceScan,
} from '@anh/compat-core';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'anh-resource-scan-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});
function write(name: string) {
  const target = path.join(root, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, '[]');
}
function host(): WordCountResourceScan {
  return {
    root,
    join: (directory, name) => path.join(directory, name),
    check() {},
    isMarker: (name) => detectExternalResourceMarker(name),
  };
}
describe.each(['sync', 'async'] as const)('shared %s Code marker traversal', (mode) => {
  const scan = (config: WordCountResourceScan) =>
    mode === 'sync'
      ? Promise.resolve().then(() =>
          scanWordCountResourcesSync({
            ...config,
            readDirectory: (directory) => fs.readdirSync(directory, { withFileTypes: true }),
          }),
        )
      : scanWordCountResources({
          ...config,
          readDirectory: (directory) => fs.promises.readdir(directory, { withFileTypes: true }),
        });
  it('keeps original extensions, hidden/excluded policy, nested ancestors and sorted examples', async () => {
    for (const name of [
      'a/人物.ojson5',
      'b/c/关系.RJSON5',
      'b/character-gallery.md',
      '人物.txt',
      'a/.秘密.ojson5',
      '.hidden/人物.ojson5',
      'node_modules/人物.ojson5',
      'dist/人物.ojson5',
      'build/人物.ojson5',
      'out/人物.ojson5',
      '.anh-fsdb/人物.ojson5',
      '.vscode/人物.ojson5',
      'ignored/人物.toml',
      'ignored/人物.csv',
      '普通.txt',
      '普通.md',
    ])
      write(name);
    const result = await scan(host());
    expect(result.scannedFiles).toBe(4);
    expect(result.markerFiles).toEqual(
      ['a/人物.ojson5', 'b/character-gallery.md', 'b/c/关系.RJSON5', '人物.txt']
        .map((name) => path.join(root, name))
        .sort(),
    );
    expect([...result.resourceFolders].sort()).toEqual(
      [root, path.join(root, 'a'), path.join(root, 'b'), path.join(root, 'b/c')].sort(),
    );
  });
  it('delegates marker keyword and Markdown switches to original detection', async () => {
    for (const name of ['character-gallery.md', '灵感.txt', '人物.txt', '直接.ojson5']) write(name);
    const result = await scan({
      ...host(),
      isMarker: (name) => detectExternalResourceMarker(name, ['灵感'], false),
    });
    expect(result.markerFiles).toEqual(
      ['灵感.txt', '直接.ojson5'].map((name) => path.join(root, name)).sort(),
    );
  });
  it('propagates read failures and stops cancelled traversals', async () => {
    await expect(scan({ ...host(), root: path.join(root, 'missing') })).rejects.toThrow();
    write('nested/人物.ojson5');
    let checks = 0;
    await expect(
      scan({
        ...host(),
        check() {
          if (++checks === 3) throw new Error('retired');
        },
      }),
    ).rejects.toThrow('retired');
    expect(checks).toBe(3);
  });
  it('skips symbolic directories and marker files, including cycles', async () => {
    write('real/人物.ojson5');
    fs.symlinkSync(
      path.join(root, 'real'),
      path.join(root, 'alias'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    fs.symlinkSync(
      root,
      path.join(root, 'real/back'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const result = await scan(host());
    expect(result.markerFiles).toEqual([path.join(root, 'real/人物.ojson5')]);
  });
});
it('rejects non-file/symlink/unsafe synthetic entries without joining or visiting them', async () => {
  const result = await scanWordCountResources({
    ...host(),
    readDirectory: () =>
      Promise.resolve([
        { name: '../escape.ojson5', isDirectory: () => false },
        { name: 'linked.ojson5', isDirectory: () => false, isSymbolicLink: () => true },
        { name: 'socket.ojson5', isDirectory: () => false, isFile: () => false },
      ]),
  });
  expect(result.markerFiles).toEqual([]);
});
