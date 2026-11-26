import { analyzeText } from '@anh/compat-core/text-stats';
import { extractRoleCountText, isRoleCountableFile } from '@anh/compat-core/role-file-count';

self.onmessage = (event: MessageEvent<{ id: number; text: string; roleFileName?: string }>) => {
  const { id, text, roleFileName } = event.data;
  const counted =
    roleFileName && isRoleCountableFile(roleFileName) ? (extractRoleCountText(text) ?? text) : text;
  self.postMessage({ id, stats: analyzeText(counted) });
};
