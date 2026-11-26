# Code / Lite 共用精算调度（2026-11-20）

## 实际接入

Code 所属 `src/compat-core/wordCountExactQueue.ts` 现在同时被原生 `WordCountProvider` 和 ANH Lite 直接复用的 `PortableWordCountProvider` 调用。两端共用估算转精算的排队、同路径合并、取消、失败重试和完成通知控制；Portable 原有私有 Promise 链与原生独立精算方法已移除。Lite Editor 通用层没有新增 ANH 业务格式。

原生旧外层队列等待的是文件队列的消费者 Promise。刷新时消费者立即拒绝，但底层计数回调可能仍在执行，外层精算槽位因此提前释放；普通计数池有空位时，新一代精算就可能与旧任务重叠。共享文件队列新增 `enqueueUntilSettled`，让上层调度等待底层回调实际结束，包括忽略取消的旧回调。只有需要这一保证的调用才创建额外完成 Promise，普通缓存 / stat / 计数消费者沿用原接口。

待执行项取消可以立即结束等待；运行项取消立即拒绝普通消费者，但真实执行占用仍保留。与旧运行项同键的待执行强制项单独退休，不误等旧任务。共享精算控制器在读取前后检查代次与取消，失败保留估值标记供下次重试；成功仍经原计数来源验证及 JSON / SQLite metadata 写回，保留 UUID 和历史。

原生继续后台精算，成功后更新受影响目录 / 祖先；Portable 继续等待本轮精算后再完成最终保存和快照。这一界面时序差异保留，不能据此宣称完整 Provider 行为已经相同。

## 回归证据

`.exact-shared-regression.log`：当前源码相关 **7 文件 258 项全部通过**，85.44 秒，默认单 worker。本次恢复工作后核对日志和实际源码，未重复运行整套回归。

- 写作树 125：包含真实 JSON / SQLite 工程接续、跨三代精算及失败重试。
- Code 原生队列 64：两种原数据库各新增“旧精算回调故意忽略取消、保持运行”的场景，新精算等待旧回调退出，峰值 1，退休统计不写回，新统计保留原身份。
- 启动编排 28、缓存验证 6、目录队列 16：既有来源、聚合和生命周期回归。
- 文件任务队列 16：新增消费者立即退休与实际完成等待的区别、同键排队强制项取消及停用后拒绝。
- 共享精算队列 3：普通文件池仍有空位时的跨代串行、规范路径合并 / 失败重试 / 已精算跳过、停用清理且不发布迟到结果。

## 编译与检查

- `.exact-shared-core-final.log` / `.exact-shared-preview-final.log`：共享 Core 与 Portable ESM 构建通过，已核对导出和实际调用产物。
- `.exact-shared-code-compile.log`：本次恢复后 Code 完整编译通过，实际 `out` 内两端 Provider 均使用共享控制器及 `enqueueUntilSettled`。
- `.exact-shared-lite-types.log`：本次恢复后 Lite 完整 vue-tsc 通过，包括测试和直接导入的 Code 源码。
- `.exact-shared-code-lint.log` / `.exact-shared-lite-lint.log`：五份 Code 源码、三份 Lite 测试的本批 lint 零错误、零警告。
- 两仓本批 `git diff --check` 通过；新增 / 变更的八份源码、测试和报告补查尾空白及文件末尾换行通过，未清理原生旧文件的无关历史空白。Git 仍提示既有 LF / CRLF 转换设置，该提示不是 lint 错误。
- `.exact-shared-process-final.log`：收尾项目 Node / esbuild 任务 **0**；保留七个 Codex 工具 Node，工作集合计约 36 MB，系统可用内存约 12.33 GB。

## 范围与后续

串行上限针对每个 Provider 的估算转精算队列；显式强制全量计数仍按原普通池规则运行，未把所有大文件、Git、数据库或其他 I/O 宣称为全局一路。实际完成指宿主计数回调的结束；如果某种传输自己提前拒绝、后台计算仍运行，本层不能据此证明那段后台计算已经停止。

本批原生测试运行真实 Code Provider / 原管理器 / 原 JSON 与 SQLite 后端，但替代编辑器、Git、计数传输，并隔离完整首次扫描与 UI 调度。单元 / 集成测试不代替 Android、浏览器和 Extension Host 实际界面验收。

完整持续目标保持 active。其他平台 API、Lite Editor / ANH Lite 独立分发和实际跨平台验收继续；重叠后台目录范围合并仍待处理。本批不启动 dev 服务，检查串行、BelowNormal；未重跑完整 SPA 和未改动 Worker 产物，无提交、部署、新 APK 或新增实际平台验收。
