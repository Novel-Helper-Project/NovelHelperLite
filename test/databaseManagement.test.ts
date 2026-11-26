import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createPinia, setActivePinia } from 'pinia';
import { createTrackedMetadata } from '@anh/compat-core';
const documents = vi.hoisted(() => [] as { uri: { scheme: string }; fileName: string; isDirty: boolean }[]);
vi.mock('../src/services/codeApi', () => ({ workspace: { textDocuments: documents } }));
vi.mock('../src/services/filesystem/platform', () => ({ getPlatform: () => 'node' }));
vi.mock('../src/services/storage', () => ({ storage: { get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve() } }));
vi.mock('../src/services/workspaceState', () => ({ readWorkspaceState: () => Promise.resolve(null), saveWorkspaceState: () => Promise.resolve() }));
import { useWorkspaceStore } from '../src/stores/workspace';
import { codeConfiguration } from '../src/services/codeConfiguration';
import { updateTrackingDatabase, TRACKING_DIR } from '../src/services/trackingDatabase';
import { writeProjectText, readProjectText } from '../src/services/projectCompatibility';
import { createAnhDatabaseManagementHost } from '../src/anh/databaseManagement';
import type { FsEntry } from '../src/services/filesystem';
let root: FsEntry;
beforeEach(async () => {
  documents.length = 0; setActivePinia(createPinia()); vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  const store = useWorkspaceStore(), directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-db-host-'));
  store.state.workspaceId = directory; store.state.openFiles = []; store.setRootEntry({ kind: 'directory', path: directory, name: 'book' }); root = store.state.rootEntry!;
  await writeProjectText(root, '.vscode/settings.json', '{"AndreaNovelHelper.database.backend":"json"}'); await codeConfiguration.setRoot(root);
  await updateTrackingDatabase(root, snapshot => {
    snapshot.files.ab = { ...createTrackedMetadata({ uuid: 'ab', filePath: 'chapter.md', size: 1, mtime: 1, hash: 'original' }) };
    snapshot.pathMappings['chapter.md'] = 'ab';
  });
});
afterEach(async () => { await codeConfiguration.setRoot(null); useWorkspaceStore().state.openFiles = []; vi.restoreAllMocks(); vi.unstubAllGlobals(); await fs.rm(root.path!, { recursive: true, force: true }); });
it('rejects unsaved settings and database documents even with a clean store copy', async () => {
  const host = createAnhDatabaseManagementHost()!, source = await host.inspect(), target = await host.inspect('sqlite');
  for (const filename of ['.vscode/settings.json', `${TRACKING_DIR}/index.json`]) {
    documents.push({ uri: { scheme: 'file' }, fileName: '/' + root.path!.replace(/\\/g, '/') + '/' + filename, isDirty: true });
    await expect(host.migrate(source, target, true)).rejects.toThrow('未保存'); documents.length = 0;
  }
  expect(await readProjectText(root, '.vscode/settings.json')).toBe(source.settings);
});
it('refreshes clean settings buffers and the Code configuration after switching', async () => {
  const store = useWorkspaceStore(), filename = path.join(root.path!, '.vscode/settings.json'), content = (await readProjectText(root, '.vscode/settings.json'))!;
  store.state.openFiles.push({ uid: 971, name: 'settings.json', path: filename, content, savedContent: content, workspaceRoot: root } as typeof store.state.openFiles[number]);
  const host = createAnhDatabaseManagementHost()!; await host.migrate(await host.inspect(), await host.inspect('sqlite'), true);
  expect(codeConfiguration.getConfiguration('AndreaNovelHelper.database', { root }).get('backend')).toBe('sqlite');
  expect(store.state.openFiles[0]?.content).toContain('sqlite'); expect(store.state.openFiles[0]?.savedContent).toContain('sqlite');
});
it('rejects a captured operation after workspace changes or extension unload', async () => {
  let alive = true; const host = createAnhDatabaseManagementHost(() => alive)!, source = await host.inspect(), target = await host.inspect('sqlite');
  alive = false; await expect(host.migrate(source, target, true)).rejects.toThrow('已卸载');
  alive = true; useWorkspaceStore().state.workspaceId += '-changed'; await expect(host.inspect()).rejects.toThrow('已切换');
  expect(await readProjectText(root, '.vscode/settings.json')).toBe(source.settings);
});
