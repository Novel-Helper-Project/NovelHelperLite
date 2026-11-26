# Code 客户端 LLM 与翻译命令移植（2026-11-20）

本批延续 ANH Core → ANH Lite 的原持续目标；Lite Editor 提供通用编辑器与标准 Code API，ANH Lite 注册写作扩展。未提交、未部署，没有新增工程或数据库格式。

## 共享源码与实际入口

- Code `src/typo/portableClientLLM.ts` 从原 `typoClientLLM.ts` 提取供应商预设、原配置、翻译提示词和错别字 JSON 合约；同一模块同时服务 Code 和 Lite，通过 `@anh/compat-core/client-llm` 发布 ESM。
- Code 原生 `typoClientLLM.ts` 保留 `getClientCfg`、`registerClientLLMDetector`、`translateTextWithClientLLM`，因此姓名生成等旧调用继续使用。原纠错提示词通过标准 `workspace.fs` 读取原扩展资源；Lite 打包同一原文件，没有另一份提示词。
- Code `portableTranslation.ts` 从 `typoService` 提取原 `andrea.typo.translateSelection`：原目标语言配置、默认目标/动作、目标选择器、替换/新标签/剪贴板、翻译状态栏。Code 原服务直接注册该命令，原翻译状态函数继续供姓名生成调用。
- Lite `src/anh/clientLLM.ts` 在 ANH 扩展上下文中接入上述模块与原 `andrea.typo.stopAllRequests`。使用已有真实配置、Code 命令和编辑器 API，没有在 Lite Editor 内另写 LLM 系统。
- `typoLog` 增加实例工厂，每个客户端生命周期拥有独立输出通道；原导出兼容。原生 detector setter 的释放只移除自己，旧上下文不得在配置回调中抢占新上下文。

## 两端共同修复

保留原设置键 `AndreaNovelHelper.typo.clientLLM.*`、`translate.*`、`typo.debug.*`。修复 `customThinkingEnabledValue=false` 和 `geminiThinkingBudget=0` 被 `||` 默认值覆盖的问题；禁用思考时保留明确的 false/0 请求参数。供应商仍用原 auto/GLM/DeepSeek/Qwen/Gemini/custom 预设，没有声称已逐一连真实供应商服务验收。

OpenAI 兼容请求保留原 chat/completions、消息与流式开关；支持 JSON 回退、UTF-8 跨字节分片、CRLF SSE、多行 data、缺少空行的逐行 JSON 以及 EOF 最后无换行事件。DONE 立即终止并释放 reader；思考字段不进入译文。Gemini 原生使用 `systemInstruction`、`generationConfig.thinkingConfig.thinkingBudget/includeThoughts`，按协议将 `thought:true` 的文本视为思考，避免原布尔 thought 调用 trim 和思考内容混入正文的问题。Gemini 原生仍为 generateContent 的 JSON 请求，不宣称原生流式。

每次请求捕获配置，120 秒默认超时；真实 AbortController 贯穿 fetch 和 reader。外部取消、停止命令、客户端配置变化、卸载、Lite 工作区退休均取消请求，发布结果/partials 前再检查。调试错误不再构造包含 Authorization/API Key 的复制对象，HTTP/网络错误消息会遮盖当前配置的密钥；详细 trace 仍由原开关控制，可能包含用户主动启用的模型回复。

翻译命令捕获原文档对象、URI、版本、选区及工程。正文改动/关闭会取消；选择目标和处理结果后重查。替换还要求原活动标签页、文档、anchor/active 均一致；空回复不会删除原选区，重复执行互斥，异常/取消后释放 busy 和状态栏。通过原 `TextEditor.edit` 产生普通一次撤销；没有直接改工程磁盘。创建新标签页后仍检查工程才显示；已开始的剪贴板/底层宿主调用不承诺跨进程原子取消。

## 验证

最初新增 38 项：客户端 22、翻译命令 16，全部通过。完整回归 **90 文件、960 项通过**，105.23 秒，maxWorkers=2（父目录 `.client-llm-all-tests.log`）。随后审查原生入口，补旧上下文配置归属检查和 4 项 native wrapper 测试；最后相关 **3 文件、42 项通过**（`.client-llm-native-final-tests.log`）。未把其后定向结果称作再次全量。

客户端测试真实启动临时 loopback HTTP 服务，实际 fetch 消费被拆成 7 字节的中文/emoji SSE 和无换行 EOF；其他测试覆盖原供应商参数、原提示词与角色/UUID/句子索引/partials、Gemini 思考隔离、密钥错误遮盖、禁用配置、真实 reader 取消和 timeout。原生入口测试调用原 detector 注册、配置开关/HTTP fallback、旧上下文卸载/重注册和原资源读取，没有仅验证自造替代算法。

真实浏览器夹具为 `test/browser/translation.html` 与 `.ts`，受控 API 为 `scripts/translation-fixture-server.mjs`（仅 loopback 9013）。实际 OPFS、真实 Monaco、原选择器及 Code 状态栏：

1. JSON 和 SQLite 原工程分别选择英文/替换选区，核对前后未选正文、CRLF、emoji 和末尾事件。
2. 实际按 Ctrl+Z 一次撤销，再由夹具严格核对完整原文。
3. 等待本地 API 确实接收请求后，在真实编辑器追加手机灵感，迟到译文不覆盖；随后正常 save 核对实际磁盘、原 Code UUID、JSONC 注释与未知字段。
4. 390×844 手机视口，根宽度与 scrollWidth 均 390px，最终 warning/error=[]（`.client-llm-browser-console.json`）。截图 `.client-llm-translated-desktop.jpg`、`.client-llm-desktop.jpg`、`.client-llm-mobile.jpg`。

浏览器复用前批 9002；本次另起 Quasar 请求 9002，因占用实际选择 9006，验收完成后只停止本次会话 46838 和 API 会话 94350，用户 9000 未操作。验收 API 使用固定假数据/假密钥，无任何真实供应商调用或用户写作传输。

Code 完整 TypeScript/scoped lint exit0（`.client-llm-code-types-final-verified.log`、`.client-llm-code-lint-final-verified.log`）。Lite 最终 vue-tsc exit0（`.client-llm-types-final-fixed.log`）；源码与测试 lint 的最终结果追加于文末。早期未绑定方法/测试未用 import 已修复。新增 native 测试直接静态导入曾把整个 Code 主扩展依赖带进 Lite 浏览器类型图，导致 `.client-llm-types-verified.log` 和第一次生产构建 `.client-llm-build-verified.log` 失败；改为 Vitest 运行时加载真实原生模块，原生图继续由 Code 自身完整检查，未放宽任何类型设置。native 入口测试在 Vitest 的 Code 宿主替身上运行原 TS 源码，并非真实 VSCode Extension Host 的手动验收。修正加载后相关42项再次通过（`.client-llm-native-final-fixed-tests.log`）。

最终 SPA 生产构建 exit0（`.client-llm-build-final.log`），最终 compat 构建 exit0（`.client-llm-compat-verified.log`）。三个实际生产 Worker 检查 exit0（`.client-llm-script-worker.log`、`.client-llm-role-worker.log`、`.client-llm-count-worker.log`）：原01–07脚本、emitted QuickJS WASM/native返回和实际文件字节、文档保存与异步资源事务、角色搜索和长文计数均保持。既有 Node 平台分支 externalize、浏览器支持数据、大 chunk 提示仍保留。失败日志未删除，未放宽生产保护或原测试超时。

## 仍未完成的范围

本批没有注册 Lite 自动错别字扫描。虽已共用真实 client 的纠错协议，完整段落扫描/角色抑制、诊断修复、扫描数据库 UUID 持久化、HTTP 纠错服务器与原快速设置仍须按原格式接入；不能将 stub 当作真实检测。

网络使用平台 fetch。浏览器受 CORS，Android 受实际 WebView/网络配置约束；未实现 native HTTP 或代理，也没有 APK/真机验收。Android native Git 的原目标不因本批完成。独立扩展分发、Typst 完整编译字体、更多 Node/vscode/MCP、Notebook/Snippet WorkspaceEdit、资源整体预览/撤销、用户全局片段和键位管理等长期事项继续保留。持续目标仍 active。

最终 Lite 完整源码与本批测试/夹具/验收服务 lint exit0（`.client-llm-full-lint-verified.log`）。运行时测试接口的 `this:void` 声明在定向 lint 修正后再次完整检查通过；没有禁用 unbound-method 规则。Code/Lite 本批 tracked diff whitespace 检查通过。
