import * as monaco from 'monaco-editor';

/** Keep provider authority/query/fragment intact; a filesystem URI is never a local path. */
export function codeDocumentUri(file: { path: string; resourceUri?: string | undefined }) {
  return file.resourceUri || file.path.startsWith('untitled:')
    ? monaco.Uri.parse(file.resourceUri ?? file.path) : monaco.Uri.file(file.path);
}
