import { defineAsyncComponent, markRaw } from 'vue';
import { editorRegistry } from 'src/types/editorProvider';
import { isRelationshipFile } from '@anh/compat-core';
export function registerAnhRelationshipEditor() {
  return editorRegistry.register({
    id: 'andrea.relationshipJson5Editor', name: 'ANH 关系表编辑器',
    description: 'Code 原版关系画布与原格式文档', priority: 51,
    component: markRaw(defineAsyncComponent(() => import('./RelationshipEditor.vue'))),
    supportedFileTypes: [{ matcher: file => isRelationshipFile(file.name) &&
      (!file.editorMode || file.editorMode === 'andrea.relationshipJson5Editor') }],
  });
}
