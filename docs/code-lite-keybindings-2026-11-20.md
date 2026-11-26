# Code 声明快捷键与原智能回车（2026-11-20）

本批继续 ANH Core → ANH Lite 的长期目标，属于 progress。没有提交或部署。

## 原机制与源码归属

Code manifest 的两条 `contributes.keybindings` 原来没有进入 Lite 的声明包：原智能回车 Enter（包含建议列表、只读、多选择区、Vim、配置及ANH启用条件），以及 Ctrl+Alt+I 原快速设置。本批生成器直接提取原声明，避免在 Lite 再维护另一份快捷键和条件。

Code 所属 `compat-core/keybindings.ts` 提供声明类型、平台覆盖和按键/组合键解析。Lite Editor 把可表示的声明转成 Monaco 公共数字键位，经各编辑器 `addAction` 安装到原解析器；焦点、建议列表、多选择区、只读、Vim以及双键组合均交给 Monaco 上下文与键位服务处理，没有全局捕获所有 Enter。Ctrl 与 Command 在 Mac 上按实际含义分开映射，支持 win/mac/linux 覆盖。

Lite Editor 的通用扩展注册接入声明源，来源从注册到注销有效；停用后声明仍在，命令不存在时不安装动作、不吞键。动作使用原 `when` 及命令 `enablement`，同步扩展setContext与相关config键到具体编辑器，内建的建议列表和选择区键仍由Monaco更新。设置变化更新条件，语言切换重查配置，组合输入期间停用动作。释放原来源不会删除同ID后来的新注册。

旧 `codeTypeset` 智能回车动作不再声明自己的物理Enter快捷键，标准声明调用 Code 原 `smartEnterImpl`。原 `registerContextKeys` 改为按当前文档读取设置，使语言覆盖与原命令一致；可移植ANH入口管理原 `andrea.anh.enabled` 生命周期及工作区禁用配置。Code原生继续使用真实VSCode的原声明和命令。

## 标签页与生命周期

每个动作绑定稳定editorInstanceId，经真实Code命令队列执行，参数保持声明的args。新增内部 `executeCodeCommandGuarded` 在进入队列及配置异步加载后再次核对原编辑器对象、工作区世代和贡献存活；切换后再返回原工作区不能复活旧请求。动作还检查原模型、文件路径、组合输入及实际 `getAction().isSupported()`，条件在等待期间失效时不执行。普通命令API无新增必填参数。

检查停用行为时还修复旧移动端beforeinput辅助的生命周期：ANH命令卸载后，段落、括号和尚未落地的IME补齐不再继续改写内容；选项回到原语言配对。保留现有移动端适配，没有假装Android输入法产生了桌面物理键事件。

移动端段落输入还通过通用的编辑器快捷键上下文入口查询实际 `isSupported()`，遵守同一套when/enablement条件，不只检查命令是否注册。

## 首个段落与 CRLF

实际Windows浏览器验收暴露原Core问题：无换行文本无法判断EOL，算法默认返回LF编辑，CRLF模型插入时自动转换，但算法返回的光标偏移仍按LF计算。共享 `planTypesetEnter` 新增可选模型EOL偏好，仅在正文尚无换行时采用；已有LF/CRLF正文保持原风格。原 `smartEnterImpl` 传入真实TextDocument.eol，Lite移动端适配传入真实Monaco getEOL。原生Code和Lite共用此修正，没有把CRLF转换成Lite私有格式。

## 验证

完整回归先后 **87文件899项**、最终 **87文件900项** 通过，最终109.86s，maxWorkers=2，原默认超时与断言保持（父目录 `.keybindings-all-tests-final.log`）。新增覆盖原manifest、平台覆盖/Ctrl与Command、组合键编码、坏声明、注册释放/同ID重注册、命令出现消失、实际上下文同步、来源参数、IME、原动作条件变化、排队时卸载/工作区切换后返回/编辑器关闭重开，以及配置读取异步期间取消。后续浏览器发现并修正首段CRLF后，新增2项，相关 **4文件71项** 再通过（`.keybindings-crlf-tests.log`）；不把该定向结果称作902项全量。

Code最终完整TypeScript/scoped lint exit0（`.keybindings-code-types-final.log`、`.keybindings-code-lint-final.log`）；Lite vue-tsc exit0（`.keybindings-types-crlf.log`），完整源码lint exit0（`.keybindings-full-lint.log`），本批源码/测试/夹具lint随后按最终修改复验。早期类型检查发现ContextKeyValue泛型及action Promise返回不匹配、fixture命令参数过窄，均已修正；保留失败日志。首次生产构建因旧fixture类型错误exit1，不能算通过；最终构建另记。

真实浏览器 `test/browser/keybindings.html`：唯一OPFS原格式JSON工程、两个Monaco分屏、原manifest两条声明、原smartEnter/contextKeys/editorSettings模块，另声明一个通用组合键以验证args及来源标签。实际Enter切段和CRLF光标末尾、Ctrl+Z一次撤销、Ctrl+Alt+I打开原快速设置并把段间空行改为2、Ctrl+K/Ctrl+I写入声明参数，均通过。停用后声明保留但Enter仅普通换行，重挂后按新设置切段，原模型不替换；最终真实保存磁盘、Code UUID、JSONC注释和未知字段保留，注销释放声明。

最终完整刷新流程warning/error为 `[]`（`.keybindings-browser-console.json`），截图 `.keybindings-browser-final.jpg`。初轮fixture假定LF，检查揭示真实CRLF及光标问题，已修Core；另一处fixture以无空格字符串检查未知键，错误拒绝合法JSONC格式化，改为解析后核对原字段值及原注释后完整重验。未放宽真实正文、光标、原UUID或保存断言。浏览器本批覆盖JSON，既有两种数据库全量回归继续通过，未宣称本批重复SQLite手动流程。专用9001开发服务会话2590，日志 `.keybindings-dev.log`；重启前在工作区内备份旧预打包deps，用户9000进程未操作。

最终源码/测试/夹具lint exit0（`.keybindings-final-source-lint.log`）。最终SPA生产构建exit0（`.keybindings-build-verified.log`），三个实际生产Worker均exit0（`.keybindings-script-worker.log`、`.keybindings-role-worker.log`、`.keybindings-count-worker.log`）：原01–07脚本/唯一emitted QuickJS WASM/文档读取保存和异步资源操作的native返回及字节保持，角色搜索与长文计数通过。既有Node适配分支externalize、浏览器支持数据和大chunk提示保留。

## 边界

本批是文本编辑器内的标准声明快捷键桥，不是完整VSCode键位服务。尚无用户keybindings.json编辑器/持久化、用户移除规则、任意全局面板的声明分发、实体扫描码或超过两个stroke的组合；不能表示的键不安装。原MainLayout的F1/Ctrl+Shift+P命令面板入口及保存入口继续存在，不代表已移植完整内置键位表。

浏览器/操作系统保留快捷键及实际键盘布局仍受宿主限制。Mac平台映射有单元验证，Android软键盘/实体设备、Mac设备、APK未新增验收。独立ANH Lite分发、更多Node/vscode/MCP、SnippetTextEdit/NotebookEdit、资源整体预览/撤销及完整Typst编译字体继续留在长期目标中。
