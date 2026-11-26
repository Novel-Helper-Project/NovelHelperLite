# Code 全工程批注总览移植（第138批）

## 实现与入口

Code 原批注总览的内联 HTML / CSS / JavaScript 从 `commentsManagerWebview.ts` 原样抽到 Code 所属 `commentsManagerHtml.ts`；搜索正文 / 作者 / 文件 / UUID / 标签、状态与标签筛选、文档分组 / 扁平模式、折叠、编辑标签、解决 / 重开和跳转均使用原页面与 `commentsManager.*` 协议。没有另建 Lite 批注 UI 或项目存储。

Code 所属 `compat-core/commentsManagerModel.ts` 共用原扁平投影、标签规范化与排序，公开 `@anh/compat-core/comments-manager` 提供共用会话及标准 WebviewPanel 入口。新增两端同名命令 `AndreaNovelHelper.openCommentsManager`，标题“批注总览”，由 Code 原清单生成 Lite 命令贡献；可通过 Ctrl+Shift+P 打开。面板使用标准标签页 / 分屏 / serializer，重复打开保留所在组。Code 原 `andrea.commentsManagerView` 侧栏继续使用同一页面和会话。

Lite 尚未实现通用 `WebviewViewProvider` 侧栏 API，本批在 Lite 通过标准面板提供原页面，不能声称全部侧栏 API 完成。真实 Extension Host / Android 界面及浏览器授权目录还需验收。

## 工程接续与写入

Lite `loadWorkspaceComments` 在既有工作区队列中扫描原 `novel-helper/comments/<docUuid>.json` 索引、`data/<threadId>.json` 元数据和 `content/<docUuid>.md` 聚合正文。一次读取原 JSON / SQLite 文件追踪数据库，沿用 Code 的 `recoverTrackingWorkspacePath` 顺序恢复迁移后的路径，匹配实际大小写，保留中文、百分号及井号。支持没有原生绝对路径的 Web 根，拒绝歧义大小写、遍历和符号链接。未找到文件的批注显示原 UUID，禁止错误跳转；同一路径多个文档身份报错。

每次扫描仅构造一个 UUID → 原路径索引，目录列表在该扫描内复用；不为每个批注重建整个路径表。读取结束检查批注文件基线。损坏索引明确报错，不悄悄把不完整结果当成完整列表。与原 Code 的容错读取不同，Lite 对已索引但缺失的元数据也会报错；不自动修复或写回工程。

会话串行处理操作，合并刷新，读取期间收到变化会再次刷新，限制排队数量，拒绝未发布 / 重复 / 已失效的线程身份。跳转使用宿主已发布并重新核对的文档身份，忽略页面传来的任意路径、UUID 和行号。关闭 / 卸载 / 工作区往返后丢弃迟到结果和写入。

标签 / 状态更新对照上次展示的更新时间，Lite 通过既有 `ProjectTextTransaction`、Code 通过既有同步乐观写入及恢复函数提交原元数据；保护未保存的元数据编辑。只修改标签 / 状态 / 时间，保留原消息快照、未知字段、聚合 Markdown、独立内容、索引和数据库。Lite 更新已打开的干净源标签页，并通知当前文档批注逻辑与总览。回复操作仍以聚合 Markdown 读取到的正文为准。

这些检查与普通异常恢复不构成跨进程排他锁或断电原子事务。

## 验证

原页面脚本在 JSDOM 中实际执行，覆盖搜索、状态筛选、分组 / 扁平、标签编辑、解决和跳转，并检查正文 HTML 转义。共用会话覆盖身份伪造、无效操作、发布失败、重复 ID、过期读写、刷新合并、变化追赶、面板 / serializer 所有权和注册冲突回收。

真实磁盘的两种跟踪数据库覆盖全工程读取、孤立索引、损坏索引、标签与状态保存、过期版本和普通写入失败回滚，并比较未修改文件及数据库字节。真实 Lite Store / Webview 宿主覆盖 Code 两种数据库、原页面、Windows 旧路径恢复、脏元数据、干净源缓冲更新、解决 / 重开、原文定位和工作区往返取消。独立路径测试覆盖没有绝对路径的 Web 根、Android 根、Windows 根、大小写歧义、符号链接与过期读取。

验证日志位于父目录 `.comments-manager-*.log`。本批无开发服务器、完整 SPA / APK 构建、提交或部署；重型检查串行、BelowNormal、Node 2 GB 堆、Vitest 单 worker。完整 ANH Core 持续移植目标保持 active，Android 真机、实际浏览器、真实 Extension Host、跨设备 Git 接续、其余 API 和独立扩展分发继续。

最终相关 5 文件 **55 项通过、362 项工作区用例未运行**，见 `.comments-manager-regression-final.log`；此前 4 文件 47 项为被覆盖的中间验证，不重复计数。Code 原生批注 **13 项通过**，见 `.comments-manager-native.log`。Core 主模块 / preview、Code 完整编译、Lite 完整类型与两端本批定向 lint 通过，见 `.comments-manager-core.log`、`.comments-manager-preview.log`、`.comments-manager-code-compile.log`、`.comments-manager-lite-types-final.log`、`.comments-manager-code-lint.log` 和 `.comments-manager-lite-lint-final.log`。公开包浏览器 ESM 的原页面 / 协议、标签 / 状态、身份定位和过期操作验证通过，零 Node 导入，见 `.comments-manager-browser.log`；相关空白检查通过。

18:09:10 收尾项目 / 其他非 Codex Node 与 esbuild 为 **0**，7 个工具 Node 合计驻留 **49.8 MB**，可用物理内存 **10.76 GB**；所有本批检查会话已结束。证据见 `.comments-manager-process-final.log`。
