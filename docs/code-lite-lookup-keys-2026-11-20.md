# Code 原角色查询键生成向 ANH Lite 的移植

继续原 ANH Core 持续移植目标。Code 仓库拥有生成算法、可选 LLM 服务、文档更新模型和命令流程；ANH Lite 提供工作区生命周期接入。Lite Editor 只增加通用 `vscode.window.withProgress`、`ProgressLocation`，没有增加 ANH 专用工程格式。

## 共用实现

- `andrea-novel-helper/src/utils/portableLookupKeyGeneration.ts` 提取原请求逻辑，继续使用原 `roleLookupGeneration` 本地拼音/多文字转写、变体与分组。原 `lookupKeys.useLlmRomanization` 显式开启才请求 LLM，保留原提示词、目标、最多三行与两个原分组；纯汉字可发日文读音推定请求，假名只发一次。可选服务失败保留本地候选，AbortError 不回退成成功结果。
- Code `roleLookupKeyGeneration.ts` 保留 native Kuroshiro/Kuromoji 字典注入，共用上述服务。原单角色与自动生成导出继续可用。
- `src/compat-core/lookupKeyDocument.ts` 以 Code 原 `RoleCardDocument` 更新 JSON5/OJSON5，支持中文同义字段、重复名称的嵌套角色、根字典和原结构身份。只修改目标查询键字段，保留 UUID、BOM、注释、非目标字段和未知 JSON5 数据。替代旧命令整体 JSON.stringify 会丢注释及 Infinity/NaN 的流程，Code 自身也调用新实现。
- Markdown 沿用原角色标题/类型子标题识别、别名与查询键字段名。采用插入更新，不重新排版无关文本，保留原混合换行。现有字段末尾与新字段标题共用插入位置时，先追加现有字段的值，再插入新节，避免值串入错误字段。正确识别不同长度围栏；未闭合代码块明确拒绝生成，避免把新字段写进代码块。
- `src/commands/portableLookupKeyCommands.ts` 注册原 `AndreaNovelHelper.generateLookupKeysForCurrentFile`，先收集本轮候选，再一次 TextEditor.edit。原 `commands/lookupKeyCommands.ts` 成为 native 薄包装。格式范围继续是原 Markdown、JSON5、OJSON5；没有声称覆盖所有后缀。
- `NovelHelperLite/src/anh/lookupKeys.ts` 与 boot 接入同一命令和服务。角色卡片调用同一可选服务与原多选 QuickPick，写回原模型和撤销历史。ANH 维护请求取消注册表，原 `andrea.typo.stopAllRequests` 同时停止扫描/翻译/查询键，卸载清理各自注册项。

## 编辑与取消

文档版本、关闭、活动编辑器、工作区根与世代、扩展卸载、进度取消或停止全部请求都会使旧请求失效。异步候选返回后及实际编辑回调中再次检查，迟到结果不会覆盖继续输入的灵感。编辑器拒绝更新时显示错误，不报告已写入。重复生成无变化时不创建编辑。

原单角色取消仍是无变化；源文件/工程/角色会话已经失效时明确拒绝操作。全量回归发现新增共享 picker 先返回 undefined 会把这种失效误当普通取消，已在 ANH 适配器先重新验证会话再处理用户取消，原工作区 162 项回归通过。

Lite Editor 的 `codeProgress.ts` 提供真实通知、累积百分比、状态消息、取消 token 和结束/失败清理。Notification 可取消；Window 使用真实状态栏条目。SourceControl 和 viewId 当前回退到可见通知，尚不是 Code 各视图独立进度表面，不将其描述为完整进度 API 等价实现。任务完成由原 Promise 决定，取消不伪造任务已完成。

## 验证

新增 4 个测试文件共 26 项，覆盖原服务设置/提示词/候选限制/本地失败回退/AbortError/迟到结果、JSON5 原结构保留、Markdown 插入冲突/换行/围栏、命令单次编辑与取消/失效/失败/无变化，以及真实进度 UI 控制和 token 生命周期。现有实际磁盘角色/工作区/客户端协议回归继续通过。

最终全量 **98 文件、1027 项通过**（`.lookup-keys-all-verified.log`，107.34s，maxWorkers=2）。首次全量 1026 项通过、1 项角色会话失效行为失败的日志保留在 `.lookup-keys-all-tests.log`，未把它当作通过。修正后原 `codeWorkspace` 162 项单独通过，再完成最终全量。

Code 完整 tsc、scoped lint、Lite 完整 vue-tsc、完整源码 lint，以及本批测试/浏览器夹具/本地验收服务 lint 均 exit0。日志为工作区父目录 `.lookup-keys-code-types-final.log`、`.lookup-keys-code-lint-final.log`、`.lookup-keys-lite-types-final-verified.log`、`.lookup-keys-lite-lint-final.log`、`.lookup-keys-test-lint-final.log`。最早测试 mock 误用不存在的 compat-core.Uri 已修正，不改实际 URI 行为。

真实浏览器 `test/browser/lookupKeys.html` / `lookupKeys.ts` 使用真实 OPFS、Monaco、原命令/候选多选和保存参与者。JSON/SQLite 各自验证嵌套 OJSON5 查询键、原注释/Infinity/角色 UUID、实际 Ctrl+Z 一次精确还原、重复生成无变化、真实磁盘保存、原 tracking 文档 UUID 和 JSONC 注释/未知字段保留。角色候选菜单实际选择 zs 写入并可在同一撤销历史还原。

受控 loopback 服务 `scripts/lookup-fixture-server.mjs` 使用原 OpenAI-compatible 请求，实际进入网络后验证通知取消、原停止全部请求命令、继续输入手机灵感，迟到结果不覆盖且源文件可保存。仅发送夹具合成角色名，无外部供应商或真实密钥。

390×844 手机根宽与 scrollWidth 都是 390px；真实通知取消按钮可用。最终导航 warning/error=[]。截图位于工作区父目录 `.lookup-keys-desktop.jpg`、`.lookup-keys-mobile.jpg`、`.lookup-keys-progress-mobile.jpg`。测试服务为任务专用 9017 与 9014，没有停止用户 9000/既有 9002。最终生产构建与实际 Worker 结果随后追加。

## 边界

Lite 没有打包 native Kuroshiro/Kuromoji 日语字典；本地多文字算法与显式开启的原 LLM 推定可用，Code 继续 native 字典。网络仍为平台 fetch，CORS/Android 网络策略仍生效，未新增 native HTTP。未新增 APK、Android 真机或实际 VS Code Extension Host 手动验收。

独立扩展分发、完整 Typst 编译/字体、更多 Node/vscode/MCP、Notebook/SnippetTextEdit、资源整体预览撤销、全局用户片段/键位、Android 真机输入法和既有 HMR 取消范围继续留待后续。无提交或部署；本批是进展，原持续目标保持 active。

最终 compat 与 SPA 生产构建 exit0，明确 `Build succeeded`（`.lookup-keys-build-final.log`）。随后顺序运行实际生产 script/role/count 三个 Worker，全部 exit0（`.lookup-keys-script-worker.log`、`.lookup-keys-role-worker.log`、`.lookup-keys-count-worker.log`）；原 01–07 脚本、生产 emitted QuickJS WASM/native 返回和真实文件字节、文档保存与资源事务、角色搜索和长文计数保持。既有 Node externalize、浏览器支持数据和大 chunk 提示保留。两端本批 tracked 文件 diff --check 通过；Code 全仓另有既有 `wordCountCore.ts` EOF 空行提示，未修改无关文件。任务专用开发9017会话59315与本地API9014会话3613已停止；用户9000/既有9002未停止。无提交/部署，原持续目标 active。
