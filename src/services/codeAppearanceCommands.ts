import { commands, window as codeWindow, CancellationTokenSource, Disposable } from './codeApi';
import { useSettingsStore } from 'src/stores/settings';
import { registerEditorContributions } from './codeMenus';
import {
  importVsCodeThemeJson,
  listColorThemes,
  removeCustomColorTheme,
} from './codeThemeService';
import { ColorThemeKind } from './codeColorTheme';

function kindLabel(kind: ColorThemeKind): string {
  if (kind === ColorThemeKind.Light) return '浅色';
  if (kind === ColorThemeKind.HighContrast) return '高对比度深色';
  if (kind === ColorThemeKind.HighContrastLight) return '高对比度浅色';
  return '深色';
}

function pickLocalThemeFile(): Promise<{ name: string; text: string } | undefined> {
  if (typeof document === 'undefined') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.jsonc,application/json';
    let settled = false;
    const finish = (value?: { name: string; text: string }) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        finish(undefined);
        return;
      }
      try {
        finish({ name: file.name, text: await file.text() });
      } catch {
        finish(undefined);
      }
    };
    input.oncancel = () => finish(undefined);
    input.click();
  });
}

/** Standard workbench appearance actions belong to Lite Editor, independently of ANH. */
export function registerCodeAppearanceCommands() {
  const source = new CancellationTokenSource();
  const importTheme = async () => {
    const picked = await pickLocalThemeFile();
    if (!picked || source.token.isCancellationRequested) return;
    try {
      const theme = importVsCodeThemeJson(picked.text, picked.name);
      useSettingsStore().setColorTheme(theme.id);
      void codeWindow.showInformationMessage(`已导入并应用颜色主题：${theme.label}`);
    } catch (error) {
      void codeWindow.showErrorMessage(`导入主题失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };
  return Disposable.from(
    new Disposable(() => { source.cancel(); source.dispose(); }),
    commands.registerCommand('workbench.action.selectTheme', async () => {
      const settings = useSettingsStore();
      const themes = listColorThemes();
      type ThemePick = {
        label: string;
        description?: string;
        detail?: string;
        picked?: boolean;
        action: 'auto' | 'theme' | 'import' | 'remove';
        themeId?: string;
      };
      const items: ThemePick[] = [
        {
          label: '跟随系统 (Auto)',
          description: '随操作系统明暗模式自动切换',
          picked: settings.theme.colorTheme === 'auto',
          action: 'auto',
        },
        ...themes.map<ThemePick>((theme) => ({
          label: theme.label,
          description: kindLabel(theme.kind),
          ...(theme.description ? { detail: theme.description } : {}),
          picked: settings.theme.colorTheme === theme.id,
          action: 'theme',
          themeId: theme.id,
        })),
        {
          label: '$(cloud-upload) 导入 VS Code 颜色主题 (.json)...',
          description: '支持标准 VS Code theme.json / colorTheme 文件',
          action: 'import',
        },
      ];
      const customThemes = themes.filter((theme) => !theme.builtin);
      if (customThemes.length) {
        items.push({
          label: '$(trash) 移除已导入的自定义主题...',
          description: `当前有 ${customThemes.length} 个自定义主题`,
          action: 'remove',
        });
      }
      const choice = await codeWindow.showQuickPick(items, {
        title: '选择颜色主题',
        placeHolder: '搜索深色、浅色、护眼或高对比度主题，或导入 VS Code 主题 JSON',
      }, source.token);
      if (!choice || Array.isArray(choice) || source.token.isCancellationRequested) return;
      if (choice.action === 'auto') {
        settings.setColorTheme('auto');
      } else if (choice.action === 'theme' && choice.themeId) {
        settings.setColorTheme(choice.themeId);
      } else if (choice.action === 'import') {
        await importTheme();
      } else if (choice.action === 'remove') {
        const target = await codeWindow.showQuickPick(
          customThemes.map((theme) => ({ label: theme.label, themeId: theme.id })),
          { title: '选择要移除的自定义主题' },
          source.token,
        );
        if (target && !Array.isArray(target) && !source.token.isCancellationRequested) {
          removeCustomColorTheme(target.themeId);
          if (settings.theme.colorTheme === target.themeId) settings.setColorTheme('auto');
          void codeWindow.showInformationMessage(`已移除自定义主题：${target.label}`);
        }
      }
    }),
    commands.registerCommand('workbench.action.importColorTheme', importTheme),
    commands.registerCommand('workbench.action.configureLocale', () => codeWindow.showInformationMessage('Lite 当前提供简体中文界面。')),
    registerEditorContributions({ commands: [
      { command: 'workbench.action.selectTheme', title: '颜色主题', category: '首选项' },
      { command: 'workbench.action.importColorTheme', title: '导入 VS Code 颜色主题 (.json)', category: '首选项' },
      { command: 'workbench.action.configureLocale', title: '显示语言', category: '首选项' },
    ] }),
  );
}
