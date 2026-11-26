/** The installed Monaco command service is isolated behind codeReferenceCommands.ts. */
declare module 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js' {
  export const StandaloneServices: { get<T>(id: unknown): T };
}
declare module 'monaco-editor/esm/vs/platform/commands/common/commands.js' {
  export const ICommandService: unknown;
}

declare module 'monaco-editor/esm/vs/editor/common/languages/languageConfigurationRegistry.js' {
  export const ILanguageConfigurationService: unknown;
}
