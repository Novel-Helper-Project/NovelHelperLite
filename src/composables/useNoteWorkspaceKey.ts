import { ref, watch, type Ref } from 'vue';
import type { FsEntry } from 'src/services/filesystem';
import { getLocalWorkspaceIdentity } from 'src/services/workspacePersistence';

export function useNoteWorkspaceKey(root: Readonly<Ref<FsEntry | null>>) {
  const key = ref('');
  const error = ref('');
  watch(
    root,
    async (entry, _old, onCleanup) => {
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      key.value = '';
      error.value = '';
      if (!entry) return;
      try {
        const id = await getLocalWorkspaceIdentity(entry);
        if (!cancelled) {
          key.value = id;
          if (id.startsWith('session:'))
            error.value = '工作区标识仅在本次会话有效，请及时保存便签。';
        }
      } catch {
        if (!cancelled) {
          // A session-only identity keeps notes usable without mixing another folder's draft.
          key.value = `session:${crypto.randomUUID()}`;
          error.value = '工作区标识无法持久保存，草稿下次可能无法恢复，请及时保存便签。';
        }
      }
    },
    { immediate: true, flush: 'sync' },
  );
  return { key, error };
}
