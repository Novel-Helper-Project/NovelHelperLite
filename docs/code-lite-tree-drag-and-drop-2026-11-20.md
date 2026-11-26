# TreeView 标准拖放及 Code 业务复用（2026-11-20）

本批属于持续移植目标的一次进展，目标保持 active。没有提交、部署或新 Android APK。

## 职责和源码

- Lite Editor：`src/services/codeTreeDragAndDrop.ts`、`codeTreeViews.ts`、`CodeTreeViewsPanel.vue` 承接标准 TreeView 拖放、取消和桌面/触屏入口。
- Code 所属共享 API：`andrea-novel-helper/src/compat-core/dataTransfer.ts` 提供 DataTransfer/DataTransferItem，Lite `vscode` 适配直接导出。MIME 存为小写；对象值保留身份；字符串转换支持异步失败。
- ANH Core：`andrea-novel-helper/src/Provider/view/portableTreeDragAndDrop.ts` 从 Code 字数树提取移动/排序规则，使用标准 vscode API。Code 原 `activate.ts` 改为调用它。
- ANH Lite：继续加载 Code 所属 `portableScriptTree.ts`，脚本树使用同一个控制器。不是在 Lite Editor 内添加 ANH 工程规则。

## 已接入的行为

TreeView 不再拒绝 `dragAndDropController`。多选源和目标保持扩展元素原对象；自动提供 `application/vnd.code.tree.<lowercase-id>` 源 MIME，目标仍必须在 `dropMimeTypes` 中声明接受的类型。跨控制器仅传输声明过的源 MIME；同控制器可保留额外匹配项。`text/uri-list` 使用 CRLF。

浏览器原生拖动同步写入声明的 MIME 和不透明 session ID，实际扩展 payload 留在宿主内存中；drop 等待异步 `handleDrag`。拖放仅消费一次；拖动取消、源/目标刷新、视图隐藏和 dispose 会取消相关 token。等待尚未结束的 handleDrag 时，取消可立即结束宿主等待。

外部浏览器文件在 drop 事件中同步捕获，支持 `files` 类型和多个同类文件。`DataTransferFile.data()` 仅在本次 drop 处理有效期间读取，不伪造浏览器文件的本机 URI。扩展完成/抛错后不能再次读取。

桌面可直接拖动树节点；触屏和键盘可使用“移动所选项”，再点击目标的放置按钮或“放到根级”。取消选取和切换视图会清理会话，两种交互均调用扩展控制器。脚本根级放置指向实际脚本根目录；Code 字数树保留原空白目标行为。

## Code 业务的修正

保留原 `application/vnd.andrea.wordcount.item` MIME、启用手动排序的提示、文件目标之后插入及目录末尾插入的规则。继续调用 Code 原 WordCountOrderManager，使用原 `novel-helper/wordcount-order.json` v3，而非新数据格式。

物理移动由 `WorkspaceEdit.renameFile` / `workspace.applyEdit` 承接，使 Lite 使用已有文件事务、文档与追踪参与者。删除原 inline `fs.renameSync` 实现。目录防递归判断修正为检查目标是否在源内。拒绝移动树根目录或根外来源，去重多选及已选祖先的子项，重名来源跳过，失败来源不插入目标排序。控制器串行处理并发 drop，移动后迁移原排序管理器路径标记并刷新。

## 验证

最终专项 **3 文件 / 37 项通过**（`.tree-dnd-identity-tests.log`，28.89s）：15 项新 API/生命周期、11 项原业务和实际脚本树、11 项原 TreeView 回归。目录移动专项还验证 Code 原管理器的真实目录 UUID、d:uuid 索引及手动标记在移动/写盘/重开后保持；前一轮36项记录保留于 `.tree-dnd-final-tests.log`。覆盖真实临时目录的标准 WorkspaceEdit 文件移动、二进制原字节、Code 原排序管理器 v3 写盘和重开，以及原 portableScriptTree → Lite TreeView → 共享控制器 → 文件宿主的调用链，包含目录移动后再放回脚本根。

相关回归首轮 **11 文件 / 173 项，172 通过、1 夹具失败**（`.tree-dnd-regression-tests.log`，479.67s）。失败原因是测试的 vscode 模块替身漏提供 TreeItemCollapsibleState；修复后上述最终专项全部通过，覆盖该失败用例。其余 8 文件的 **137 项**均在首轮通过，涵盖 Code API、配置、WorkspaceEdit、保存保护、脚本生命周期/保存/文件系统及工作区文件事务（后两者均含 JSON/SQLite 接续）。本批未重新运行前批 108 文件全量；上述相关回归与最终专项覆盖共 174 个不同用例，其中最后新增1项目录 UUID 保持验证。

完整 Code 编译通过（`.tree-dnd-code-compile-final.log`），Lite 完整 vue-tsc 通过（`.tree-dnd-lite-types-verified.log`），最终共享 Core/preview 构建通过（`.tree-dnd-compat-final.log`）。最初 Code 类型的 null/TreeView 泛型不匹配已修复；测试静态导入原生 manager 曾把整个桌面扩展错误拉入 Lite 严格类型程序，已改为项目原有动态加载方式，仍测试真实原模块。

Code 本批源码 lint 零 errors，保留 activate.ts 58 条既有风格 warnings（`.tree-dnd-code-lint.log`）。两仓库本批相关 tracked diff 检查通过。Lite 本批源码和测试最终 lint 零错误/警告（`.tree-dnd-lite-lint-verified.log`）；初轮 7 项测试类型断言/未绑定 mock 方法问题已修复。补充目录身份用例单文件 lint 也通过（`.tree-dnd-identity-lint.log`）。最终 SPA 生产构建 exit0，明确 Build succeeded（`.tree-dnd-spa-build.log`），产物位于 `dist/spa`，包含当前 API、共享控制器和触屏入口。保留既有 Node externalization、浏览器数据、混合静态/动态导入及大 chunk 提示；本批没有部署，也没有把构建成功等同于 Android 真机验收。

## 仍有边界

- Code 完整 WordCountProvider 的计数/忽略/缓存/视图仍未整体切入 ANH Lite；本批复用了它的拖放业务，没有宣称完整字数树已移植。
- Lite 原 FileExplorer 的 Naive UI 拖放尚未接入 Code 手动排序文件；它已有的物理移动事务继续存在，界面内排序不应被当作跨端持久排序。
- 原 v3 格式仍含目录路径字段；不同设备根路径的重新绑定仍需后续原排序管理器的完整移植处理，本批不宣称解决整个排序数据库的跨端重定位。
- 包管理器和 WebDAV Provider 仍有 Node/账户/凭证等依赖，本批通用 API 不代表这些 Provider 已可运行。
- 外部文件提供读取能力；是否导入由扩展控制器声明和处理。脚本树只接受其内部项目 MIME。
- 已开始的文件 I/O 不能因取消而自动回滚；多项移动可能部分成功，控制器只排序成功且仍存在的项目。扩展必须遵守取消 token，宿主不能阻止任意扩展忽略取消后继续操作。
- 本批验证不覆盖 Android 真机触摸、系统原生拖放、Code Extension Host UI 或完整远程文件系统 Provider；继续依赖既有 Android 宿主证据。没有重启或停止用户已有服务。
