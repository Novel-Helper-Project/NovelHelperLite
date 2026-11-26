# 跨设备正文身份与原批注接续（第140批）

## 修复的实际缺口

原批注总览已能恢复 Code 工程的旧绝对路径，但正文批注读取、回收站、锚点重关联和 `trackDocument` 仍只查询相对索引。把 Windows 工程搬到另一根目录、Android 或 Web 后，同一篇正文可能读不到原批注，保存时还可能生成新 UUID，分离原写作历史。JSON / SQLite 的四项初始回归均复现了该缺口，见父目录 `.identity-handoff-before.log`。

## Code 所属共享规则与 Lite 适配

新增 Code 所属 `src/compat-core/trackingDocumentIdentity.ts`，通过 `@anh/compat-core` 导出。共享规则负责原 UUID 的只读匹配、路径别名和歧义判断；Lite 只提供现有授权文件系统适配，继续复用 Code 的 `recoverTrackingWorkspacePath`，没有新建工程或批注格式。

匹配实际大小写的现存文件，分别检查索引键和元数据路径。多个 UUID 指向同一文件、同一 UUID 指向不同现存文件、缺失元数据、旧大小写索引试图占用另一真实文件等情况直接拒绝；原本分别具有精确映射的两个大小写不同文件可以独立使用。文件系统错误和工作区失效向上传播。每次匹配缓存已解析路径和目录读取，不建立跨工作区持久缓存。

正文批注、已删除批注读取、恢复和锚点重关联均使用该规则。读取不写数据库；保存保留原 UUID、写作统计、里程碑、会话及未知元数据，更新真实相对路径和已有文件统计摘要路径。内容哈希变化时继续废弃旧字数缓存。

唯一旧索引映射在同一既有数据库事务中迁移为当前相对路径。一个 UUID 如有多个旧别名，保留这些原索引行并补充当前映射，避免静默合并时丢掉每行独立的未知字段；后续可以通过显式路径修复处理。既有乐观校验和普通失败恢复仍适用，不新增跨进程排他或断电原子保证。

ANH 正文批注宿主改用标准 `workspace.getWorkspaceFolder` 和 `workspace.asRelativePath(document.uri)`，先验证授权范围，再转换路径，支持 Web 没有原生绝对路径的工作区。原批注控制器继续负责生命周期及迟到结果检查。

## 验证

- 三文件 63 项通过：原批注读取 / 回收站 / 恢复 / 重关联、两种数据库保存、原 Code JSONShardedBackend / SQLiteBackend 播种和读回、未知字段 / 多别名、路径恢复、冲突与失败传播，见 `.identity-handoff-regression.log`。
- 实际 Lite 工作区宿主在模拟 Web 无原生路径根下读取两种原数据库，原消息与 UUID 保留，越界及切走后请求拒绝；2 项通过、374 项未运行，见 `.identity-handoff-workspace.log`。
- 正文保存后原身份、写作历史和字数缓存失效 / 重算验证，两种数据库共 2 项；同次复验批注文件 32 项，合计 34 项通过、123 项未运行，见 `.identity-handoff-save-final.log`。批注 32 项已计入前述 63 项，不重复计数；本批五文件去重合计 **67 项通过，497 项未运行**。
- Core 主模块编译、Code 完整编译、Lite 完整类型检查、两端本批定向 lint 通过，见 `.identity-handoff-core.log`、`.identity-handoff-code-compile.log`、`.identity-handoff-lite-types.log`、`.identity-handoff-code-lint.log`、`.identity-handoff-lite-lint.log`。

检查全部串行、BelowNormal、Node 2 GB 堆上限、Vitest 单 worker。最终类型检查运行时只有一个项目 Node，驻留约 1.36 GB；检查完成后另行审计，见 `.identity-handoff-process-final.log`。未启动开发服务器、完整 SPA / APK 构建、提交或部署。

## 尚需继续

后续第141批已接入首次保存前的文件操作身份准备、三代排序与失败恢复，见 [文件操作接续报告](code-lite-file-identity-operations-2026-11-21.md)。以下是本批完成时记录的边界，当前进度以第141批及持续目标为准。

旧原始绝对映射在用户保存前直接进行重命名 / 移动 / 复制 / 删除时，文件操作参与器尚需统一接入身份恢复；本批不能证明这条路径已经兼容。实际 Android、真实浏览器文件授权、Extension Host 界面及跨设备 Git 往返也尚未新增验收。通用 activity-bar 容器、viewsWelcome、其余 API、完整激活协议与 Lite Editor / ANH Lite 独立分发继续；完整目标保持 active。
