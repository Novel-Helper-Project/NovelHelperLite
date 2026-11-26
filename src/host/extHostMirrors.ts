import type { HostStateMirrorSnapshot } from './protocol';

/**
 * ExtHost-side synchronous state mirror (mirrors VS Code's ExtHostDocumentsAndEditors /
 * ExtHostWorkspace / ExtHostConfiguration). Updated by ordered notifications from MainThread.
 */
export class ExtHostStateMirror {
  private snapshot: HostStateMirrorSnapshot = {
    generation: 0,
    workspace: { workspaceId: '', name: '', path: '', hasWorkspace: false },
    theme: { kind: 2 },
    documents: [],
    activeDocumentUri: null,
  };
  private readonly listeners = new Set<(next: HostStateMirrorSnapshot) => void>();

  get current(): HostStateMirrorSnapshot {
    return this.snapshot;
  }

  get generation(): number {
    return this.snapshot.generation;
  }

  apply(next: HostStateMirrorSnapshot): void {
    if (next.generation < this.snapshot.generation) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      try {
        listener(next);
      } catch (error) {
        console.error('ExtHostStateMirror listener error', error);
      }
    }
  }

  onDidChange(listener: (next: HostStateMirrorSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
