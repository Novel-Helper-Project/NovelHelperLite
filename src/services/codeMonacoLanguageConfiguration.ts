/** Monaco frontend integration; kept outside the host-independent Code API and Node tests. */
import * as monaco from 'monaco-editor';
import { StandaloneServices } from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js';
import { ILanguageConfigurationService } from 'monaco-editor/esm/vs/editor/common/languages/languageConfigurationRegistry.js';
import { installCodeLanguageConfigurationHost } from './codeLanguageConfiguration';

installCodeLanguageConfigurationHost((language, configuration) => {
  if (!monaco.languages.getLanguages().some((item) => item.id === language))
    throw new Error(`Cannot set configuration for unknown language ${language}`);
  return StandaloneServices.get<{
    register(
      language: string,
      configuration: monaco.languages.LanguageConfiguration,
      priority: number,
    ): monaco.IDisposable;
  }>(ILanguageConfigurationService).register(language, configuration, 200);
});
