import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FsEntry } from '../src/services/filesystem/types';

type MemoryNode = { kind: 'file'; content: string } | { kind: 'directory' };

const memory = vi.hoisted(() => ({ nodes: new Map<string, MemoryNode>() }));

function clean(path: string): string {
  return path.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

function join(base: string | undefined, name: string): string {
  return clean(base ? `${base}/${name}` : name);
}

vi.mock('src/services/filesystem', () => {
  const service = {
    list(dir: FsEntry): Promise<FsEntry[]> {
      const base = clean(dir.path || '');
      const prefix = base ? `${base}/` : '';
      const names = new Map<string, MemoryNode['kind']>();
      for (const [path, node] of memory.nodes) {
        if (!path.startsWith(prefix) || path === base) continue;
        const rest = path.slice(prefix.length);
        const name = rest.split('/')[0];
        if (!name) continue;
        names.set(name, rest.includes('/') ? 'directory' : node.kind);
      }
      return Promise.resolve([...names].map(([name, kind]) => ({ kind, name, path: join(base, name) })));
    },
    readText(entry: FsEntry): Promise<string> {
      const node = memory.nodes.get(clean(entry.path || ''));
      if (!node || node.kind !== 'file') return Promise.reject(new Error('not found'));
      return Promise.resolve(node.content);
    },
    writeText(dir: FsEntry, name: string, content: string): Promise<FsEntry> {
      const path = join(dir.path, name);
      memory.nodes.set(path, { kind: 'file', content });
      return Promise.resolve({ kind: 'file', name, path });
    },
    mkdir(dir: FsEntry, name: string): Promise<FsEntry> {
      const path = join(dir.path, name);
      memory.nodes.set(path, { kind: 'directory' });
      return Promise.resolve({ kind: 'directory', name, path });
    },
  };
  return { default: service };
});

import {
  DEFAULT_LIBRARY_TARGETS,
  getCodeProjectStatus,
  initializeCodeProject,
  parseAnhProject,
  parseProjectJson5,
  renderAnhProject,
  renderProjectJson5,
  setIgnoreLine,
} from '../src/services/projectCompatibility';

const root: FsEntry = { kind: 'directory', name: 'fixture-book', path: 'fixture-book' };

describe('Code project compatibility', () => {
  beforeEach(() => {
    memory.nodes.clear();
    memory.nodes.set('fixture-book', { kind: 'directory' });
  });

  it('reads Code markdown aliases and preserves stable fields on round trip', () => {
    const source = `# 旧标题
## name
测试小说
## author
Andrea
## 项目标识
11111111-2222-4333-8444-555555555555
## tags
小说, 悬疑
## 角色关键词
cast, 人物表
## created
2025-01-02T03:04:05.000Z
## updated
2025-02-03T04:05:06.000Z`;
    const parsed = parseAnhProject(source);
    expect(parsed.name).toBe('测试小说');
    expect(parsed.uuid).toBe('11111111-2222-4333-8444-555555555555');
    expect(parsed.tags).toEqual(['小说', '悬疑']);
    expect(parsed.characterFileKeywords).toEqual(['cast', '人物表']);

    const reparsed = parseAnhProject(renderAnhProject(parsed));
    expect(reparsed.uuid).toBe(parsed.uuid);
    expect(reparsed.createdAt.toISOString()).toBe('2025-01-02T03:04:05.000Z');
  });

  it('keeps unknown project JSON5 fields when rendering', () => {
    const parsed = parseProjectJson5(`{
      rolesFile: 'custom/roles.ojson5',
      defaultRoleLookupKeys: ['lookupKeys_jp'],
      extendedLookupKeyPrefixes: 'refkeys, tagkeys',
      futureOption: { enabled: true },
    }`);
    expect(parsed.rolesFile).toBe('custom/roles.ojson5');
    expect(parsed.extendedLookupKeyPrefixes).toEqual(['refkeys', 'tagkeys']);
    expect(parsed.extra.futureOption).toEqual({ enabled: true });
    expect(parseProjectJson5(renderProjectJson5(parsed)).extra.futureOption).toEqual({ enabled: true });
  });

  it('updates ignore lines without dropping existing rules', () => {
    const enabled = setIgnoreLine('dist/\n.history/\n', '.history/', true);
    expect(enabled).toBe('dist/\n.history/\n');
    expect(setIgnoreLine(enabled, '.history/', true)).toBe(enabled);
    expect(setIgnoreLine(enabled, '.history/', false)).toBe('dist/\n');
  });

  it('creates a workspace accepted by the Code initialization contract', async () => {
    const status = await initializeCodeProject(root, {
      projectName: '跨平台小说',
      projectAuthor: '测试作者',
      createStructure: true,
    });

    expect(status.initialized).toBe(true);
    expect(status.missing).toEqual([]);
    expect(status.project?.name).toBe('跨平台小说');
    expect(memory.nodes.has(`fixture-book/${DEFAULT_LIBRARY_TARGETS.rolesFile}`)).toBe(true);
    expect(memory.nodes.get('fixture-book/.gitignore')).toEqual({
      kind: 'file',
      content: 'novel-helper/.anh-fsdb/\n.history/\n',
    });
    expect((await getCodeProjectStatus(root)).initialized).toBe(true);
  });

  it('does not overwrite an existing project-config.json5', async () => {
    const custom = `{ rolesFile: 'custom/roles.json5', futureOption: 42 }\n`;
    memory.nodes.set('fixture-book/project-config.json5', { kind: 'file', content: custom });
    await initializeCodeProject(root, { projectName: '保留配置', createStructure: true });
    expect(memory.nodes.get('fixture-book/project-config.json5')).toEqual({
      kind: 'file',
      content: custom,
    });
  });
});
