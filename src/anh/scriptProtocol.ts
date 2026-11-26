export interface ScriptSource {
  path: string;
  code: string;
}
export interface ScriptRegistration {
  kind: 'hook' | 'plaintext' | 'typst';
  callback: number;
  scriptPath: string;
  meta: {
    id?: string;
    label?: string;
    description?: string;
    extension?: string;
    templateMode?: 'post-process' | 'source' | 'none';
    name?: string;
  };
}
export interface ScriptCallResult {
  value?: unknown;
  registrations: ScriptRegistration[];
  error?: string;
}
export interface ScriptLoadResult extends ScriptCallResult {
  activated: boolean;
}
export type ScriptOutput = { operation: 'append' | 'appendLine' | 'clear' | 'show'; text: string };
export type ScriptOperation =
  | { type: 'init'; sources: ScriptSource[] }
  | { type: 'load'; path: string; context: unknown }
  | { type: 'run'; path: string; context: unknown; args: unknown }
  | { type: 'invoke'; callback: number; input: unknown; context: unknown; documentSaveHandle?: string };
export type ScriptHostResponse = {
  type: 'hostResult';
  id: number;
  result?: unknown;
  error?: { message: string; code?: string };
};
export type ScriptWorkerRequest = { id: number; operation: ScriptOperation };
export type ScriptWorkerInput = ScriptWorkerRequest | ScriptHostResponse;
export type ScriptWorkerResponse =
  | { type: 'hostCall'; id: number; requestId: number; call: ScriptFileSystemCall }
  | { type: 'saveDocument'; id: number; requestId: number; handle: string }
  | { type: 'output'; output: ScriptOutput }
  | { type: 'result'; id: number; result?: unknown; error?: string };
import type { ScriptFileSystemCall } from '@anh/compat-core/script-filesystem';
import type { ScriptHostCallContext } from '@anh/compat-core/script-filesystem';
import type { ScriptDocumentSaveResult } from '@anh/compat-core/script-document';

/** Host-only capability; the function is never sent to the Worker. */
export interface ScriptRequestOptions {
  documentSave?: { handle: string; save(context: ScriptHostCallContext): Promise<ScriptDocumentSaveResult> };
}
