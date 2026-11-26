/** Lite Editor's configuration adapter; writing-specific commands live in ANH. */
import type * as monaco from 'monaco-editor';
import type * as vscode from 'vscode';
import { watch } from 'vue';
import { Disposable } from '@anh/compat-core';
import { codeConfiguration, type ConfigurationScope } from './codeConfiguration';

export interface EditorSettingsFallback {
  fontSize: number;
  fontFamily: string;
  tabSize: number;
  wordWrap: boolean;
}

export function resolveCodeEditorSettings(
  configuration: vscode.WorkspaceConfiguration,
  fallback: EditorSettingsFallback,
  largeFile = false,
): { editor: monaco.editor.IEditorOptions; model: monaco.editor.ITextModelUpdateOptions } {
  const cfg = configuration;
  const number = (key: string, defaultValue: number, max = 1000) => {
    const value = cfg.get<unknown>(key);
    return typeof value === 'number' && Number.isFinite(value) && value > 0
      ? Math.min(max, Math.floor(value))
      : defaultValue;
  };
  const choice = <T extends string>(key: string, values: readonly T[], defaultValue: T): T => {
    const value = cfg.get<unknown>(key);
    return typeof value === 'string' && values.includes(value as T) ? (value as T) : defaultValue;
  };
  const bool = (key: string, defaultValue: boolean) => {
    const value = cfg.get<unknown>(key);
    return typeof value === 'boolean' ? value : defaultValue;
  };
  const fontFamily = cfg.get<unknown>('fontFamily');
  return {
    editor: {
      fontSize: number('fontSize', fallback.fontSize),
      fontFamily:
        typeof fontFamily === 'string' && fontFamily.trim() ? fontFamily : fallback.fontFamily,
      wordWrap: choice(
        'wordWrap',
        ['off', 'on', 'wordWrapColumn', 'bounded'],
        fallback.wordWrap ? 'on' : 'off',
      ),
      wrappingIndent: choice('wrappingIndent', ['none', 'same', 'indent', 'deepIndent'], 'same'),
      wordWrapColumn: number('wordWrapColumn', 80, 10000),
      minimap: { enabled: !largeFile && bool('minimap.enabled', true) },
      mouseWheelZoom: bool('mouseWheelZoom', false),
    },
    model: {
      tabSize: number('tabSize', fallback.tabSize, 64),
      insertSpaces: bool('insertSpaces', true),
    },
  };
}

export function bindCodeEditorSettings(
  editor: monaco.editor.IStandaloneCodeEditor,
  scope: () => ConfigurationScope,
  fallback: () => EditorSettingsFallback,
  largeFile: () => boolean,
) {
  let disposed = false,
    generation = 0;
  const refresh = async () => {
    const revision = ++generation,
      target = scope();
    await codeConfiguration.load(target.root ?? null);
    if (disposed || revision !== generation || editor.getModel()?.isDisposed()) return;
    const options = resolveCodeEditorSettings(
      codeConfiguration.getConfiguration('editor', target),
      fallback(),
      largeFile(),
    );
    editor.updateOptions(options.editor);
    editor.getModel()?.updateOptions(options.model);
  };
  const update = () => {
    void refresh().catch((error) => console.error('编辑器设置读取失败', error));
  };
  const stop = watch(
    [
      () => scope().root,
      () => scope().languageId,
      () => fallback().fontSize,
      () => fallback().fontFamily,
      () => fallback().tabSize,
      () => fallback().wordWrap,
      largeFile,
    ],
    update,
    { immediate: true },
  );
  const configurationChanged = codeConfiguration.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('editor', scope())) update();
  });
  const languageChanged = editor.onDidChangeModelLanguage(update);
  return {
    refresh,
    dispose: () => {
      disposed = true;
      Disposable.from(configurationChanged, languageChanged).dispose();
      stop();
    },
  };
}
