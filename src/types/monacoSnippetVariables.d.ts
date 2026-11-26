/** Workbench resource hook added by the pinned Monaco patch; parsing stays in Monaco. */
declare module 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetVariables.js' {
  export function registerSnippetVariableResolver(model: object, resolve: (name: string) => string | undefined): { dispose(): void };
  export class ModelBasedVariableResolver {
    constructor(labels: { getUriLabel(uri: { fsPath: string }): string }, model: { uri: unknown });
    resolve(variable: { name: string }): string | undefined;
  }
}
