import { reactive, watch } from 'vue';
import { storage } from './storage';

export type MilkdownLayoutPreset = 'full' | 'focus' | 'word' | 'manuscript' | 'compact';

export type MilkdownThemeId =
  | 'workbench'
  | 'word-paper'
  | 'sepia'
  | 'sage'
  | 'dark-modern'
  | 'midnight-ink'
  | 'nord';

export type MilkdownFontFamilyId = 'serif' | 'sans' | 'songti' | 'kaiti' | 'mono';

export interface MilkdownAppearanceSettings {
  layout: MilkdownLayoutPreset;
  theme: MilkdownThemeId;
  fontFamily: MilkdownFontFamilyId;
  fontSize: number;
  lineHeight: number;
  paragraphSpacing: number;
  pageWidth: number;
  firstLineIndent: boolean;
}

export interface MilkdownLayoutMeta {
  id: MilkdownLayoutPreset;
  label: string;
  description: string;
  defaults: Partial<MilkdownAppearanceSettings>;
}

export interface MilkdownThemeMeta {
  id: MilkdownThemeId;
  label: string;
  swatch: string;
  swatchText: string;
  isLight: boolean | 'workbench';
  vars: Record<string, string>;
}

export const MILKDOWN_LAYOUT_PRESETS: readonly MilkdownLayoutMeta[] = [
  {
    id: 'full',
    label: '全宽',
    description: '铺满编辑区域，适合大屏浏览',
    defaults: {
      pageWidth: 1000,
      fontSize: 16,
      lineHeight: 1.75,
      paragraphSpacing: 0.75,
      firstLineIndent: false,
    },
  },
  {
    id: 'focus',
    label: '专注居中',
    description: '居中单栏舒适阅读宽度',
    defaults: {
      pageWidth: 760,
      fontSize: 16,
      lineHeight: 1.8,
      paragraphSpacing: 0.85,
      firstLineIndent: false,
    },
  },
  {
    id: 'word',
    label: '仿 Word',
    description: 'A4 纸张卡片、经典页边距与柔和纸张阴影',
    defaults: {
      pageWidth: 816,
      fontSize: 15,
      lineHeight: 1.75,
      paragraphSpacing: 0.65,
      firstLineIndent: true,
      fontFamily: 'songti',
    },
  },
  {
    id: 'manuscript',
    label: '小说精排',
    description: '中文长篇写作排版：首行缩进、舒展行距',
    defaults: {
      pageWidth: 780,
      fontSize: 17,
      lineHeight: 1.95,
      paragraphSpacing: 0.6,
      firstLineIndent: true,
      fontFamily: 'serif',
    },
  },
  {
    id: 'compact',
    label: '紧凑大纲',
    description: '高信息密度，适合设定集与大纲编辑',
    defaults: {
      pageWidth: 960,
      fontSize: 14,
      lineHeight: 1.55,
      paragraphSpacing: 0.45,
      firstLineIndent: false,
      fontFamily: 'sans',
    },
  },
];

export const MILKDOWN_THEMES: readonly MilkdownThemeMeta[] = [
  {
    id: 'workbench',
    label: '跟随工作台',
    swatch: 'linear-gradient(135deg, #252526 50%, #f3f3f3 50%)',
    swatchText: '#ffffff',
    isLight: 'workbench',
    vars: {
      '--md-canvas-bg': 'var(--vscode-sideBar-background, var(--vscode-editor-background, #181a1f))',
      '--md-paper-bg': 'var(--vscode-editor-background, #1e1e1e)',
      '--md-paper-border': 'var(--vscode-panel-border, rgba(128, 128, 128, 0.24))',
      '--md-paper-shadow': '0 6px 28px rgba(0, 0, 0, 0.28)',
      '--md-text': 'var(--vscode-editor-foreground, #d4d4d4)',
      '--md-heading': 'var(--vscode-editor-foreground, #e8e8e8)',
      '--md-muted': 'var(--vscode-descriptionForeground, #9ca3af)',
      '--md-accent': 'var(--vscode-textLink-foreground, #4dabf7)',
      '--md-caret': 'var(--vscode-editorCursor-foreground, var(--vscode-editor-foreground, #ffffff))',
      '--md-icon': 'var(--vscode-descriptionForeground, var(--vscode-editor-foreground, #9ca3af))',
      '--md-selection-bg': 'var(--vscode-editor-selectionBackground, rgba(77, 171, 247, 0.30))',
      '--md-selection-fg': 'var(--vscode-editor-selectionForeground, var(--vscode-editor-foreground, inherit))',
      '--md-widget-bg': 'var(--vscode-editorWidget-background, var(--vscode-sideBar-background, #252526))',
      '--md-widget-border': 'var(--vscode-editorWidget-border, var(--vscode-panel-border, rgba(128, 128, 128, 0.36)))',
      '--md-widget-hover': 'var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.14))',
      '--md-widget-selected': 'var(--vscode-list-activeSelectionBackground, rgba(77, 171, 247, 0.24))',
      '--md-quote-bg': 'rgba(128, 128, 128, 0.08)',
      '--md-code-bg': 'var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.16))',
      '--md-tag-bg': 'rgba(77, 171, 247, 0.14)',
      '--md-tag-border': 'rgba(77, 171, 247, 0.42)',
      '--md-tag-color': 'var(--vscode-textLink-foreground, #74c0fc)',
      '--md-wikilink-bg': 'rgba(130, 170, 255, 0.12)',
      '--md-wikilink-color': 'var(--vscode-textLink-foreground, #6eb5ff)',
      '--md-comment-bg': 'rgba(128, 128, 128, 0.14)',
      '--md-mark-bg': 'rgba(250, 204, 21, 0.28)',
    },
  },
  {
    id: 'word-paper',
    label: 'Word 经典白纸',
    swatch: '#ffffff',
    swatchText: '#1f4e79',
    isLight: true,
    vars: {
      '--md-canvas-bg': '#e6e8ec',
      '--md-paper-bg': '#ffffff',
      '--md-paper-border': '#cfd5de',
      '--md-paper-shadow': '0 4px 20px rgba(15, 23, 42, 0.12), 0 1px 4px rgba(15, 23, 42, 0.08)',
      '--md-text': '#1f2328',
      '--md-heading': '#1f4e79',
      '--md-muted': '#57606a',
      '--md-accent': '#2b579a',
      '--md-caret': '#1f4e79',
      '--md-icon': '#4b5563',
      '--md-selection-bg': 'rgba(43, 87, 154, 0.24)',
      '--md-selection-fg': '#0f172a',
      '--md-widget-bg': '#f8fafc',
      '--md-widget-border': '#cbd5e1',
      '--md-widget-hover': 'rgba(43, 87, 154, 0.10)',
      '--md-widget-selected': 'rgba(43, 87, 154, 0.18)',
      '--md-quote-bg': '#f4f6f9',
      '--md-code-bg': '#f1f3f6',
      '--md-tag-bg': 'rgba(43, 87, 154, 0.10)',
      '--md-tag-border': 'rgba(43, 87, 154, 0.36)',
      '--md-tag-color': '#1f4e79',
      '--md-wikilink-bg': 'rgba(43, 87, 154, 0.08)',
      '--md-wikilink-color': '#2b579a',
      '--md-comment-bg': 'rgba(100, 116, 139, 0.12)',
      '--md-mark-bg': 'rgba(255, 235, 59, 0.45)',
    },
  },
  {
    id: 'sepia',
    label: '暖黄羊皮纸',
    swatch: '#f6f0e1',
    swatchText: '#5b432c',
    isLight: true,
    vars: {
      '--md-canvas-bg': '#e7dec9',
      '--md-paper-bg': '#f8f2e4',
      '--md-paper-border': '#d8cbb0',
      '--md-paper-shadow': '0 4px 20px rgba(72, 52, 24, 0.12)',
      '--md-text': '#3b2f23',
      '--md-heading': '#6b4423',
      '--md-muted': '#6e5d48',
      '--md-accent': '#9c5a25',
      '--md-caret': '#7c3f14',
      '--md-icon': '#634f3b',
      '--md-selection-bg': 'rgba(156, 90, 37, 0.24)',
      '--md-selection-fg': '#2a1f15',
      '--md-widget-bg': '#f3ead6',
      '--md-widget-border': '#cbbba0',
      '--md-widget-hover': 'rgba(156, 90, 37, 0.11)',
      '--md-widget-selected': 'rgba(156, 90, 37, 0.20)',
      '--md-quote-bg': 'rgba(156, 90, 37, 0.07)',
      '--md-code-bg': 'rgba(112, 86, 52, 0.10)',
      '--md-tag-bg': 'rgba(156, 90, 37, 0.12)',
      '--md-tag-border': 'rgba(156, 90, 37, 0.38)',
      '--md-tag-color': '#8a4c1d',
      '--md-wikilink-bg': 'rgba(156, 90, 37, 0.09)',
      '--md-wikilink-color': '#8a4c1d',
      '--md-comment-bg': 'rgba(125, 108, 87, 0.14)',
      '--md-mark-bg': 'rgba(234, 179, 8, 0.32)',
    },
  },
  {
    id: 'sage',
    label: '护眼豆沙绿',
    swatch: '#e9f4eb',
    swatchText: '#234c34',
    isLight: true,
    vars: {
      '--md-canvas-bg': '#d7e6da',
      '--md-paper-bg': '#edf6ef',
      '--md-paper-border': '#bfd6c4',
      '--md-paper-shadow': '0 4px 20px rgba(24, 62, 38, 0.10)',
      '--md-text': '#1f3326',
      '--md-heading': '#1c5434',
      '--md-muted': '#47614f',
      '--md-accent': '#236b43',
      '--md-caret': '#14532d',
      '--md-icon': '#385844',
      '--md-selection-bg': 'rgba(35, 107, 67, 0.22)',
      '--md-selection-fg': '#122419',
      '--md-widget-bg': '#e2efe5',
      '--md-widget-border': '#adc8b3',
      '--md-widget-hover': 'rgba(35, 107, 67, 0.11)',
      '--md-widget-selected': 'rgba(35, 107, 67, 0.20)',
      '--md-quote-bg': 'rgba(35, 107, 67, 0.07)',
      '--md-code-bg': 'rgba(35, 107, 67, 0.10)',
      '--md-tag-bg': 'rgba(35, 107, 67, 0.12)',
      '--md-tag-border': 'rgba(35, 107, 67, 0.38)',
      '--md-tag-color': '#1c5434',
      '--md-wikilink-bg': 'rgba(35, 107, 67, 0.09)',
      '--md-wikilink-color': '#1d623c',
      '--md-comment-bg': 'rgba(81, 108, 89, 0.14)',
      '--md-mark-bg': 'rgba(250, 204, 21, 0.36)',
    },
  },
  {
    id: 'dark-modern',
    label: '柔和暗夜',
    swatch: '#1e2127',
    swatchText: '#d8dee9',
    isLight: false,
    vars: {
      '--md-canvas-bg': '#14161a',
      '--md-paper-bg': '#1e2127',
      '--md-paper-border': '#2f3541',
      '--md-paper-shadow': '0 8px 32px rgba(0, 0, 0, 0.45)',
      '--md-text': '#d8dee9',
      '--md-heading': '#eef2f9',
      '--md-muted': '#96a1b5',
      '--md-accent': '#61afef',
      '--md-caret': '#7ec3ff',
      '--md-icon': '#a6b1c4',
      '--md-selection-bg': 'rgba(97, 175, 239, 0.32)',
      '--md-selection-fg': '#ffffff',
      '--md-widget-bg': '#252932',
      '--md-widget-border': '#3d4556',
      '--md-widget-hover': 'rgba(255, 255, 255, 0.09)',
      '--md-widget-selected': 'rgba(97, 175, 239, 0.26)',
      '--md-quote-bg': 'rgba(97, 175, 239, 0.07)',
      '--md-code-bg': 'rgba(255, 255, 255, 0.07)',
      '--md-tag-bg': 'rgba(97, 175, 239, 0.16)',
      '--md-tag-border': 'rgba(97, 175, 239, 0.45)',
      '--md-tag-color': '#7ec3ff',
      '--md-wikilink-bg': 'rgba(97, 175, 239, 0.12)',
      '--md-wikilink-color': '#7ec3ff',
      '--md-comment-bg': 'rgba(139, 149, 167, 0.16)',
      '--md-mark-bg': 'rgba(229, 192, 123, 0.28)',
    },
  },
  {
    id: 'midnight-ink',
    label: '夜间暖墨',
    swatch: '#1c1917',
    swatchText: '#e5b567',
    isLight: false,
    vars: {
      '--md-canvas-bg': '#12100f',
      '--md-paper-bg': '#1c1917',
      '--md-paper-border': '#322b26',
      '--md-paper-shadow': '0 8px 32px rgba(0, 0, 0, 0.5)',
      '--md-text': '#e7e2da',
      '--md-heading': '#f3d096',
      '--md-muted': '#aa9f92',
      '--md-accent': '#e5b567',
      '--md-caret': '#f3d096',
      '--md-icon': '#b8ab9c',
      '--md-selection-bg': 'rgba(229, 181, 103, 0.30)',
      '--md-selection-fg': '#fffaf2',
      '--md-widget-bg': '#26211e',
      '--md-widget-border': '#463b34',
      '--md-widget-hover': 'rgba(255, 245, 230, 0.09)',
      '--md-widget-selected': 'rgba(229, 181, 103, 0.24)',
      '--md-quote-bg': 'rgba(229, 181, 103, 0.08)',
      '--md-code-bg': 'rgba(255, 245, 230, 0.07)',
      '--md-tag-bg': 'rgba(229, 181, 103, 0.15)',
      '--md-tag-border': 'rgba(229, 181, 103, 0.42)',
      '--md-tag-color': '#f0c982',
      '--md-wikilink-bg': 'rgba(229, 181, 103, 0.11)',
      '--md-wikilink-color': '#f0c982',
      '--md-comment-bg': 'rgba(156, 146, 134, 0.16)',
      '--md-mark-bg': 'rgba(234, 179, 8, 0.25)',
    },
  },
  {
    id: 'nord',
    label: 'Nord 极夜蓝',
    swatch: '#2e3440',
    swatchText: '#88c0d0',
    isLight: false,
    vars: {
      '--md-canvas-bg': '#242933',
      '--md-paper-bg': '#2e3440',
      '--md-paper-border': '#434c5e',
      '--md-paper-shadow': '0 8px 32px rgba(15, 20, 30, 0.45)',
      '--md-text': '#d8dee9',
      '--md-heading': '#88c0d0',
      '--md-muted': '#9fb0c4',
      '--md-accent': '#88c0d0',
      '--md-caret': '#88c0d0',
      '--md-icon': '#aebccf',
      '--md-selection-bg': 'rgba(136, 192, 208, 0.30)',
      '--md-selection-fg': '#eceff4',
      '--md-widget-bg': '#353c4a',
      '--md-widget-border': '#4c566a',
      '--md-widget-hover': 'rgba(236, 239, 244, 0.09)',
      '--md-widget-selected': 'rgba(136, 192, 208, 0.24)',
      '--md-quote-bg': 'rgba(136, 192, 208, 0.08)',
      '--md-code-bg': 'rgba(59, 66, 82, 0.72)',
      '--md-tag-bg': 'rgba(136, 192, 208, 0.16)',
      '--md-tag-border': 'rgba(136, 192, 208, 0.44)',
      '--md-tag-color': '#8fbcbb',
      '--md-wikilink-bg': 'rgba(129, 161, 193, 0.14)',
      '--md-wikilink-color': '#88c0d0',
      '--md-comment-bg': 'rgba(76, 86, 106, 0.35)',
      '--md-mark-bg': 'rgba(235, 203, 139, 0.28)',
    },
  },
];

export const MILKDOWN_FONT_FAMILIES: ReadonlyArray<{
  id: MilkdownFontFamilyId;
  label: string;
  css: string;
}> = [
  {
    id: 'serif',
    label: '衬线（默认）',
    css: "'Noto Serif SC', 'Source Han Serif SC', 'Noto Serif', Georgia, 'Songti SC', serif",
  },
  {
    id: 'songti',
    label: '宋体（仿 Word）',
    css: "'SimSun', 'Songti SC', 'NSimSun', 'Noto Serif SC', Georgia, serif",
  },
  {
    id: 'sans',
    label: '现代无衬线',
    css: "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, -apple-system, sans-serif",
  },
  {
    id: 'kaiti',
    label: '楷体（手稿风）',
    css: "'Kaiti SC', 'STKaiti', 'KaiTi', 'AR PL UKai CN', 'Noto Serif SC', serif",
  },
  {
    id: 'mono',
    label: '等宽字体',
    css: "'JetBrains Mono', 'Cascadia Code', Consolas, 'Microsoft YaHei', monospace",
  },
];

export const DEFAULT_MILKDOWN_APPEARANCE: MilkdownAppearanceSettings = {
  layout: 'focus',
  theme: 'workbench',
  fontFamily: 'serif',
  fontSize: 16,
  lineHeight: 1.8,
  paragraphSpacing: 0.75,
  pageWidth: 780,
  firstLineIndent: false,
};

const STORAGE_KEY = 'anh-milkdown-appearance:v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function sanitizeMilkdownAppearance(
  raw: Partial<MilkdownAppearanceSettings> | null | undefined,
): MilkdownAppearanceSettings {
  const layoutIds = new Set(MILKDOWN_LAYOUT_PRESETS.map((p) => p.id));
  const themeIds = new Set(MILKDOWN_THEMES.map((t) => t.id));
  const fontIds = new Set(MILKDOWN_FONT_FAMILIES.map((f) => f.id));
  return {
    layout: raw?.layout && layoutIds.has(raw.layout) ? raw.layout : DEFAULT_MILKDOWN_APPEARANCE.layout,
    theme: raw?.theme && themeIds.has(raw.theme) ? raw.theme : DEFAULT_MILKDOWN_APPEARANCE.theme,
    fontFamily:
      raw?.fontFamily && fontIds.has(raw.fontFamily)
        ? raw.fontFamily
        : DEFAULT_MILKDOWN_APPEARANCE.fontFamily,
    fontSize: clampNumber(raw?.fontSize, 13, 24, DEFAULT_MILKDOWN_APPEARANCE.fontSize),
    lineHeight: clampNumber(raw?.lineHeight, 1.35, 2.5, DEFAULT_MILKDOWN_APPEARANCE.lineHeight),
    paragraphSpacing: clampNumber(
      raw?.paragraphSpacing,
      0.2,
      1.8,
      DEFAULT_MILKDOWN_APPEARANCE.paragraphSpacing,
    ),
    pageWidth: clampNumber(raw?.pageWidth, 560, 1280, DEFAULT_MILKDOWN_APPEARANCE.pageWidth),
    firstLineIndent:
      typeof raw?.firstLineIndent === 'boolean'
        ? raw.firstLineIndent
        : DEFAULT_MILKDOWN_APPEARANCE.firstLineIndent,
  };
}

let loadedFromStorage = false;

export const milkdownAppearance = reactive<MilkdownAppearanceSettings>({
  ...DEFAULT_MILKDOWN_APPEARANCE,
});

export function getMilkdownThemeMeta(id: MilkdownThemeId): MilkdownThemeMeta {
  return MILKDOWN_THEMES.find((item) => item.id === id) ?? MILKDOWN_THEMES[0]!;
}

export function getMilkdownFontCss(id: MilkdownFontFamilyId): string {
  return (
    MILKDOWN_FONT_FAMILIES.find((item) => item.id === id)?.css ??
    MILKDOWN_FONT_FAMILIES[0]!.css
  );
}

export function applyMilkdownLayoutPreset(
  presetId: MilkdownLayoutPreset,
  options?: { suggestTheme?: boolean },
) {
  const preset = MILKDOWN_LAYOUT_PRESETS.find((item) => item.id === presetId);
  if (!preset) return;
  milkdownAppearance.layout = preset.id;
  if (preset.defaults.pageWidth !== undefined) milkdownAppearance.pageWidth = preset.defaults.pageWidth;
  if (preset.defaults.fontSize !== undefined) milkdownAppearance.fontSize = preset.defaults.fontSize;
  if (preset.defaults.lineHeight !== undefined) milkdownAppearance.lineHeight = preset.defaults.lineHeight;
  if (preset.defaults.paragraphSpacing !== undefined) {
    milkdownAppearance.paragraphSpacing = preset.defaults.paragraphSpacing;
  }
  if (preset.defaults.firstLineIndent !== undefined) {
    milkdownAppearance.firstLineIndent = preset.defaults.firstLineIndent;
  }
  if (preset.defaults.fontFamily !== undefined) {
    milkdownAppearance.fontFamily = preset.defaults.fontFamily;
  }
  if (options?.suggestTheme) {
    if (preset.id === 'word') milkdownAppearance.theme = 'word-paper';
    else if (preset.id === 'manuscript') milkdownAppearance.theme = 'sepia';
  }
}

export function resetMilkdownAppearance() {
  Object.assign(milkdownAppearance, DEFAULT_MILKDOWN_APPEARANCE);
}

export async function loadMilkdownAppearance(): Promise<void> {
  if (loadedFromStorage) return;
  loadedFromStorage = true;
  try {
    const saved = await storage.get<Partial<MilkdownAppearanceSettings>>(STORAGE_KEY);
    if (saved) {
      Object.assign(milkdownAppearance, sanitizeMilkdownAppearance(saved));
    }
  } catch {
    // Keep defaults on storage failure
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => ({ ...milkdownAppearance }),
  (snapshot) => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      void storage.set(STORAGE_KEY, snapshot).catch(() => undefined);
    }, 200);
  },
  { deep: true },
);
