/** ANH explorer policy; Lite Editor only sees a generic ordering contribution. */
import {
  sortItems,
  compareManualOrder,
  orderPathKey,
  Disposable,
  type WordCountOrderModel,
} from '@anh/compat-core';
import { watch } from 'vue';
import { Notify } from 'quasar';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { registerExplorerOrder } from 'src/services/explorerOrder';
import { workspaceRelativePath } from 'src/services/workspacePaths';
import { useWorkspaceStore } from 'src/stores/workspace';
import {
  isAmbiguousTrackingBackendError,
  readTrackingDatabase,
} from 'src/services/trackingDatabase';
import { promptAmbiguousTrackingBackend } from 'src/services/trackingBackendPrompt';
import { withWorkspaceMutation } from 'src/services/workspaceMutation';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { orderAbsolute, readOrderDocument, WORD_COUNT_ORDER_PATH } from './wordCountOrderDocument';

export function registerAnhWordCountOrder() {
  const store = useWorkspaceStore();
  let alive = true,
    generation = 0,
    sessionRevision = 0;
  let cache:
    | {
        root: FsEntry;
        id: string;
        model: WordCountOrderModel;
        kinds: Map<string, 'file' | 'directory'>;
      }
    | undefined;
  const relative = (root: FsEntry, path: string) =>
    orderPathKey(path) === orderPathKey(root.path || root.name)
      ? ''
      : workspaceRelativePath(root, path);
  const reload = async (notify = true) => {
    const root = store.state.rootEntry,
      id = store.state.workspaceId,
      current = ++generation;
    cache = undefined;
    if (!root || !alive) return;
    const assertCurrent = () => {
      if (
        !alive ||
        current !== generation ||
        store.state.rootEntry !== root ||
        store.state.workspaceId !== id
      )
        throw Object.assign(new Error('排序工作区已切换'), { name: 'AbortError' });
    };
    try {
      await withWorkspaceMutation(async (token) => {
        assertCurrent();
        const { snapshot } = await readTrackingDatabase(root, token);
        const document = await readOrderDocument(root, snapshot, assertCurrent);
        assertCurrent();
        cache = { root, id, model: document.model, kinds: document.kinds };
      });
      assertCurrent();
      if (notify) window.dispatchEvent(new CustomEvent('explorer-order-changed'));
    } catch (error) {
      if ((error as { name?: string }).name === 'AbortError' || !alive || current !== generation) {
        return;
      }
      if (isAmbiguousTrackingBackendError(error)) {
        const picked = await promptAmbiguousTrackingBackend(root, id);
        if (picked && alive && current === generation && store.state.rootEntry === root) {
          await reload(notify);
        }
        return;
      }
      Notify.create({
        type: 'negative',
        message: `ANH 排序读取失败，已保留原文件：${String(error)}`,
      });
    }
  };
  const assertSession = (root: FsEntry, id: string, revision: number) => {
    if (
      !alive ||
      revision !== sessionRevision ||
      store.state.rootEntry !== root ||
      store.state.workspaceId !== id
    )
      throw new Error('排序工作区已切换');
    assertAnhOrderWritable(root);
  };
  const edit = async (root: FsEntry, directory: string, paths?: readonly string[]) => {
    const id = store.state.workspaceId,
      revision = sessionRevision;
    await editAnhWordCountOrder(
      root,
      async (model, kinds) => {
        const assertCurrent = () => assertSession(root, id, revision);
        assertCurrent();
        const folder = relative(root, directory),
          absolute = orderAbsolute(root, folder);
        // A stale or fabricated list must not publish a partial directory order.
        const entry = folder
          ? await import('src/services/projectCompatibility').then((module) =>
              module.resolveProjectEntry(root, folder),
            )
          : root;
        if (!entry || entry.kind !== 'directory') throw new Error('排序目标目录不存在');
        const children = await Fs.list(entry);
        assertCurrent();
        for (const child of children)
          kinds.set(
            orderPathKey(orderAbsolute(root, (folder ? folder + '/' : '') + child.name)),
            child.kind,
          );
        if (paths) {
          const expected = new Set(
            children.map((child) => (folder ? folder + '/' : '') + child.name),
          );
          const ordered = paths.map((path) => relative(root, path));
          if (
            ordered.length !== expected.size ||
            new Set(ordered).size !== expected.size ||
            ordered.some((path) => !expected.has(path))
          )
            throw new Error('目录内容已改变，请刷新后重新排序');
          if (!model.isManual(absolute)) model.toggleManual(absolute);
          model.rewriteSequential(
            absolute,
            ordered.map((path) => orderAbsolute(root, path)),
          );
        } else model.toggleManual(absolute);
        assertCurrent();
      },
      () => assertSession(root, id, revision),
    );
    await reload();
  };
  const registration = registerExplorerOrder({
    refresh: async (root) => {
      if (store.state.rootEntry === root) await reload(false);
    },
    sort(root, directory, children) {
      const safeRelative = (path: string): string | null => {
        try {
          return relative(root, path);
        } catch {
          return null;
        }
      };
      const session =
        cache?.root === root && cache.id === store.state.workspaceId ? cache : undefined;
      for (const child of children) {
        const rel = safeRelative(child.path);
        if (rel !== null) {
          session?.kinds.set(orderPathKey(orderAbsolute(root, rel)), child.kind);
        }
      }
      const dirRel = safeRelative(directory);
      const manual =
        dirRel !== null && session?.model.isManual(orderAbsolute(root, dirRel));
      const values = children.map((child) => {
        const rel = manual ? safeRelative(child.path) : null;
        return {
          ...child,
          label: child.name,
          collapsibleState: child.kind === 'directory' ? 1 : 0,
          ...(manual && rel !== null
            ? { index: session!.model.getIndex(orderAbsolute(root, rel)) }
            : {}),
        };
      });
      if (!manual) sortItems(values);
      else
        values.sort((a, b) =>
          compareManualOrder(
            {
              directory: a.kind === 'directory',
              label: a.name,
              ...(a.index !== undefined ? { index: a.index } : {}),
            },
            {
              directory: b.kind === 'directory',
              label: b.name,
              ...(b.index !== undefined ? { index: b.index } : {}),
            },
          ),
        );
      return values.map((child) => child.path);
    },
    persist: (root, directory, children) => edit(root, directory, children),
    menu(root, directory) {
      if (cache?.root !== root) return;
      const manual = cache.model.isManual(orderAbsolute(root, relative(root, directory)));
      return {
        label: manual ? 'ANH：恢复章节自动排序' : 'ANH：启用手动排序',
        run: () => edit(root, directory),
      };
    },
  });
  const stop = watch(
    [() => store.state.rootEntry, () => store.state.workspaceId],
    () => {
      sessionRevision++;
      void reload();
    },
    { flush: 'sync', immediate: true },
  );
  const onChanged = () => {
    void reload();
  };
  window.addEventListener('workspace-files-changed', onChanged);
  window.addEventListener('git-sync-completed', onChanged);
  return new Disposable(() => {
    alive = false;
    generation++;
    cache = undefined;
    stop();
    registration.dispose();
    window.removeEventListener('workspace-files-changed', onChanged);
    window.removeEventListener('git-sync-completed', onChanged);
    window.dispatchEvent(new CustomEvent('explorer-order-changed'));
  });
}

/** All ANH order entry points publish through the same guarded document transaction. */
export async function editAnhWordCountOrder<T>(
  root: FsEntry,
  action: (model: WordCountOrderModel, kinds: Map<string, 'file' | 'directory'>) => T | Promise<T>,
  assertCurrent: () => void,
): Promise<T> {
  const check = () => {
    assertCurrent();
    assertAnhOrderWritable(root);
  };
  return withWorkspaceMutation(async (token) => {
    check();
    const { snapshot } = await readTrackingDatabase(root, token);
    const document = await readOrderDocument(root, snapshot, check);
    const before =
      document.text === null
        ? JSON.stringify(document.model.snapshot())
        : JSON.stringify(JSON.parse(document.text));
    const config = codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount.order', {
      root,
    });
    document.model.setOptions({
      step: config.get<number>('step', 10),
      padWidth: config.get<number>('padWidth', 3),
      autoResequence: config.get<boolean>('autoResequence', true),
    });
    const result = await action(document.model, document.kinds);
    check();
    const next = JSON.stringify(document.model.snapshot());
    if (next !== before)
      await document.tx.commit(
        new Map([[WORD_COUNT_ORDER_PATH, JSON.stringify(document.model.snapshot(), null, 2)]]),
      );
    else await document.tx.check();
    check();
    return result;
  });
}

/** Also used by ANH file participants, since a move can update the order document indirectly. */
export function assertAnhOrderWritable(root: FsEntry) {
  const store = useWorkspaceStore();
  const expected = orderPathKey(orderAbsolute(root, WORD_COUNT_ORDER_PATH));
  const matches = (path: string) =>
    orderPathKey(path.startsWith('/') || /^[a-z]:/i.test(path) ? path : '/' + path) === expected;
  for (const file of store.state.openFiles) {
    if (
      file.workspaceRoot === root &&
      matches(file.path) &&
      (file.isReadonly || file.content !== (file.savedContent ?? file.content))
    )
      throw new Error('排序文件有未保存的编辑或只读，请先保存或关闭');
  }
}
