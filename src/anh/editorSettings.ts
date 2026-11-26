import type * as vscode from 'vscode';
import { registerPortableEditorSettingsPage } from '@anh/compat-core/editor-settings';
import { createAnhSettingsHost } from './settingsHost';

export function registerAnhEditorSettings(context: vscode.ExtensionContext) {
  return registerPortableEditorSettingsPage(context, createAnhSettingsHost(context));
}
