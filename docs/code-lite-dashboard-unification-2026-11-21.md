# 工作台辅助入口统一到 Code 模型（2026-11-21，第128批）

侧栏日计划创建和原工作台页面现在共同使用 Code 所属 `createDashboardModel` 与 `createDashboardFileSession`。ANH 平台能力抽到 `src/anh/writingDashboardHost.ts`，负责真实文件、跟踪数据库、角色数量、项目资料及 Lite 文件事务；`writingDashboard.ts` 只装配原页面、资源和生命周期。Code 原生命令本来就调用同一个文件模型，本批不改 Code 源码或页面构建产物。

原统计入口的 `WritingDashboard.vue` 只显示现有 `TrackingDatabasePanel`，并提供任务、日计划、年计划和完整工作台按钮。这些按钮执行原 `andrea.openWritingDashboardWidget` / `andrea.openWritingDashboard`，打开第127批接入的 Code 原组件。删除只由旧页面使用的 `src/stores/dashboard.ts`；`src/services/dashboardCompatibility.ts` 只重新导出 Code 所属的纯值、类型和格式函数，不再承担独立的文件加载或保存。

因此查看统计无需先成功解析任务和布局；任务 / 计划 / 年计划编辑也不再经过旧的 Lite 简化表单和写入逻辑。现有统计面板的数据库同步便利按钮保留，本批没有将其称作 Code 原完整统计界面。

## 工程接续和写入

- 日计划树和原工作台使用相同的命名、碰撞处理、Markdown 模板、原 `layout.json` 的选择字段，以及旧 `dashboard/plan.md` 的迁移。旧计划原文包括 BOM / CRLF 保留在迁移副本中，旧文件保留。
- 采用原模型读取布局，保留未知字段与原桌面窗口数据；本次日计划选择写入仍沿用原 JSON 序列化，不承诺布局 BOM / 空白格式逐字节保留。
- 计划创建经过工作区文件队列和 ANH 平台事务；脏布局阻止文件落盘，成功后刷新干净的 Monaco 文档。后续普通 I/O 失败回滚已经写入的计划，工作区离开后返回也不能恢复旧排队操作。
- 没有新增 Lite 文件或数据库格式，实际写入仍为 Code `novel-helper/dashboard` 路径。读取两种跟踪数据库的宿主逻辑从第127批原样提取，没有新增数据库协议修改。

## 验证

本批共4文件64项通过：

| 检查 | 项数 | 范围 |
| --- | ---: | --- |
| `test/codeWorkspace.test.ts` 定向 | 38 | 真实便签 / 自由与跟随大纲 / 日计划树、原工作台和 ANH 扩展生命周期；新增旧计划迁移及原模型重载、脏布局与干净缓冲刷新、最后布局写入失败回滚3项 |
| `test/writingDashboard.test.ts` | 15 | 原文件模型、页面控制器、构建页面及消息 / 草稿回归 |
| `test/dashboardCompatibility.test.ts` | 6 | 移除旧服务 I/O 后的 Code 格式函数重新导出 |
| `test/projectCompatibility.test.ts` | 5 | 原工程格式和文件兼容 |

真实工作区文件另250项未运行，未宣称完整工作区测试通过。Lite 完整 `vue-tsc --noEmit` 和7个变更源码 / 测试文件的 ESLint 通过，相关改动的空白检查通过。原生 Code 源码与原页面资源未在本批变更，因此没有重复第127批的原生编译、原生磁盘测试或页面构建。本批没有 Android 真机、原生 Extension Host UI 或浏览器完整布局验收。

日志在父目录 `.dashboard-unification-{integration,lite-types,lite-lint,regression,process-final}.log`。所有较重检查串行、BelowNormal，Node 堆上限2048 MB，Vitest 单 worker；没有启动 dev 服务、完整 SPA / APK 构建、提交或部署。其余平台 API、原完整统计界面、Lite Editor / ANH Lite 独立分发和实际跨平台工作接续验收继续，完整目标 active。

13:10收尾审计：项目 / 其他非Codex Node 或 esbuild 为0个，Codex工具Node7个、实际驻留合计54.9 MB，系统可用物理内存10.28 GB；本批检查进程全部结束。
