# Code / Lite 共用启动编排与进度（2026-11-20）

## 实际接入

Code 原生 `maybeShowInitialProgress()` 原有的独立扫描后编排和计数批次循环已移除。它与 Web / Android 所用的 `PortableWordCountProvider` 现在实际调用同一 Code 所属模块：

- `prepareWordCountStartup` 统一发现、快照 / 预取钩子、缓存候选、强制绕过、缓存检查和未命中列表。原生只提供原文件系统、快照验证、原数据库预取和内存校验适配；保留 `skipStartupStatCheck` 与 `parallelStatCheck` 的原生含义。
- `countWordCountStartupRequests` 统一四槽计数批次、后续请求、force 传递、单文件错误隔离和退休检查。实际文件任务仍进入第100节 / 第95节的持久计数队列。
- `createWordCountStartupProgress` 统一扫描、发现文件、恢复 / 预取、缓存检查、计数、精算与就绪的中文文案和用时。Lite 的进度现在覆盖真正的扫描阶段，不再等到计数才出现；失效会话不能再发布进度。

计数百分比累计不超过100；修正原生大工程以最少0.05个百分点递增、超过2000文件后可能超出100的问题。共享扫描读取根目录失败时不会进入恢复 / 计数流程，Lite不会覆盖原快照或发出“就绪”。空目录和纯缓存工程也能正常结束。

## 同时修复的原生缓存问题

原生启动检测到内存中的来源时间 / 大小变化后，原代码调用 `scheduleFileStat(file, true)`。其第二参数实际是 `skipMarkDirty`，第三参数才是 force。现在调用 `(file, false, true)`，让任务真正绕过旧缓存并稳定重算、写回原 metadata。

专项使用真实 FileTrackingDataManager 和 JSON / SQLite 两种后端：预热后修改实际文件，默认配置会精确重算、更新数据库并保留 UUID；显式开启跳过启动 stat 检查时仍保留原行为。初期测试先拦截了调度，后改为直接检查真实计数和数据库结果。测试路径使用原生编辑器实际传入的 Uri.fsPath 规范形式。

## 边界与继续工作

两端共用启动编排与进度不代表所有调度细节已完全一致。原生过期内存检查可以将精算送入原后台，Lite 仍以自己的 requested / accurate 集合驱动等待和写回；Portable 保留已有内存缓存候选规则，尚未全面采用原生的所有启动 stat 设置。原生估算后的精算继续由后台队列负责，Lite 的精算仍处在其进度动作内。

工程格式不变，Lite继续直接导入Code共享源码产物；没有在通用Lite Editor层增加ANH数据格式。其他平台API、更多缓存策略统一、重叠后台范围合并、Lite Editor / ANH Lite 独立分发以及实际Web / Android / Extension Host操作验收继续。完整持续目标保持active。

重型验证串行、BelowNormal、Vitest配置默认单worker；不启动开发服务器，不提交、部署或生成新APK。本轮没有重跑完整SPA构建或未改动Worker产物验证。

## 已完成验证

`.startup-flow-regression.log`：六文件237项通过，58.25秒，覆盖Lite真实Git / 两种数据库117、原生真实manager / 两种数据库62、启动模块23、文件队列13、缓存验证池6、目录队列16。

之后修正原生force参数并将四项缓存设置测试升级为真实写回验证，`.startup-flow-stale-memory.log` 四项全部通过。后续最终门禁见下方。

## 最终门禁与收尾

- `.startup-flow-native-final.log`：最新源码的原生62项和启动模块23项，合计85项全部通过。与六文件237项回归共同覆盖本批改动；不将重复运行累计成新增测试数。
- `.startup-flow-core-final.log` / `.startup-flow-preview-final.log`：共享Core和实际供Lite导入的ESM产物编译通过。
- `.startup-flow-code-compile-final.log`：Code完整编译及实际out更新通过，原生和Portable产物均已确认调用共用进度 / 批次模块。
- `.startup-flow-lite-types-final.log`：Lite完整vue-tsc（含测试及其直接导入的Code源码）通过。初轮严格可选属性与测试Map字面量类型错误已修正。
- `.startup-flow-code-lint.log` / `.startup-flow-lite-lint.log`：三份Code源码及三份Lite测试的本批lint通过。
- 两仓本批diff --check和六个新增 / 变更文件尾空白检查通过；原生历史文件只检查diff，不清理无关旧空白。
- `.startup-flow-process-final.log`：项目开发 / 构建 / 测试Node和esbuild任务0；仅7个Codex工具Node，工作集合计约38MB，系统可用内存约13.56GB。

未重跑完整SPA / 未改动Worker验证，无提交 / 部署 / APK / 新增真实平台界面验收；本批通过编译、类型和实际共享产物的集成测试，不据此宣称完整跨平台验收。完整持续目标继续active。
