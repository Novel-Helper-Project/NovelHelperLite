import type { OpenFile } from 'src/stores/workspace';
import { codeDocumentUri } from './codeDocumentUri';
import { workspaceRelativePath } from './workspacePaths';

/** Public document identity stays independent of Monaco's retained in-memory URI. */
export function codeSnippetVariable(file: OpenFile, name: string): string | undefined {
  const uri = codeDocumentUri(file), path = uri.fsPath, root = file.workspaceRoot;
  const filename = path.replace(/\\/g, '/').split('/').at(-1) ?? '';
  const separator = uri.path.lastIndexOf('/');
  let directoryPath = separator < 0 ? '' : uri.path.slice(0, separator) || '/';
  if (/^\/[A-Za-z]:$/.test(directoryPath)) directoryPath += '/';
  const directory = directoryPath ? uri.with({ path: directoryPath }).fsPath : '';
  switch (name) {
    case 'TM_FILENAME': return filename;
    case 'TM_FILENAME_BASE': { const dot = filename.lastIndexOf('.'); return dot > 0 ? filename.slice(0, dot) : filename; }
    case 'TM_DIRECTORY': return directory;
    case 'TM_DIRECTORY_BASE': return directory.replace(/\\/g, '/').split('/').at(-1) ?? '';
    case 'TM_FILEPATH': return path;
    case 'RELATIVE_FILEPATH':
      if (root && uri.scheme === 'file') { try { return workspaceRelativePath(root, file.path); } catch { /* Outside workspace: retain the public path. */ } }
      return path;
    case 'WORKSPACE_NAME': return root?.name;
    case 'WORKSPACE_FOLDER': return root ? root.path || root.name : undefined;
    default: return undefined;
  }
}
