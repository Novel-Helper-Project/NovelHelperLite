# Code / Lite 双数据库与批注移植

本轮接续共享核心移植。工程格式的来源仍是相邻 Code 仓库 `andrea-novel-helper/src/compat-core`，没有新增 Lite 专用的工程数据库。此记录不代表完整多根工作区或 Android 真机往返已经验收。

## 存储与平台

| 存储 | 使用原有 Code 文件 | Lite 实现 |
| --- | --- | --- |
| JSON 分片 | `novel-helper/.anh-fsdb/index.json`、UUID 前两位分片、`writing-summary.json`、`writing-file-index.json` | 直接读取及增量更新；保留未知属性及未改动文件；写失败时尝试回退 |
| SQLite | `novel-helper/.anh-fsdb/tracking.db`，Code 的五张表与原索引 | Android 使用系统 `android.database.sqlite`；Web 使用 sql.js WASM 读取、事务修改、导出同一文件 |
| 批注 | `novel-helper/comments/<docUuid>.json`、`data/<threadId>.json`、`content/<docUuid>.md` | 读取 Code 旧 JSON 消息和现行聚合 Markdown；新增、回复、解决/重开、软删除 |

优先遵循 `.vscode/settings.json` 的 `AndreaNovelHelper.database.backend`（`json` / `sqlite`）。没有配置时识别现有格式；两种数据库同时存在且没有配置时停止写入并提示明确选择。不会自动转换格式或删除另一份数据库。旧 `file-tracking.json` 可继续使用其原有相对路径映射；历史绝对路径跨设备迁移仍应先在 Code 中规范化。

共享内容包括文件元数据、数据库接口、批注类型、Code 原 Markdown 解析器/生成器、SQLite schema、写作汇总算法。Code 原模块通过 re-export 或适配器调用这些实现。两端统计汇总不再维护两套计算逻辑。

## 使用入口

- 正文工具栏 → **批注**：当前选区新增批注、回复、定位、解决/重新打开、软删除。新增批注前保存正文，采用同一份数据库中的文档 UUID。
- 创作工作台 → **写作统计**：显示存储格式、文件身份数量、历史输入和写作时长；保存实际编辑后更新。空闲时间不作为写作时长。
- 写作统计 → **将文件身份与批注纳入 Git 同步**：向 `.gitignore` 追加限定目录的例外，并排除 SQLite WAL/SHM/journal。原规则保留；嵌套 `.gitignore` 或仓库本地排除项仍需在 Git 面板核查。

已有文档沿用 Code UUID。文件/目录改名和移动更新路径映射及统计索引，批注仍绑定相同 UUID。Code SQLite 路径查询新增唯一大小写兼容匹配，处理 Windows 与手机路径大小写差异。大小写歧义停止写入，不随机选择身份。

保存时重新按当前工作区及路径定位文件，避免重命名后旧句柄/便签回调写回旧文件。保存会检查磁盘文本是否发生外部更改。正文保存成功但追踪数据失败时明确报告两者状态，并保留待重试的统计增量。

## 并发与恢复边界

正文、批注、数据库、便签创建、任务/计划保存和 Git 使用同一应用写入队列；支持 Web Locks 的浏览器同时协调同源标签页。Git 在排队时固定目标工作区，操作前处理数据库 checkpoint，Android 原生事务内再次比对读取快照。

Web 拒绝非空 WAL/journal，防止忽略未 checkpoint 的新数据。Code 完成 checkpoint 并关闭后的默认 WAL 模式数据库可以读取。Web 写回前比对原始数据库字节；JSON/批注检查已读取文件的原始内容，普通 I/O 失败尝试回退已完成写入。

这些检查不能代替跨应用文件锁：不要让 Code 和浏览器同时编辑同一物理数据库。Web 文件 API 不提供对外部程序的原子 compare-and-swap；JSON 多文件更新也不是断电原子事务。Android 插件使用原生 SQLite 事务，但移动文档与数据库事务仍是两步操作。

批注定位支持原行列、唯一选中文本和前后文匹配；不冒充 Code 控制器的全部实时模糊重定位功能。Code Markdown 格式把二、三级标题作为记录边界，因此新增批注会拒绝此类正文标题；原文件中的其他 section 和未修改消息不整体重写。

## 验证

`test/trackingDatabase.test.ts` 直接调用 Code 的 `JSONShardedBackend` / `SQLiteBackend` 创建临时工程，再经 Lite 编辑、批注、移动，最后用 Code 后端再次读取。覆盖 UUID、写作历史、里程碑、未知 JSON 属性、SQLite 未知表和新增列、WAL、并发外部修改、回退、原始 Markdown section 和 Git 忽略规则。

`test/workspaceTrackingSave.test.ts` 覆盖改名后的保存、排队保存的统计去重、工作区切换以及正文外部编辑冲突。完整测试中的 Node SQLite 往返要求 Node 22.5 或更高版本。

Android `:app:compileDebugJavaWithJavac` 已通过（JDK 21）。尚未在 Android 真机、浏览器交互和 Code 扩展宿主中完成同工程端到端验收；未产出新的已验收 APK。Code 原写作汇总测试的断言通过，但清理临时目录后仍有原测试延迟计时器输出 ENOENT 日志。

最终验证：Lite 15 个测试文件、75 项测试通过；`vue-tsc --noEmit`、Lite lint 和 SPA 生产构建通过。Code TypeScript 编译、所改模块 lint（保留原有 6 条 curly 警告）及 44 项相关测试通过。两个仓库 `git diff --check` 通过。构建保留原有 Node 适配器外部化、浏览器数据过期和大分块提示。

仍需后续处理：完整多根 `.code-workspace`、根外资源授权、跟随大纲等所有路径引用的联动移动、所有批注重定位行为，以及整个 Code 工程功能的完整交互对照。本轮不宣称这些已经完成。
