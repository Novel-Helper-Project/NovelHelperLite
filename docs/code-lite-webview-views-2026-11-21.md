# 标准 WebviewView 侧栏与原批注提供器（第139批）

## Lite Editor 平台层

新增标准 `window.registerWebviewViewProvider`，支持 provider 按需解析、原 `WebviewViewResolveContext.state`、解析取消令牌、显示 / 隐藏事件、标题 / 描述 / badge、`show(preserveFocus)`、原 `<viewId>.focus` 命令、解析失败重试，以及扩展卸载与工作区往返时的清理。注册本身不解析、不创建编辑器标签页；普通隐藏只释放 iframe 文档，保留 view 实例。`retainContextWhenHidden` 保留 iframe 和消息通道。解析失败保持错误提示，避免响应式界面触发自动重试循环。

标签页与侧栏共用 `CodeWebviewContent`、`CodeWebviewFrame.vue`、原隔离消息桥 / CSP / 主题 / 资源读取 / 链接处理 / 字节限制；没有伪造隐藏的编辑器标签页，也没有另写一套 HTML 运行时。公开 `WebviewPanel` 工厂和 serializer 的行为继续由原测试覆盖。

状态与 Webview 的 localStorage 按设备工作区 ID 和原视图 ID 保存在应用存储，恢复时传入原 context，未写进 ANH 工程。异步解析、资源读取和页面更新始终核对捕获的根、工作区 ID 与生命周期代数；旧解析完成后不能覆盖新视图，旧 iframe 的消息源与令牌也不能冒充新页面。

通用扩展侧栏统一呈现已注册的树与 Webview，读取 Code 原贡献的名称与 `when` 条件，沿用原 `view/title` 菜单 / 子菜单及命令，而不是把菜单项的内部 ID 当成命令 ID。原树的选择与定位请求仍可切回树；Webview 请求打开扩展侧栏并按 `preserveFocus` 决定焦点。多视图切换不卸载要求保留的 iframe。

## ANH 层与原 Code 源码

原批注侧栏提供器抽成 Code 所属 `portableCommentsManagerView.ts`，以 `@anh/compat-core/comments-manager-view` 暴露；原生 Code 适配器和 ANH Lite 均直接使用同一提供器、页面与消息协议。原生导出的 `CommentsManagerWebviewProvider` 构造器仍接受原 extensionUri 参数。

Lite 的“角色与扩展视图”选择器可选择原 `andrea.commentsManagerView`，也可执行标准 `andrea.commentsManagerView.focus`。标签页“批注总览”仍是同一数据的独立入口；两边通过既有批注事件同步刷新。真实 JSON / SQLite 工程的标签与状态保存继续复用上一批原格式存储，无新工程结构。

## 验证与边界

- 相关 3 文件 **37 项通过、364 项用例未运行**：原 WebviewPanel 回归、标准侧栏 API、公共批注会话和真实 Lite 扩展生命周期 / 原批注侧栏，见 `.webview-view-integration.log`。其中底层 Webview 19 项已包含在 37 项中，不重复计数。
- 单独 Vue SFC 配置实际挂载生产侧栏和 iframe 组件，**3 项通过**：普通 iframe 隐藏后释放及状态重建、要求保留的 iframe 身份不变、过期 / 伪造消息拒绝、原菜单命令、树切换、失败后显式重试，见 `.webview-view-ui-final.log`。与上项合计 **40 项**。
- 真实磁盘 JSON / SQLite 工程通过原 provider 的标准 API 实际读取、修改状态、联动标签页，数据库字节不变、没有额外编辑器标签页；注册中途遇到已有面板命令时，回收侧栏 provider 和 focus 命令并保留外部命令。
- 公开 sidebar 包在浏览器 ESM 中运行原提供器与协议，验证原 HTML、状态 / 标签、显示刷新与卸载，零 Node 导入，见 `.webview-view-browser.log`。
- 共享 preview、Code 完整编译、Lite 全量类型和本批两端定向 lint 全部通过，见 `.webview-view-preview.log`、`.webview-view-code-compile.log`、`.webview-view-lite-types-final.log`、`.webview-view-lite-lint-final.log`、`.webview-view-code-lint.log`。

最初界面测试配置合并了默认 include，误扩大运行范围，已主动终止该次测试及其项目子进程；该次不计入通过数。专用配置现在覆盖 include，运行命令也明确指定唯一 UI 文件，避免再次扩大范围。中止日志保留在 `.webview-view-ui.log`。

本批依然串行、BelowNormal、Node 2 GB 堆、Vitest 单 worker，无开发服务器、完整 SPA / APK 构建、提交或部署。JSDOM 的 SFC / iframe 宿主验证不是实际浏览器或 Android 真机验收。通用 activity-bar 容器布局、viewsWelcome、完整 Extension Host 激活协议及其他尚未移植 API、独立扩展分发、实机跨设备 Git 接续继续；完整 ANH Core 移植目标保持 active。

18:36:24 收尾项目 / 其他非 Codex Node、esbuild 为 **0**，7 个工具 Node 合计驻留 **50.2 MB**，可用物理内存 **10.04 GB**。所有本批检查会话及被主动中止的测试进程均已退出，相关空白与新脚本语法检查通过；进程证据见 `.webview-view-process-final.log`。
