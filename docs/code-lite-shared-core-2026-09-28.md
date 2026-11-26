# Code / Lite 共享核心移植记录

本轮接续 `code-lite-workspace-audit-2026-09-28.md` 的审计。Code 基线为 0.5.9 / `8bb11ae`；新增共享源码位于相邻 Code 仓库 `src/compat-core`。本记录不代表全部工作区功能已经移植完成。

## 已实现

Code 原模块路径改为共享源码的 re-export 或宿主适配器，Lite 使用本地依赖 `@anh/compat-core`。共享包没有 VS Code、Node 或第三方运行时依赖；Code 继续用自身编译流程，Lite 在安装、开发、测试和构建前自动编译共享包。Vite 已配置链接包的 CommonJS 预构建及生产打包。

| 范围 | 本轮实现 |
| --- | --- |
| JSON 角色结构 | Code 原层级展开器，所有原中文/英文子节点键、对象子节点、父角色名称/UUID/关系传播；两端共同增加单角色对象及旧字符串 aliases/fixes 归一化 |
| 多格式读取 | Code 原 Markdown、CSV/分隔表格、TOML 解析器；Lite 仅适配内容读取及来源路径。TOML 能力仍以 Code 原解析器的子集为准 |
| 合并/继承 | 同一 SmartRoleAdder、UUID 合并及自定义优先级；super 继承、derived 默认不继承、显式 inherit、组合引用；嵌套组合递归防护 |
| 资源发现 | 共享 manifest 归一化、kind、排除与去重；Lite 文件系统执行 marker/explicit/all、includes 路径/目录/glob/recursive、关键词、外部标记与 `.anh-ignore`；includes-only 工程检测 |
| 高亮核心 | 同一匹配键映射、默认优先级、正则候选、普通角色整段占位/正则填空、前背景层裁决、旧/新样式规则；重复匹配键由最后定义角色拥有 |
| 编辑器显示 | 标签绑定键、未绑定标签/颜色标签、敏感词诊断、项目设置中的分词开关/阈值与告警级别；错误资源以编辑器诊断显示 |
| 初始化模板 | Lite 的 JSON5/CSV/Markdown 角色、敏感词、词汇、正则示例全部调用 Code 原模板生成器；默认资源关键词也直接共享 |

绑定标签在角色合并和继承后按 UUID 附加，避免子代错误继承基础角色的专属标签。Lite 的这些附加查询键只存在于内存，不写入角色库。

## 同时修复的问题

- Code 原 Markdown 内容嗅探的 `\b` 无法识别中文字段标题结尾。共享实现现在可以识别普通文件名中 `## 描述` 等结构。
- 正则没有 `g` 或 Unicode 空匹配位于代理对边界时可能重复匹配而不前进。共享正则执行器补齐遍历标志并按 Unicode 码点跳过空匹配；坏表达式与其他角色隔离。
- Lite 旧前景算法会保留已被占用的普通角色的残片；现在采用 Code 的整段淘汰规则，背景独立保留。
- 异步角色加载完成时检查工作区版本、编辑器请求、模型身份及内容版本；同名目录不共用结果，清除高亮会取消未完成更新。
- 一个角色文件解析失败不会清空其他成功解析的角色，配置错误不会变成未处理的 Promise rejection。

## 已验证范围

Lite 回归覆盖临时真实目录中的资源清单、坏文件隔离、复杂角色、标签继承边界、includes-only 检测，以及编辑期间/同名工作区切换的高亮竞态。读取复杂角色文件前后检查原文件字节不变。之前的便签、保存安全、Git 文件适配测试继续保留。

Code 的原 hierarchy、lineage、Markdown、decoration、manifest 测试和新增共享核心测试用于检查上游入口没有分叉。构建与测试结果见本轮交付说明。没有完成浏览器交互、Code 扩展宿主和 Android 真机之间的同工程端到端往返。

最终验证：Lite 13 个测试文件共 58 项通过，最后的标签继承修正另跑资源回归 4 项通过；`vue-tsc --noEmit`、Lite lint、SPA build 通过。Code TypeScript 编译、所改模块 ESLint 及 45 项相关测试通过；其中包含原有加载刷新、模板、JSON5 无损编辑和 UUID 修复测试。两个仓库 `git diff --check` 通过。构建仍有原有 Node 文件适配器浏览器外部化、大分块提示，以及资源发现模块同时静态/动态导入的提示。

## 仍未完成的兼容边界

1. 后续已加入批注 UI、稳定 docUuid、JSON/SQLite 写入和统计历史接续，见 [双数据库与批注移植](code-lite-database-port-2026-09-28.md)。完整批注重定位及所有路径引用联动仍未完成。
2. 关系表对角色的增强、时间线专用视图、生成拼音/罗马字查询键、角色 UUID 自动修复，以及复杂库结构化无损写回。当前读取不擅自修写工程。
3. Aho-Corasick 调度、worker/原生 Jieba/Intl 的宿主差异、浏览器 Unicode 分词版本、资源遍历顺序和大小写文件系统差异尚无完整逐字符矩阵。候选/裁决逻辑共用，不等于所有输入已证明完全同结果。
4. Hello 页的所有最新交互、多根 `.code-workspace`、根外资源授权、完整忽略规则和所有 dashboard 行为。
5. 后续已加入主要写入路径/Git 的统一队列与 Git 排队时的工作区绑定。完整远程故障矩阵仍待验收；Android 仍为 Java JGit，Web 为直接访问真实目录的 isomorphic-git。

便签看板、随手记、自由大纲、跟随大纲及任务/计划的既有移植保持使用 Code 路径。正式便签仍是 `novel-helper/notes/*.md`，没有新增 Lite 专属工程文件。后续写作统计页面提供将 `.anh-fsdb` 和批注目录纳入 Git 的明确操作，详见双数据库移植记录。

## 开发要求

两个仓库需同时取得本轮修改，并按 `NovelHelperLite` 与 `andrea-novel-helper` 相邻放置。Lite 使用 `npm install`、`npm run dev`、`npm test`、`npm run build`；直接调用 Quasar 或 TypeScript 前先运行 `npm run build:compat`。部署后的浏览器/Android 应用已打包共享核心，不依赖设备上的 Code 仓库。
