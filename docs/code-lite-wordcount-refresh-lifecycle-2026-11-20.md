# Code / Lite 跨刷新计数生命周期（2026-11-20）

## 实际变更

Web / Android 所用的 Code 源码 `PortableWordCountProvider` 原先在每轮 `compute()` 中创建并销毁四槽文件计数队列。取消会立即拒绝消费者，但宿主读取可能尚未停止；新一轮另建四槽，因而不能限制跨刷新期间真正仍在执行的计数。

现在每个 Provider 只持有一个 Code 所属 `WordCountTaskQueue<TextStats>`，刷新重置同一实例，停用才销毁。旧任务保留物理槽位，直到它实际结束；同路径新任务继续等待旧读取完成。执行回调捕获本代的 policy、缓存映射和发布条件，旧 `compute()` 的清理只能释放自己的会话，不能清除新代会话或销毁共用队列。

大文件先估算再精算的路径另有跨代串行屏障。它跟踪实际执行 Promise，不依赖取消时提前拒绝的队列消费者 Promise；退休的等待项开始前重新检查信号和代次。精算仍占用同一四槽计数池，因此不会增加独立的计数并发。失败保留估值和待精算状态，下轮刷新可以重试。

此上限针对同一 Provider 的文件计数任务；不声称是所有 Git、数据库、缓存验证、文件浏览和其他 Provider 的全局 I/O 上限。根强制重算仍沿用原普通强制计数路径；串行屏障针对估算后的精算阶段。

Lite Editor 通用 API 与工程格式没有新增变化。ANH Lite 继续直接导入 Code 的 Provider 源码产物，持久化由原 Lite 宿主和原 JSON / SQLite 数据库承担；UUID、写作历史、原快照和工作区路径不另造版本。

## 回归范围

- JSON / SQLite 真工程分别连续强制刷新三次。第一轮四个真实读取故意忽略取消并延迟返回，后两轮争用同一队列，实际计数峰值仍为四；中间代没有进入实际计数。
- 第一轮返回真实旧源结果，只有最终代写数据库和快照；原身份映射保留，最终正文统计正确。
- 三轮大文件估算 / 精算，旧宿主读取忽略取消，精算实际峰值一；中间代等待读取被跳过，仅最终代持久化和发布总数。
- 精算失败显示原估值与 loading，刷新重试后恢复精确统计并移除 pending 标记。
- 既有文件任务队列、缓存验证池、目录事件队列、工程操作与退休回归一并检查。

## 继续待办

本批替换第99节记载的 Portable 每代独立文件计数队列。原生启动进度编排、重叠目录范围合并、其他平台 API、Lite Editor / ANH Lite 独立分发及实际 Web / Android / Extension Host 操作验收仍需继续；完整持续目标保持 active。

没有启动开发服务器，没有新增 APK / 提交 / 部署。重型检查串行、BelowNormal，Vitest 使用配置默认单 worker。

## 最终验证

- `.count-lifecycle-regression-final.log`：四文件 **150项通过**，49.09秒。写作树115、文件队列13、缓存验证6、目录队列16。初轮149项通过，唯一失败为重试成功后普通图标可能为空的测试断言；修正可选图标断言后，专项4项及最终全组150项通过。
- `.count-lifecycle-preview-final.log`：共享 Provider 的 ESM preview 编译通过。
- `.count-lifecycle-code-compile.log`：Code 完整编译及实际 out 产物更新通过。
- `.count-lifecycle-lite-types.log`：Lite 完整 vue-tsc（含测试）通过。
- `.count-lifecycle-code-lint.log` / `.count-lifecycle-lite-lint.log`：本批源码 / 测试 lint 零错误、零警告。
- 两仓本批 diff --check 与三个变更文件的逐行尾空白检查通过。
- 收尾实时检查：项目构建 / 测试 / 开发 Node 和 esbuild 进程0个；保留7个低占用 Codex 工具 Node，工作集合计约38MB，系统可用内存约13.16GB。

本轮没有重新运行完整 SPA 构建或三个未改动的 Worker 产物验证；第99节的生产构建证据不作为本轮新产物的验收。新增变更已通过实际导入更新后共享 ESM 产物的回归、Code编译和两端完整类型检查，尚无新增实际平台界面验收。
