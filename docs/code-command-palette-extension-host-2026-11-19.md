# 命令面板与便携 ANH 扩展宿主

Lite 现在通过 `Ctrl+Shift+P`、macOS `Cmd+Shift+P`、`F1` 和顶部命令按钮打开全局命令面板。汉堡彩蛋控制折叠侧栏的交互保持原有设计。

## 命令使用同一套注册与声明

`vscode.commands.registerCommand` / `registerTextEditorCommand` / `executeCommand` / `getCommands` 是唯一命令注册表。标题按钮、面板和 ANH 模块共同使用它；没有另建一份面板命令处理函数。

命令名称、分类来自 Code manifest 与中文 NLS 的生成结果；面板遵守 `menus.commandPalette[].when` 和命令 `enablement`，支持 `setContext` 与 `config.*` 上下文更新。尚未注册的 Code 命令不显示；下划线开头的宿主桥接命令不显示。没有 manifest 声明的已注册命令可按 ID 搜索。最近执行顺序保存在设备存储中。

命令面板捕获打开时的标签页，执行时复核工作区和标签身份。切换选择不会把原标签页命令应用到另一个文档；工作区切换或关闭原标签后会拒绝执行。命令执行范围在异步处理结束后恢复。`workbench.action.showCommands` 只启动面板，不等待用户选中的新命令，避免阻塞命令队列。

## Lite Editor + ANH 扩展

```text
Code 仓库 src/lite/extension.ts
  ├─ 原样导入 src/typeset/format.ts
  ├─ 注册 ANH 排版、批注、写作工作台、笔记命令
  └─ import * as vscode from 'vscode'
                    ↓ 构建时宿主别名
Lite codeApi / extensions / workspace / QuickInput
  └─ Monaco + 标签页组 + Fs 平台适配器
```

`src/boot/anhExtension.ts` 注册并激活 Code 所属的便携入口；`src/services/codeExtensions.ts` 管理 `extensions.all/getExtension/onDidChange`、并发激活、exports、反向清理 subscriptions、声明贡献卸载和失败后重试。工作区变化时串行重新激活；开发命令“重新加载 ANH 扩展”可手动重新加载。

排版命令由扩展入口注册，不再依赖第一个 Monaco 视图挂载。批注、工作台与笔记页面目前通过私有宿主命令连接 Lite 已有界面。它们的完整 Code Provider 尚未直接加载。入口与扩展元数据位于 Code 仓库，不在 Lite 维护第二份 ANH 功能实现。

## 本轮新增的可用 API

| 接口 | 实际行为 |
| --- | --- |
| `window.showQuickPick` | 模糊检索、描述/详情匹配、分隔项、多选、初选项、异步候选、预览回调、取消令牌；请求按顺序显示 |
| `window.showInputBox` | 初值、选择范围、密码、提示、异步校验、校验等级、取消令牌；旧校验结果不会覆盖新输入 |
| `window.showInformationMessage/showWarningMessage/showErrorMessage` | Quasar 模态选择和通知动作，返回所选字符串或 MessageItem |
| `window.showTextDocument` | 当前组、指定已有列、Beside 分组、selection、preserveFocus；返回已挂载的 TextEditor |
| `workspace.fs` | 当前工作区内 stat、readDirectory、精确二进制 readFile/writeFile、递归 createDirectory，沿用 Web / Android / Node 的 Fs adapter 与共享写锁 |
| `workspace.openTextDocument` | 读取文件或创建 untitled 文档；保留模型和文档身份，后台打开不改变当前标签页 |
| `TextDocument` | 文本/行读取、UTF-16 位置、版本、脏状态、语言、URI、保存；同一文档的分屏视图共享 TextDocument |
| 文档事件 | open / change（含 undo / redo）/ save / close；save 由实际保存成功发出 |
| `workspace.applyEdit` / `WorkspaceEdit` | 文本替换/插入/删除，预先验证范围和重叠、检查模型版本；成功操作可撤销，后续模型拒绝编辑时撤销已应用部分 |
| `workspace.findFiles` | glob、RelativePattern 的 include/exclude 根路径、数量限制与取消 |
| `workspace.workspaceFolders/name/getWorkspaceFolder/asRelativePath` | 当前单根工程的动态信息；根变化事件 |
| `ExtensionContext` | subscriptions、extension 信息、asAbsolutePath、按扩展隔离的 globalState 与按工作区隔离的 workspaceState，写入串行且失败不提交内存状态 |
| 基础对象 | ThemeIcon、CancellationTokenSource、TextEdit、WorkspaceEdit、ViewColumn、QuickPickItemKind、InputBoxValidationSeverity 等 |

对干净的已打开文本执行 `workspace.fs.writeFile` 会更新模型和保存基线；脏文档保留用户内容与旧基线，随后保存仍会经过现有磁盘冲突检查。外部内容刷新不会计作用户写作增量。排队写入和读取加载过程中会检查工作区身份。

## 支持边界

这是打包进 Lite 的便携模块宿主，尚不是完整 VS Code 扩展运行环境。当前不支持任意 VSIX 安装、Node 扩展进程、extensionDependencies/activationEvents 自动调度、多根工作区、Webview/TreeView/完整语言服务与调试接口。`window.createQuickPick/createInputBox` 尚未提供；这里只支持两个 Promise 便捷方法，QuickInput 不支持全部桌面交互细节。

`workspace.fs.delete/rename/copy` 和 WorkspaceEdit 文件操作暂时明确报不支持，后续须先接入 ANH 文件 UUID/跟随大纲/数据库事务。暂不支持 WorkspaceEdit 的换行符变更。回滚会使用模型撤销，可能触发中间的 change 事件；它不是跨磁盘文件的数据库事务。`ExtensionContext.secrets`、真实 storage/log 目录、环境变量集合与跨设备状态同步尚未实现，调用会明确失败。Memento 保存在设备，不替代 Code 工程数据文件。

只运行受打包控制的模块；`workspace.isTrusted` 固定为 true 不表示实现了 VS Code Workspace Trust。`Uri.file` 表示宿主当前选定根目录的能力映射，Android 的实际目录授权与 content URI 仍由 Fs adapter 管理。

自动化验证包含真实临时目录、二进制往返、根边界、脏文档保护、分屏文档身份、工作区切换、命令面板作用域、Code 便携入口激活/清理、异步输入取消和验证、扩展状态持久化及多文档失败回滚。浏览器键盘、焦点与软键盘体验以及 Android 设备仍需实际验收。

本轮结果：Lite 23 个测试文件、160 项测试通过；Lite `vue-tsc` 与全量 lint 通过；Code `tsc --noEmit` 与便携入口/贡献核心 eslint 通过；Lite SPA 生产构建成功。未执行 Android APK 构建或设备验收。
