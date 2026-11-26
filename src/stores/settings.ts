import { defineStore } from 'pinia';
import {
  applyCodeColorTheme,
  isDarkColorThemeKind,
  resolveThemeForSelection,
} from 'src/services/codeThemeService';

interface SettingsState {
  // 图片查看器设置
  imageViewing: {
    showPinchCenter: boolean; // 是否显示双指缩放中心点
  };

  // 主题设置
  theme: {
    mode: 'light' | 'dark' | 'auto';
    colorTheme: string;
  };

  // 编辑器设置
  editor: {
    fontSize: number;
    fontFamily: string;
    tabSize: number;
    wordWrap: boolean;
    largeFileThreshold: number; // 大文件阈值（字符数），超过此值禁用语法高亮
  };

  // 标签页设置
  tabs: {
    enableGC: boolean; // 是否启用标签页 GC
    maxCachedTabs: number; // 最大缓存标签页数
    gcIdleMinutes: number; // 空闲多少分钟后卸载
  };

  // 调试设置
  debug: {
    showEditorInfo: boolean; // 是否显示编辑器调试信息悬浮窗
  };
}

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsState => ({
    imageViewing: {
      showPinchCenter: false, // 默认不显示红点
    },
    theme: {
      mode: 'auto',
      colorTheme: 'auto',
    },
    editor: {
      fontSize: 14,
      fontFamily: 'Monaco, Consolas, "Courier New", monospace',
      tabSize: 4,
      wordWrap: true,
      largeFileThreshold: 500000, // 默认 500KB 字符数
    },
    tabs: {
      enableGC: false, // 默认关闭
      maxCachedTabs: 10, // 默认最多缓存 10 个标签页
      gcIdleMinutes: 30, // 默认 30 分钟未使用则卸载
    },
    debug: {
      showEditorInfo: false, // 默认关闭
    },
  }),

  getters: {
    // 图片查看器相关
    shouldShowPinchCenter: (state) => state.imageViewing.showPinchCenter,

    // 主题相关
    isDarkMode: (state) => {
      const prefersDark =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : true;
      const resolved = resolveThemeForSelection(state.theme.colorTheme, state.theme.mode, prefersDark);
      return isDarkColorThemeKind(resolved.kind);
    },
    activeColorThemeId: (state) => {
      const prefersDark =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : true;
      return resolveThemeForSelection(state.theme.colorTheme, state.theme.mode, prefersDark).id;
    },
  },

  actions: {
    // 更新图片查看器设置
    setImageViewingShowPinchCenter(value: boolean) {
      this.imageViewing.showPinchCenter = value;
      this.saveToStorage();
    },

    // 更新主题设置
    setThemeMode(mode: 'light' | 'dark' | 'auto') {
      this.theme.mode = mode;
      this.theme.colorTheme =
        mode === 'dark' ? 'Default Dark Modern' : mode === 'light' ? 'Default Light Modern' : 'auto';
      this.applyTheme();
      this.saveToStorage();
    },

    // 选择指定 VS Code 颜色主题
    setColorTheme(themeId: string) {
      this.theme.colorTheme = themeId;
      if (themeId === 'auto') {
        this.theme.mode = 'auto';
      } else {
        const resolved = resolveThemeForSelection(themeId, this.theme.mode, true);
        this.theme.mode = isDarkColorThemeKind(resolved.kind) ? 'dark' : 'light';
      }
      this.applyTheme();
      this.saveToStorage();
    },

    // 应用主题到 DOM 与 Monaco
    applyTheme() {
      const prefersDark =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : true;
      const resolved = resolveThemeForSelection(this.theme.colorTheme, this.theme.mode, prefersDark);
      applyCodeColorTheme(resolved);
      const isDark = isDarkColorThemeKind(resolved.kind);

      // 设置 Quasar 的暗色模式
      void import('quasar').then(({ Dark }) => {
        Dark.set(isDark);
      });
    },

    // 监听系统主题变化
    watchSystemTheme() {
      if (typeof window === 'undefined') return;

      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => {
        if (this.theme.mode === 'auto') {
          this.applyTheme();
        }
      };

      // 现代浏览器使用 addEventListener
      if (mediaQuery.addEventListener) {
        mediaQuery.addEventListener('change', handler);
      } else {
        // 旧浏览器使用 addListener
        mediaQuery.addListener(handler);
      }
    },

    // 更新编辑器设置
    setEditorFontSize(size: number) {
      this.editor.fontSize = size;
      this.saveToStorage();
    },

    setEditorFontFamily(family: string) {
      this.editor.fontFamily = family;
      this.saveToStorage();
    },

    setEditorTabSize(size: number) {
      this.editor.tabSize = size;
      this.saveToStorage();
    },

    setEditorWordWrap(wrap: boolean) {
      this.editor.wordWrap = wrap;
      this.saveToStorage();
    },

    // 调试设置
    setDebugShowEditorInfo(show: boolean) {
      this.debug.showEditorInfo = show;
      this.saveToStorage();
    },

    // 标签页 GC 设置
    setTabsEnableGC(enable: boolean) {
      this.tabs.enableGC = enable;
      this.saveToStorage();
    },

    setTabsMaxCached(max: number) {
      this.tabs.maxCachedTabs = Math.max(1, Math.min(50, max));
      this.saveToStorage();
    },

    setTabsGcIdleMinutes(minutes: number) {
      this.tabs.gcIdleMinutes = Math.max(1, Math.min(120, minutes));
      this.saveToStorage();
    },

    // 重置所有设置
    resetSettings() {
      this.$reset();
      this.saveToStorage();
    },

    // 从本地存储加载设置
    loadFromStorage() {
      try {
        const saved = localStorage.getItem('novel-helper-settings');
        if (saved) {
          const parsed = JSON.parse(saved);
          this.$patch(parsed);
        }
      } catch (error) {
        console.warn('加载设置失败，使用默认设置:', error);
      }
      // 加载后立即应用主题
      this.applyTheme();
      this.watchSystemTheme();
    },

    // 保存设置到本地存储
    saveToStorage() {
      try {
        const settings = this.$state;
        localStorage.setItem('novel-helper-settings', JSON.stringify(settings));
      } catch (error) {
        console.error('保存设置失败:', error);
      }
    },
  },
});

// 类型声明
declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    $settings: ReturnType<typeof useSettingsStore>;
  }
}
