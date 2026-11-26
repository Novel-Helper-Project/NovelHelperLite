import type { OpenFile } from 'src/stores/workspace';
/** Document identity is shared; the tab owns a distinct editor instance. */
export function editorInstanceId(file: OpenFile): number {
  return file.editorInstanceId ?? file.uid;
}
