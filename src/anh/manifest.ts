import {
  CODE_EXTENSION_METADATA,
  CODE_EDITOR_CONTRIBUTIONS,
  CODE_CONFIGURATION_CONTRIBUTIONS,
  CODE_SNIPPET_FILES,
} from '@anh/compat-core';
import { Uri } from 'src/services/codeApi';
import type { PortableExtensionDescriptor } from 'src/services/codeExtensions';
import { createCodeExtensionContext } from 'src/services/codeExtensionContext';
import { useWorkspaceStore } from 'src/stores/workspace';

/** Bundled extension descriptor; Code remains the source of manifest and resource data. */
export function createAnhExtensionDescriptor(): PortableExtensionDescriptor {
  const id = `${CODE_EXTENSION_METADATA.publisher}.${CODE_EXTENSION_METADATA.name}`;
  return {
    id,
    packageJSON: {
      ...CODE_EXTENSION_METADATA,
      contributes: { ...CODE_EDITOR_CONTRIBUTIONS, ...CODE_CONFIGURATION_CONTRIBUTIONS },
    },
    extensionUri: Uri.parse(`anh-extension://${id}/`),
    readResource: path => {
      const text = CODE_SNIPPET_FILES[path];
      return text === undefined ? Promise.reject(new Error(`Unknown ANH snippet resource: ${path}`)) : Promise.resolve(text);
    },
    load: () => import('./extension'),
    createContext: async extension => {
      const store = useWorkspaceStore(), root = store.state.rootEntry, workspaceId = store.state.workspaceId;
      const context = await createCodeExtensionContext(extension, workspaceId);
      if (store.state.rootEntry !== root || store.state.workspaceId !== workspaceId)
        throw new Error('ANH 扩展激活期间工作区已切换');
      return context;
    },
  };
}
