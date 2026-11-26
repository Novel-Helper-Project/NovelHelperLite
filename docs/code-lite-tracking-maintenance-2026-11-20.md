# Code 数据库维护与跨平台工作区接续

继续原 ANH Core → ANH Lite 持续目标。此次移植原路径索引修复、绝对路径清理和写作汇总修复；两个产品使用同一份规则和命令流程，继续读写 Code 的原数据库。

## 共享源码与职责

| 层 | 源码 | 职责 |
| --- | --- | --- |
| ANH Core | Code `compat-core/trackingMaintenance.ts` | 路径恢复顺序、冲突选择、修复计划、原 UUID 元数据恢复、写作汇总重建及 Markdown 标题提取 |
| ANH 命令 | Code `commands/portableTrackingMaintenance.ts` | 原命令 ID、确认与取消、进度、先修复再清理、工作区与卸载资格、并发命令互斥 |
| Code 原生宿主 | Code `commands/nativeTrackingMaintenanceHost.ts`、原 DataManager | 注入真实 tracker、Node 路径与数据库；原入口已调用共享算法和命令 |
| ANH Lite | `src/anh/trackingMaintenance.ts` | 注入现有工作区文件系统、JSON/SQLite 事务、实际文件名大小写和干净文档刷新 |
| Lite Editor | 既有标准命令、TextDocument、进度及通知 API | 承载扩展；通用编辑器中没有新增 ANH 专用数据库规则 |

接入原命令 `AndreaNovelHelper.fileTracking.repairPathKeys`、`AndreaNovelHelper.fileTracking.cleanAbsolutePaths`、`AndreaNovelHelper.timeStats.repairSummary`。它们随 ANH 扩展上下文注册和卸载，命令面板使用原 manifest 声明。

## 文件与数据行为

- 按 Code 原顺序优先采用元数据路径，其次原映射键，再查找当前工作区下最长存在的路径后缀。支持旧 Windows 绝对路径恢复到 Web/Android 工作区。
- Lite 逐级解析实际目录项，还原 Windows 小写索引对应的实际大小写。有精确匹配时采用精确匹配，没有精确匹配且大小写折叠后存在多个候选时拒绝发布。
- 修复先计算完整计划，再通过已有数据库发布。保留原 UUID、写作历史、里程碑与未知元数据；仅在缺失 JSON 分片且实际文件可恢复时，用原 UUID 和正文 SHA-256 重建元数据。普通读取仍对缺失分片报错。
- Markdown 标题解析修正为兼容 CRLF，Code 原生解析入口也使用这一共享函数，不再漏掉 Windows 换行中的标题。
- 写作汇总按原时间桶、日期和单文件算法重新计算；同一 UUID 只统计一次，保留汇总未知字段，移除已经没有对应记录的轻量文件汇总。
- 绝对路径清理只删除用户在原流程中明确选择的映射。发现旧 Code 原生入口会连带删除元数据和写作历史后，新增 `removePathMappingOnlyByRawKey`，维护命令改用该方法。原显式身份删除方法保留其原有语义。Code 原生回归验证了别名删除、原 UUID、文件与项目汇总保留，以及过期映射拒绝。
- JSON 继续使用 `novel-helper/.anh-fsdb` 分片/原 legacy 文件；SQLite 继续使用原 `tracking.db`。Lite 不改变数据库类型，不增加项目格式，JSON 索引未知字段和 SQLite 未知表保留；实际 Code 后端重开验证接续。

## 编辑与生命周期保护

维护操作同时检查 store 与真实 TextDocument 的 dirty 状态；数据库目录/legacy 数据文件存在未保存编辑时拒绝。Code 原生宿主也检查数据库 TextDocument。干净的数据库文本标签随事务刷新，用户未保存正文不被修改。

资格检查贯穿读取、修复计算和发布。Lite SQLite 在异步 journal/基线/目录准备后、实际写入前再次检查，关闭最后一次 await 后可能发生的新编辑窗口。工作区切换、上下文卸载、等待确认时失效均不能继续旧命令；原命令忙碌时不会重复执行。

这些是宿主资格检查、现有 JSON 乐观事务/普通失败回退与 SQLite 发布保护，不是任意外部进程的原子比较交换，也不是断电恢复保证。Code 原生后端的多步维护没有新增跨操作全局事务；底层 I/O 已开始后不承诺取消回滚。

## 验证结果

- Lite 完整 **101 文件、1049 项通过**，maxWorkers=2、原默认超时及断言保持：`.tracking-maintenance-all-tests.log`。本批新增 3 文件22项，覆盖两种真实存储、原 Code 后端重开、历史/未知字段、缺失分片恢复、大小写歧义、未保存 store/Monaco、SQLite 晚到编辑、工作区切换和原命令取消/卸载/互斥。
- Code 完整 TypeScript 及核心/原 DataManager 写作汇总 **19 项通过**：`.tracking-maintenance-code-compile-verified.log`、`.tracking-maintenance-code-tests-verified.log`。旧测试未清理 manager 导致临时目录删除后的定时器写入已通过 teardown dispose 修正；最终没有该 ENOENT。相关 Code 源码 lint 通过，包括原 tracker 两文件。
- Lite 完整类型、完整源码 lint、本批测试与浏览器夹具 lint 通过：`.tracking-maintenance-lite-types-complete.log`、`.tracking-maintenance-lite-full-lint.log`、`.tracking-maintenance-tools-lint-complete.log`。
- 真实浏览器 OPFS/双 Monaco 在 JSON、SQLite 分别运行原确认/进度命令：实际输入手机灵感、旧桌面根/小写路径恢复、UUID/历史/汇总、真实保存、双分屏及 JSONC 注释保留。JSON 数据库源码实际编辑后再次运行原命令，磁盘与未保存编辑均保持。夹具使用正式 `switchWorkspace` 切换，最终导航 warning/error=[]，记录 `.tracking-maintenance-browser-console.json`。
- 390×844 手机视口根宽和 scrollWidth 均为390。截图在父目录 `.tracking-maintenance-browser-final.jpg`、`.tracking-maintenance-dirty-browser.jpg`、`.tracking-maintenance-mobile.jpg`。这是测试夹具中的真实命令和宿主验收，不宣称完整生产扩展卸载 UI 或手机输入法验收。
- compat 与 SPA 生产构建通过，明确 Build succeeded：`.tracking-maintenance-build.log`。实际 script/role/count 三个压缩 Worker 均通过：`.tracking-maintenance-script-worker.log`、`.tracking-maintenance-role-worker.log`、`.tracking-maintenance-count-worker.log`；原01–07脚本、emitted QuickJS WASM/native返回及字节、文档保存/资源事务、角色匹配和长文计数保持。

初次定向验证暴露测试宿主在模拟 window 后误选 Web FS、CRLF 标题漏读和旧断言依赖 JSON 空格；分别明确测试使用 Node 适配、修正共享解析器和改为结构校验。最初浏览器夹具的类型错误及直接 setRootEntry 未重置分屏，分别修正类型与使用正式工作区切换流程后，重新完成双数据库验收。失败日志保留，不算作成功验证。

本批没有部署、提交、Android APK/真机或原生 Git 新验收。已有 Node externalize、浏览器支持数据和大 chunk 构建提示保留。独立扩展分发、更多 Node/vscode/MCP、Notebook/SnippetTextEdit、完整 Typst 编译字体、资源整体预览/撤销、全局片段/键位及 Android 真机/输入法等仍属原持续目标。
