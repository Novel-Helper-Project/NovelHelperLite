# 共用 Code 启动字数快照

Code 和 ANH Lite 现在共用 Code 所属 `src/compat-core/wordCountSnapshot.ts`。继续读写原路径 `novel-helper/.anh-fsdb/snapshots/wordcount-files.json`，支持原旧字符串列表和原 v1 `{version:1,files:[{rel,mtime,size,stats}]}` 记录。没有新增 Lite 工程格式或追踪数据库字段。

## 格式与缓存规则

共享模型负责解析、相对路径校验、原 v1 序列化和验证后恢复。拒绝绝对路径、盘符 / URI、UNC、空路径段、`.` / `..`、NUL 和换行；重复提示按宿主规范路径键合并，保留 Windows / UNC 与 POSIX 的大小写规则。

快照是索引提示，里面的 stats 不作为可信计数。恢复仍调用第94节的原追踪 metadata、Git 基线、真实源字节 SHA256 和最终 stat 验证器；成功后才进入内存缓存。伪造 / 过期快照、缺失源文件、角色库和参考扩展均走原规则，失败不恢复快照里的假数字。读取中会话退休会抛出并阻止写缓存，单条文件失败不妨碍后续提示。

## 两端实际接入

Code 原生启动快照解析 / 恢复内联代码已替换为共享恢复流程。对既有真实扫描文件集合检查后调用原 `readNativeWordCountCache`；新增缓存代次保护离开后又返回同工作区的旧快照验证，根比较遵守平台大小写语义。

Code 退出时使用共享 v1 序列化器，收集 `statsCache` 中已计算的源文件，不再依赖渲染过的 TreeItem。旧实现会漏掉未展开 / 未渲染文件。写入改为同目录临时文件后 rename 替换，失败清理临时文件，保留既有快照；有未保存快照文档时保留原文件。没有可写记录时保留既有快照，避免旧 Provider 意外用空缓存覆盖新会话快照。

Portable Provider 在首次目录聚合前加载并验证提示，强制目标、参考文件和已有内存缓存跳过提示恢复；精算 / 目录汇总完成后用同一 v1 模型保存。Lite `src/anh/wordCountSnapshot.ts` 只提供平台文件 / 配置适配：使用原共享工作区写入门和 ProjectTextTransaction，排队期间退休 / 取消拒写，保留未保存或只读快照。干净打开的快照文档在成功保存后更新；只有这种情况下才动态加载 Monaco 文档服务，避免后台计数提前加载编辑器和工作区状态。

Lite 沿用 Code 的 `AndreaNovelHelper.startupSnapshot.enabled` / `deleteOnDisable`；禁用后可删除原快照或保留它。删除遇到仍打开的快照文档会保留并报告，关闭后下次刷新再尝试。快照保存失败不会丢掉已经计算出的可见字数；事务失败沿原冲突 / 回滚规则处理。

## 验证与边界

共享模型专项覆盖两种旧格式、原路径、越界提示、未知格式、稳定 v1 写出、完整统计值、重复路径、失败继续与退休拒写。Code 原生专项使用真实临时源文件、原 FileTrackingDataManager 和两种原后端，验证未渲染文件保存、原 metadata / 源 SHA 验证、统计伪造不采用、修改后拒绝恢复，以及 Git 验证期间工作区离开再返回。

Lite 真实 JSON / SQLite 工程专项使用实际 Git CLI 验证两种快照预热和 v1 写回、原开关 / 禁用删除、未保存 / 只读保护、等待工作区锁时取消以及停用后不写快照。恢复顺序测试先停用自动 TreeView 列表刷新以隔离计数流程；可见树自身的资源标记扫描也会调用 readDirectory，不能把该 UI 读目录误当成首次计数聚合。原生专项仍隔离完整首次扫描、UI dirty 和平台编辑器传输，不能宣称为真实 Extension Host 界面验收。

分阶段修正：原生专项发现 Windows 临时目录和 Uri.fsPath 盘符大小写差异，已修正生产根比较；Lite 测试暴露 Monaco 文档服务静态导入过早读取工作区状态，改为需要更新打开文档时才动态加载。首轮错误日志保留，没有放宽类型、取消源验证或改变工程格式。

最终相关回归 **4 文件 / 194 项通过**，50.63s（`.snapshot-regression-final.log`）：Lite 真实工程102、Code 原生两种后端32、共享快照26、持久字数校验34。先前专项56项通过和接续 / 排队取消6项通过是分阶段证据，不重复加总。初轮 `.snapshot-focused-initial.log`、`.snapshot-regression.log`、`.snapshot-lite-project-tests.log` 保留上述问题和测试隔离修正的记录。

Code 完整编译（`.snapshot-code-compile-final.log`）、共享 Core / preview（`.snapshot-core-initial.log`、`.snapshot-preview-initial.log`，共享构建所包含的源码此后未修改）、Lite 完整 vue-tsc（`.snapshot-lite-types.log`）和两端本批 lint（`.snapshot-code-lint.log`、`.snapshot-lite-lint.log`）均通过；本批 lint 零错误 / 零警告。

最终 SPA 生产构建和三个实际 Worker / WASM 产物验证均通过：

| 验证 | 日志 |
| --- | --- |
| SPA 构建，包含项目原类型 / lint 门禁 | `.snapshot-spa-build-final.log` |
| 实际浏览器计数 Worker | `.snapshot-count-worker-final.log` |
| 实际浏览器角色搜索 Worker | `.snapshot-role-worker-final.log` |
| 实际脚本 Worker / 发出的 WASM，对照原 Node 输出及字节 | `.snapshot-script-worker-final.log` |

构建保留既有 baseline、浏览器 Node 平台导入外置和 chunk 提示，不把产物验证扩大为全部平台适配器或真机验收。两仓本批 diff --check、四个新增文件空白及末尾换行检查通过。

`.snapshot-process-final.log` 确认收尾项目开发 / 构建 / 测试 / 验证任务 **0 个**，可用内存约 **12.83 GB**；七个剩余 Node 为既有 Codex 工具后台。没有遗留本批检查进程。

本批不启动开发服务，重型检查顺序、BelowNormal、Vitest 单 worker。完整原生启动文件发现 / 全部预取 / 首次进度编排、其他平台 API、独立扩展分发和实际 Web / Android / Extension Host 验收继续；共享快照接入不等于整个原生启动控制器移植完成。完整持续目标 active，无提交或部署。
