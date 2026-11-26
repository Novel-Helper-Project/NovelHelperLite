import type * as monaco from 'monaco-editor';
import { parse as parseJsonc } from 'jsonc-parser';
import { ColorThemeKind } from './codeColorTheme';

let monacoEditorApi: typeof monaco.editor | null = null;
let monacoImportPending = false;

export function registerMonacoThemeEngine(editorApi: typeof monaco.editor): void {
  monacoEditorApi = editorApi;
  if (activeTheme) applyMonacoTheme(activeTheme);
}

export interface CodeThemeDefinition {
  id: string;
  label: string;
  description?: string;
  kind: ColorThemeKind;
  builtin?: boolean;
  /** Standard VS Code theme `colors` map (dot keys like `editor.background`). */
  colors: Record<string, string>;
  /** Optional Monaco token rules converted from VS Code `tokenColors`. */
  tokenRules?: monaco.editor.ITokenThemeRule[];
}

export interface ImportedVsCodeThemeJson {
  name?: unknown;
  type?: unknown;
  colors?: unknown;
  tokenColors?: unknown;
}

const CUSTOM_THEMES_STORAGE_KEY = 'anh-lite.custom-color-themes.v1';

export const BUILTIN_COLOR_THEMES: readonly CodeThemeDefinition[] = [
  {
    id: 'Default Dark Modern',
    label: '深色现代 (Default Dark Modern)',
    description: 'VS Code 经典深色主题',
    kind: ColorThemeKind.Dark,
    builtin: true,
    colors: {
      'editor.background': '#1f1f1f',
      'editor.foreground': '#cccccc',
      'foreground': '#cccccc',
      'descriptionForeground': '#9d9d9d',
      'sideBar.background': '#181818',
      'sideBar.foreground': '#cccccc',
      'sideBar.border': '#2b2b2b',
      'activityBar.background': '#181818',
      'panel.background': '#181818',
      'panel.border': '#2b2b2b',
      'statusBar.background': '#181818',
      'statusBar.foreground': '#cccccc',
      'statusBarItem.hoverBackground': 'rgba(255, 255, 255, 0.12)',
      'tab.activeBackground': '#1f1f1f',
      'tab.inactiveBackground': '#181818',
      'tab.hoverBackground': '#2a2d2e',
      'input.background': '#313131',
      'input.foreground': '#cccccc',
      'input.border': '#3c3c3c',
      'focusBorder': '#0078d4',
      'button.background': '#0078d4',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#026ec1',
      'button.secondaryBackground': '#313131',
      'button.secondaryForeground': '#cccccc',
      'button.secondaryHoverBackground': '#3c3c3c',
      'list.hoverBackground': 'rgba(255, 255, 255, 0.06)',
      'list.activeSelectionBackground': '#04395e',
      'list.activeSelectionForeground': '#ffffff',
      'badge.background': '#616161',
      'badge.foreground': '#f8f8f8',
      'textLink.foreground': '#4daafc',
      'textLink.activeForeground': '#4daafc',
    },
  },
  {
    id: 'Default Light Modern',
    label: '浅色现代 (Default Light Modern)',
    description: 'VS Code 经典浅色主题',
    kind: ColorThemeKind.Light,
    builtin: true,
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#3b3b3b',
      'foreground': '#3b3b3b',
      'descriptionForeground': '#6b7280',
      'sideBar.background': '#f8f8f8',
      'sideBar.foreground': '#3b3b3b',
      'sideBar.border': '#e5e5e5',
      'activityBar.background': '#f3f3f3',
      'panel.background': '#f8f8f8',
      'panel.border': '#e5e5e5',
      'statusBar.background': '#f8f8f8',
      'statusBar.foreground': '#3b3b3b',
      'statusBarItem.hoverBackground': 'rgba(0, 0, 0, 0.08)',
      'tab.activeBackground': '#ffffff',
      'tab.inactiveBackground': '#f8f8f8',
      'tab.hoverBackground': '#ececec',
      'input.background': '#ffffff',
      'input.foreground': '#3b3b3b',
      'input.border': '#cecece',
      'focusBorder': '#005fb8',
      'button.background': '#005fb8',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#0258a8',
      'button.secondaryBackground': '#e5e5e5',
      'button.secondaryForeground': '#3b3b3b',
      'button.secondaryHoverBackground': '#d4d4d4',
      'list.hoverBackground': 'rgba(0, 0, 0, 0.05)',
      'list.activeSelectionBackground': '#e8e8e8',
      'list.activeSelectionForeground': '#111111',
      'badge.background': '#cccccc',
      'badge.foreground': '#333333',
      'textLink.foreground': '#005fb8',
      'textLink.activeForeground': '#005fb8',
    },
  },
  {
    id: 'One Dark Pro',
    label: 'One Dark Pro',
    description: '柔和低疲劳暗色主题',
    kind: ColorThemeKind.Dark,
    builtin: true,
    colors: {
      'editor.background': '#282c34',
      'editor.foreground': '#abb2bf',
      'foreground': '#abb2bf',
      'descriptionForeground': '#848b98',
      'sideBar.background': '#21252b',
      'sideBar.foreground': '#abb2bf',
      'sideBar.border': '#181a1f',
      'activityBar.background': '#21252b',
      'panel.background': '#21252b',
      'panel.border': '#323842',
      'statusBar.background': '#21252b',
      'statusBar.foreground': '#9da5b4',
      'statusBarItem.hoverBackground': 'rgba(255, 255, 255, 0.1)',
      'tab.activeBackground': '#282c34',
      'tab.inactiveBackground': '#21252b',
      'tab.hoverBackground': '#2c313a',
      'input.background': '#1d1f23',
      'input.foreground': '#abb2bf',
      'input.border': '#3b4048',
      'focusBorder': '#528bff',
      'button.background': '#4d78cc',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#6087cf',
      'button.secondaryBackground': '#2c313a',
      'button.secondaryForeground': '#abb2bf',
      'button.secondaryHoverBackground': '#3b4048',
      'list.hoverBackground': 'rgba(255, 255, 255, 0.06)',
      'list.activeSelectionBackground': '#2c313a',
      'list.activeSelectionForeground': '#d7dae0',
      'badge.background': '#4d78cc',
      'badge.foreground': '#ffffff',
      'textLink.foreground': '#61afef',
      'textLink.activeForeground': '#61afef',
    },
  },
  {
    id: 'Solarized Light',
    label: 'Solarized Light (护眼羊皮纸)',
    description: '温暖米黄色护眼浅色主题，适合长篇写作',
    kind: ColorThemeKind.Light,
    builtin: true,
    colors: {
      'editor.background': '#fdf6e3',
      'editor.foreground': '#586e75',
      'foreground': '#586e75',
      'descriptionForeground': '#839496',
      'sideBar.background': '#eee8d5',
      'sideBar.foreground': '#586e75',
      'sideBar.border': '#ddd6c1',
      'activityBar.background': '#e6dfcb',
      'panel.background': '#eee8d5',
      'panel.border': '#ddd6c1',
      'statusBar.background': '#eee8d5',
      'statusBar.foreground': '#586e75',
      'statusBarItem.hoverBackground': 'rgba(0, 0, 0, 0.07)',
      'tab.activeBackground': '#fdf6e3',
      'tab.inactiveBackground': '#eee8d5',
      'tab.hoverBackground': '#e5dec9',
      'input.background': '#fdf6e3',
      'input.foreground': '#586e75',
      'input.border': '#d3cbb8',
      'focusBorder': '#268bd2',
      'button.background': '#268bd2',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#1f78b7',
      'button.secondaryBackground': '#e5dec9',
      'button.secondaryForeground': '#586e75',
      'button.secondaryHoverBackground': '#d9d1ba',
      'list.hoverBackground': 'rgba(38, 139, 210, 0.08)',
      'list.activeSelectionBackground': 'rgba(38, 139, 210, 0.16)',
      'list.activeSelectionForeground': '#073642',
      'badge.background': '#b58900',
      'badge.foreground': '#ffffff',
      'textLink.foreground': '#268bd2',
      'textLink.activeForeground': '#2aa198',
    },
  },
  {
    id: 'Solarized Dark',
    label: 'Solarized Dark (深青护眼)',
    description: '深青底低刺眼暗色主题',
    kind: ColorThemeKind.Dark,
    builtin: true,
    colors: {
      'editor.background': '#002b36',
      'editor.foreground': '#93a1a1',
      'foreground': '#93a1a1',
      'descriptionForeground': '#657b83',
      'sideBar.background': '#073642',
      'sideBar.foreground': '#93a1a1',
      'sideBar.border': '#094352',
      'activityBar.background': '#00212b',
      'panel.background': '#00212b',
      'panel.border': '#094352',
      'statusBar.background': '#073642',
      'statusBar.foreground': '#93a1a1',
      'statusBarItem.hoverBackground': 'rgba(255, 255, 255, 0.1)',
      'tab.activeBackground': '#002b36',
      'tab.inactiveBackground': '#073642',
      'tab.hoverBackground': '#0b4453',
      'input.background': '#00212b',
      'input.foreground': '#93a1a1',
      'input.border': '#135263',
      'focusBorder': '#2aa198',
      'button.background': '#2aa198',
      'button.foreground': '#002b36',
      'button.hoverBackground': '#35b4aa',
      'button.secondaryBackground': '#073642',
      'button.secondaryForeground': '#93a1a1',
      'button.secondaryHoverBackground': '#0d4a5a',
      'list.hoverBackground': 'rgba(255, 255, 255, 0.06)',
      'list.activeSelectionBackground': '#0d4a5a',
      'list.activeSelectionForeground': '#eee8d5',
      'badge.background': '#2aa198',
      'badge.foreground': '#002b36',
      'textLink.foreground': '#268bd2',
      'textLink.activeForeground': '#2aa198',
    },
  },
  {
    id: 'Nord',
    label: 'Nord (北欧冷灰蓝)',
    description: '冷静柔和的蓝灰极简主题',
    kind: ColorThemeKind.Dark,
    builtin: true,
    colors: {
      'editor.background': '#2e3440',
      'editor.foreground': '#d8dee9',
      'foreground': '#d8dee9',
      'descriptionForeground': '#9aa5b8',
      'sideBar.background': '#272c36',
      'sideBar.foreground': '#d8dee9',
      'sideBar.border': '#3b4252',
      'activityBar.background': '#242933',
      'panel.background': '#272c36',
      'panel.border': '#3b4252',
      'statusBar.background': '#242933',
      'statusBar.foreground': '#d8dee9',
      'statusBarItem.hoverBackground': 'rgba(255, 255, 255, 0.1)',
      'tab.activeBackground': '#2e3440',
      'tab.inactiveBackground': '#272c36',
      'tab.hoverBackground': '#3b4252',
      'input.background': '#3b4252',
      'input.foreground': '#eceff4',
      'input.border': '#4c566a',
      'focusBorder': '#88c0d0',
      'button.background': '#88c0d0',
      'button.foreground': '#2e3440',
      'button.hoverBackground': '#8fbcbb',
      'button.secondaryBackground': '#3b4252',
      'button.secondaryForeground': '#d8dee9',
      'button.secondaryHoverBackground': '#434c5e',
      'list.hoverBackground': 'rgba(136, 192, 208, 0.1)',
      'list.activeSelectionBackground': '#434c5e',
      'list.activeSelectionForeground': '#eceff4',
      'badge.background': '#5e81ac',
      'badge.foreground': '#eceff4',
      'textLink.foreground': '#88c0d0',
      'textLink.activeForeground': '#8fbcbb',
    },
  },
  {
    id: 'Tokyo Night',
    label: 'Tokyo Night',
    description: '深邃夜蓝暗色主题',
    kind: ColorThemeKind.Dark,
    builtin: true,
    colors: {
      'editor.background': '#1a1b26',
      'editor.foreground': '#c0caf5',
      'foreground': '#c0caf5',
      'descriptionForeground': '#7982a9',
      'sideBar.background': '#16161e',
      'sideBar.foreground': '#a9b1d6',
      'sideBar.border': '#292e42',
      'activityBar.background': '#16161e',
      'panel.background': '#16161e',
      'panel.border': '#292e42',
      'statusBar.background': '#16161e',
      'statusBar.foreground': '#a9b1d6',
      'statusBarItem.hoverBackground': 'rgba(255, 255, 255, 0.1)',
      'tab.activeBackground': '#1a1b26',
      'tab.inactiveBackground': '#16161e',
      'tab.hoverBackground': '#24283b',
      'input.background': '#24283b',
      'input.foreground': '#c0caf5',
      'input.border': '#3b4261',
      'focusBorder': '#7aa2f7',
      'button.background': '#7aa2f7',
      'button.foreground': '#15161e',
      'button.hoverBackground': '#89b4fa',
      'button.secondaryBackground': '#24283b',
      'button.secondaryForeground': '#c0caf5',
      'button.secondaryHoverBackground': '#2f3549',
      'list.hoverBackground': 'rgba(122, 162, 247, 0.1)',
      'list.activeSelectionBackground': '#283457',
      'list.activeSelectionForeground': '#c0caf5',
      'badge.background': '#3d59a1',
      'badge.foreground': '#c0caf5',
      'textLink.foreground': '#7aa2f7',
      'textLink.activeForeground': '#7dcfff',
    },
  },
  {
    id: 'GitHub Light',
    label: 'GitHub Light',
    description: '高清晰度清爽亮白主题',
    kind: ColorThemeKind.Light,
    builtin: true,
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#24292f',
      'foreground': '#24292f',
      'descriptionForeground': '#57606a',
      'sideBar.background': '#f6f8fa',
      'sideBar.foreground': '#24292f',
      'sideBar.border': '#d0d7de',
      'activityBar.background': '#f0f3f6',
      'panel.background': '#f6f8fa',
      'panel.border': '#d0d7de',
      'statusBar.background': '#f6f8fa',
      'statusBar.foreground': '#24292f',
      'statusBarItem.hoverBackground': 'rgba(0, 0, 0, 0.06)',
      'tab.activeBackground': '#ffffff',
      'tab.inactiveBackground': '#f6f8fa',
      'tab.hoverBackground': '#eaeef2',
      'input.background': '#ffffff',
      'input.foreground': '#24292f',
      'input.border': '#d0d7de',
      'focusBorder': '#0969da',
      'button.background': '#0969da',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#0860ca',
      'button.secondaryBackground': '#f3f4f6',
      'button.secondaryForeground': '#24292f',
      'button.secondaryHoverBackground': '#e5e7eb',
      'list.hoverBackground': 'rgba(9, 105, 218, 0.06)',
      'list.activeSelectionBackground': 'rgba(9, 105, 218, 0.14)',
      'list.activeSelectionForeground': '#0969da',
      'badge.background': '#0969da',
      'badge.foreground': '#ffffff',
      'textLink.foreground': '#0969da',
      'textLink.activeForeground': '#0550ae',
    },
  },
  {
    id: 'Default High Contrast',
    label: '高对比度深色 (High Contrast)',
    description: 'VS Code 高对比度暗色主题',
    kind: ColorThemeKind.HighContrast,
    builtin: true,
    colors: {
      'editor.background': '#000000',
      'editor.foreground': '#ffffff',
      'foreground': '#ffffff',
      'descriptionForeground': '#d4d4d4',
      'sideBar.background': '#000000',
      'sideBar.foreground': '#ffffff',
      'sideBar.border': '#6fc3df',
      'activityBar.background': '#000000',
      'panel.background': '#000000',
      'panel.border': '#6fc3df',
      'statusBar.background': '#000000',
      'statusBar.foreground': '#ffffff',
      'statusBarItem.hoverBackground': 'rgba(255, 255, 255, 0.2)',
      'tab.activeBackground': '#000000',
      'tab.inactiveBackground': '#000000',
      'tab.hoverBackground': '#1b1b1b',
      'input.background': '#000000',
      'input.foreground': '#ffffff',
      'input.border': '#6fc3df',
      'focusBorder': '#f38518',
      'button.background': '#000000',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#1b1b1b',
      'button.secondaryBackground': '#000000',
      'button.secondaryForeground': '#ffffff',
      'button.secondaryHoverBackground': '#1b1b1b',
      'list.hoverBackground': 'rgba(255, 255, 255, 0.14)',
      'list.activeSelectionBackground': '#000000',
      'list.activeSelectionForeground': '#ffffff',
      'badge.background': '#f38518',
      'badge.foreground': '#000000',
      'textLink.foreground': '#3794ff',
      'textLink.activeForeground': '#3794ff',
    },
  },
  {
    id: 'Default High Contrast Light',
    label: '高对比度浅色 (High Contrast Light)',
    description: 'VS Code 高对比度浅色主题',
    kind: ColorThemeKind.HighContrastLight,
    builtin: true,
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#292929',
      'foreground': '#292929',
      'descriptionForeground': '#4a4a4a',
      'sideBar.background': '#ffffff',
      'sideBar.foreground': '#292929',
      'sideBar.border': '#0f4a85',
      'activityBar.background': '#ffffff',
      'panel.background': '#ffffff',
      'panel.border': '#0f4a85',
      'statusBar.background': '#ffffff',
      'statusBar.foreground': '#292929',
      'statusBarItem.hoverBackground': 'rgba(0, 0, 0, 0.1)',
      'tab.activeBackground': '#ffffff',
      'tab.inactiveBackground': '#ffffff',
      'tab.hoverBackground': '#f0f0f0',
      'input.background': '#ffffff',
      'input.foreground': '#292929',
      'input.border': '#0f4a85',
      'focusBorder': '#006bbd',
      'button.background': '#0f4a85',
      'button.foreground': '#ffffff',
      'button.hoverBackground': '#093460',
      'button.secondaryBackground': '#ffffff',
      'button.secondaryForeground': '#292929',
      'button.secondaryHoverBackground': '#f0f0f0',
      'list.hoverBackground': 'rgba(15, 74, 133, 0.1)',
      'list.activeSelectionBackground': '#0f4a85',
      'list.activeSelectionForeground': '#ffffff',
      'badge.background': '#0f4a85',
      'badge.foreground': '#ffffff',
      'textLink.foreground': '#0f4a85',
      'textLink.activeForeground': '#0f4a85',
    },
  },
];

let customThemesCache: CodeThemeDefinition[] | null = null;
const appliedCustomCssKeys = new Set<string>();
let activeTheme: CodeThemeDefinition = BUILTIN_COLOR_THEMES[0]!;
let activeMonacoThemeName = 'vs-dark';

function monacoSafeId(id: string): string {
  return `anh-theme-${id.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`;
}

function monacoBaseFor(kind: ColorThemeKind): monaco.editor.BuiltinTheme {
  if (kind === ColorThemeKind.Light) return 'vs';
  if (kind === ColorThemeKind.HighContrast) return 'hc-black';
  if (kind === ColorThemeKind.HighContrastLight) return 'hc-light';
  return 'vs-dark';
}

export function isDarkColorThemeKind(kind: ColorThemeKind): boolean {
  return kind === ColorThemeKind.Dark || kind === ColorThemeKind.HighContrast;
}

export function loadCustomColorThemes(): CodeThemeDefinition[] {
  if (customThemesCache) return customThemesCache;
  try {
    if (typeof localStorage === 'undefined') {
      customThemesCache = [];
      return customThemesCache;
    }
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) {
      customThemesCache = [];
      return customThemesCache;
    }
    const parsed: unknown = JSON.parse(raw);
    customThemesCache = Array.isArray(parsed)
      ? parsed.filter(
          (item): item is CodeThemeDefinition =>
            !!item &&
            typeof item === 'object' &&
            typeof (item as CodeThemeDefinition).id === 'string' &&
            typeof (item as CodeThemeDefinition).label === 'string' &&
            typeof (item as CodeThemeDefinition).colors === 'object',
        )
      : [];
  } catch {
    customThemesCache = [];
  }
  return customThemesCache;
}

function saveCustomColorThemes(themes: CodeThemeDefinition[]): void {
  customThemesCache = themes;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(themes));
    }
  } catch {
    // Ignore quota errors in constrained environments.
  }
}

export function listColorThemes(): CodeThemeDefinition[] {
  return [...BUILTIN_COLOR_THEMES, ...loadCustomColorThemes()];
}

export function findColorTheme(id: string): CodeThemeDefinition | undefined {
  return listColorThemes().find((theme) => theme.id === id);
}

export function getActiveColorThemeDefinition(): CodeThemeDefinition {
  return activeTheme;
}

export function getActiveMonacoThemeId(): string {
  return activeMonacoThemeName;
}

function normalizeHexColor(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
}

function parseTokenColors(raw: unknown): monaco.editor.ITokenThemeRule[] {
  if (!Array.isArray(raw)) return [];
  const rules: monaco.editor.ITokenThemeRule[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as { scope?: unknown; settings?: unknown };
    if (!item.settings || typeof item.settings !== 'object') continue;
    const settings = item.settings as { foreground?: unknown; background?: unknown; fontStyle?: unknown };
    const scopes =
      typeof item.scope === 'string'
        ? item.scope.split(',').map((part) => part.trim()).filter(Boolean)
        : Array.isArray(item.scope)
          ? item.scope.filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
          : [''];
    const foreground = typeof settings.foreground === 'string' ? normalizeHexColor(settings.foreground) : undefined;
    const background = typeof settings.background === 'string' ? normalizeHexColor(settings.background) : undefined;
    const fontStyle = typeof settings.fontStyle === 'string' ? settings.fontStyle : undefined;
    if (!foreground && !background && !fontStyle) continue;
    for (const token of scopes) {
      rules.push({
        token,
        ...(foreground ? { foreground } : {}),
        ...(background ? { background } : {}),
        ...(fontStyle ? { fontStyle } : {}),
      });
    }
  }
  return rules;
}

/** Parses a standard VS Code color theme JSON/JSONC file into a Lite Editor theme definition. */
export function parseVsCodeThemeJson(text: string, fallbackName = 'Custom Theme'): CodeThemeDefinition {
  const parsed = parseJsonc(text) as ImportedVsCodeThemeJson | undefined;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('无效的 VS Code 主题文件：顶层必须是 JSON 对象');
  }
  const name =
    typeof parsed.name === 'string' && parsed.name.trim()
      ? parsed.name.trim()
      : fallbackName.replace(/\.jsonc?$/i, '').trim() || 'Custom Theme';
  const rawType = typeof parsed.type === 'string' ? parsed.type.toLowerCase() : 'dark';
  const kind =
    rawType === 'light'
      ? ColorThemeKind.Light
      : rawType === 'hc' || rawType === 'hcblack' || rawType === 'highcontrast'
        ? ColorThemeKind.HighContrast
        : rawType === 'hclight' || rawType === 'highcontrastlight'
          ? ColorThemeKind.HighContrastLight
          : ColorThemeKind.Dark;

  const baseTheme =
    BUILTIN_COLOR_THEMES.find((item) => item.kind === kind) ?? BUILTIN_COLOR_THEMES[0]!;
  const importedColors: Record<string, string> = {};
  if (parsed.colors && typeof parsed.colors === 'object' && !Array.isArray(parsed.colors)) {
    for (const [key, value] of Object.entries(parsed.colors as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) {
        importedColors[key] = value.trim();
      }
    }
  }
  const colors: Record<string, string> = { ...baseTheme.colors, ...importedColors };
  // Derive core surface tokens from imported editor/sidebar colors when the JSON omits them.
  const importedEditorBg = importedColors['editor.background'];
  const importedSideBarBg = importedColors['sideBar.background'] || importedEditorBg;
  const importedFg = importedColors['editor.foreground'] || importedColors['foreground'];
  if (importedEditorBg) {
    if (!importedColors['tab.activeBackground']) colors['tab.activeBackground'] = importedEditorBg;
    if (!importedColors['input.background']) colors['input.background'] = importedEditorBg;
  }
  if (importedSideBarBg) {
    if (!importedColors['activityBar.background']) colors['activityBar.background'] = importedSideBarBg;
    if (!importedColors['panel.background']) colors['panel.background'] = importedSideBarBg;
    if (!importedColors['statusBar.background']) colors['statusBar.background'] = importedSideBarBg;
    if (!importedColors['tab.inactiveBackground']) colors['tab.inactiveBackground'] = importedSideBarBg;
    if (!importedColors['titleBar.activeBackground']) colors['titleBar.activeBackground'] = importedSideBarBg;
  }
  if (importedFg) {
    if (!importedColors['foreground']) colors['foreground'] = importedFg;
    if (!importedColors['sideBar.foreground']) colors['sideBar.foreground'] = importedFg;
    if (!importedColors['statusBar.foreground']) colors['statusBar.foreground'] = importedFg;
    if (!importedColors['input.foreground']) colors['input.foreground'] = importedFg;
    if (!importedColors['titleBar.activeForeground']) colors['titleBar.activeForeground'] = importedFg;
  }
  return {
    id: `custom:${name}`,
    label: `${name} (自定义)`,
    description: '导入的 VS Code 主题',
    kind,
    builtin: false,
    colors,
    tokenRules: parseTokenColors(parsed.tokenColors),
  };
}

export function importVsCodeThemeJson(text: string, fallbackName?: string): CodeThemeDefinition {
  const theme = parseVsCodeThemeJson(text, fallbackName);
  const existing = loadCustomColorThemes().filter((item) => item.id !== theme.id);
  saveCustomColorThemes([...existing, theme]);
  return theme;
}

export function removeCustomColorTheme(id: string): boolean {
  const existing = loadCustomColorThemes();
  const next = existing.filter((item) => item.id !== id);
  if (next.length === existing.length) return false;
  saveCustomColorThemes(next);
  return true;
}

export function buildCssVariables(theme: CodeThemeDefinition): Record<string, string> {
  const c = theme.colors;
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(c)) {
    vars[`--vscode-${key.replace(/\./g, '-')}`] = value;
  }
  const isDark = isDarkColorThemeKind(theme.kind);
  const editorBg = c['editor.background'] || (isDark ? '#1f1f1f' : '#ffffff');
  const editorFg = c['editor.foreground'] || c['foreground'] || (isDark ? '#cccccc' : '#3b3b3b');
  const sideBarBg = c['sideBar.background'] || editorBg;
  const activityBg = c['activityBar.background'] || sideBarBg;
  const border = c['sideBar.border'] || c['panel.border'] || c['input.border'] || (isDark ? '#2c333d' : '#d1d5db');
  const accent = c['focusBorder'] || c['button.background'] || '#4dabf7';
  const muted = c['descriptionForeground'] || (isDark ? '#9aa6b4' : '#6b7280');

  // Ensure every core workbench token has a theme-derived value so body.theme-dark/light defaults never shadow it.
  vars['--vscode-editor-background'] ||= editorBg;
  vars['--vscode-editor-foreground'] ||= editorFg;
  vars['--vscode-foreground'] ||= editorFg;
  vars['--vscode-sideBar-background'] ||= sideBarBg;
  vars['--vscode-sideBar-foreground'] ||= editorFg;
  vars['--vscode-sideBar-border'] ||= border;
  vars['--vscode-activityBar-background'] ||= activityBg;
  vars['--vscode-panel-background'] ||= sideBarBg;
  vars['--vscode-panel-border'] ||= border;
  vars['--vscode-statusBar-background'] ||= sideBarBg;
  vars['--vscode-statusBar-foreground'] ||= editorFg;
  vars['--vscode-statusBarItem-hoverBackground'] ||= isDark
    ? 'rgba(255, 255, 255, 0.12)'
    : 'rgba(0, 0, 0, 0.08)';
  vars['--vscode-titleBar-activeBackground'] ||= activityBg;
  vars['--vscode-titleBar-activeForeground'] ||= editorFg;
  vars['--vscode-tab-activeBackground'] ||= editorBg;
  vars['--vscode-tab-inactiveBackground'] ||= sideBarBg;
  vars['--vscode-tab-hoverBackground'] ||=
    c['list.hoverBackground'] || (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)');
  vars['--vscode-input-background'] ||= editorBg;
  vars['--vscode-input-foreground'] ||= editorFg;
  vars['--vscode-input-border'] ||= border;
  vars['--vscode-focusBorder'] ||= accent;
  vars['--vscode-descriptionForeground'] ||= muted;
  vars['--vscode-button-background'] ||= accent;
  vars['--vscode-button-foreground'] ||= isDark ? '#ffffff' : '#ffffff';
  vars['--vscode-button-hoverBackground'] ||= accent;
  vars['--vscode-button-secondaryBackground'] ||= sideBarBg;
  vars['--vscode-button-secondaryForeground'] ||= editorFg;
  vars['--vscode-button-secondaryHoverBackground'] ||= border;
  vars['--vscode-list-hoverBackground'] ||= isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)';
  vars['--vscode-list-activeSelectionBackground'] ||= isDark ? 'rgba(77, 171, 247, 0.22)' : 'rgba(37, 99, 235, 0.14)';
  vars['--vscode-list-activeSelectionForeground'] ||= isDark ? '#ffffff' : '#111827';

  // Derived VS Code tokens consumed by Writing Dashboard, Milkdown overlays, and Code webviews.
  vars['--vscode-editorCursor-foreground'] ||= c['editorCursor.foreground'] || editorFg;
  vars['--vscode-editor-selectionBackground'] ||=
    c['editor.selectionBackground'] ||
    (isDark ? 'rgba(77, 171, 247, 0.30)' : 'rgba(37, 99, 235, 0.22)');
  vars['--vscode-editor-selectionForeground'] ||= c['editor.selectionForeground'] || editorFg;
  vars['--vscode-editorWidget-background'] ||= c['panel.background'] || sideBarBg;
  vars['--vscode-editorWidget-foreground'] ||= editorFg;
  vars['--vscode-editorWidget-border'] ||= border;
  vars['--vscode-editorSuggestWidget-background'] ||=
    c['editorSuggestWidget.background'] || vars['--vscode-editorWidget-background'];
  vars['--vscode-editorSuggestWidget-foreground'] ||=
    c['editorSuggestWidget.foreground'] || editorFg;
  vars['--vscode-editorSuggestWidget-border'] ||=
    c['editorSuggestWidget.border'] || border;
  vars['--vscode-editorSuggestWidget-selectedBackground'] ||=
    c['editorSuggestWidget.selectedBackground'] || vars['--vscode-list-activeSelectionBackground'];
  vars['--vscode-editorSuggestWidget-selectedForeground'] ||=
    c['editorSuggestWidget.selectedForeground'] || vars['--vscode-list-activeSelectionForeground'];
  vars['--vscode-editorHoverWidget-background'] ||=
    c['editorHoverWidget.background'] || vars['--vscode-editorWidget-background'];
  vars['--vscode-editorHoverWidget-foreground'] ||=
    c['editorHoverWidget.foreground'] || editorFg;
  vars['--vscode-editorHoverWidget-border'] ||=
    c['editorHoverWidget.border'] || border;
  vars['--vscode-input-placeholderForeground'] ||= c['input.placeholderForeground'] || muted;
  vars['--vscode-dropdown-background'] ||= c['dropdown.background'] || vars['--vscode-input-background'];
  vars['--vscode-dropdown-foreground'] ||= c['dropdown.foreground'] || editorFg;
  vars['--vscode-dropdown-border'] ||= c['dropdown.border'] || border;
  vars['--vscode-textSeparator-foreground'] ||= c['textSeparator.foreground'] || border;
  vars['--vscode-textCodeBlock-background'] ||=
    c['textCodeBlock.background'] ||
    (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)');
  vars['--vscode-editor-inactiveSelectionBackground'] ||= c['list.activeSelectionBackground'] || (isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)');
  vars['--vscode-charts-green'] ||= isDark ? '#89d185' : '#2e7d32';
  vars['--vscode-charts-yellow'] ||= isDark ? '#cca700' : '#b58900';

  // Scrollbar slider tokens (follows imported VS Code theme or derives clean light/dark defaults).
  vars['--vscode-scrollbarSlider-background'] ||= isDark
    ? 'rgba(154, 166, 180, 0.28)'
    : 'rgba(100, 100, 100, 0.24)';
  vars['--vscode-scrollbarSlider-hoverBackground'] ||= isDark
    ? 'rgba(154, 166, 180, 0.45)'
    : 'rgba(100, 100, 100, 0.42)';
  vars['--vscode-scrollbarSlider-activeBackground'] ||= isDark
    ? 'rgba(154, 166, 180, 0.58)'
    : 'rgba(100, 100, 100, 0.56)';

  // Legacy aliases consumed by Lite Editor Vue styles.
  vars['--vscode-main-bg'] = editorBg;
  vars['--vscode-sidebar-bg'] = sideBarBg;
  vars['--vscode-activity-bg'] = activityBg;
  vars['--vscode-border'] = border;
  vars['--vscode-text'] = editorFg;
  vars['--vscode-muted'] = muted;
  vars['--vscode-accent'] = accent;
  vars['--vscode-slider-background'] = border;
  vars['--vscode-button-border'] = c['button.border'] || accent;
  vars['--vscode-button-secondaryBorder'] = c['button.secondaryBorder'] || border;
  return vars;
}

function applyMonacoTheme(theme: CodeThemeDefinition): string {
  const name = monacoSafeId(theme.id);
  const monacoColors: Record<string, string> = {};
  for (const [key, value] of Object.entries(theme.colors)) {
    if (value.startsWith('#')) monacoColors[key] = value;
  }
  const editorApi = monacoEditorApi;
  if (!editorApi) {
    if (typeof window !== 'undefined' && !monacoImportPending) {
      monacoImportPending = true;
      void import('monaco-editor')
        .then((mod) => {
          registerMonacoThemeEngine(mod.editor);
        })
        .catch(() => {
          monacoImportPending = false;
        });
    }
    return monacoBaseFor(theme.kind);
  }
  try {
    if (typeof editorApi.defineTheme === 'function') {
      editorApi.defineTheme(name, {
        base: monacoBaseFor(theme.kind),
        inherit: true,
        rules: theme.tokenRules ?? [],
        colors: monacoColors,
      });
    }
    if (typeof editorApi.setTheme === 'function') {
      editorApi.setTheme(name);
    }
    return name;
  } catch {
    return monacoBaseFor(theme.kind);
  }
}

export function resolveThemeForSelection(
  colorTheme: string,
  mode: 'light' | 'dark' | 'auto',
  prefersDark: boolean,
): CodeThemeDefinition {
  if (colorTheme && colorTheme !== 'auto') {
    const matched = findColorTheme(colorTheme);
    if (matched) return matched;
  }
  const dark = mode === 'dark' ? true : mode === 'light' ? false : prefersDark;
  return findColorTheme(dark ? 'Default Dark Modern' : 'Default Light Modern') ?? BUILTIN_COLOR_THEMES[0]!;
}

/** Applies a VS Code color theme to DOM CSS variables, body theme classes, and Monaco editors. */
export function applyCodeColorTheme(theme: CodeThemeDefinition): CodeThemeDefinition {
  activeTheme = theme;
  activeMonacoThemeName = applyMonacoTheme(theme);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const body = document.body;
    const vars = buildCssVariables(theme);
    for (const previousKey of appliedCustomCssKeys) {
      if (!(previousKey in vars)) {
        root.style.removeProperty(previousKey);
        body?.style.removeProperty(previousKey);
      }
    }
    appliedCustomCssKeys.clear();
    // Apply on BOTH <html> and <body> so body.theme-dark / body.theme-light fallback rules
    // in app.scss never shadow the active color theme's CSS custom properties.
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
      body?.style.setProperty(key, value);
      appliedCustomCssKeys.add(key);
    }
    const isDark = isDarkColorThemeKind(theme.kind);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    if (body) {
      body.style.colorScheme = isDark ? 'dark' : 'light';
      const classes = body.classList;
      classes.remove(
        'theme-light',
        'theme-dark',
        'vscode-light',
        'vscode-dark',
        'vscode-high-contrast',
        'vscode-high-contrast-light',
      );
      classes.add(isDark ? 'theme-dark' : 'theme-light');
      if (theme.kind === ColorThemeKind.HighContrast) classes.add('vscode-high-contrast');
      else if (theme.kind === ColorThemeKind.HighContrastLight) classes.add('vscode-high-contrast-light');
      else classes.add(isDark ? 'vscode-dark' : 'vscode-light');
      body.dataset.anhColorTheme = theme.id;
    }
  }
  return theme;
}
