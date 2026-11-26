# Code 原错别字扫描向 ANH Lite 的移植

本批继续原 ANH Core 移植目标。Code 和 ANH Lite 共同运行 Code 仓库所属的扫描服务、段落/句子/定位算法、角色抑制、HTTP 协议、快速设置和缓存模型；Lite Editor 继续只提供通用 vscode 兼容配置、诊断、装饰、编辑和文件 API。

## 共用源代码和接入

- Code `src/typo/typoAlgorithms.ts`：提取原 FNV 段落 hash、段落与句子拆分、UTF-16 定位、三种角色抑制与原诊断字段。共同修复 CRLF 被重复处理、空 wrong 字符串循环；只发布实际原文匹配的纠错，拒绝近似替换与重复结果。
- `portableTypoService.ts`：两端共用分组并发扫描、干净段落缓存、强制重扫、原命令、状态栏、诊断和装饰。手动命令等待真实扫描结束，新增分屏重新绘制。文档版本/关闭/停止/工程世代/卸载取消请求，迟到部分或最终结果不能写缓存或改变诊断。服务失败丢弃本轮部分结果，不保存假干净扫描。
- `portableTypoHttp.ts`：原 `/correct`、`/correct/llm`、texts/doc_uuid/known_roles 和服务端 LLM 字段。采用实际 fetch、超时与外部 AbortSignal；批内 index 正确映射为整次调用 index。HTTP 失败和缺少 corrections 的不兼容响应向上抛错，batch 不再回退到本地演示 stub。
- `typoStorageModel.ts`、`portableTypoStores.ts`：原 `version: "1.0"`、docUuid、lastScanAt、paragraphResults 及原段落记录。仍写 `novel-helper/typo/data/<Code UUID>.json`，不另造 Lite 格式或文档身份。首次扫描尚无 UUID 时仅缓存内存；保存取得原 UUID 后可发布缓存而不重复请求已扫描段落。
- `portableTypoQuickSettings.ts`：运行原设置菜单、原配置键与 Workspace target。主菜单内部调度原命令，外部重入互斥；picker/确认返回和异步清理后检查工程与生命周期，不清理另一个工程的新扫描器。
- Code 原 `typoService.ts`、`typoHttp.ts`、`typoQuickSettings.ts` 改为薄包装，继续使用 native 文档角色缓存、原 fileTracker UUID、客户端 detector 和翻译/姓名生成状态接口。原 storage API 继续导出共享模型。原入口由 Code 自身完整类型检查，未把整个 native 模块图纳入 Lite 浏览器。
- Lite `src/anh/typo.ts` 组合原客户端翻译与完整 scanner，通过原 JSON/SQLite tracking snapshot 读取 UUID、原角色索引读取出现范围，缓存发布走已有 mutation 队列/文本事务。Web 文档身份使用 `workspace.asRelativePath(document.uri)`，避免 URI 补前导斜杠与工程原始路径不一致。`src/boot/anhExtension.ts` 随扩展上下文注册和释放。

## 缓存与手动模式

缓存 load 拒绝未知版本、错误 UUID、损坏段落和无效替换范围，保留原文件。写前检查原读取基线；Lite 使用实际文本事务和 dirty-buffer 检查，拒绝另一设备在扫描期间更新的缓存。native 默认标准 fs 检查也保护 dirty 文档和基线，但没有声称跨进程原子 CAS。

遵循原 maxDocs/关闭优先 LRU、keepCacheOnClose、group size/concurrency、延迟窗口和 persistence 设置。并发上限 32。只有产生新段落、移除旧段落或首次取得持久化存储时发布，避免重复缓存写入导致监听循环。角色来源变化在手动模式只重新计算已有缓存的抑制与显示，不发起新网络请求。

实际浏览器发现 Lite 的普通保存也会刷新设置并广播全量配置变化，间接触发扫描。Lite Editor 的 `codeConfiguration.ts` 现在比较解析后的实际设置值；相同内容、JSONC 注释和对象键顺序变化不广播，数组顺序或实际值变化仍广播。未移除设置刷新，也保留未知配置读取。

## 验证与证据

原扫描/存储测试使用真实临时磁盘；HTTP 测试使用真实 loopback 服务，覆盖原协议/批次索引、失败、不兼容响应、取消、超时。测试还覆盖三种角色抑制、CRLF/emoji、原诊断修复 metadata、缓存复开/过期/晚到 UUID、失败不写盘、外部缓存变化、分屏重绘、手动角色刷新，以及设置重入和失效清理。

真实浏览器夹具 `test/browser/typo.html`、`typo.ts` 与本地 `scripts/typo-fixture-server.mjs` 使用真实 OPFS、Monaco、原 CodeAction provider、保存参与者和两个 tracking 后端。JSON/SQLite 分别完成原命令扫描、真实 Monaco 标记、原 UUID 缓存、干净段落复用、Ctrl+. 原「替换为: 附近」、实际 Ctrl+Z 一次撤销、请求进入本地服务后继续写手机灵感、迟到结果取消、保存后不额外请求、实际磁盘正文/原 UUID/JSONC 注释与未知字段检查。没有使用真实密钥或向外部供应商发送用户正文。

390×844 手机布局的页面宽与 scrollWidth 都为 390px。最新完整流程控制台 warning/error 为 `[]`；较早导航的 Worker 失败日志未作为最终成功证据。原快速设置可从主菜单进入模式菜单，桌面实际选回 macro 并写回，手机检查嵌套模式菜单。

截图位于工作区父目录：`.typo-scan-quickfix.jpg`、`.typo-scan-desktop.jpg`、`.typo-scan-mobile.jpg`、`.typo-scan-settings-mobile.jpg`。验收服务 9014，任务专用开发服务 9017；没有停止用户 9000 或既有 9002。

回归过程保留日志：首次全量 995 通过、2 项旧文件事务测试在并行负载下达到默认 5 秒超时；以 maxWorkers=2 复验 94 文件/999 项全通过（`.typo-scan-full-tests-verified.log`）。其后设置事件修正相关 5 文件/204 项通过（`.typo-scan-final-targets.log`）；最终全量/两端检查/构建和 Worker 结果随后追加。最初生产构建为补充异步清理资格检查主动停止，日志 `.typo-scan-build-stopped.log`，不计作成功。

## 明确边界

- 本批网络使用平台 fetch，浏览器 CORS、混合内容与 Android 网络策略仍生效；未增加 native HTTP，未新增 APK/Android 真机或真实供应商验收。
- native 包装类型/测试通过不等于实际 VS Code Extension Host 手动运行。本批真实编辑器验收在 Web，Android 复用同一 TS/文件适配层，真机仍须单独验证。
- 过期缓存采用原文件 mtime/maxAgeDays 延迟失效，成功扫描后替换；未保留后台遍历全目录并立即删除过期文件的旧清扫行为。显式清理原数据目录仍可用。
- 原段落 hash 和快照复用保留，旧服务的纯空白变更专门调度捷径没有单独保留；内容变更先取消并失效诊断，再按设置调度和复用原缓存。
- 并发数有上限；同 URI 的排队扫描等待前一 detector 返回。实际 fetch 支持取消/超时，自定义不协作 detector 不承诺立即释放队列。
- 原单句 legacy 演示 detector 仍保留供旧接口使用；实际 scanner 的 batch 路径不会调用它。
- 独立 ANH Lite 扩展分发、完整 Typst 编译/字体、更多 Node/vscode/MCP、Notebook/SnippetTextEdit、资源整体预览撤销、全局用户片段/键位、Android 真机输入法及既有 HMR 取消范围继续待后续批次。

本批不提交或部署；原无限额移植目标保持 active。

最终全量 **94 文件、1001 项通过**（`.typo-scan-all-final.log`，105.39s，maxWorkers=2）。Code 完整 TypeScript/scoped lint、Lite 完整 vue-tsc/源码 lint/本批测试与夹具及验收服务 lint 均 exit0，日志 `.typo-scan-code-types-final-verified.log`、`.typo-scan-code-lint-final-verified.log`、`.typo-scan-lite-types-final-verified.log`、`.typo-scan-lite-lint-final-verified.log`、`.typo-scan-tests-lint-final-verified.log`。最终 compat 构建 exit0（`.typo-scan-compat-verified.log`）。本批 tracked 文件 git diff --check 通过；既有换行提示保留。任务专用 9017 开发会话与 9014 验收服务已在浏览器验证后停止，未停止用户 9000/旧 9002。

最终 SPA 生产构建 exit0，明确 `Build succeeded`（`.typo-scan-build-final.log`）。随后顺序运行实际 script/role/count 三个生产 Worker，全部 exit0（`.typo-scan-script-worker.log`、`.typo-scan-role-worker.log`、`.typo-scan-count-worker.log`）。原 01–07 脚本/生产 emitted QuickJS WASM/native 返回与真实文件字节、文档保存和异步资源事务、角色 NFC/扩展键/正则/词段过滤、长文和未保存缓冲区计数均保持。既有 Node 分支 externalize、浏览器支持数据与大 chunk 提示保留。没有提交、部署或新增 APK/真机验收，本批为 progress，原持续目标保持 active。
