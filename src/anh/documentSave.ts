import { registerWorkspaceSaveParticipant } from 'src/services/workspaceSaveParticipants';
import { trackDocument, workspaceRelativePath, pendingWritingEdits, acknowledgeWritingEdits } from 'src/services/fileTracking';
import { writingStatsCommitted } from './writingActivityOwnership';
import { createTrackingPolicy } from './trackingIgnore';

/** ANH owns automatic identities/statistics; saving ordinary text is Lite Editor's job. */
export function registerAnhDocumentSave() {
  return registerWorkspaceSaveParticipant(file => {
    const root = file.workspaceRoot;
    if (!root || file.isSettings || file.isImage) return;
    const requested = pendingWritingEdits(file.uid);
    return async (token, assertActive) => {
      const pending = pendingWritingEdits(file.uid), edits = requested.filter(edit => pending.includes(edit));
      try {
        const path = workspaceRelativePath(root, file.path);
        const track = await createTrackingPolicy(root);
        assertActive();
        const tracked = track(path);
        if (tracked) {
          await trackDocument(root, path, edits, token, assertActive);
        }
        // Excluded activity must not become delayed counts if rules change later.
        acknowledgeWritingEdits(file.uid, edits.length);
        delete file.trackingError;
        if (tracked) writingStatsCommitted.fire({ root, path });
      } catch (error) {
        file.trackingError = `正文已保存，但文件身份/写作统计未更新，请重试保存：${error instanceof Error ? error.message : String(error)}`;
        throw new Error(file.trackingError);
      }
    };
  });
}
