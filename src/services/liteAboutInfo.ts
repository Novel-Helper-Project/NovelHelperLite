import { CODE_EXTENSION_METADATA } from '@anh/compat-core';
import pkg from '../../package.json';
import Fs from 'src/services/filesystem';
import { getActiveColorThemeDefinition } from 'src/services/codeThemeService';
import type { GenericInfoPageSpec } from 'src/services/genericInfoWebview';

export type AboutSectionTab = 'overview' | 'lite-editor' | 'anh4lite' | 'vscode';

export interface AboutContributor {
  name: string;
  role?: string;
}

export interface AboutKeyValue {
  label: string;
  value: string;
}

export interface EditionCompareRow {
  dimension: string;
  anhLite: string;
  vscodeDesktop: string;
}

export interface LiteAboutSnapshot {
  productName: string;
  formula: {
    whole: string;
    hostName: string;
    hostRole: string;
    extensionName: string;
    extensionRole: string;
  };
  liteEditor: {
    name: string;
    version: string;
    description: string;
    architecture: string;
    capabilities: string[];
    stack: AboutKeyValue[];
  };
  anh4Lite: {
    name: string;
    alias: string;
    displayName: string;
    extensionId: string;
    version: string;
    engineCompat: string;
    compatibilityLayer: string;
    description: string;
    capabilities: string[];
    projectFormat: string;
    designPrinciples: string[];
  };
  vscodeEdition: {
    name: string;
    extensionId: string;
    version: string;
    engineRequirement: string;
    summary: string;
    highlights: string[];
    interopNote: string;
    comparison: EditionCompareRow[];
  };
  runtime: AboutKeyValue[];
  contributors: AboutContributor[];
}

function cleanVersion(raw: string | undefined): string {
  return (raw || 'unknown').replace(/^[\^~]/, '');
}

export function buildLiteAboutSnapshot(): LiteAboutSnapshot {
  const deps = (pkg.dependencies ?? {}) as Record<string, string | undefined>;
  const activeTheme = getActiveColorThemeDefinition();
  const platform = Fs.getPlatform();
  const workerSupported = typeof Worker !== 'undefined';
  const userAgent =
    typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'Non-browser runtime';

  const platformLabel =
    platform === 'capacitor'
      ? 'Android / Capacitor 原生工作区'
      : platform === 'node'
        ? 'Node / 桌面环境'
        : 'Web 浏览器（File System Access API）';

  const contributors: AboutContributor[] = Array.isArray(pkg.contributors)
    ? pkg.contributors.map((item) => ({
        name: String(item.name ?? ''),
        ...(typeof item.role === 'string' && item.role ? { role: item.role } : {}),
      }))
    : [];

  const extensionId = `${CODE_EXTENSION_METADATA.publisher}.${CODE_EXTENSION_METADATA.name}`;

  return {
    productName: pkg.productName || 'ANH Lite',
    formula: {
      whole: 'ANH Lite',
      hostName: 'Lite Editor',
      hostRole: '轻量级跨平台编辑器工作台与 VS Code 兼容宿主',
      extensionName: 'ANH4Lite Editor (ANH Lite)',
      extensionRole: '面向 Lite Editor 的 Andrea Novel Helper 小说创作扩展',
    },
    liteEditor: {
      name: 'Lite Editor',
      version: pkg.version || '0.0.1',
      description:
        'Lite Editor 是 ANH Lite 的编辑器本体与工作台宿主，提供接近 VS Code 的界面布局、多编辑器容器、VS Code 兼容 API 与主题体系，以及统一的后台 Extension Host Worker 运行环境。',
      architecture: 'MainThread Workbench UI + 框架托管 Extension Host Worker（前后台分离架构）',
      capabilities: [
        'VS Code 兼容顶栏菜单、命令面板、状态栏、侧边栏容器与颜色主题系统（支持导入标准 .json/.jsonc 主题）',
        '内置 Monaco 文本/代码编辑器、Milkdown 所见即所得 Markdown 编辑器与 Monaco Diff 差异对比视图',
        '对齐 VS Code 的 Git 源代码管理（暂存/取消暂存、放弃更改、分支切换、提交历史与远程同步）',
        '跨平台本地目录读写（Web File System Access / Android 原生）与后台 Worker 异步执行 SQLite / Git / 扫描任务',
      ],
      stack: [
        { label: 'Lite Editor 版本', value: `v${pkg.version || '0.0.1'}` },
        { label: '前端框架', value: `Vue ${cleanVersion(deps.vue)} + Quasar ${cleanVersion(deps.quasar)}` },
        { label: '文本与 Diff 引擎', value: `Monaco Editor ${cleanVersion(deps['monaco-editor'])}` },
        { label: '富文本 Markdown', value: `Milkdown Crepe ${cleanVersion(deps['@milkdown/crepe'])}` },
        { label: 'Web Git 引擎', value: `isomorphic-git ${cleanVersion(deps['isomorphic-git'])}` },
        { label: '本地数据库引擎', value: `wa-sqlite ${cleanVersion(deps['wa-sqlite'])}（支持 WAL 恢复）` },
      ],
    },
    anh4Lite: {
      name: 'ANH4Lite Editor',
      alias: 'ANH Lite 扩展',
      displayName: CODE_EXTENSION_METADATA.displayName,
      extensionId,
      version: CODE_EXTENSION_METADATA.version,
      engineCompat: CODE_EXTENSION_METADATA.engines.vscode,
      compatibilityLayer: '@anh/compat-core + Portable Code Controllers',
      description:
        'ANH4Lite Editor（又称 ANH Lite 扩展）是将 Andrea Novel Helper 完整创作能力带入 Lite Editor 的扩展层。它并非独立重写一套简化格式，而是直接复用桌面端 Code 仓库的核心逻辑、配置声明与 Webview 资源，让浏览器与移动端也能拥有一致的长篇写作体验。',
      capabilities: [
        '写作资源管理器：章节字数实时统计、目录树手动排序、大纲树与每日计划笔记管理',
        '角色与设定体系：角色库 / 词汇库 / 敏感词库自动发现、正文高亮、悬停卡片、补全与查询键维护',
        '可视化编辑工具：角色表格编辑器（JSON5/OJSON5）、关系图谱、时间线流程图与甘特图、批注管理面板',
        '创作辅助与工程化：创作工作台仪表板、写作时间统计、智能排版、角色姓名生成器、项目初始化向导与 Patchouli 预览',
      ],
      projectFormat: '与桌面端 VS Code 版 Andrea Novel Helper 共用同一套完整项目格式（JSON 分片 + SQLite + UUID + 注释/历史/排序与未知字段无损保留）',
      designPrinciples: [
        '最大程度复用 andrea-novel-helper 源码与 @anh/compat-core，避免双端行为漂移',
        '保持单一完整项目格式，绝不为了轻量化而删减字段或破坏桌面端兼容性',
        '通过标准 VS Code 兼容边界（命令、配置、树视图、Webview、语言服务）接入 Lite Editor',
      ],
    },
    vscodeEdition: {
      name: 'Andrea Novel Helper (VS Code 桌面版)',
      extensionId,
      version: CODE_EXTENSION_METADATA.version,
      engineRequirement: `VS Code ${CODE_EXTENSION_METADATA.engines.vscode}`,
      summary:
        'Andrea Novel Helper 最初诞生于 Visual Studio Code 桌面端，是面向长篇小说与网文作者的全功能专业创作插件。当你需要本地命令行、完整桌面生态或大规模工程协作时，可直接用桌面版 VS Code 打开同一个项目目录无缝继续创作。',
      highlights: [
        '完整桌面能力：原生文件系统监听、系统级 Git CLI 与完整分支合并/冲突解决、内置集成终端',
        '重度出版与自动化：原生 Typst CLI 实时预览与 PDF/图片批量导出、本地脚本与 MCP / AI 助手深度集成',
        '开放插件生态：可与任意 VS Code 扩展（Markdown、主题、Vim、GitLens、Copilot 等）自由组合',
        '零迁移成本互通：在浏览器或手机用 ANH Lite 随时记录与码字，回到电脑用 VS Code 版打开同一目录即可继续，Git 同步天然兼容',
      ],
      interopNote:
        '推荐工作流：移动端 / 临时设备用 ANH Lite（Lite Editor + ANH4Lite Editor）随时写作与 Git 同步；主力电脑使用 VS Code 桌面版 Andrea Novel Helper 进行重度排版、复杂分支合并与 Typst 导出。',
      comparison: [
        {
          dimension: '运行环境',
          anhLite: 'Web 浏览器 / Android（免装桌面 IDE，打开即写）',
          vscodeDesktop: 'Windows / macOS / Linux 桌面端 VS Code',
        },
        {
          dimension: '项目格式与数据',
          anhLite: '完整 JSON 分片 + SQLite + UUID（100% 互通）',
          vscodeDesktop: '同一套完整项目格式，完全双向兼容',
        },
        {
          dimension: '编辑与预览',
          anhLite: 'Monaco + Milkdown 所见即所得 + Diff + Patchouli 预览',
          vscodeDesktop: '原生 VS Code 编辑器 + 完整自定义编辑器与扩展生态',
        },
        {
          dimension: 'Git 版本控制',
          anhLite: '内置 VS Code 风格面板（暂存/Diff/提交/分支/HTTPS 同步）',
          vscodeDesktop: '完整系统 Git CLI、SSH、复杂合并冲突与扩展工具',
        },
        {
          dimension: '终端 / Typst / MCP',
          anhLite: '受浏览器沙箱限制，聚焦轻量写作与同步',
          vscodeDesktop: '完整集成终端、本地 Typst CLI 渲染、MCP Server 与脚本运行',
        },
      ],
    },
    runtime: [
      {
        label: '组合产品',
        value: `${pkg.productName || 'ANH Lite'} = Lite Editor v${pkg.version} + ANH4Lite Editor v${CODE_EXTENSION_METADATA.version}`,
      },
      { label: '运行平台', value: platformLabel },
      { label: 'Extension Host', value: workerSupported ? 'Web Worker 后台隔离托管' : '主线程内存回退模式' },
      { label: '当前颜色主题', value: `${activeTheme.label} (${activeTheme.id})` },
      { label: 'VS Code 引擎兼容声明', value: CODE_EXTENSION_METADATA.engines.vscode },
      { label: 'User Agent', value: userAgent },
    ],
    contributors,
  };
}

export function formatAboutDiagnosticsText(snapshot: LiteAboutSnapshot): string {
  const lines = [
    `${snapshot.productName} (${snapshot.formula.whole} = ${snapshot.formula.hostName} + ${snapshot.formula.extensionName})`,
    `Lite Editor: v${snapshot.liteEditor.version}`,
    `ANH4Lite Editor: ${snapshot.anh4Lite.extensionId} v${snapshot.anh4Lite.version}`,
    `VS Code Edition Target: ${snapshot.vscodeEdition.engineRequirement}`,
    '--- Runtime ---',
    ...snapshot.runtime.map((item) => `${item.label}: ${item.value}`),
    '--- Stack ---',
    ...snapshot.liteEditor.stack.map((item) => `${item.label}: ${item.value}`),
  ];
  return lines.join('\n');
}

/** Builds the declarative spec rendered by the generic Info/About Webview host. */
export function buildAnhLiteAboutPageSpec(
  snapshot: LiteAboutSnapshot = buildLiteAboutSnapshot(),
): GenericInfoPageSpec {
  return {
    viewType: 'liteEditor.about',
    title: '关于 ANH Lite',
    productName: snapshot.productName,
    subtitle: '轻量、跨平台、与桌面端 VS Code 版 Andrea Novel Helper 完全互通的小说创作工作台',
    badges: [
      { text: `Lite Editor v${snapshot.liteEditor.version}` },
      { text: `ANH4Lite v${snapshot.anh4Lite.version}`, accent: true },
    ],
    formula: {
      whole: { label: snapshot.formula.whole, caption: '完整产品' },
      parts: [
        {
          label: snapshot.formula.hostName,
          caption: snapshot.formula.hostRole,
          targetTabId: 'lite-editor',
        },
        {
          label: snapshot.formula.extensionName,
          caption: snapshot.formula.extensionRole,
          targetTabId: 'anh4lite',
        },
      ],
    },
    actions: [
      { label: '复制版本与诊断信息', primary: true, kind: 'copy', target: 'diagnostics' },
      { label: '打开 Hello 首页', kind: 'command', target: 'AndreaNovelHelper.openHello' },
      { label: '切换颜色主题', kind: 'command', target: 'workbench.action.selectTheme' },
      { label: '文档中心', kind: 'command', target: 'AndreaNovelHelper.showGuideDoc' },
      { label: '编辑器设置', kind: 'command', target: 'workbench.action.openSettings' },
    ],
    tabs: [
      {
        id: 'overview',
        label: '总览',
        sections: [
          {
            kind: 'cards',
            cards: [
              {
                title: snapshot.liteEditor.name,
                subtitle: `编辑器工作台本体 · v${snapshot.liteEditor.version}`,
                tag: 'Host / Shell',
                description: snapshot.liteEditor.description,
                note: snapshot.liteEditor.architecture,
                linkLabel: '查看 Lite Editor 详细介绍 →',
                linkTabId: 'lite-editor',
              },
              {
                title: snapshot.anh4Lite.name,
                subtitle: `${snapshot.anh4Lite.alias} · v${snapshot.anh4Lite.version}`,
                tag: 'Extension',
                tagAccent: true,
                description: snapshot.anh4Lite.description,
                note: snapshot.anh4Lite.projectFormat,
                linkLabel: '查看 ANH4Lite Editor 详细介绍 →',
                linkTabId: 'anh4lite',
              },
            ],
          },
          {
            kind: 'cards',
            cards: [
              {
                title: snapshot.vscodeEdition.name,
                subtitle: `桌面端完整版 · ${snapshot.vscodeEdition.engineRequirement} · v${snapshot.vscodeEdition.version}`,
                tag: 'Desktop Full Edition',
                description: snapshot.vscodeEdition.summary,
                note: snapshot.vscodeEdition.interopNote,
                linkLabel: '了解 VS Code 桌面版与双端对比 →',
                linkTabId: 'vscode',
              },
            ],
          },
          {
            kind: 'kv',
            heading: '运行环境信息',
            items: snapshot.runtime.map((row) => ({ ...row, mono: true })),
          },
        ],
      },
      {
        id: 'lite-editor',
        label: 'Lite Editor',
        sections: [
          {
            kind: 'article',
            title: snapshot.liteEditor.name,
            subtitle: `轻量级跨平台编辑器本体与 VS Code 兼容工作台 · v${snapshot.liteEditor.version}`,
            tag: 'Host / Shell',
            description: snapshot.liteEditor.description,
            note: snapshot.liteEditor.architecture,
            groups: [{ heading: '核心能力', items: snapshot.liteEditor.capabilities }],
            kvHeading: '核心技术栈',
            kv: snapshot.liteEditor.stack,
          },
        ],
      },
      {
        id: 'anh4lite',
        label: 'ANH4Lite Editor',
        sections: [
          {
            kind: 'article',
            title: `${snapshot.anh4Lite.name}（${snapshot.anh4Lite.alias}）`,
            subtitle: `${snapshot.anh4Lite.displayName} · v${snapshot.anh4Lite.version}`,
            tag: 'Extension',
            tagAccent: true,
            description: snapshot.anh4Lite.description,
            note: snapshot.anh4Lite.projectFormat,
            groups: [
              { heading: '已集成的核心写作功能', items: snapshot.anh4Lite.capabilities },
              { heading: '设计原则', items: snapshot.anh4Lite.designPrinciples },
            ],
            kvHeading: '扩展元数据',
            kv: [
              { label: '扩展 ID', value: snapshot.anh4Lite.extensionId, code: true },
              { label: '扩展版本', value: `v${snapshot.anh4Lite.version}` },
              { label: 'VS Code 引擎兼容', value: snapshot.anh4Lite.engineCompat },
              { label: '共享核心层', value: snapshot.anh4Lite.compatibilityLayer },
            ],
          },
        ],
      },
      {
        id: 'vscode',
        label: 'VS Code 桌面版',
        sections: [
          {
            kind: 'article',
            title: snapshot.vscodeEdition.name,
            subtitle: `扩展 ID：${snapshot.vscodeEdition.extensionId} · v${snapshot.vscodeEdition.version} · ${snapshot.vscodeEdition.engineRequirement}`,
            tag: 'VS Code Desktop',
            description: snapshot.vscodeEdition.summary,
            note: snapshot.vscodeEdition.interopNote,
            groups: [{ heading: '桌面版核心优势', items: snapshot.vscodeEdition.highlights }],
          },
          {
            kind: 'table',
            heading: 'ANH Lite 与 VS Code 桌面版对比',
            columns: ['维度', 'ANH Lite（Lite Editor + ANH4Lite）', 'VS Code 桌面版（Andrea Novel Helper）'],
            rows: snapshot.vscodeEdition.comparison.map((row) => [
              row.dimension,
              row.anhLite,
              row.vscodeDesktop,
            ]),
          },
        ],
      },
    ],
    diagnosticsText: formatAboutDiagnosticsText(snapshot),
    footerLabel: '开发者与贡献者：',
    footerChips: snapshot.contributors.map((person) =>
      person.role ? `${person.name} (${person.role})` : person.name,
    ),
  };
}
