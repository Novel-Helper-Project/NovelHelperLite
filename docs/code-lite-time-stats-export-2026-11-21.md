# Code / Lite 共用写作统计 CSV 导出（2026-11-21，第130批）

ANH Lite 接通 Code 原 `AndreaNovelHelper.exportTimeStatsCSV` 命令与“当前文件”选择流程。Code 原生也改用同一份 Code 所属命令控制器和 CSV 序列化；平台宿主只负责读取已有统计、检查文件、创建导出和定位资源。

## 共用规则与工程格式

- `andrea-novel-helper/src/compat-core/timeStatsCsv.ts` 保留原七列及顺序：`filepath,totalMillis,charsAdded,charsDeleted,lastActiveTime,sessionsCount,averageCPM`。无记录时只输出表头；UTF-8，无 BOM，无末尾换行。数字字段拒绝非有限值。路径用标准 CSV 双引号转义，修正旧 `JSON.stringify` 对 Windows 反斜杠和引号的处理。
- `src/commands/portableTimeStatsExport.ts` 共用原命令、提示、文件名和流程。源文件及宿主在弹出选择前捕获；取消不读统计、不写文件；同一注册实例不同时打开多个导出提示。工作区往返或卸载会使旧操作失效。
- 仍写入原 `novel-helper/time-stats-TIMESTAMP.csv`。已有文件、目录和脏缓冲不覆盖，冲突使用 `-2`、`-3` 等后缀；物理创建时发现并发冲突也尝试下一候选，最多10000个候选。
- 导出数据库中已有的统计，不把统计页的未落库实时会话叠加进去。因此实时页面的累计时长可能暂时大于 CSV 中的 `totalMillis`。

## 平台实现

原生宿主 `src/commands/nativeTimeStatsExport.ts` 使用现有追踪管理器的异步 `getFileByPathAsync`，兼容 JSON / SQLite；没有改用同步缓存。实际写入串行执行，以 `wx` 独占创建目标文件。异步写入中退休或失败时，仅在文件身份及字节仍属于本次写入时清理；检测到其他内容则保留并报告需要检查恢复。工作区外沿用原全局存储目录。

Lite 的 `src/anh/timeStats.ts` 使用现有工作区队列、Code 格式数据库快照及 `ProjectTextTransaction`，按相对映射查找跨机器路径。检查标准脏文档和编辑器缓冲；页面注册失败会清理此前注册的导出命令，释放本地监听。返回的销毁句柄同时停止监听及两个控制器。

Lite 事务采用已有的乐观基线检查与普通错误回滚；不宣称浏览器或 Android 文件系统具有原生 `wx` / 原子比较写入能力。原生错误恢复中的身份 / 字节检查也不是针对任意外部进程替换文件的原子比较删除。没有引入 Lite 专属工程文件或数据库格式。

## 验证

最终相关6文件95项通过，工作区另277项未运行：

| 检查 | 项数 | 证据 |
| --- | ---: | --- |
| `timeStatsExport.test.ts` | 12 | CSV 引号 / 反斜杠 / 逗号 / 换行，空记录，坏数字，取消，捕获源，并发提示，退休，创建冲突，失败重试和不支持定位 |
| `nativeWritingShutdown.test.ts` | 42 | 真实 Code JSON / SQLite 的原命令、异步元数据查找、磁盘文件 / 目录冲突、读取中退休及写入后清理 / 外来内容保留；保留已有统计页和最终持久化回归 |
| `codeWorkspace.test.ts` 定向 | 15 | 两种真实 Code 数据库，经实际 Lite QuickPick 导出、原七列内容、文件 / 目录和磁盘不存在但缓冲未保存的冲突、取消、工作区队列退休；原统计页 / 工作台及扩展生命周期回归 |
| `timeStatsPage.test.ts` | 13 | 原页面控制器、数据投影和实际 HTML / JS 回归 |
| `writingStatsController.test.ts` | 7 | 现有计时控制器 / runtime 回归 |
| `writingStatsHost.test.ts` | 6 | 现有两种数据库写作宿主回归 |

Lite 用 Code 原后端建立数据库，保留旧机器绝对路径、相对映射和未知字段；对比导出前后整个 `.anh-fsdb` 目录各文件字节不变。页面显示实时叠加值90000毫秒，而导出保持已存60000毫秒。原生恢复测试注入真实文件句柄写入，分别检查本次部分内容被清理、其他内容被保留。未声称验证 SQLite 冷缓存。

日志在父目录 `.time-stats-export-*`：最终测试以 `regression-final`（80项）和 `lite-integration-final`（15项）为准；较早日志包含修正前的测试替身和断言失败，不作为最终证据。Core 主模块 / preview 构建、Code完整类型（`code-types`）、Lite完整类型（`lite-types-final`）、本批两端 lint（`code-lint` / `lite-lint-final`）及相关空白检查通过。本批没有新增 Android 真机、Extension Host 或真实浏览器布局验收。

所有较重检查串行 BelowNormal、Node 堆上限2048 MB、Vitest 单 worker；无开发服务器、完整 SPA / APK 构建、提交或部署。其他平台 API、Lite Editor / ANH Lite 独立分发及实际跨设备接续继续，完整目标 active。

14:08收尾：项目 / 其他非Codex Node或esbuild为0；工具Node7个，实际驻留合计51.4 MB，可用物理内存11.59 GB。详见 `.time-stats-export-process-final.log`；本批所有验证进程均已退出。
