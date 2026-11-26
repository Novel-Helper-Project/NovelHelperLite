import { afterEach, describe, expect, it } from 'vitest';
import JSON5 from 'json5';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  prepareProjectInitialization, commitProjectInitialization, normalizeProjectInitialization,
  type ProjectInitializationFiles,
} from '../../andrea-novel-helper/src/compat-core/projectInitialization';
import { generateCharacterGalleryJson5, generateMarkdownRoleTemplate } from '../../andrea-novel-helper/src/compat-core/templateGenerators';
import { createNativeProjectInitializationFiles } from '../../andrea-novel-helper/src/wizard/nativeProjectInitialization';

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }); });
const now = new Date('2026-11-21T00:00:00.000Z');
const uuid = '11111111-2222-4333-8444-555555555555';
function files(initial: [string, string][] = []) {
  const contents = new Map(initial);
  const host: ProjectInitializationFiles = {
    read: (file) => Promise.resolve(contents.get(file) ?? null),
    write: (file, content) => { contents.set(file, content); return Promise.resolve(); },
    remove: (file) => { contents.delete(file); return Promise.resolve(); },
    assertCurrent: () => {},
  };
  const prepare = (input: unknown = {}) => prepareProjectInitialization(input, {
    workspaceName: '小说', now, createUuid: () => uuid, read: host.read,
  });
  return { contents, host, prepare };
}

describe('Code-owned workspace initialization', () => {
  it('uses Code templates and writes a repeatable repair plan without changing identity', async () => {
    const book = files();
    const plan = await book.prepare({ projectName: '跨平台小说' });
    expect(book.contents.size).toBe(0);
    expect(plan.changes.get('novel-helper/character-gallery.json5')).toBe(generateCharacterGalleryJson5());
    expect(plan.changes.get('novel-helper/character-gallery.md')).toBe(generateMarkdownRoleTemplate());
    expect(plan.changes.get('anhproject.md')).toContain(uuid);
    await commitProjectInitialization(plan, book.host);
    const after = new Map(book.contents);
    expect((await book.prepare()).changes.size).toBe(0);
    expect(book.contents).toEqual(after);
  });

  it('preserves original markdown, unknown sections, comments, JSON5 fields and custom samples', async () => {
    const markdown = '# 手写标题\r\n## uuid\r\nstable-id\r\n## 自定义\r\n保留我的内容\r\n';
    const json5 = "{ // 原注释\n rolesFile: '资料/已有角色.ojson5', future: { keep: true } }\n";
    const book = files([['anhproject.md', markdown], ['project-config.json5', json5], ['资料/已有角色.md', '已有角色样例']]);
    const plan = await book.prepare({ rolesFile: '忽略的输入/新角色.json5' });
    expect(plan.changes.has('anhproject.md')).toBe(false);
    expect(plan.changes.has('project-config.json5')).toBe(false);
    expect(plan.changes.has('忽略的输入/新角色.md')).toBe(false);
    await commitProjectInitialization(plan, book.host);
    expect(book.contents.get('anhproject.md')).toBe(markdown);
    expect(book.contents.get('project-config.json5')).toBe(json5);
    expect(book.contents.get('资料/已有角色.md')).toBe('已有角色样例');
  });

  it('follows the existing project configuration when supplementing the markdown role template', async () => {
    const book = files([['project-config.json5', "{rolesFile: '资料\\\\作者的角色.ojson5'}"]]);
    expect((await book.prepare()).changes.get('资料/作者的角色.md')).toBe(generateMarkdownRoleTemplate());
  });

  it('quotes custom paths and lookup keys without changing their values', async () => {
    const book = files();
    const plan = await book.prepare({ rolesFile: "资料\\O'Brien角色.ojson5", defaultRoleLookupKeys: ['a"b', "O'Brien", '键\\值'] });
    const config = JSON5.parse<Record<string, unknown>>(plan.changes.get('project-config.json5')!);
    expect(config.rolesFile).toBe("资料/O'Brien角色.ojson5");
    expect(config.defaultRoleLookupKeys).toEqual(['a"b', "O'Brien", '键\\值']);
    expect(plan.changes.has("资料/O'Brien角色.md")).toBe(true);
  });

  it.each(['../outside.json5', '/root.json5', 'C:\\outside.json5', 'bad\npath.json5', 'CON.json5', '资料/../角色.json5'])('rejects nonportable new resource paths before any writes: %s', async (rolesFile) => {
    const book = files();
    await expect(book.prepare({ rolesFile })).rejects.toThrow('无效的项目相对路径');
    expect(book.contents.size).toBe(0);
  });

  it('does not replace the project markdown when a companion sample has the same path', async () => {
    const book = files();
    const plan = await book.prepare({ rolesFile: 'anhproject.json5' });
    expect(plan.changes.get('anhproject.md')).toContain(`## 项目UUID\n${uuid}`);
  });

  it('rejects a broken existing resource configuration without writing a partial project', async () => {
    const book = files([['project-config.json5', '{ broken:']]);
    await expect(book.prepare()).rejects.toThrow();
    expect(book.contents.size).toBe(1);
  });

  it('checks preserved input files again before committing derived files', async () => {
    const book = files([['project-config.json5', "{rolesFile: '旧/角色.json5'}"]]);
    const plan = await book.prepare();
    book.contents.set('project-config.json5', "{rolesFile: '新/角色.json5'}");
    await expect(commitProjectInitialization(plan, book.host)).rejects.toThrow('project-config.json5 已被修改');
    expect(book.contents.size).toBe(1);
  });

  it('rolls back newly created files and existing ignore rules after an ordinary write failure', async () => {
    const original = 'dist/\n.history/\n';
    const book = files([['.gitignore', original]]);
    const plan = await book.prepare({ createStructure: false });
    const write = book.host.write;
    book.host.write = async (file, content) => {
      if (file === '.wcignore') throw new Error('disk full');
      await write(file, content);
    };
    await expect(commitProjectInitialization(plan, book.host)).rejects.toThrow('disk full');
    expect([...book.contents]).toEqual([['.gitignore', original]]);
  });

  it('reports a partially failed write that cannot be safely restored', async () => {
    const book = files();
    const plan = await book.prepare({ createStructure: false });
    book.host.write = (file) => { book.contents.set(file, 'partial data'); return Promise.reject(new Error('disk full')); };
    await expect(commitProjectInitialization(plan, book.host)).rejects.toThrow('以下文件需要检查恢复：anhproject.md');
    expect(book.contents.get('anhproject.md')).toBe('partial data');
  });

  it('rejects dirty editor or retired workspace guards before the first write', async () => {
    const book = files();
    const plan = await book.prepare();
    book.host.assertCurrent = () => { throw new Error('dirty or retired'); };
    await expect(commitProjectInitialization(plan, book.host)).rejects.toThrow('dirty or retired');
    expect(book.contents.size).toBe(0);
  });

  it('restores the captured workspace files when the guard retires after a completed write', async () => {
    const book = files();
    const plan = await book.prepare();
    book.host.assertCurrent = () => { if (book.contents.size) throw new Error('workspace switched'); };
    await expect(commitProjectInitialization(plan, book.host)).rejects.toThrow('workspace switched');
    expect(book.contents.size).toBe(0);
  });

  it('supports choosing no sample resources and removes only the managed ignore lines', async () => {
    const book = files([['.gitignore', 'dist/\nnovel-helper/.anh-fsdb/\n.history/\n'], ['.wcignore', '.vscode/\ncustom/\n']]);
    const plan = await book.prepare({ createStructure: false, writingStatsMode: 'track', ignoreHistory: false, wcIgnoreVscode: false, wcIgnoreOutOfInsights: false });
    expect([...plan.changes.keys()].some(file => file.startsWith('novel-helper/'))).toBe(false);
    await commitProjectInitialization(plan, book.host);
    expect(book.contents.get('.gitignore')).toBe('dist/\n');
    expect(book.contents.get('.wcignore')).toBe('custom/\n');
  });

  it('produces identical bytes through the actual native filesystem adapter', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-init-native-')); folders.push(root);
    const native = createNativeProjectInitializationFiles(root, () => {});
    const book = files();
    const plan = await book.prepare();
    const nativePlan = await prepareProjectInitialization({}, { workspaceName: '小说', now, createUuid: () => uuid, read: native.read });
    expect(nativePlan).toEqual(plan);
    await commitProjectInitialization(nativePlan, native);
    for (const [file, content] of plan.changes) expect(await fs.readFile(path.join(root, file), 'utf8')).toBe(content);
  });

  it('rejects a directory occupying a native target and does not follow directory links', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-init-guard-')); folders.push(root);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-init-outside-')); folders.push(outside);
    const native = createNativeProjectInitializationFiles(root, () => {});
    await fs.mkdir(path.join(root, 'anhproject.md'));
    await expect(native.read('anhproject.md')).rejects.toThrow();
    await fs.symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    await expect(native.write('linked/role.md', 'do not escape')).rejects.toThrow('符号链接');
    expect(await fs.readdir(outside)).toEqual([]);
  });

  it('normalizes original wizard Git flags without performing platform-specific Git operations', () => {
    const payload = normalizeProjectInitialization({ gitUserScope: 'local', gitUserName: ' Writer ', initGitRepo: true }, '小说');
    expect(payload.gitUserScope).toBe('local');
    expect(payload.gitUserName).toBe('Writer');
    expect(payload.initGitRepo).toBe(true);
  });
});
