import { expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNativeProjectGit, runNativeProjectGit } from '../../andrea-novel-helper/src/wizard/nativeProjectGit';

it('refuses native wizard auto-staging of an actual Git conflict without changing index, HEAD or worktree', async () => {
  const root = await mkdtemp(join(tmpdir(), 'anh-native-git-conflict-'));
  const run = (args: string[]) => runNativeProjectGit(args, root);
  const checked = async (args: string[]) => { const result = await run(args); expect(result.code, result.stderr).toBe(0); return result.stdout; };
  try {
    await checked(['init', '-b', 'main']);
    const setup = createNativeProjectGit(root, () => {});
    await setup.configureIdentity('Writer', 'writer@example.com', 'local');
    const commit = async (text: string) => {
      await writeFile(join(root, 'chapter.md'), text);
      await checked(['add', '.']); await checked(['commit', '-m', text]);
    };
    await commit('base\n'); await checked(['branch', 'phone']);
    await commit('desktop\n'); await checked(['checkout', 'phone']);
    await commit('phone\n'); await checked(['checkout', 'main']);
    expect((await run(['merge', 'phone'])).code).toBe(1);
    const index = await readFile(join(root, '.git/index'));
    const head = await checked(['rev-parse', 'HEAD']);
    const content = await readFile(join(root, 'chapter.md'));
    await expect(setup.initialCommit()).rejects.toThrow('存在 Git 冲突');
    expect(await readFile(join(root, '.git/index'))).toEqual(index);
    expect(await checked(['rev-parse', 'HEAD'])).toBe(head);
    expect(await readFile(join(root, 'chapter.md'))).toEqual(content);
    expect(await checked(['ls-files', '--unmerged'])).toContain('chapter.md');
  } finally { await rm(root, { recursive: true, force: true }); }
});
