import { Disposable } from '@anh/compat-core';
import type { OpenFile } from 'src/stores/workspace';
import type { WorkspaceMutationToken } from './workspaceMutation';

type PreparedSave = (token: WorkspaceMutationToken, assertActive: () => void) => Promise<void>;
type SaveParticipant = (file: OpenFile) => PreparedSave | undefined;
const participants = new Set<{ prepare: SaveParticipant }>();

/** Extensions capture domain state at request time; the editor serializes body + post-save work. */
export function registerWorkspaceSaveParticipant(participant: SaveParticipant): Disposable {
  const registration = { prepare: participant };
  participants.add(registration);
  return new Disposable(() => { participants.delete(registration); });
}

export function prepareWorkspaceSave(file: OpenFile): (token: WorkspaceMutationToken) => Promise<void> {
  const prepared = [...participants].map(registration => ({ registration, save: registration.prepare(file) }));
  return async token => {
    for (const { registration, save } of prepared) {
      // Retired extensions cannot publish queued work, and newly installed ones
      // cannot consume an edit snapshot captured before their activation.
      if (save && participants.has(registration)) await save(token, () => {
        if (!participants.has(registration)) throw new Error('保存参与扩展已卸载');
      });
    }
  };
}
