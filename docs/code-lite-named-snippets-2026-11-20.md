# Code 声明与工程片段移植（2026-11-20）

本批继续 ANH Core → ANH Lite 的长期目标，属于 progress，没有提交或部署。

## 源码及工程格式

Code manifest 的 `contributes.snippets` 原先未进入 Lite 的贡献包。本批生成器读取原 `snippets/def-md.json`、`snippets/def-txt.json`，将声明和文件原文生成到 Code 所属 compat-core。两种语言各六个原命名定义及默认占位符不改写。它们与已有 Code `registerDefCompletions` 动态补全同时存在，不能将两者算成同一种源实现。

Code 所属 `compat-core/snippets.ts` 提供格式归一化及完整前缀范围计算。它处理字符串/数组正文和前缀、嵌套分组、语言 scope、无前缀定义及 isFileTemplate；正文保持 TextMate 模板，仍由 Monaco 原片段引擎展开。

工程直接使用标准 `.vscode/*.code-snippets` JSONC，支持注释、BOM、尾逗号。仅扫描该目录的直接文件，不解释任意 JSON 为片段，也不重写工程片段、设置或数据库。命令按需刷新，补全使用缓存，实际资源 watcher 使缓存失效。工程切换时退休旧来源及迟到读取。

## Lite Editor 与 ANH Lite 的边界

Lite Editor 提供通用片段 registry、扩展资源加载口、工程扫描、标准命令及补全。声明贡献跟随扩展注册存在，早于激活可用，停用后保留，注销后释放。重复释放旧来源不能删除后来以同一 ID 注册的来源。

ANH Lite 描述符只提供原生成声明及原文件资源读取，不维护 Lite 专属片段定义。新增扩展可以通过相同 `contributes.snippets` 和宿主资源读取口接入。

标准 `editor.action.insertSnippet` 支持显式 `{snippet}`、按名称 `{name,langId?}`、无参数选择器；显式模板优先。命令按原标签定位分屏，未知名称/取消返回 false。异步读取或选择期间，原文档对象、URI、版本、语言、选择区、工程和来源版本均重查；旧选择器不能向后来变化的文档插入。

通用 completion provider 返回标准 SnippetString/Range，处理带空格或标点的完整前缀和光标后匹配部分。取消和过期文档/来源被拒绝；文件模板和无前缀定义保留在命令选择器，不作为普通前缀补全。成功的命令重新聚焦原 Monaco 编辑器，后续实际输入进入原片段会话。

## 验证

新增17项，最终完整回归 **86文件、886项通过**，106.21s，maxWorkers=2，未放宽原默认超时或断言（父目录 `.named-snippets-all-tests-final.log`）。覆盖原 manifest/文件原文、格式/JSONC、优先级、缓存及迟到读取、源释放/同ID重注册、扩展声明生命周期、真实工程文件修改删除、命令参数与异步选择失效、完整前缀和补全元数据。

第一次完整回归为885通过、1失败，新断言发现旧 source 重复 dispose 会删掉新来源；修正为幂等释放并核对 entry 身份后，最终完整886项通过，旧失败日志保留。扩展注册补上片段注册失败时配置注册回滚。

Code完整TypeScript及scoped lint exit0（`.named-snippets-code-types.log`、`.named-snippets-code-lint.log`），Lite最终vue-tsc exit0（`.named-snippets-types-final-complete.log`），完整源码lint及最终改动/测试/夹具lint exit0（`.named-snippets-full-lint.log`、`.named-snippets-final-edit-lint.log`；先前全工具范围 `.named-snippets-tools-lint.log`）。

真实浏览器夹具 `test/browser/namedSnippets.html` 建立唯一 OPFS 工程、标准 `.vscode/writing.code-snippets`、原JSON数据库及两个Monaco分屏。原扩展未激活时声明已可用；按名称插入原 `Def Title` 并真实输入第一章/Tab；无参数选择手机灵感，真实输入莉莉/Tab/走廊/Tab，核对镜像及文件名变量；经实际 `workspace.fs.writeFile` 更新原片段后，自动watcher刷新，输入mylg选择真实补全，输入小雨/Tab/车站/Tab，得到更新正文。激活/停用后原声明保留，注销后消失；最终document.save核对磁盘字节、原模型/标签、Code UUID、原设置及片段JSONC注释。

最终干净标签warning/error为 `[]`（`.named-snippets-browser-console.json`），截图 `.named-snippets-browser-final.jpg`。初轮开发服务仍使用旧CJS预打包，出现normalizeCodeSnippets缺失警告，原记录 `.named-snippets-browser-stale-cache.json` 保留。只重启本任务9001服务并在工作区内备份旧deps缓存，重新生成后以独立最终标签完成全部验收；用户9000进程未操作。最终开发服务会话53065，日志 `.named-snippets-dev-final.log`。

最终SPA生产构建exit0（`.named-snippets-build-final.log`）。三个实际生产Worker均exit0（`.named-snippets-script-worker.log`、`.named-snippets-role-worker.log`、`.named-snippets-count-worker.log`）：原01–07脚本、唯一emitted QuickJS WASM、文档读取/保存和异步资源操作与native返回/实际字节匹配，角色搜索与长文计数保持。既有Node分支externalize、浏览器支持数据及大chunk提示保留。本批新增浏览器覆盖JSON；既有JSON/SQLite全量保存回归继续通过，没有声称本批重新做了SQLite手工浏览器流程。

## 边界

这不是完整 VS Code 片段服务。尚无设备全局用户片段管理 UI/存储、完整 fuzzy/ranking/tab-completion 对等实现及新建文件模板命令。扩展文件必须由宿主显式提供资源加载口，不能据此宣称任意扩展包均能原样运行。畸形 JSONC 文件单独报告并跳过，整个来源读取失败时该来源本次不可用；保留文件数量、大小、层级及定义数量上限。

本批不改变 JSON/SQLite 数据库结构。Android 继续使用现有 Capacitor 文件适配，未新增 APK、真机或输入法验收。独立 ANH Lite 分发、更多 Node/vscode/MCP、WorkspaceEdit SnippetTextEdit/NotebookEdit、资源整体预览/撤销和完整 Typst 编译字体等仍属长期目标。
