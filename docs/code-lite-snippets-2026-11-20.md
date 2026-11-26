# Code 原生片段与定义补全

本批继续 ANH Core 移植目标。Lite Editor 接通标准 `TextEditor.insertSnippet` 和显式模板形式的 `editor.action.insertSnippet`，ANH Lite 激活 Code 原 `language/defCompletion.ts`，复用同一套中英文 `&Def` 声明片段。

## 通用编辑器机制

`services/codeSnippets.ts` 委托当前固定版本 Monaco 的原 `snippetController2` 创建片段会话。占位符、镜像、选择项、转换、变量、嵌套片段、Tab 顺序和撤销由 Monaco 原实现处理，不自行展开成普通文本。支持当前一个或多个选区、显式 Position/Range 及其数组、前后撤销边界和 keepWhitespace。空目标、越界、重叠及重复目标在修改光标前拒绝。

显式 `$CLIPBOARD` 使用宿主剪贴板，读取失败交给原变量默认值处理。读取前捕获模板、选项、位置、模型版本和选区，读取后重查工程生命周期、规范标签是否仍存在、模型/版本/光标和只读状态，防止迟到输入写入旧视图。标准命令使用命令所属标签的 TextEditor，不依赖最后挂载的分屏。

保留的 Monaco 模型使用稳定内部 URI，原片段文件变量原本会解析成内部文档编号。本批在固定 Monaco 补丁中增加可释放的模型资源变量入口，`monacoDocuments` 按真实规范文档提供文件名/目录/完整与相对路径/工程名和工程目录。变量每次解析查询当前路径，重命名不替换模型或撤销栈。该入口同时作用于插入片段与补全片段；变量转换仍由原 TextMate parser 执行。模型释放时清理绑定。

已有 `patches/monaco-editor+0.55.1.patch` 保留前批内容/EOL联合撤销修复，新增上述资源入口。官方0.55.1原包独立重放补丁成功，三个被修改文件与当前安装源码逐字节一致，安装/开发/测试/构建继续由 `patch-package --error-on-fail` 自动应用。

## ANH 原定义提供器

Lite 的 Code 所属可移植扩展入口直接注册 `registerDefCompletions`，使用原六个 Title/Subtitle/Category/主标题/副标题/分类片段，卸载通过 context subscriptions 清理。

共享提供器增加声明上下文检查和完整 `&` 前缀的替换范围，避免补全遗留重复的 `&`，也不再在普通角色文本、Wiki链接或已有声明的赋值内容中发布无关片段。空白行手动调用仍可获得六项。该修正在原 Code 源文件，原生 Code 与 Lite 共用。

## 验证

新增14项回归：11项片段宿主/真实Monaco变量解析、2项原Code定义提供器、1项标准命令的标签路由。覆盖当前选区、显式多位置/范围、空/越界/重叠/重复、剪贴板等待期间修改/卸载/只读/模型切换/光标移动、不可变快照、权限失败回退、真实parser变量转换与镜像占位符、重命名和释放后原始回退、根目录/Windows盘符/点文件/仅句柄工程、中英文片段和完整替换范围。

定向4文件211项通过，保留原CodeWorkspace159项的角色取消/重试和Wiki补全断言。初次接入发现原提供器始终返回六项，随后收紧共享声明上下文；无匹配时返回undefined，既有角色提供器结果不再被无关/空列表干扰。没有放宽这些断言。

真实浏览器 `test/browser/snippets.html` 建立一次性 OPFS 工程和双 Monaco 视图，先通过标准命令插入原生片段并一次Ctrl+Z恢复；再次插入后实际输入莉莉，镜像同步两个位置，Tab到地点输入剧场，再Tab结束。未保存正文重命名后原模型/dirty保留，直接调用insertSnippet得到新真实文件名/相对路径/工程名；实际输入&D并从原补全菜单选择Title，输入章节标题，最终正文实际落盘、原UUID和JSONC注释保留。最终warning/error为0，截图父目录`.snippets-browser-final.jpg`。第一次验收误在菜单点击已接受片段后又按回车，标题落到下一行，被断言拒绝；撤销多余输入后核对成功，最终源码又完整重验通过。

最终全量 **83文件、848项通过**（101.74s，maxWorkers=2，保留原默认超时与全部断言）。Lite vue-tsc、完整源码lint、本批测试/夹具lint、Code完整TypeScript与共享源码scoped lint全部通过。SPA生产构建exit0，三个实际压缩Worker执行检查全部exit0：原01–06脚本/唯一QuickJS WASM/native返回与字节、角色搜索、写作计数。构建保留既有Node适配器externalize、浏览器支持数据和大chunk提示。

最终证据日志位于父目录：`.snippets-all-tests-final.log`、`.snippets-types-complete.log`、`.snippets-full-lint.log`、`.snippets-tools-lint-final.log`、`.snippets-code-types-final.log`、`.snippets-code-lint-fixed.log`、`.snippets-build.log`、`.snippets-script-worker.log`、`.snippets-role-worker.log`、`.snippets-count-worker.log`。最终源码在真实浏览器再次完整验收通过，warning/error仍为0，截图已更新。

## 范围与后续

标准命令当前接受显式snippet字符串；命名片段/用户片段注册库尚未接通，缺少显式模板时明确报错。`WorkspaceEdit.set`中的SnippetTextEdit及NotebookEdit仍未实现，不把本批TextEditor入口当作它们已完成。API受Monaco0.55.1固定内部贡献接口约束，升级必须重验补丁和占位符。Web剪贴板可用性仍由浏览器权限决定。

没有新增工程格式，没有提交或部署。Android APK/真机/输入法未新增验证；独立扩展包分发、资源整体预览/撤销、更多Node/vscode/MCP、Typst完整编译字体等继续留在持续目标中，目标保持active。
