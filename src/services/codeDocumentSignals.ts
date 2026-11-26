import { EventEmitter } from '@anh/compat-core';
import type { OpenFile } from 'src/stores/workspace';
import type { FsEntry } from './filesystem';
import type { DocumentContentChange } from 'src/types/editorState';

// Saving must not load Monaco: image/settings and headless saves use this signal too.
export const codeDocumentSaved = new EventEmitter<number>();

/** Store-level signals also cover unmounted and non-Monaco views. Consumers
 * observe the canonical document once, independently of its number of tabs. */
export const workspaceDocumentContentChanging = new EventEmitter<{
  file: Readonly<OpenFile>; root: FsEntry | null; before: string; after: string;
  at: number; changes?: readonly DocumentContentChange[];
}>();
export const workspaceDocumentClosed = new EventEmitter<{ file: Readonly<OpenFile>; root: FsEntry | null }>();
