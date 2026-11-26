# Code 当前文章角色双视图移植（2026-11-21，第134批）

Lite 已接入原 `docRolesExplorerView`，与 `docRolesView` 共用 Code 所属的文章角色模型、树 Provider、视图绑定与原设置。Code 原生资源管理器原先约496行的重复 Provider 被替换为薄适配器。全部角色库视图继续提供共享角色源，不新增工程格式。

## 复用与行为

- `portableDocRolesView.ts` 负责标准 TreeView 注册、按文档展开状态、继承、描述和生命周期；通过 `@anh/compat-core/document-role-views` 提供共享 ESM 出口。
- 两个视图沿用各自的原状态键 `docRolesView.expandedByDoc` / `docRolesExplorerView.expandedByDoc`，保留 `doc` / `explDoc` ID 与 Explorer 特殊分组键。原平铺角色的空类型 / `__FLAT__` 保存 ID 可以恢复并正常折叠。
- 深层对象、数组、未知角色字段、父节点定位、源定义命令、图标及原 Explorer 值颜色覆盖均走同一 Provider。树遍历共用文章模型缓存，新增视图不另建正文扫描器。
- Lite 两个视图共用一次模型和角色源刷新流程。Code Explorer 也改用实际有效正文，跟随富文本、独立分屏及批注绑定的源文档。
- 展开状态由宿主 workspaceState 保存；两个视图相互独立。旧文档延迟展开事件不能写入当前文档状态。新增视图注册失败时释放已有绑定、模型及事件。
- 模型所有权保留在主视图 / Lite 注册控制器，Explorer 只借用；视图销毁不单独销毁共享模型。Lite 原刷新按钮包含新增视图。

## 验证

串行、BelowNormal、Node 堆2048MB、Vitest 单 worker；未启动开发服务器或完整 SPA / APK 构建。

- 3文件35项通过：`documentRolesViews.test.ts`、`codeTreeViews.test.ts`、`codeWorkspace.test.ts` 的相关用例。工作区另285项未运行。
- 包含实际原生注册适配器、同一模型只读一次 occurrence 快照、原展开状态 / 标记兼容、复杂嵌套字段、颜色设置、状态隔离、旧事件保护和绑定清理。
- 真实 Lite 工作区宿主覆盖新增视图、源角色库字节不变、未保存正文编辑、富文本 / 分屏 / 批注源切换、退休刷新及完整扩展启停。本批不改数据库实现，不新增两种数据库专项验收。
- Code 完整 `tsc --noEmit`、Lite 完整 `vue-tsc --noEmit`、共享 preview ESM 构建、本批 Code / Lite lint 均通过。Lite lint 曾发现一个多余类型断言，删除后复验通过。
- 日志位于父目录 `.doc-roles-views-{regression,code-types,lite-types,preview,code-lint,lite-lint-final}.log`。

## 边界

这是实际共享模型 / Provider 和 Lite TreeView 的移植验证；未启动浏览器界面或新增 Android 真机 / Extension Host 手工验收。其余 Core / 编辑器 API、独立扩展分发和实机工程接续仍继续，完整目标保持 active。未提交、部署或生成新 APK。

15:48收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留52.4MB，可用物理内存9.2GB；全部检查进程已退出。相关跟踪与新增文件空白检查通过，原Provider历史空白保留，证据见父目录 `.doc-roles-views-process-final.log`。
