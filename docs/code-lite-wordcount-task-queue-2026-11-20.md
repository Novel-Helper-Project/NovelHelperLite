# 共用 Code 字数任务队列与大文件精算写回

本批继续把 Code 写作树的后台计数控制器迁入 Code 所属共享层，ANH Lite 直接使用同一源码；平台 Worker、文件和数据库依旧由各自宿主提供。没有改变 Code 工程目录、排序文件或追踪数据库格式。

## 共享调度

新增 Code `src/compat-core/wordCountTaskQueue.ts`，原生 WordCountProvider 和 PortableWordCountProvider 均实际接入：

- 普通文件计数最多四个在途任务，同一路径按平台规范化键去重；排队的普通请求可升级为强制计数。
- 强制请求若遇到正在进行的普通计数，会排一个串行的强制后续任务；同一路径不会并发执行。其他路径仍能使用空闲槽位。
- 源文件变化、改名、删除或工作区退休会取消相关任务；旧结果即使迟到也不能进入计数缓存和后续写回。正在进行的 I/O 在真实完成之前继续占用槽位，避免以取消为名不断启动更多实际任务。
- 队列提供异步 idle、清空与关闭，隔离任务异常，后续请求可以继续；不使用每文件派发定时器，不创建额外 Worker。

Code 保存事件与基础文件追踪事件先退休旧任务，再安排新计数。按路径退休覆盖目录子项并遵守目录边界，原生队列在执行时重新 stat，不采用排队前可能过期的启动 hint。

ANH Lite 的一个刷新代次持有一个共享队列；刷新 / 停用会把取消传到实际 `host.countFile` 的 AbortSignal。普通请求和后续串行大文件精算均通过队列调用原 `getOrCalculateWordCountFileStats`，代次结束清理队列和事件监听。

## 大文件计数与原数据库

Code 旧 `runLargeProcessing` 直接调用后台计数并写内存，跳过了普通精算的 FileTrackingDataManager 字数写回。本批移除该重复实现，改为串行精算队列调用同一计数 / 校验 / 身份加载 / 原 metadata 写回流程，强制标记继续传入底层 AsyncWordCounter。

精算成功后更新原 `wordCountStats`、源 hash 与扩展绑定，在原 JSON 分片和 SQLite metadata JSON 中保存。失败保留可见的待精算估值，不发布零值。以后重试成功时，共享计数核心会移除待精算标记；UUID、写作历史及其他元数据仍保留。

精算完成仍沿原目录聚合事件链向父级传播。本批没有用 Lite 数据结构替换原 Code Provider 的其他扫描、快照或目录队列。

## 退出与资源

原生 Provider 持有并释放保存 / 工作区监听、树事件与启动 / 排序迁移 / 刷新延时任务；停止时取消两个计数队列，禁止迟到计数回调安排新目录工作。通用计算进度循环在停止后退出。

`setWordCounterContext` 同时把计数器关闭注册到真实扩展 `context.subscriptions`。旧上下文的注册释放只关闭它自己的计数会话，不能关闭后续重新激活的会话。实际 Worker 的终止、防重启及上下文接续沿第94节逻辑继续使用。

## 验证与范围

第一轮共享队列与实际 Lite 工程 **2 文件 / 103 项通过**（`.count-queue-initial-tests.log`）。原生适配专项修正夹具后 **2 文件 / 23 项通过**（`.count-queue-native-tests-2.log`）：使用真实 Code WordCountProvider 计数方法、共享计数核心、真实 FileTrackingDataManager 和两种原后端，验证去重、并发上限、串行精算写回、失败保留估算、源变化退休与工作区离开再返回。

相关回归 **8 文件 / 210 项通过**，61.48s（`.count-queue-regression.log`），覆盖新增共享队列、实际 Lite JSON/SQLite 工程、Code 原生数据管理器、源字节缓存、编译后原生 Worker、保存、角色 / 编码计数。补充真实扩展 subscriptions 关闭 Worker、旧上下文不影响新会话以及两种后端的同名前缀邻接工作区越界拒绝后，最终专项 **3 文件 / 35 项通过**，8.77s（`.count-queue-lifecycle-final.log`）。两轮去重覆盖 **213 项**，不把重复用例相加。

Code 完整编译、Lite 完整 vue-tsc、共享 Core / preview 构建及两端本批 lint 全部通过；本批 lint 零错误、零警告。分项日志：

| 验证 | 日志 |
| --- | --- |
| Code 完整编译，包含真实计数 Worker 产物 | `.count-queue-code-compile-final-2.log` |
| Code 本批源码 lint | `.count-queue-code-lint-final.log` |
| Code 所属共享 Core / preview 构建 | `.count-queue-core-build-final-2.log`、`.count-queue-preview-build-final-2.log` |
| Lite 完整 vue-tsc | `.count-queue-lite-types-final.log` |
| Lite 本批测试 lint | `.count-queue-lite-lint-final.log` |
| Lite SPA 生产构建，包含现有项目类型 / lint 门禁 | `.count-queue-spa-build-final.log` |
| 实际浏览器计数 Worker | `.count-queue-count-worker-final.log` |
| 实际浏览器角色搜索 Worker | `.count-queue-role-worker-final.log` |
| 实际脚本 Worker / 发出的 WASM 对照原 Node 输出和字节 | `.count-queue-script-worker-final.log` |

首轮最终类型检查暴露测试 Memento 夹具两个隐式 any，scoped lint 暴露占位参数和原型方法直接引用；修正夹具类型、持有实际 spy 后重跑通过，没有放宽项目类型或 lint 规则。

SPA 生产构建和三个实际 Worker / WASM 产物验证全部通过。构建保留既有的 Node 平台导入浏览器外置、baseline 与 chunk 提示；没有将浏览器构建成功扩张为 Node 适配器可在纯浏览器运行或 Android 原生验收完成。

原生 Provider 专项替代 VS Code 编辑器传输、Git / 后台计数传输，并禁用首次完整扫描与目录聚合回调，以直接隔离计数调度和原数据库写回；不能据此宣称原生完整启动扫描 / 目录队列已完成移植。后台计数传输的真实编译 Worker 则由独立 nativeWordCountCache 测试验证。Lite 工程用例运行真实临时目录和 JSON/SQLite 事务，但不是 Android WebView 或实际 Extension Host 界面验收。

首轮原生测试误将同一 asyncWordCounter 模块以有 / 无 `.js` 两个标识重复 mock，后一个缺失计数导出，导致八项夹具失败；统一传输 mock 后重跑通过，生产源码未据此绕开原生计数路径。相关回归包括进一步补充的失败精算重试与历史保留用例。

本批不启动开发服务，重型验证串行且 BelowNormal，Vitest 单 worker。无新增 APK / 真机、Code Extension Host 手动验收、提交或部署。完整原生扫描 / 快照 / 目录队列、其他平台 API、独立扩展分发及完整跨平台验收继续，持续目标保持 active。

最终进程检查 `.count-queue-process-final.log`：项目开发 / 构建 / 测试 / 验证任务 **0 个**，可用内存约 **12.74 GB**；剩余七个 Node 属于既有 Codex 工具后台。
