# Monaco 联合撤销的内容批次修复（2026-11-20）

继续 ANH Core → ANH Lite 持续目标，本批修复上一轮真实 CodeAction 验收暴露的编辑器问题。目标仍为 active，没有提交或部署。

## 原因与修复

CodeAction 可用同一个 WorkspaceEdit 修改正文和 LF/CRLF，Lite 已将它们放在同一个 Monaco 撤销项中。撤销/重做时 Monaco 0.55.1 的 deferred emitter 拼接两组内容变化。第一组偏移对应修改前的文本，第二组 EOL 替换偏移对应第一组执行后的文本。inlineCompletionsSource 将两组当成一次同时发生的 StringEdit，因重叠范围抛出 `Edits must be disjoint and sorted`。

事件的 `detailedReasonsChangeLengths` 已保存分组边界。依赖补丁让补全消费者传递这个字段；转换器在每组内按 Monaco 原规则逆转编辑顺序，再通过 Monaco 自己的 `StringEdit.compose` 合成顺序批次。普通单组/没有元数据的事件继续使用原转换路径。没有隐藏错误、禁用补全、拆成两次撤销、替换文档或改变 Code 工程数据。

这是 Lite Editor 的 Monaco 宿主修复，ANH Lite 领域规则及 Code 原生 VS Code 宿主没有因此分叉。最新 registry 版本0.57.0也仍使用未分组的消费者；本批没有用升级替代实际诊断。

`patches/monaco-editor+0.55.1.patch` 保存两个依赖模块的最小补丁。Monaco 版本固定0.55.1；`build:compat` 首先运行 `patch-package --error-on-fail`，覆盖安装、开发、测试和生产构建。改动不只留在 node_modules。升级依赖前须重新核对上游与回归；说明见 `patches/README.md`。

## 已验证证据

- 5项新增测试直接执行实际 Monaco converter 和 StringEdit。原未分组路径会复现异常，分组后得到精确正文；覆盖多处同时编辑、同位置插入顺序、连续坐标系、空批次、Unicode、内容长度增减和双向EOL转换。
- 使用官方0.55.1原包在独立临时目录应用保存的patch，两个源文件与当前安装结果一致（仅比较时归一化平台换行）。初次命令误传绝对patch目录而未找到补丁，修正为临时目录内默认相对patch目录后，实际patch应用通过。补丁生成本身曾在Windows临时目录清理时遇到EBUSY，补丁已生成；上述原包验证确认其可应用。
- 浏览器使用实际Ctrl+.灯泡菜单、真实Monaco双分屏和一次性OPFS Code工程。文本与LF→CRLF共同应用后，Ctrl+Z恢复原文/LF，Ctrl+Y恢复修改文/CRLF，再次Ctrl+Z恢复原文/LF。
- 撤销/重做后调用真实内联补全动作，提供器实际返回预览，未意外写入正文。随后真实键盘输入新灵感，执行创建便签→重命名正文→继续编辑→删除旧文件，UUID/两标签页/dirty保留，新路径实际保存与JSONC注释检查通过。
- 最终新浏览器标签控制台warning/error为0。截图父目录 `.monaco-batches-browser-final.jpg`。验收夹具现在要求撤销、重做和补全都核对，才能通过最终保存检查。一次AX点击未聚焦正文导致重做检查失败，定位实际编辑器后用真实键盘完成，未更改断言。

类型、lint、完整测试、最终生产构建结果随后记入持续目标记录。测试日志父目录 `.monaco-content-batches-tests.log`，干净依赖重放 `.monaco-clean-apply.log`。

最终完整回归 **80文件、808项全部通过**（`.monaco-batches-all-tests.log`）。Lite vue-tsc、完整源码lint及本批测试/夹具lint全部exit0（`.monaco-batches-types-final.log`、`.monaco-batches-full-lint.log`、`.monaco-batches-tools-lint.log`）。

最终SPA生产构建exit0（`.monaco-batches-build.log`），并检查实际压缩资产仍包含传递`change.detailedReasonsChangeLengths`的补全消费者。三个真实生产Worker执行检查均exit0：原01–06脚本/唯一emitted QuickJS WASM及fs/资源操作的native返回/字节对比、角色搜索范围和长文计数（`.monaco-batches-script-worker.log`、`.monaco-batches-role-worker.log`、`.monaco-batches-count-worker.log`）。保留已有Node分支externalize、浏览器支持数据和大chunk构建提示。

## 后续范围

修复针对Monaco补全消费者的批次解释；没有宣称重写或修复所有内部内容事件消费者。仍待移植/验收的能力包括整个资源批次的预览/撤销、Notebook/Snippet WorkspaceEdit、Explorer新建目录标准事件、完整Typst编译/字体、更多Node/vscode/MCP能力、独立Lite Editor + ANH Lite分发以及Android APK/真机。两种数据库和Code工作区格式仍保持原结构。
