import type * as vscode from 'vscode';
import { defineAsyncComponent, markRaw } from 'vue';
import { CODE_EDITOR_CONTRIBUTIONS } from '@anh/compat-core';
import { ANH_LITE_CONTRIBUTIONS } from '../../../andrea-novel-helper/src/lite/contributions';
import { editorRegistry } from 'src/types/editorProvider';
import { registerEditorContributions } from 'src/services/codeMenus';
import { registerAnhWordCountOrder, assertAnhOrderWritable } from './wordCountOrder';
import { registerAnhFileOperations } from './fileOperations';
import { registerAnhDocumentSave } from './documentSave';
import { registerAnhWritingActivity } from './writingActivityRecorder';
import { registerAnhTimelineEditors } from './timelineContributions';
import { registerAnhRelationshipEditor } from './relationshipContributions';
import { resolveAnhAssetUrl } from './guideAssets';

/** Own each registration immediately, so a later failure cannot leak earlier contributions. */
export function registerAnhContributions(context: vscode.ExtensionContext) {
  const own = (item: { dispose(): unknown }) => context.subscriptions.push(item);
  own(registerAnhFileOperations(assertAnhOrderWritable));
  own(registerAnhWordCountOrder());
  own(registerAnhDocumentSave());
  own(registerAnhWritingActivity());
  own(editorRegistry.register({
    id: 'andrea.roleJson5Editor',
    name: 'ANH 角色编辑器',
    description: 'Code 角色表格与原格式编辑模型',
    priority: 45,
    component: markRaw(defineAsyncComponent(() => import('./RoleCardEditor.vue'))),
    supportedFileTypes: [{
      matcher: file => /\.(?:o?json5)$/i.test(file.name) && file.editorMode === 'andrea.roleJson5Editor',
    }],
  }));
  own(registerAnhTimelineEditors());
  own(registerAnhRelationshipEditor());
  own(registerEditorContributions(CODE_EDITOR_CONTRIBUTIONS, {
    resolveIcon: resolveAnhAssetUrl,
  }));
  own(registerEditorContributions(ANH_LITE_CONTRIBUTIONS));
}
