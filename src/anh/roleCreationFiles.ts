import type { SelectionRoleCreationHost } from '@anh/compat-core/selection-role-creation';
import { useWorkspaceStore } from 'src/stores/workspace';
import { createAnhProjectTextBatch } from './projectTextFile';
import { readRoleResources } from 'src/services/roleResourceDiscovery';
import { invalidateAnhRoleLibrary } from './roleLibrary';

/** One platform adapter for all original library-creation workflows. */
export function createAnhRoleCreationFiles(current: () => boolean): Pick<SelectionRoleCreationHost, 'isCurrent' | 'files' | 'read' | 'commit' | 'reload'> {
  const root = useWorkspaceStore().state.rootEntry;
  const batch = root ? createAnhProjectTextBatch() : undefined;
  return {
    isCurrent: current,
    async files() {
      if (!root || !current()) return [];
      const resources = await readRoleResources(root);
      return current() ? resources.files.map(file => file.path).filter(path => path.startsWith('novel-helper/')).map(path => path.slice('novel-helper/'.length)) : [];
    },
    read(paths) { if (!batch) throw new Error('没有打开的工作区'); return batch.read(paths); },
    commit(changes, expected, token) { if (!batch) throw new Error('没有打开的工作区'); return batch.write(changes, expected, token); },
    reload() { if (current()) invalidateAnhRoleLibrary(); return Promise.resolve(); },
  };
}
