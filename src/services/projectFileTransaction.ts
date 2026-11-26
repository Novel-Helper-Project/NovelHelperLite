import Fs, { type FsEntry } from './filesystem';
import { readProjectText, resolveProjectEntry, writeProjectText } from './projectCompatibility';

export class ProjectTextTransaction {
  readonly baseline = new Map<string, string | null>();
  constructor(
    readonly root: FsEntry,
    private readonly assertCurrent: () => void = () => {},
  ) {}
  async read(path: string): Promise<string | null> {
    if (!this.baseline.has(path)) this.baseline.set(path, await readProjectText(this.root, path));
    return this.baseline.get(path) ?? null;
  }
  async check(): Promise<void> {
    for (const [path, before] of this.baseline) {
      if ((await readProjectText(this.root, path)) !== before)
        throw new Error(`${path} 已被其他程序修改，请刷新后重试`);
    }
  }
  /** Roll back completed writes on ordinary I/O failure. Not crash-atomic across files. */
  async commit(changes: ReadonlyMap<string, string | null>): Promise<void> {
    for (const path of changes.keys()) await this.read(path);
    await this.check();
    const written: string[] = [];
    try {
      for (const [path, content] of changes) {
        this.assertCurrent();
        if (content === this.baseline.get(path)) continue;
        if ((await readProjectText(this.root, path)) !== this.baseline.get(path))
          throw new Error(`${path} 已被其他程序修改`);
        this.assertCurrent();
        // Include a partially failed write in recovery.
        written.push(path);
        if (content === null) {
          const entry = await resolveProjectEntry(this.root, path);
          const parent = path.includes('/') ? await resolveProjectEntry(this.root, path.slice(0, path.lastIndexOf('/'))) : this.root;
          if (entry && parent) await Fs.remove(entry, parent);
        } else await writeProjectText(this.root, path, content, { assertCurrent: this.assertCurrent });
        this.assertCurrent();
      }
    } catch (error) {
      const failures: string[] = [];
      for (const path of written.reverse()) {
        try {
          const current = await readProjectText(this.root, path);
          if (current !== changes.get(path) && current !== this.baseline.get(path)) {
            failures.push(path);
            continue;
          }
          const before = this.baseline.get(path);
          if (before != null) await writeProjectText(this.root, path, before);
          else {
            const entry = await resolveProjectEntry(this.root, path);
            const parent = path.includes('/')
              ? await resolveProjectEntry(this.root, path.slice(0, path.lastIndexOf('/')))
              : this.root;
            if (entry && parent) await Fs.remove(entry, parent);
          }
        } catch {
          failures.push(path);
        }
      }
      if (failures.length)
        throw new Error(`写入失败，以下文件需要检查恢复：${failures.join('、')}；${String(error)}`);
      throw error;
    }
  }
}
