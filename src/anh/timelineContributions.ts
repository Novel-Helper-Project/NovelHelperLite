import { defineAsyncComponent, markRaw } from 'vue';
import { Disposable } from '@anh/compat-core';
import { editorRegistry } from 'src/types/editorProvider';

/** ANH owns both original custom editors; Lite Editor only hosts registered components. */
export function registerAnhTimelineEditors() {
  const owned: { dispose(): unknown }[] = [];
  try {
    for (const id of ['andrea.timelineJson5Editor', 'andrea.timelineGanttJson5Editor'] as const) {
      owned.push(editorRegistry.register({
      id,
      name: id === 'andrea.timelineJson5Editor' ? 'ANH 时间线流程图' : 'ANH 时间线甘特图',
      description: 'Code 原版时间线编辑器与原格式文档',
      priority: id === 'andrea.timelineJson5Editor' ? 50 : 49,
      component: markRaw(defineAsyncComponent(() => import('./TimelineEditor.vue'))),
      supportedFileTypes: [{ matcher: file => /\.tjson5$/i.test(file.name) &&
        (file.editorMode === id || (!file.editorMode && id === 'andrea.timelineJson5Editor')) }],
      }));
    }
    return Disposable.from(...owned);
  } catch (error) {
    for (const item of owned.reverse()) item.dispose();
    throw error;
  }
}
