# Code 原写作统计页与共同数据投影（2026-11-21，第129批）

ANH Lite 的 `AndreaNovelHelper.openTimeStats` 现在打开 Code 原 `media/time-stats.html` / `time-stats.js`，使用同一份 Chart.js 和日期适配器。速度曲线、累计 / 今日时长、平均 / 峰值速度、小时 / 15分钟分布、7天窗口、月度与年度热力图，以及原组件排序、显示和颜色设置直接沿用原页面。状态栏命令接到该页；旧数据库概览仍提供 Git 同步便利入口，并增加“完整统计”按钮。

## Code 所属实现

- `src/compat-core/timeStatsData.ts` 从原 `timeStats.ts` 提取数据投影，两端实际使用；保留精确项目 summary、粗略 overview、当前文件回退、速度桶和会话区间算法。
- `src/Provider/view/portableTimeStatsPage.ts` 共用原命令、`timeStatsDashboard` serializer、单例、HTML 资源地址、消息协议和页面生命周期。Code 原生继续使用原计时 / 持久化引擎，原 `timeStats.ts` 改为提供原生数据和文件能力。
- Code portable 写作控制器提供内部 `_anh.core.timeStatsRuntime`，将它已经使用的活动文件、会话起点、idle / 忽略状态供 ANH 宿主读取；没有另建 Lite 时钟或重复记录会话。
- Lite 的 `src/anh/timeStats.ts` 只提供平台能力，读取原 JSON / SQLite 追踪快照，按现有映射解析当前文件。过期日期汇总在内存通过 Code 原重建函数生成，不写数据库。资源由已有扩展权限提供器交付。

原生读取异步汇总后再采样会话时钟，避免等待期间会话已经结束并持久化后再叠加同一段时间。真实原生 JSON / SQLite 都验证了该竞态。

## 页面与生命周期

页面保存偏好使用标准 `getState` / `setState`，兼容读取旧 `ANH_TIME_*` localStorage 偏好；沙箱拒绝 localStorage 或部分偏好 JSON 损坏时仍能打开。原图表资源和页面没有引入新的工程文件或 Lite 数据库格式。

请求 / 回复编号关联，慢请求只保留一个在途读取和最后一次待刷新请求，错误显示并允许下轮重试。页面隐藏停止轮询，恢复后立即请求；卸载清理轮询和图表。未变化的速度曲线不再每秒销毁重建。共享宿主关闭、卸载或工作区往返后拒绝发布旧结果；侧栏与页面使用已有文档重定向所有权，不由旧页面清理新页面的绑定。

## 验证

相关5文件共74项通过，按最终源码去重：

| 检查 | 项数 | 证据 |
| --- | ---: | --- |
| `timeStatsPage.test.ts` | 13 | 原投影的精确 / 粗略 / 当前文件回退、live / idle / 忽略状态；原命令、单例、恢复、慢请求合并、失败重试、退休、注册失败清理；实际原 HTML / JS 的 KPI、偏好、过期回执、隐藏 / 恢复和卸载 |
| `writingStatsController.test.ts` | 7 | portable 会话计时、异步统计、卸载及新增 runtime 读取 / 退休 |
| `writingStatsHost.test.ts` | 6 | 既有两种数据库里程碑 / 会话宿主回归 |
| `nativeWritingShutdown.test.ts` | 34 | 真实 Code JSON / SQLite、原生实际统计命令 / HTML / 数据、汇总等待期间会话结束的防重复计时，以及原最终写入 / 关闭回归 |
| `codeWorkspace.test.ts` 定向 | 14 | 两种真实 Code 数据库的统计页与资源、排队读取退休、原工作台和真实扩展激活 / 卸载 / 重载 |

Lite 工程测试使用 Code 原后端建立数据，保留旧机器路径、相对映射和未知字段，比较统计读取前后整个 `.anh-fsdb` 目录全部文件字节；旧日期汇总在内存恢复今日数据。三个脚本经过实际 Webview 资源路由，逐字节比较 Code 原脚本及两个库文件。工作区文件另277项未在本批运行，未宣称该文件全量回归。原页面脚本测试使用 Chart 构造器替身检查交互和实例生命周期，未将其称作真实 Canvas 图形验收。

Code 完整编译、共享 Core / preview 构建、Lite 完整类型检查及本批两端 lint 通过；原 JS 语法和相关文件空白检查通过。最终 native race 测试又通过2项，已包含在34项中，不重复计数。日志在父目录 `.time-stats-{core-build,preview-build,code-types,code-lint,lite-types,lite-lint,page-tests,regression,integration,native-final,native-race-final,process-final}.log`。`regression` 日志包含修复前的原生断言失败；原生最终结果以 `native-final` / `native-race-final` 为准，另三文件在 `regression` 中通过。

本批不包含 `AndreaNovelHelper.exportTimeStatsCSV` 的 Lite 移植，原生 CSV 命令保留。没有新增 Android 真机、原生 Extension Host UI 或完整浏览器布局验收。所有较重检查串行 BelowNormal、Node 堆上限2048 MB、Vitest 单 worker；无开发服务器、完整 SPA / APK 构建、提交或部署。CSV、其他平台 API、独立 Lite Editor / ANH Lite 发布与实际跨设备接续继续，完整目标 active。

13:43收尾审计：项目 / 其他非Codex Node 或 esbuild 为0个；Codex工具Node7个、实际驻留合计54.0 MB，可用物理内存10.51 GB。本批所有检查进程已退出。原脚本语法检查单独记录于 `.time-stats-script-syntax.log`。
