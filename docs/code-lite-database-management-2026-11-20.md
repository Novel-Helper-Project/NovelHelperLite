# Code 数据库迁移与 ANH Lite 管理命令

本批继续原 ANH Core 移植目标。数据库文件仍是 Code 的 `novel-helper/.anh-fsdb`，配置仍是 `.vscode/settings.json` 中的 `AndreaNovelHelper.database.backend`。没有新增 Lite 数据库格式或私有工作区镜像。

## 共用实现与职责

- Code 所属 `src/compat-core/databaseTransfer.ts` 提供完整逻辑传输、对象顺序无关的比较、全部记录校验、UUID/路径冲突和写作汇总比较。Code 原 `DatabaseMigration` 和 Lite 存储均调用它。
- `DatabaseTransfer` 增加可选项目汇总和文件汇总，旧文件导入调用仍可使用原三字段结构。省略汇总表示保留已有汇总，显式 `null`/空 Map 表示清除。
- Code 所属 `src/commands/portableDatabaseCommands.ts` 提供五个原命令 ID 的可移植控制器；ANH Lite 的 `src/anh/databaseManagement.ts` 适配工程生命周期、未保存文档和刷新。
- Lite Editor 继续提供标准命令、QuickPick、消息、进度和输出通道，以及平台文件系统。ANH 的数据库路径和写作格式没有进入通用 Code API。

## 新增 Lite 命令

`AndreaNovelHelper.database.switchBackend`、`.migrate`、`.showStatus`、`.healthCheck`、`.compare` 已随 ANH 扩展激活注册，并在卸载时释放。

切换后端先读取原数据库和目标快照，等待确认后重新核对设置、源和目标，复制全部文件身份、路径、原写作历史、项目和文件汇总及索引扩展，再重新打开目标逐项比较。最后才更新工作区设置。原数据库保留。

迁移命令把当前选定后端复制到另一格式并保留当前后端。原设置没有明确指定后端时，会写入当前格式，防止同时存在两种数据库后重开出现歧义。JSONC 注释、无关设置和正文不被重写。

已有目标如与源不同，拒绝覆盖；用户可以先比较、备份并移走目标。已有目标数据相同则允许切换。取消不创建目标数据库。工作区切换、卸载、设置/数据库未保存、确认期间数据变化均拒绝继续。设置写入失败时原选定后端保持；已复制且校验完成的备用数据库保留。

`.healthCheck` 明确检查**逻辑一致性**：全部分片/数据、映射引用和 UUID。它没有把成功读取等同于 SQLite 的物理完整性检查。比较命令把完整差异写入标准输出通道，包含“同一路径指向不同 UUID”。

## 原 Code 数据层修正

- 原迁移只传文件、映射和索引，现携带两级写作汇总；校验不再只抽样前十条。
- SQLite 导入使用原共享 SQL 差量，在事务中更新匹配行，保留这些行的附加列和无关表；完整导入可清除旧汇总，原三字段导入保留汇总。
- JSON 分片导入不再递归删除两位前缀目录。只替换明确身份对应的文件，保留无关文件；索引最后发布，普通写入失败恢复已写文件。
- JSON 导出读取未映射的历史分片，损坏分片拒绝导出；惰性缓存不再被误当完整文件数量。
- JSON 重开保留一个 UUID 的多个不同路径别名；不会再任意择一而丢掉其他路径。
- Code 原比较命令同时展示映射 UUID、统计和索引差异；原迁移向导的进度改为真实增量。
- 两端都支持显式删除项目写作汇总，修正原 `null` 不落盘的问题。

## 验证

测试直接运行原 `SQLiteBackend`/`JSONShardedBackend`/`DatabaseMigration`，验证 JSON↔SQLite、16 条以上记录、写作历史和两级汇总、未映射历史分片、未知元数据/索引字段、原 Code 回读、路径别名、损坏数据、过期快照、目标冲突、取消、卸载、未保存文档、设置写入失败和默认后端消歧。

真实浏览器 OPFS 与 SQL.js 已操作五个原命令中的后端选择/迁移确认/双向切换和比较输出。JSON→SQLite→JSON 后，UUID、原正文/CRLF/中文、写作历史、两级汇总、扩展字段和 JSONC 一致，比较输出“逻辑数据完全一致”。夹具：`test/browser/databaseManagement.html`。

最终全量 **104 个文件、1076 项通过**（`.database-final-full-tests.log`），原 Code 写作/DataManager **15 项通过**（`.database-code-writing-tests.log`）。Code 完整编译和 Lite 完整类型检查通过；本批 Lite lint 通过，Code scoped lint 零错误、六条既有 curly 风格警告。

`npm run build` 最终成功（`.database-production-build.log`）；实际生产脚本、角色搜索、长文计数 Worker 检查均 exit 0（`.database-script-worker.log`、`.database-role-worker.log`、`.database-count-worker.log`）。既有 Node externalize、浏览器数据和大 chunk 提示保留。任务专用 9017 已停止、临时 Vite 配置已移除。

首轮默认五秒超时造成多项失败；降低并发后数据库测试通过。首轮全量 1069/1070，单项角色选择框等待失败；独立复核含该文件的 186 项以及最终全量均通过。初次宿主测试误选 Web adapter 已修正测试平台配置后复验。日志保留，不把首轮计为全量成功。

## 边界

- Lite 尚未移植 `.optimize`（VACUUM/ANALYZE）；不把 checkpoint 或空操作冒充优化。
- Code 原 `switchBackend`/配置监听器与运行中 DataManager 的切换生命周期尚未并入新控制器。本批修复 Code 的数据迁移和比较算法，不能宣称 Code 窗口后端切换已获得 Lite 的发布顺序。
- JSON 多文件和“数据库→设置”的发布不是掉电原子事务。普通错误保护不等于跨进程/断电时的全局回滚；源保留用于恢复。
- 跨格式迁移传输 Code API 所定义的逻辑数据。额外 SQL 表/自定义列的整个物理 schema 不会转译为 JSON；原位置的未知表列保留，不宣称跨格式复制物理扩展。
- Android 沿用已有系统 SQLite 插件；本批未改 Java、未新增 APK 或模拟器/真机验收。上一批 Android 结果不能充作本批向导的手机验收。
- 无提交、部署或独立扩展分发；持续移植目标保持 active。
