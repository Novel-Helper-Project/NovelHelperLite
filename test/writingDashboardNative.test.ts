/* eslint-disable @typescript-eslint/require-await -- Native filesystem mocks keep the vscode promise boundary. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Uri } from 'vscode';
import type { DashboardModelHost } from '../../andrea-novel-helper/src/Provider/view/portableWritingDashboardModel';
// Native dependency graph is executed under mocks, not included in Lite's browser type graph.
const nativeSource = '../../andrea-novel-helper/src/Provider/view/nativeWritingDashboardHost.ts';
const { createNativeDashboardModelHost } = await import(nativeSource) as { createNativeDashboardModelHost: (guard: () => void) => DashboardModelHost };
import { createDashboardModel } from '../../andrea-novel-helper/src/Provider/view/portableWritingDashboardModel';

const control = vi.hoisted(() => ({ root: '', dirty: '', afterMkdir: undefined as (() => void) | undefined, failWrite: '' }));
vi.mock('../../andrea-novel-helper/src/activate', () => ({ roles: [] }));
vi.mock('../../andrea-novel-helper/src/projectConfig/projectConfigManager', () => ({ ProjectConfigManager: class { async readConfig() { return {}; } } }));
vi.mock('../../andrea-novel-helper/src/utils/tracker/globalFileTracking', () => ({ getAllTrackedFilesAsync: async () => [], getAllWritingStatsAsync: async () => [], getTrackingStatsAsync: async () => ({ totalFiles: 0 }), getWritingProjectSummaryAsync: async () => ({ ready: false }), getWritingProjectOverviewAsync: async () => ({ ready: false }) }));
vi.mock('vscode', async () => {
  const { URI } = await import('monaco-editor/esm/vs/base/common/uri.js');
  const missing = (error: unknown): never => { if ((error as { code: string }).code === 'ENOENT') throw Object.assign(new Error('missing'), { code: 'FileNotFound' }); throw error; };
  return { Uri: URI, FileType: { File: 1, Directory: 2 }, workspace: {
    get workspaceFolders() { return [{ uri: URI.file(control.root) }]; },
    get textDocuments() { return control.dirty ? [{ uri: URI.file(join(control.root, control.dirty)), isDirty: true }] : []; },
    fs: {
      async readFile(uri: Uri) { try { return new Uint8Array(await readFile(uri.fsPath)); } catch (error) { return missing(error); } },
      async writeFile(uri: Uri, text: Uint8Array) { if (uri.fsPath.endsWith(control.failWrite) && control.failWrite) { control.failWrite = ''; throw new Error('disk failure'); } await writeFile(uri.fsPath, text); },
      async createDirectory(uri: Uri) { await mkdir(uri.fsPath, { recursive: true }); control.afterMkdir?.(); },
      async stat(uri: Uri) { try { return await stat(uri.fsPath); } catch (error) { return missing(error); } },
      async readDirectory(uri: Uri) { try { return (await readdir(uri.fsPath, { withFileTypes: true })).map(entry => [entry.name, entry.isFile() ? 1 : 2]); } catch (error) { return missing(error); } },
      async delete(uri: Uri) { await rm(uri.fsPath); },
    },
  } };
});
beforeEach(async () => { control.root = await mkdtemp(join(tmpdir(), 'anh-native-dashboard-')); control.dirty = ''; control.failWrite = ''; control.afterMkdir = undefined; });
afterEach(async () => { await rm(control.root, { recursive: true, force: true }); });
const dashboard = 'novel-helper/dashboard', tasks = `${dashboard}/tasks.json5`, plan = `${dashboard}/plan/plan.md`;
describe('native Code dashboard with real workspace files', () => {
  it('retains original files and unknown layout fields through the shared controller model', async () => {
    await mkdir(join(control.root, dashboard), { recursive: true }); await writeFile(join(control.root, tasks), '// native source\n[{id:"a",title:"电脑",future:0xF}]');
    const model = createDashboardModel(createNativeDashboardModelHost(() => {})), state = await model.load();
    await model.save({ ...state, tasks: [{ ...(state.tasks as Record<string, unknown>[])[0], title: '手机' }] }, ['tasks']);
    const text = await readFile(join(control.root, tasks), 'utf8'); expect(text).toContain('// native source'); expect(text).toContain('future:0xF'); expect(text).toContain('手机');
  });
  it('checks dirty native documents after directory creation and before actual bytes are written', async () => {
    const model = createDashboardModel(createNativeDashboardModelHost(() => {})), state = await model.load();
    control.afterMkdir = () => { control.dirty = plan; };
    await expect(model.save({ ...state, planMarkdown: 'must not write' }, ['planMarkdown'])).rejects.toThrow('未保存');
    expect(await readFile(join(control.root, plan), 'utf8')).toBe(state.planMarkdown);
  });
  it('rechecks retirement after awaiting native mkdir and recovers against the captured root', async () => {
    let retired = false; const model = createDashboardModel(createNativeDashboardModelHost(() => { if (retired) throw new Error('retired'); })), state = await model.load();
    control.afterMkdir = () => { retired = true; };
    await expect(model.save({ ...state, planMarkdown: 'late' }, ['planMarkdown'])).rejects.toThrow('retired'); expect(await readFile(join(control.root, plan), 'utf8')).toBe(state.planMarkdown);
  });
  it('rolls back the earlier task write when the following plan write fails', async () => {
    await mkdir(join(control.root, dashboard), { recursive: true }); await writeFile(join(control.root, tasks), '[{id:"a",title:"original"}]');
    const model = createDashboardModel(createNativeDashboardModelHost(() => {})), state = await model.load(), before = await readFile(join(control.root, tasks), 'utf8');
    control.failWrite = 'plan.md'; await expect(model.save({ ...state, tasks: [], planMarkdown: 'late' }, ['tasks', 'planMarkdown'])).rejects.toThrow('disk failure');
    expect(await readFile(join(control.root, tasks), 'utf8')).toBe(before); expect(await readFile(join(control.root, plan), 'utf8')).toBe(state.planMarkdown);
  });
});
