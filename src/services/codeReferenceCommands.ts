import * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { toMonacoRange } from './codeDecorations';

export interface CodeReferenceCommandHost {
  resolve(uri: vscode.Uri): Promise<monaco.Uri | undefined>;
  show(uri: vscode.Uri, position: vscode.Position): Promise<monaco.Uri | undefined>;
  execute(id: string, ...args: unknown[]): Promise<unknown>;
  isCurrent(): boolean;
}

/** Standard Code showReferences arguments use document URIs and zero-based ranges. */
export async function showCodeReferences(
  uri: vscode.Uri,
  position: vscode.Position,
  locations: readonly vscode.Location[],
  host: CodeReferenceCommandHost,
) {
  const resources = new Map<string, Promise<monaco.Uri | undefined>>();
  const resolve = (uri: vscode.Uri) => {
    const key = uri.toString();
    let pending = resources.get(key);
    if (!pending) {
      pending = host.resolve(uri);
      resources.set(key, pending);
    }
    return pending;
  };
  const targets = await Promise.all(
    locations.map(async (location) => {
      const target = await resolve(location.uri);
      return target ? { uri: target, range: toMonacoRange(location.range) } : undefined;
    }),
  );
  if (!host.isCurrent()) return;
  const source = await host.show(uri, position);
  if (!host.isCurrent() || !source) return;
  return host.execute(
    'editor.action.showReferences',
    source,
    new monaco.Position(position.line + 1, position.character + 1),
    targets.filter((target) => !!target),
  );
}

/** Isolates Monaco's command-service bridge; no ANH command or data is known to the editor host. */
export async function executeMonacoBuiltinCommand(
  id: string,
  ...args: unknown[]
): Promise<unknown> {
  const [{ StandaloneServices }, { ICommandService }] = await Promise.all([
    import('monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js'),
    import('monaco-editor/esm/vs/platform/commands/common/commands.js'),
  ]);
  const service = StandaloneServices.get<{
    executeCommand(id: string, ...args: unknown[]): Promise<unknown>;
  }>(ICommandService);
  return service.executeCommand(id, ...args);
}
