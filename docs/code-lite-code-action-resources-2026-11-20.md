# CodeAction 文件资源与换行移植（2026-11-20）

本批继续 ANH Core → ANH Lite 的持续目标，状态为 progress。没有提交或部署。

## 接入方式

Lite Editor 的标准 `languages.registerCodeActionsProvider` 不再拒绝包含文件创建、重命名、删除或 `TextEdit.setEndOfLine` 的动作。解析后快照完整 WorkspaceEdit；资源、EOL 或需要确认的注解编辑通过命令桥接到同一个有序工作区执行器。Monaco 收到空编辑，避免先应用部分正文再重复执行资源事务。普通文本动作继续使用 Monaco 原有预览、批量编辑和撤销。

通用执行与平台文件操作属于 Lite Editor，原 Code UUID、历史及两种数据库维护仍由 ANH Lite 的身份参与者承担。本批没有新增工程格式，也没有修改 Code 所属源码。

动作选中前检查提供器、文档身份、版本和工作区资格；实际排队完成、确认后，在 mutation gate 内再次检查源文档和已打开的目标模型。动作选中后允许菜单释放，不因其自身修改版本或重命名而丢失成功后的命令。重复点击不能重复应用资源；失败、过期或取消不会继续执行后续命令。工作区资格使用稳定 store.state 的同步 revision，离开再返回同一 root/id 也不能复活旧动作。

## 验证

完整回归 **79文件、803项全部通过**，比上一批增加15项。CodeAction 单元测试24项；真实工作区新增9项，覆盖 JSON/SQLite 原后端建种子并重开、dirty 重命名保留 UUID/历史/未知字段/分屏模型、新路径保存、有序二进制创建/重命名/编辑/删除、EOL-only、失败停止、排队版本变化、工程离开返回、选中后菜单释放、提供器释放和注解编辑确认。

浏览器夹具 `test/browser/codeActionResources.html` 在唯一一次性 OPFS Code 工程中运行真实 Monaco 双分屏，通过实际 Ctrl+. 菜单执行文本与 LF→CRLF 修改，实际 Ctrl+Z 一次恢复原文本和 LF。随后用真实键盘输入未保存灵感，再执行创建便签→重命名正文→继续编辑→删除旧文件，保留两标签页、模型、dirty 和原 UUID；新路径实际保存以及 JSONC 注释保留通过。最终截图父目录 `.action-resources-browser-final.jpg`。

夹具最初错误地假定 Windows 空 Monaco 模型默认 LF，已改为显式初始化 LF 并断言；没有修改产品逻辑去迎合夹具。

浏览器结果有一个明确限制：Monaco 0.55.1 的 inlineCompletionsSource 在一次文本/EOL 联合撤销后抛出两条 `Edits must be disjoint and sorted` 控制台错误。堆栈位于 Monaco 的内容事件到 StringEdit 转换；实际正文与 EOL 撤销、后续输入、文件操作和保存均通过。这次验收不能宣称控制台零错误；没有隐藏错误或关闭补全以绕过它。

后续批次已修复上述补全批次错误，并通过撤销/重做/再次撤销、真实内联补全与文件保存流程，最终新标签控制台warning/error为0。原因、可重放依赖补丁和证据见 [Monaco内容批次修复](code-lite-monaco-content-batches-2026-11-20.md)。此处保留发现问题时的原验收结果。

完整测试日志 `.action-resources-all-tests.log`；最终类型、lint、构建和 Worker 检查结果见持续目标记录。

最终 Lite vue-tsc、完整源码 lint 和本批测试/浏览器夹具 lint 全部 exit0。SPA 生产构建 exit0（`.action-resources-build.log`）；三个实际压缩产物执行检查全部 exit0（`.action-resources-script-worker.log`、`.action-resources-role-worker.log`、`.action-resources-count-worker.log`）：原01–06脚本在 emitted QuickJS WASM 中执行，fs/资源 RPC 返回及字节与 native Node 一致；角色范围和长文计数保持正确。构建保留既有 Node 分支 externalize、浏览器支持数据及大 chunk 提示。

## 剩余边界

资源动作没有完整资源预览或整个资源序列的全局撤销；混合资源操作失败仍保留此前已提交的操作并停止后续，不承诺整个序列原子回滚。Notebook/Snippet WorkspaceEdit 仍未支持。上述 Monaco 补全状态错误仍待后续修复。

Android APK/真机、软键盘和原生 Git 实测尚未完成。完整 Typst 编译/字体、更多 Node/vscode/MCP 脚本能力、Explorer 新建目录事件及独立 Lite Editor + ANH Lite 分发继续保留在持续目标中。
