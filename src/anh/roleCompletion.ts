import { containsCompletionPrefix, segmentCompletionText } from '@anh/compat-core';
import type { LiteRoleCompletionHost } from '../../../andrea-novel-helper/src/lite/completion';
import { window as codeWindow } from 'src/services/codeApi';
import { createAnhRoleTreeHost } from './roleTree';
import { buildAnhRoleMarkdown } from './roleMarkdown';

/** Reuses the existing original-format library adapter and its workspace lifetime guards. */
export function createAnhRoleCompletionHost(): LiteRoleCompletionHost {
  const library = createAnhRoleTreeHost();
  let warned = false;
  const host: LiteRoleCompletionHost = {
    getRoles: () => library.getRoles(),
    refresh: () => library.refresh(),
    onDidChangeSources: library.onDidChangeSources,
    dispose: () => library.dispose(),
    roleMarkdown: buildAnhRoleMarkdown,
    segmentText(text, type) {
      if (type === 'jieba' && !warned) {
        warned = true;
        void codeWindow.showWarningMessage('当前平台未加载原生 Jieba，角色补全使用 Intl 分词。');
      }
      return segmentCompletionText(text);
    },
    containsPrefix: (target, prefix, type) =>
      containsCompletionPrefix(target, prefix, type, (text) => host.segmentText(text, type)),
  };
  return host;
}
