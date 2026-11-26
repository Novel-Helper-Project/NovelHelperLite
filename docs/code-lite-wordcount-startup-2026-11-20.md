# Code / Lite 启动扫描与有界预取（2026-11-20）

## 实际改动

Code 所属 `src/compat-core/wordCountStartup.ts` 现在由原生 `WordCountProvider` 和 `PortableWordCountProvider`（ANH Lite 实际使用）调用。通用 Lite Editor 没有新增 ANH 数据格式。

- `scanWordCountStartup` 使用迭代目录遍历，按宿主的正常字数树忽略策略筛选文件；返回支持的写作文件与成功读取的目录，目录保持父先子后顺序。保留参考文件、控制文件、内部数据库目录和版本控制目录的排除规则，不跟随链接；每 32 个条目让出事件循环。
- Code 删除启动时独立的 fast-glob 调用和手写 `.gitignore` / `.wcignore` 转换。原有包含否定规则、引号、注释的忽略解析由正常宿主策略负责。
- `forEachWordCountStartupFile` 对实际文件 I/O 设置并发上限，默认 4；单文件失败隔离，工作区退休时等待已发起的 I/O 结束，停止派发后续候选。它不创建 Node 子进程。
- 原生预取继续使用原 `FileTrackingDataManager` 批量接口，每批最多 64 个候选，单次预取最多 4 个源/Git 校验。移除每个工作区文件对应一个 stat Promise 的实现；仍须通过原 metadata、Git、源 SHA 和最终 stat 验证才发布缓存。强制路径绕过预取，离开再返回同一路径也由 generation 拒绝旧发布。
- 原生 `skipStartupStatCheck` 仍只跳过现有内存的重复 stat；持久化预取和快照恢复必须验证来源。`parallelStatCheck` 的重复 stat 上限为 4，关闭时串行。
- Lite 首次启动改为扫描 → 原快照候选优先恢复 → 整个目录树最多 4 个并发预取 → 初始目录聚合 → 文件队列 / 串行大文件精算 → 原持久化和快照写回。移除首次启动递归分支层层叠加的预取并发。快照候选必须存在于本次真实扫描结果中，不能带回链接和被忽略文件。
- Lite 扫描遇到目录读取失败时保留该目录旧总数；根目录读取失败会结束本轮计算并保留旧快照，不能把读取失败当成空工程。
- 初始目录总数也使用第 96 节共享队列，包括空目录。子目录完成时保留已经排队的父目录位置，避免破坏初始子先父后的顺序、反复聚合祖先；外部变更仍可以退休正在读取的目录。
- 原生纯缓存命中和空工程也标记启动完成。退休的旧扫描不能刷新新工作区或标记它的启动完成；计数失败不伪造零缓存。

原快照路径 / legacy 列表 / v1 格式、JSON 分片和 SQLite metadata、文件身份及写作历史不变。

## 直接证据

工作区根目录 `.startup-regression-final.log`：6 文件 **242 项通过**，使用配置默认的单 worker，50.82 秒。

| 测试 | 数量 | 覆盖范围 |
| --- | ---: | --- |
| `wordCountStartup.test.ts` | 14 | 写作/参考/内部文件筛选、链接与异常条目、正常忽略策略和原 wcignore 清理、读取失败、退休、深目录、让出事件循环、并发 / 失败 / I/O 退休等待 |
| `nativeWordCountQueue.test.ts` | 42 | 实际 Code Provider / 原 FileTrackingDataManager / JSON 与 SQLite；真实无 TreeItem 启动、空目录 / 根总数、启动退休、最多 4 个源验证、预取退休、强制绕过、纯缓存启动，以及先前队列和快照场景 |
| `wordCountTree.test.ts` | 110 | Lite 实际平台文件系统 / 原 JSON 与 SQLite / Git CLI，含跨分支预取上限、链接和忽略快照候选拒绝、扫描退休、根 / 子目录读取失败保护、legacy / v1 恢复及既有资源操作回归 |
| `wordCountDirectoryQueue.test.ts` | 16 | 初始目录每个仅聚合一次和既有目录事件、退休、失败保护 |
| `wordCountSnapshot.test.ts` | 26 | 原快照校验与恢复规则 |
| `wordCountCache.test.ts` | 34 | 原计数缓存来源验证 |

原生测试替换 VS Code / Git / Worker 传输，使用真实文件系统、Provider、原 manager 和两个原后端；不能据此声称通过 Extension Host 界面验收。Lite 集成使用实际 Git CLI 和数据库，但未进行本批 Android 真机验收。

wcignore 独立排除条件已补强（Git 已重新包含该文件），专项14项记录见 `.startup-unit-final.log`，读取失败专项4项见 `.startup-read-failure.log`，均已包含在最终242项回归中。两端本批lint零错误 / 警告；Lite `vitest.config.ts` 现默认单worker，最终整组回归未传并发覆盖参数。

## 尚未完成

这一批共享的是实际启动发现 / 预取调度和目录聚合路径，并非整个原生后台编排已完全与 Portable 合并。原生后台 `calculateStatsAsyncBatch`、已有内存过期检查和进度提示等仍有宿主编排；同一原生 Provider 的不同后台预取调用尚未共用一个全局预取槽位池。后续应继续整合，不能把单次预取上限 4 当成所有原生后台 I/O 的总上限。

其他平台 API、Lite Editor 与 ANH Lite 独立分发，以及实际跨平台操作验收继续；完整持续移植目标保持 active。没有提交、部署或新增 APK。

## 最终收尾证据

- `.startup-core-final.log`、`.startup-preview-final.log`：最终共享 Core / preview 编译通过。
- `.startup-code-types-final.log`、`.startup-lite-types-final.log`：Code 完整类型和 Lite 完整 vue-tsc 通过；最终 Portable 源的读取失败补强另经最终 preview 编译及 SPA 类型门禁验证。
- `.startup-code-lint-final.log`、`.startup-lite-lint-final.log`：本批源码 / 测试 / Vitest 配置 lint 零错误、零警告。
- `.startup-regression-final.log`：最终 6 文件 242 项通过；默认单 worker，50.82 秒。
- `.startup-spa-final.log`：最终 SPA 生产构建通过，Vite 编译约114秒，包含项目既有类型 / lint 门禁。沿用项目已有的 Node 平台适配动态导入及分块体积提示，不将其解释为新增浏览器原生 Node 支持。
- `.startup-count-worker-final.log`、`.startup-role-worker-final.log`、`.startup-script-worker-final.log`：实际 emitted count / role Worker 与 script Worker / WASM 验证全部通过。
- 两仓本批 tracked diff 的 `--check` 和新增文件空白 / 换行检查通过。
- `.startup-process-final.log`：项目构建 / 测试 / 开发 / 验证 Node 进程 **0**，仅剩7个 Codex 工具后端，可用内存约13.15GB。

全程没有开发服务器，重型检查顺序运行、BelowNormal 优先级。无提交 / 部署 / APK / 本批实际 Android 或 Extension Host 界面验收；完整持续目标保持 active。
