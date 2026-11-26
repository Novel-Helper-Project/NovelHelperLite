import { boot } from 'quasar/wrappers';
import { editorRegistry } from 'src/types/editorProvider';
import type { EditorProvider } from 'src/types/editorProvider';
import { defineAsyncComponent, markRaw } from 'vue';
import MonacoEditor from 'src/components/editors/MonacoEditor.vue';
// Heavy optional editors are loaded lazily so cold startup stays fast.
const ImageEditor = defineAsyncComponent(
  () => import('src/components/editors/ImageEditor.vue'),
);
const SettingsEditor = defineAsyncComponent(
  () => import('src/components/editors/SettingsEditor.vue'),
);
const MonacoDiffEditor = defineAsyncComponent(
  () => import('src/components/editors/MonacoDiffEditor.vue'),
);
const CsvEditor = defineAsyncComponent(
  () => import('src/components/editors/CsvEditor.vue'),
);
const MilkdownEditorWrapper = defineAsyncComponent(
  () => import('src/components/editors/MilkdownEditorWrapper.vue'),
);
// UmoViewerEditor 改为动态导入，避免其依赖影响全局事件监听器
const UmoViewerEditor = defineAsyncComponent(
  () => import('src/components/editors/UmoViewerEditor.vue'),
);
import { saveFile } from 'src/services/fileSaver';
import { invokeEditorCommand } from 'src/services/editorCommands';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import { registerEditorTitleDefaults } from 'src/services/editorTitleDefaults';
import { registerMonacoJsonLanguages } from 'src/services/monacoJsonLanguages';
import { Notify } from 'quasar';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import CssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import TypeScriptWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

/**
 * 配置 Monaco Editor 的 Web Workers
 */
if (typeof window !== 'undefined') {
  const globalWindow = window as unknown as Record<string, object>;
  globalWindow.MonacoEnvironment = {
    getWorker: (_moduleId: string, label: string) => {
      if (label === 'json') return new JsonWorker();
      if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker();
      if (label === 'typescript' || label === 'javascript') return new TypeScriptWorker();
      return new EditorWorker();
    },
  };
}

/**
 * 设置编辑器提供器
 */
const settingsEditorProvider: EditorProvider = {
  id: 'settings',
  name: '设置',
  description: '应用程序设置界面',
  component: markRaw(SettingsEditor),
  supportedFileTypes: [
    {
      matcher: (file) => !!file.isSettings,
    },
  ],
  priority: 100, // 最高优先级
};

/**
 * Monaco 差异对比编辑器提供器 (Git Diff)
 */
const monacoDiffEditorProvider: EditorProvider = {
  id: 'monaco-diff',
  name: '差异对比',
  description: 'VS Code 风格 Git 文件差异对比视图',
  component: markRaw(MonacoDiffEditor),
  supportedFileTypes: [
    {
      matcher: (file) => !!file.diffData,
    },
  ],
  priority: 95,
};

/**
 * 图片编辑器提供器
 */
const imageEditorProvider: EditorProvider = {
  id: 'image',
  name: '图片查看器',
  description: '查看和预览图片文件',
  component: markRaw(ImageEditor),
  supportedFileTypes: [
    {
      extensions: ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg', '.ico'],
      mimeTypes: ['image/*'],
    },
  ],
  priority: 90,
};

/**
 * CSV / TSV 可视化表格编辑器提供器
 */
const csvEditorProvider: EditorProvider = {
  id: 'csv-table',
  name: 'CSV 表格编辑器',
  description: '电子表格视图编辑 CSV / TSV 文件，支持筛选、排序、多格粘贴与行列管理',
  component: markRaw(CsvEditor),
  supportedFileTypes: [
    {
      matcher: (file) =>
        !file.diffData &&
        !file.isImage &&
        !file.isSettings &&
        /\.(?:csv|tsv)$/i.test(file.name) &&
        file.editorMode !== 'monaco',
    },
  ],
  priority: 60,
  toolbarActions: [
    {
      id: 'save',
      icon: 'save',
      title: '保存文件 (Ctrl+S)',
      order: 100,
      disabled: (file) => {
        if (file.onSave) return false;
        if (file.handle && file.handle.kind === 'file') return false;
        if (file.fsEntry && file.fsEntry.kind === 'file') return false;
        return true;
      },
      onClick: async (file) => {
        await saveFile(file);
      },
    },
    {
      id: 'switch-to-monaco',
      icon: 'code',
      title: '切换到源码编辑器 (Monaco)',
      order: 200,
      onClick: (file) => {
        file.editorMode = 'monaco';
      },
    },
  ],
};

/**
 * Milkdown 编辑器提供器 (Markdown 文件)
 */
const milkdownEditorProvider: EditorProvider = {
  id: 'milkdown',
  name: 'Milkdown 编辑器',
  description: '所见即所得的 Markdown 编辑器',
  component: markRaw(MilkdownEditorWrapper),
  supportedFileTypes: [
    {
      // 只通过 matcher 匹配,不使用扩展名自动匹配
      // 这样只有明确设置 editorMode 为 'milkdown' 时才会使用此编辑器
      matcher: (file) => {
        // 必须是 Markdown 文件且明确指定了 milkdown 模式
        const ext = file.name.toLowerCase();
        const isMd = ext.endsWith('.md') || ext.endsWith('.markdown');
        return isMd && file.editorMode === 'milkdown';
      },
    },
  ],
  priority: 50,
  toolbarActions: [
    {
      id: 'save',
      icon: 'save',
      title: '保存文件',
      order: 100,
      disabled: (file) => {
        // 检查是否有可写目标
        if (file.onSave) return false;
        if (file.handle && file.handle.kind === 'file') return false;
        if (file.fsEntry && file.fsEntry.kind === 'file') return false;
        return true;
      },
      onClick: async (file) => {
        await saveFile(file);
      },
    },
    {
      id: 'switch-to-monaco',
      icon: 'code',
      title: '切换到 Monaco 编辑器',
      order: 200,
      onClick: (file) => {
        file.editorMode = 'monaco';
      },
    },
  ],
};

/**
 * Monaco 编辑器提供器 (默认文本编辑器)
 */
const monacoEditorProvider: EditorProvider = {
  id: 'monaco',
  name: 'Monaco 编辑器',
  description: '强大的代码编辑器,支持语法高亮和智能提示',
  component: markRaw(MonacoEditor),
  supportedFileTypes: [
    {
      // 一级匹配:明确支持的文本文件扩展名
      extensions: [
        '.txt',
        '.md',
        '.markdown',
        '.js',
        '.jsx',
        '.ts',
        '.tsx',
        '.json',
        '.jsonc',
        '.json5',
        '.ojson',
        '.rjson',
        '.ojson5',
        '.rjson5',
        '.tjson5',
        '.html',
        '.htm',
        '.xml',
        '.css',
        '.scss',
        '.less',
        '.vue',
        '.svelte',
        '.py',
        '.java',
        '.c',
        '.cpp',
        '.h',
        '.hpp',
        '.rs',
        '.go',
        '.rb',
        '.php',
        '.sh',
        '.bash',
        '.zsh',
        '.yaml',
        '.yml',
        '.toml',
        '.ini',
        '.conf',
        '.log',
        '.gitignore',
        '.wcignore',
        '.env',
      ],
    },
    {
      // CSV/TSV 默认由 CSV 表格编辑器打开，切到 monaco 模式后由 Monaco 接管
      matcher: (file) => /\.(?:csv|tsv)$/i.test(file.name) && file.editorMode === 'monaco',
    },
    {
      // 通用文本 MIME（排除默认由 CSV 表格编辑器接管的 CSV/TSV）
      matcher: (file) => {
        if (/\.(?:csv|tsv)$/i.test(file.name) && file.editorMode !== 'monaco') return false;
        const mime = file.mime?.toLowerCase() ?? '';
        if (!mime) return false;
        if (mime === 'text/csv' || mime === 'text/tab-separated-values') {
          return file.editorMode === 'monaco';
        }
        return (
          mime.startsWith('text/') ||
          mime === 'application/json' ||
          mime === 'application/json5' ||
          mime === 'application/javascript'
        );
      },
    },
    {
      // 二级匹配:未知文件类型的兜底处理(需要用户确认)
      secondary: true,
      confirmMessage: [
        '此文件的类型未知，可能是二进制文件或不适合文本编辑的文件。',
        '',
        '强制使用文本编辑器打开可能会：',
        '• 显示乱码',
        '• 损坏文件内容',
        '• 导致文件无法正常使用',
        '',
        '是否仍要强制打开？',
      ].join('\n'),
      matcher: (file) => {
        // 不处理图片、设置、差异对比视图和虚拟 Git Diff 标签
        if (file.isImage || file.isSettings || file.diffData) return false;
        if (file.path.startsWith('__git_diff__:') || file.path.startsWith('__git_commit_diff__:')) {
          return false;
        }
        // 如果明确指定了 milkdown 或 csv-table 模式则不处理
        if (file.editorMode === 'milkdown' || file.editorMode === 'csv-table') return false;
        // 其他未知类型的文件,作为二级匹配候选
        return true;
      },
    },
  ],
  priority: 10, // 默认编辑器,最低优先级
  toolbarActions: [
    {
      id: 'cut',
      icon: 'content_cut',
      title: '剪切 (Ctrl+X)',
      order: 10,
      onClick: async (file) => {
        const result = await invokeEditorCommand(file.path, 'cut', editorInstanceId(file));
        if (!result.ok) {
          console.warn('[MonacoEditor][cut] failed', result);
          const caption = result.reason;
          Notify.create({
            type: 'warning',
            message: '剪切失败,请使用键盘快捷键 Ctrl+X',
            ...(caption ? { caption } : {}),
            timeout: 4000,
          });
        }
      },
    },
    {
      id: 'copy',
      icon: 'content_copy',
      title: '复制 (Ctrl+C)',
      order: 20,
      onClick: async (file) => {
        const result = await invokeEditorCommand(file.path, 'copy', editorInstanceId(file));
        if (!result.ok) {
          console.warn('[MonacoEditor][copy] failed', result);
          const caption = result.reason;
          Notify.create({
            type: 'warning',
            message: '复制失败,请使用键盘快捷键 Ctrl+C',
            ...(caption ? { caption } : {}),
            timeout: 4000,
          });
        }
      },
    },
    {
      id: 'paste',
      icon: 'content_paste',
      title: '粘贴 (Ctrl+V)',
      order: 30,
      onClick: async (file) => {
        const result = await invokeEditorCommand(file.path, 'paste', editorInstanceId(file));
        if (!result.ok) {
          console.warn('[MonacoEditor][paste] failed', result);
          const caption = result.reason;
          Notify.create({
            type: 'warning',
            message: '粘贴失败,请使用键盘快捷键 Ctrl+V',
            ...(caption ? { caption } : {}),
            timeout: 4000,
          });
        }
      },
    },
    {
      id: 'save',
      icon: 'save',
      title: '保存文件',
      order: 100,
      disabled: (file) => {
        // 检查是否有可写目标
        if (file.onSave) return false;
        if (file.handle && file.handle.kind === 'file') return false;
        if (file.fsEntry && file.fsEntry.kind === 'file') return false;
        return true;
      },
      onClick: async (file) => {
        await saveFile(file);
      },
    },
    {
      id: 'switch-to-milkdown',
      icon: 'wysiwyg',
      title: '切换到 Milkdown 编辑器',
      order: 200,
      visible: (file) => {
        // 仅对 Markdown 文件显示此按钮
        const ext = file.name.split('.').pop()?.toLowerCase();
        return ext === 'md' || ext === 'markdown';
      },
      onClick: (file) => {
        file.editorMode = 'milkdown';
      },
    },
    {
      id: 'switch-to-csv-table',
      icon: 'table_chart',
      title: '切换到 CSV 表格编辑器',
      order: 200,
      visible: (file) => /\.(?:csv|tsv)$/i.test(file.name),
      onClick: (file) => {
        file.editorMode = 'csv-table';
      },
    },
  ],
};

/**
 * Umo PDF Viewer 提供器
 */
const pdfViewerProvider: EditorProvider = {
  id: 'umo-pdf-viewer',
  name: 'Umo PDF Viewer',
  description: 'PDF 预览',
  component: markRaw(UmoViewerEditor),
  supportedFileTypes: [
    {
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
    },
  ],
  priority: 85,
};

/**
 * 注册所有编辑器提供器
 */
export function registerEditors() {
  registerMonacoJsonLanguages();
  editorRegistry.register(settingsEditorProvider);
  editorRegistry.register(monacoDiffEditorProvider);
  editorRegistry.register(imageEditorProvider);
  editorRegistry.register(csvEditorProvider);
  editorRegistry.register(milkdownEditorProvider);
  editorRegistry.register(pdfViewerProvider);
  editorRegistry.register(monacoEditorProvider);
}

// Quasar boot 文件导出
export default boot(() => {
  registerEditors();
  registerEditorTitleDefaults();
});
