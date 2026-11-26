# Code 原版创作工作台与独立组件移植（2026-11-21，第127批）

ANH Lite 普通工作台入口现在打开 Code 原 `WritingDashboardPage.vue`，独立组件使用原 `WritingDashboardWidgetPage.vue`。原能量条、热力图、时钟、小说资料、任务甘特图、任务象限、Markdown 计划、任务清单、年计划、创作记录、计时器、关于和更新记录共13种组件直接复用，不另建 Lite 仪表盘页面。

## 共用业务、文件和接口

Code 所属 `portableWritingDashboardModel.ts` 从原生工作台抽出文件布局、默认值、迁移、计划命名、年份选择和实时投影。原生与 Lite 共用 `portableWritingDashboardPage.ts` 的主命令、独立组件命令、14个 serializer、单例和消息协议；平台适配器只提供文件、统计、角色数量、项目资料和资源地址。原生 `writingDashboardView.ts` 保留笔记树所需的 `createDashboardPlanFile` 导出。

| 工程文件 | 行为 |
| --- | --- |
| `novel-helper/dashboard/layout.json` | 保留未知字段；仅写本次修改的布局字段，避免窗口调整写回实时统计或临时封面地址 |
| `novel-helper/dashboard/tasks.json5` | 使用原统一任务模型；按任务 / 子任务身份更新原 JSON5 节点，保留 BOM、注释、未改字面量与扩展字段 |
| `novel-helper/dashboard/plan/*.md` | 原文件名清理、唯一命名与 Markdown 模板；兼容旧 `dashboard/plan.md`，保留旧文件 |
| `novel-helper/dashboard/year-plan/*.json` | 原年份选择、原年计划结构，读取 BOM，拒绝损坏或非对象源文件 |

文件变更先暂存，再由各平台事务提交；拒绝外部源修改、脏文档、过期面板和工作区往返后的队列。普通写入故障尝试恢复已写文件，不承诺跨文件断电原子性。两端均在异步创建目录后再次检查会话与脏文档；Lite 的公共文本事务也接入这一检查。干净的 Lite 文档在保存后刷新。

原页面与内嵌更新记录共用一次 `acquireVsCodeApi`。保存串行合并，请求 / 回执关联；保存期间的新草稿不被旧回执覆盖。计划创建 / 切换排在待完成保存之后，使用最新草稿。失败保留草稿并显示重试和重新加载入口，忽略过期回执，销毁时释放监听。

手机宽度使用纵向卡片显示原窗口，不修改已有桌面坐标、大小及最大化记录；普通入口调用原命令，原简化追踪入口继续保留。Code 原更新记录解析器抽为 `portableWhatsNewData.ts`，原生读磁盘，Lite 嵌入实际手工版本记录与 CHANGELOG。

## 两种数据库与资源

Lite 从真实 Code JSON / SQLite 快照读取项目字数、写作时间、热力图与日志。旧日期或缺失的统计总表使用 Code 的 `rebuildTrackingWritingSummaries` 在内存重新投影，读取过程不提交数据库。概览函数 `buildWritingProjectOverview` 同时供原生数据库管理器与共享包使用。路径映射用于跨设备日志名称，避免把原绝对路径重复拼到手机工作区下。

定向入口 `packages/webview/src/writing-dashboard.ts` 打包原页面、Pinia、Quasar、主题、图标与内存路由，产物约1922 kB JS / 663.5 kB CSS。资源进入已有扩展权限提供器，复用原 scheme / authority；构建加入共享包与 Lite `build:compat`。没有启动开发服务器或执行完整 SPA / APK 构建。

## 验证

相关6文件49项通过，去重如下：

| 检查 | 项数 | 证据范围 |
| --- | ---: | --- |
| `test/writingDashboard.test.ts` | 15 | 原模型、迁移、文件冲突、JSON5 编辑 / 重排、命令 / serializer、实际 IIFE 页面、保存合并 / 失败 / 计划创建及手机坐标保护 |
| `test/writingDashboardNative.test.ts` | 4 | 原生适配器经过真实磁盘；JSON5、目录等待期间脏文档 / 退休、后续写入失败时回滚 |
| 仪表盘格式与项目文件回归 | 11 | `test/dashboardCompatibility.test.ts` 6项、`test/projectCompatibility.test.ts` 5项 |
| 真实 Lite 工作区专项 | 11 | 5项仪表盘 / 目录检查、6项实际 ANH 扩展激活、冲突回滚、卸载和重载 |
| Code `writingSummary.test.ts` | 8 | 原生统计增量、重建、路径维护、跨日与共用概览 |

真实工作区用 Code 原 JSONShardedBackend / SQLiteBackend 写入夹具，经 Lite 标准 Webview、文件权限、真实数据库读取和 Monaco 文档检查。比较整个 `.anh-fsdb` 目录的所有文件字节，覆盖两种数据库读取前后不变；任务保存另验证原 JSON5 与干净 / 脏文档。实际页面在 iframe 执行构建产物，测试保存期间继续输入、失败保留、过期回执、新建计划排队和共享 API。工作区文件另274项未在本批运行，不能称作该文件全量回归。

Code 完整编译、共享主包 / preview、定向页面构建 / 类型、Lite 完整类型及本批两端 / 原页面 lint 通过。日志在父目录 `.dashboard-{code-types,core-build,preview-build,page-build,ui-types,ui-lint,code-lint,lite-types,lite-lint,regression-tests,workspace-tests,workspace-lint,native-summary-tests}.log`。

检查全部串行、BelowNormal、Node 堆上限2048 MB，Vitest 单 worker；冷启动的真实扩展集成使用20秒单例超时。没有提交或部署。没有 Android 真机、原生 Extension Host UI 或完整浏览器几何布局验收；计时器沿用原页面行为。本批保留旧 `dashboardCompatibility.ts` 的树 / 追踪辅助调用，未据此宣称所有旧读写路径都已统一。其余平台 API、独立 Lite Editor / ANH Lite 分发及实际跨平台接续继续，完整目标 active。

12:58收尾审计：项目 / 其他非Codex Node 或 esbuild 进程0个，Codex工具Node7个、实际驻留合计54.9 MB，系统可用物理内存10.23 GB；记录在父目录 `.dashboard-process-final.log`。本批所有检查进程已退出。
