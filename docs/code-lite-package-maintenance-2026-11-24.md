# 原包管理器引用维护与外部资源管理（第151批）

Code 原包管理器的引用维护菜单与外部资源管理四条命令此前仍内联在原生 `packageManagerView.ts` 中并直接调用 Node 文件系统。本批抽出公开入口 `@anh/compat-core/package-maintenance` 与共享报告模块 `externalResourceReport.ts`，原生 Code 与 ANH Lite 共用 `AndreaNovelHelper.showReferenceMaintenance`、`AndreaNovelHelper.showExternalResourceManage`、`AndreaNovelHelper.package.rescanExternalFolders` 与 `AndreaNovelHelper.package.showExternalScanReport`，保留原菜单、统计、报告格式、资源种类与 `project-config.json5.includes` 配置结构。

## 实现

- **共享报告与无损配置更新**：在 Code `src/compat-core/externalResourceReport.ts` 定义 `ExternalRoleFolderScanReport` 与 `formatExternalScanReportMarkdown`，移除 `utils.ts` 与 `packageManagerView.ts` 的重复定义与拼接。在 `src/compat-core/projectJson5.ts` 新增 `updateProjectJson5IncludesText`，复用 `json5Document.ts` 的 `updateJson5Text` 无损更新 `includes`，保留 BOM、CRLF、注释、原始字面量和未知字段，并拒绝覆盖损坏或顶层非对象的 JSON5；原生 `projectJson5Config.ts` 的 `updateProjectResourceIncludes` 同步切到同一实现。
- **共享维护控制器（`@anh/compat-core/package-maintenance`）**：
  - `AndreaNovelHelper.showReferenceMaintenance`：读取角色与引用统计（`AndreaNovelHelper.circlePacking.getRoleReferenceData` 失败时回退为 `0` 引用并保留角色数），沿用原三项菜单并调用现有底层命令（`fileTracking.cleanAbsolutePaths`、`roleUsage.rebuildIndex`、`openRoleHeatmap`）；`withProgress` 响应 `CancellationToken`，取消后不再误报完成。
  - `AndreaNovelHelper.package.rescanExternalFolders` 与 `showExternalScanReport`：重扫后更新状态栏并触发角色/树刷新；扫描报告按原 Markdown 结构输出数据库类型（`JSON 文件` / `sqlite`）、角色数、关系数与类型分布，以及候选文件数、legacy `__init__.ojson5` 命中数、标识命中数、外部目录和命中文件列表。
  - `AndreaNovelHelper.showExternalResourceManage`：通过标准 `workspace.fs.readDirectory`（跳过符号链接、受 20000 项 / 64 层上限保护）统计 `novel-helper` 内部目录与文件数，接通重扫、添加资源（5 种原种类 `role` / `sensitive` / `vocabulary` / `regex` / `auto`，目录附带 `recursive: true`）、查看 / 定位 / 移除 `includes` 和查看报告。拒绝工作区根目录本身、工作区外路径及符号链接路径。
  - 生命周期与冲突保护：工作区切换 / 往返递增代次并退休旧提示、进度与排队写入；按命令隔离运行代次，既防同命令重入又允许管理菜单调用扫描报告；部分命令注册冲突时立即回收本次已注册命令和监听，保留外部冲突命令。
- **原生 Code 接入**：`packageManagerView.ts` 移除约 360 行重复实现，委托 `registerPortablePackageMaintenance`，并在写入 `project-config.json5` 前校验未保存脏文档。
- **ANH Lite 接入**：
  - `roleResourceDiscovery.ts` 与 `roleCompatibility.ts` 在实际扫描过程中产出完整 `externalScanReport`（涵盖 `explicit` / `marker` / `all` 三种原模式）与 `GlobalRelationshipManager.getStatistics()`，不编造指标；`roleLibrary.ts` 提供 `emptyAnhRoleLibrary` 供空根与 `roleDecorations.ts` 错误快照共用。
  - Lite Editor 标准 `showOpenDialog`（`codeWorkspaceFolders.ts` + `codeFileOpenDialog.ts`）补齐 `canSelectFiles: true, canSelectFolders: true` 时的工作区内文件/目录双选（支持目录浏览与“选择当前目录”），保持原纯目录选择器语义不变。
  - `packageTree.ts` 接入共享维护控制器，写入 `project-config.json5` 复用 `createAnhProjectTextFile` 乐观并发事务（脏缓冲保护、回滚、排队写入退休与干净标签刷新），重扫复用 `refreshAnhRoleLibraryAfterFileGesture`，定位复用 `revealInExplorer`。包管理器树“常用功能”自动亮起 `+ 引用维护和热力图` 与 `+ 外部资源管理`。

## 验证范围

全部重型检查严格串行、BelowNormal、Node 堆上限 2048 MB、Vitest `--maxWorkers=1`，无开发服务器、监听编译、模拟器或完整 SPA / APK 构建，无提交或推送。日志位于工作区父目录 `.package-maintenance-*.log`。

- **构建与编译**：`.package-maintenance-core.log` / `.package-maintenance-preview.log`（`@anh/compat-core` 主包与 preview 构建）及 `.package-maintenance-code-compile.log`（Code 完整编译）均通过；`.package-maintenance-lite-types.log`（Lite 完整 `vue-tsc --noEmit`）通过。
- **Code 原生单测**：`.package-maintenance-code-unit.log` 执行 `npm run test:project-resource-manifest` **5 passing (115ms)**，覆盖注释/BOM/CRLF/未知字段保留、损坏 JSON5 拒绝、三种发现模式及 excludes 展开。
- **Lite 单元测试与发现回归**：`.package-maintenance-unit.log`（6 文件 69 项：`packageMaintenance` 7、`packageClipboard` 28、`packageTree` 14、`codeWorkspaceFolders` 5、`roleResourceDiscovery` 6、`roleLibrary` 9）与 `.package-maintenance-role-regression.log`（`roleHighlightLifecycle` 15，与 `roleLibrary` 去重）合计 7 文件去重 **84 项通过**。注：`resourceCreation.test.ts` 中 14 项通过，另 1 项系统 `fs.symlink` 用例因 Windows 沙箱 `EPERM` 无法创建符号链接，未计入通过数。
- **Lite 真实 JSON / SQLite 工程与完整扩展生命周期**：`.package-maintenance-final-workspace.log`（`codeWorkspace.test.ts` 定向分组）**38 项通过、378 项未运行**（与上述 7 文件合计 8 文件去重 **122 项通过**）。覆盖真实 JSON 与 SQLite 工程下的完整扩展启停与碰撞回收、真实 `quickInput` 驱动的文件/目录双选对话框、无损 BOM/CRLF/注释/十六进制字面量更新、干净标签刷新、脏缓冲拒绝、扫描报告实际指标与数据库字节不变、引用维护统计与命令分发，以及 `withWorkspaceMutation` 队列在工作区往返时的退休。
- **两端 Lint 与浏览器 ESM**：`.package-maintenance-lite-lint.log`（Lite 9 文件）与 `.package-maintenance-code-lint.log`（Code 5 文件）均零错误、零警告。`.package-maintenance-browser.log` 验证 `@anh/compat-core/package-maintenance` 与 `@anh/compat-core/package-management` 独立浏览器 ESM 打包执行通过，零 Node / 外部 / 动态导入。
- **空白与进程收尾**：两仓触及文件 `git diff --check` 通过；`.package-maintenance-process-final.log` 记录 `18:30:21` 活动 `node` / `esbuild` 进程数为 **0**。

## 边界与后续

- 本批验证为单测、真实本地目录 JSON/SQLite 工程与浏览器 ESM 打包执行，不等同真实 Android 真机、真实 VS Code Extension Host 或浏览器完整交互验收。
- Lite 的外部资源声明仍受当前已授权工作区边界限制，不支持跨越未授权磁盘根；扫描报告路径在 Web 无原生绝对路径环境下沿用 URI 标识。
- 其余 Code 功能与平台 API 缺口、完整扩展激活协议与独立分发、多根工作区、可拖动多视图布局、更多 Node/MCP 能力及真实跨设备 Git 往返继续推进，完整目标保持 active。
