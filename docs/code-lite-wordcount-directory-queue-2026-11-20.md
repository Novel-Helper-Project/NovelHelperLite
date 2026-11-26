# 共用 Code 目录重算与向父级传播

本批继续将 Code WordCountProvider 的目录事件链提取为 Code 所属共享源码，并实际接入原生与 ANH Lite。Lite Editor 仍只提供树、平台文件 / Worker / 数据库 API；没有引入新的工程文件、数据库格式或 Lite 专属排序数据。

## 实际共用的控制流程

- `src/compat-core/wordCountDirectoryQueue.ts`：目录任务串行、同路径去重、读取期间再次变更退休旧版本、成功后向父目录传播，批末统一通知树刷新；复用第95节的实际 I/O 槽位限制，旧 readdir 未结束前不启动替代读取。
- `src/Provider/view/portableWordCountTree.ts` 的 `readWordCountDirectoryAggregate`：原单层聚合规则，使用直接文件缓存和已完成的子目录缓存，跳过忽略项、参考扩展及不参与计数的特殊控制文件；返回聚合与需要计数的文件，由当前队列任务提交结果。
- `src/Provider/view/wordCountProvider.ts`：原目录数组队列、处理循环和重复单层聚合代码已移除。平台 readdir、现有缓存、精算派发、调试与 UI 刷新仍归原生宿主。
- `src/Provider/view/portableWordCountProvider.ts`：首次递归聚合仍用原共享函数发现文件；计数阶段收集受影响目录，结束后改用同一单层聚合 / 祖先队列更新，不再清空全部目录后再做一次递归聚合。

浏览器的已缓存目录列表可能连续在 microtask 中完成；共享目录队列每批让出事件循环，避免大量目录处理期间持续占住输入和绘制。没有新建进程、Worker 或开发服务。

## 修正的边界

原生旧队列使用 `dir.startsWith(root)`，会错误接受同名前缀的邻接工作区。共享队列使用宿主的规范路径 / URI 键，限定根目录及其实际子项；保留 Windows / UNC 不区分大小写和 POSIX 区分大小写。根目录不会继续向工作区外传播。

旧单层实现捕获 readdir 错误后依然提交零值聚合；新读取失败会报告且保留已有缓存，不触发错误的父级零值传播。目录在读取中再次变更时取消旧版本，工作区切换、强制重算或卸载关闭旧队列，迟到读取不能发布、派发计数或刷新新会话。

目录强制标记可能在排队的文件开始计数前清除。单层结果现在捕获每个后代文件的 force，原生 `scheduleFileStat` 把该标志直接传入共享文件计数队列；运行中的普通请求可升级为一次后续强制请求。缓存旧值仍作显示占位，实际精算继续走原 FileTrackingDataManager 和原 JSON / SQLite metadata 写回。

## 验证范围

新目录专项覆盖去重和逐级传播、读取中重复变更、实际串行槽位、批末刷新、读取失败与恢复、根目录 / Windows / UNC / POSIX 边界、停用与会话退休、事件循环可响应性，以及单层完整统计字段、忽略 / 扩展 / 特殊文件规则和强制继承。

原生专项恢复真实目录队列，运行 Code Provider、实际临时文件和原 FileTrackingDataManager 的 JSON / SQLite 后端，验证嵌套汇总、读取已捕获后离开再返回工作区、真实不存在目录读失败保留原值、邻接路径拒读、强制目录标记解除后的强制文件计数与原持久化。编辑器 / Git / 计数传输仍是测试宿主，首次完整启动扫描与 UI dirty 调度仍被隔离；不能称为真实 Extension Host 界面验收。

首轮 Lite 真实工程90项和原生22项通过，新纯函数测试因没有替换 VS Code 浏览器入口而在 Node 中加载 Monaco DOM，测试套件初始化失败。补充真实 TreeItem 的隔离宿主后，3文件50项专项通过（`.directory-queue-tests-focused.log`）；没有通过修改生产算法绕过宿主问题。随后补强强制文件继承与 Lite 估值父级汇总断言，最终相关回归 **4 文件 / 142 项通过**，57.25s（`.directory-queue-regression-final.log`）：目录专项15、原生两种后端24、文件任务队列13、Lite真实工程90。

Code 完整编译（`.directory-queue-code-compile-final.log`）、共享 Core / preview（`.directory-queue-core-final.log`、`.directory-queue-preview-final.log`）、Code 本批 lint（`.directory-queue-code-lint.log`）以及 Lite 本批三文件测试 lint（`.directory-queue-lite-lint-verified.log`）通过，本批 lint 零错误 / 零警告。测试夹具的回调显式类型、无效非空断言和未用占位参数已修正，保留第一次检查日志；没有放宽规则。

Lite 完整 vue-tsc 最终通过（`.directory-queue-lite-types-final.log`）；首轮 `.directory-queue-lite-types.log` 发现测试宿主的 `isCurrent` 返回类型被 `satisfies` 推断为字面量 `true`，无法用于切换状态用例，显式声明返回 boolean 后通过。

最终 SPA 生产构建和三个实际 Worker / WASM 产物验证全部通过：

| 验证 | 日志 |
| --- | --- |
| SPA 构建，包含项目原类型 / lint 门禁 | `.directory-queue-spa-build-final.log` |
| 实际浏览器计数 Worker | `.directory-queue-count-worker-final.log` |
| 实际浏览器角色搜索 Worker | `.directory-queue-role-worker-final.log` |
| 实际脚本 Worker / 发出的 WASM，与原 Node 输出及精确字节对照 | `.directory-queue-script-worker-final.log` |

构建保留既有 baseline、浏览器 Node 平台导入外置和 chunk 提示；产物 Worker 验证不扩张为所有平台适配器或 Android 真机验收。两仓本批 diff --check 和新增文件空白 / 末尾换行检查通过。

检查顺序执行、BelowNormal 优先级，Vitest 单 worker。没有启动开发服务。最终 `.directory-queue-process-final.log` 确认项目开发 / 构建 / 测试 / 验证任务 **0 个**，可用内存约 **13.54 GB**；七个剩余 Node 属于既有 Codex 工具后台。

本批仍未移植完整原生启动扫描 / 快照控制器，初始递归目录聚合也没有被宣称为完整新调度器。其余平台 API、独立扩展分发和 Web / Android / Extension Host 实际验收继续。完整持续目标保持 active，无提交或部署。
