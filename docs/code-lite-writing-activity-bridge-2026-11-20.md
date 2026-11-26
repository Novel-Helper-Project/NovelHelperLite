# 通用文档事件与可卸载的 ANH 写作记录

本批继续 ANH Core 移植目标，把通用 workspace store 中的写作统计连接移至 ANH Lite。Code 原写作控制器、稳定字词计数器、设置与数据库格式继续复用，没有增加 Lite 专用工程格式。

## 职责与生命周期

`services/codeDocumentSignals.ts` 提供中立的正文变化前事件与规范文档关闭事件。事件保留正文前后值、原始范围变化、时间、文件和工程身份。`stores/workspace.ts` 只发事件，不直接调用 ANH 计数或清理；关闭一个分屏标签不会冒充关闭正文。FileExplorer 的路径换算也改为直接引用通用 `workspacePaths`。

`anh/writingActivityRecorder.ts` 承接原 fileTracking 的计数队列和计时器，调用 Code 原 `StableWritingCounter`、设置读取与会话规则。旧 fileTracking 导出继续兼容已有调用方。每次扩展激活捕获工程根，同根重复挂载共享一组订阅并引用计数；最后一次释放才注销，旧回调不会因重新挂载而复活。设置、图片、Webview 和提供器资源不生成正文活动。

ANH boot 在贡献生命周期挂载记录器。规范文档最终关闭或记录器释放时清理计数器和计时器；受原 Code 会话控制器管理的待提交增量仍保留，供已捕获的最后会话排空。独立 Lite Editor 编辑不会启动 ANH 计数队列，重新挂载以当前正文为基线，跳过卸载期间内容。控制器先完成异步 deactivate，再释放贡献，保留原身份和最后一笔统计。

## Code 设置口径

真实浏览器曾出现正文净增6而新增统计5，诊断确认所有原始输入事件均收到且允许记录。Code manifest 的旧 `timeStats.includePaste` 默认 false，会覆盖两个新粘贴选项；插入的换行按原启发式贡献1个粘贴增量，在同一去抖批次从6中扣除。该行为不是事件丢失，没有修改 Code 算法或 Lite 默认值来迎合正文净增断言。

新增回归使用实际 Code manifest，验证默认新增5、明确开启 includePaste 后新增6。浏览器正式接续流程直接输入中文，不额外插入换行，首次6、恢复后6，累计12；卸载间隔输入的6字不补记。

## 验证

新增8项记录器回归，覆盖独立编辑、重复挂载、双分屏、IME、最终关闭、卸载重挂、捕获工程路由、特殊资源排除、Code manifest 粘贴默认与覆盖、两种 JSON/SQLite 实际宿主最终会话排空和重复提交保护。既有保存、CodeWorkspace、标签组测试改为验证中立事件或显式安装 ANH 参与者。

真实浏览器 `test/browser/activityBridge.html` 使用一次性 OPFS 工程、两个实际 Monaco 视图、重复记录器、原 Code `registerLiteWritingStats` 和实际 ANH 数据库宿主。实际中文输入和保存验证：首次只计6；关闭一屏保留模型；卸载完成最后会话；间隔正文实际落盘且数据库快照完全不变；重新挂载保持原 UUID/模型，跳过间隔；最终累计12、队列排空、JSONC 注释保留。最终控制台 warning/error 为0。截图为父目录 `.activity-bridge-browser-final.jpg`。

最终完整回归 **81文件、834项通过**，比上一批增加8项，maxWorkers=2、默认超时与原断言保持。Lite vue-tsc、全量源码 lint、本批测试/浏览器夹具 lint 均通过。生产构建 exit0，原01–06脚本/QuickJS WASM/native返回与实际字节、角色搜索、写作计数三个实际压缩 Worker 均通过。详细日志记录在持续目标文档。

## 剩余范围

这是运行时职责拆分，尚未完成 Lite Editor 与 ANH Lite 的独立包分发。浏览器夹具直接操作挂载函数和原控制器，不等于完整生产扩展卸载 UI 验收。Android APK、真机和软键盘未新增验证；原资源整体预览/撤销、Notebook/Snippet、Typst 完整编译字体、更多 Node/vscode/MCP 与独立分发继续保留。没有提交或部署，持续目标保持 active。
