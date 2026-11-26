# Code 与 ANH Lite 共用数据库管理及运行中切换

继续 ANH Core → ANH Lite 的原持续目标。本批补齐 Code 原生命令的运行时生命周期，使 Code 与 ANH Lite 使用同一份六命令控制器；继续读写原 JSON 分片与 SQLite 工程文件。

## 源码和职责

| 层 | 实现 | 职责 |
| --- | --- | --- |
| Code 所属共享命令 | `commands/portableDatabaseCommands.ts` | 原 switchBackend/migrate/showStatus/healthCheck/compare/optimize ID、确认、进度、互斥和上下文失效 |
| Code 原生宿主 | `commands/nativeDatabaseManagementHost.ts` | 活动追踪器、真实文件系统、临时目标校验、JSONC 设置发布和连接切换 |
| Code 原追踪器 | `utils/tracker/fileTrackingData.ts`、`database/NativeDatabaseSession.ts` | 等待已接受的写入、完整操作边界、后台汇总和定时器协调；保留原 manager |
| ANH Lite | 既有 `anh/databaseManagement.ts`、`services/trackingDatabase.ts` | 原工作区 gate、Web/Android 原数据库实现，调用相同的 Code 命令控制器 |
| Lite Editor | 既有 Code 兼容命令、配置、文档、进度与平台 API | 承载扩展；没有新增 ANH 专用项目格式或 Node async_hooks 依赖 |

## 活动数据库的切换顺序

1. 等待启动加载与后端初始化，进入原 manager 的串行操作边界，完成此前接受的持久化操作。
2. 检查原工作区、扩展/manager 是否仍有效，检查设置及数据库文档的未保存编辑；刷新待保存数据后再读取原格式快照。
3. 确认源和目标仍等于向导快照。目标已有不同数据时拒绝覆盖；源完整导出须与持久层一致，UUID、全部元数据、映射、项目/文件汇总和索引扩展均参与校验。
4. 目标不存在时，在原数据库目录内创建专用临时目录，使用原 JSONShardedBackend/SQLiteBackend 导入、完整导出比较并关闭。重新核对源、目标后，仅发布本次生成的文件，目标文件已存在时硬链接发布失败并撤回本次链接。
5. 重新读取、校验并打开正式目标。仅复制时保留原设置和活动连接；切换时保留 JSONC 注释及无关设置，以临时设置文件替换原设置，再切换原 manager 的连接。
6. 排队的新操作在最终选定的后端继续运行。源数据库保留切换时的完整快照；后续新编辑写入活动目标。

没有重建 FileTracker、清空文件监听队列或重建写作时钟。异步读取到缓存、整次元数据/映射变更、目录哈希持久化、路径修复、写作汇总重建均与切换共用边界。Node AsyncLocalStorage 只用于原生重入与子操作跟踪，已经结束的上下文不会让继承它的定时器绕过队列。同步临时身份/临时标志 API 保留原返回行为，其持久化排队；物理迁移期间暂缓 JSON 分片与索引定时发布。

## 修复的原格式兼容问题

- 原 manager 的索引收集按 UUID 去重，会合并同一 UUID 的多个路径别名；现在保留每个不同路径，启动快照也不再通过元数据路径折叠别名。
- 启动规范化不再任意删除发生路径冲突的另一个身份及历史；无法无损规范化时拒绝加载并保留原文件。
- 原 manager 重写索引保留未知顶层字段、条目扩展和字符串条目。JSON 后端 saveIndex 同样保留输入/既有条目扩展与原版本字段；元数据主路径不会被最后一个别名覆盖。
- JSON 后端初始化等待自身的路径规范化完成，不再留下切换边界外的后台写入。
- forceSave 等待后端初始化、延迟启动加载及此前队列；SQLite 活动时，路径维护不再额外写出 JSON 索引/分片。
- 持久化失败会阻止后续迁移，避免把未落盘的内存状态当成完整源。关闭仍清理定时器并关闭连接，原 FileTracker 的后台入口记录失败。

## 设置变更与失效

Code 现在和 Lite 注册同一套六个原命令，移除旧版“先改设置、再按相反后端猜源”的流程和重复迁移提示。活动后端由原 manager 提供，不以尚未校验的设置值替换连接。

直接保存 backend 设置时，配置监听在同一边界内恢复当前活动类型，并引导使用正式切换命令；该恢复不强制保存数据库，因此不会覆盖未保存的数据库文档。未保存的设置文档仍拒绝写入并显示错误。自己的已完成切换不会再次触发迁移提示。追踪器未启用时状态、比较、检查和优化仍可只读检查已有文件，迁移要求活动追踪器。

## 验证记录

首轮专项 6 文件 / 76 项通过（`.live-database-focused-final.log`）。新增原 Code manager 与原生宿主测试真实打开两种原数据库，覆盖排队写作、重命名、临时身份、迁移失败继续写源、已开始写入的等待、过期预览、未保存文档、复制/采用相同目标、别名和扩展、设置发布失败后重试、外部新目标、扩展退休、manager 关闭时排空及持久化失败。命令注册与配置事件使用兼容 API mock；不是 Code Extension Host 界面的手动验收。

- 新增原生会话测试最终 **26/26 通过**：`.live-database-native-tests-verified.log`。包括真实部分发布后外部原地写入与最终目标初始化失败的连接关闭/重新迁移。
- 原 Code 核心与原 DataManager 写作测试 **19/19 通过**：`.live-database-code-tests-verified.log`。
- 最终 Code 完整 TypeScript 与 Lite 完整 vue-tsc 通过：`.live-database-final-code-types.log`、`.live-database-final-lite-types.log`。
- 最终本批 Code/Lite lint 通过：`.live-database-final-code-lint.log`、`.live-database-final-lite-lint.log`；Code 零 errors、两条既有 curly 风格 warnings。

最终 Lite 全量 **106 文件 / 1113 项全部通过**，耗时 **420.53s**：`.live-database-final-full-tests.log`（maxWorkers=2、testTimeout=60000）。

首轮全量为 105 文件通过、1 文件中的 1 个夹具错误，1112 passed / 1 failed：`.live-database-full-tests-verified.log`。错误来自测试对原始 fs 函数的取得方式，改为 importActual 后上述26项及最终全量完整复验通过。早期 ESM spy 和别名/扩展测试的失败日志也保留，不将失败运行计作全量通过。

## 边界

当前管理对象仍是原追踪器使用的首个工作区根。外部进程不受 manager 的队列约束；前后复核与拒绝覆盖不是文件系统原子比较交换，也不承诺断电、多文件/设置发布的全局事务。设置发布失败时原活动库继续使用，已校验的目标保留，允许重新核对后重试。当前新增文件发布使用同目录硬链接；文件系统不支持时失败并保留源，不改设置。

本批验证了原 manager 的已接受操作和调用 dispose 后的排空，不等同于整个 Code 进程退出验收。继续检查时发现 `extension.ts` 的 deactivate 未返回主入口结果，`activate.ts` 的 deactivate 为同步函数，`timeStats.ts` 的 deactivateTimeStats 仍将最后冲刷放入零延迟任务；FileTracker.dispose 也尚未等待自己的 processingQueue/尚未触发的 create/delete 定时器。这些位于 manager 队列之前，须在下一批把真实扩展退出入口、统计冲刷、文件事件队列和最后连接关闭串联并验证。本次不宣称普通退出时最后一笔输入/文件事件已全部解决。

上述退出入口与上游队列缺口随后在[最终写作统计与原生退出保存链](code-lite-writing-shutdown-2026-11-20.md)中处理并单独验证；本节保留本批当时的验收范围。

跨格式迁移保留完整 ANH 逻辑记录，不转译任意自定义 SQL 表/附加列。源保留原物理数据库；SQLite 优化沿用上一批保留未知物理数据的实现。此次没有新的 Android Java、APK、物理手机、公网 Git、独立扩展分发或实际 Code Extension Host UI 验收，没有提交或部署。原持续目标保持 active。
