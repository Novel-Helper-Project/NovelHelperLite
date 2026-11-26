# Code 与 ANH Lite 共用 SQLite 优化

本批继续既有 ANH Core 移植目标。ANH 的数据库命令与校验属于 Code 所属共享核心，Lite Editor 提供标准命令、确认、进度和文件 API；ANH Lite 只接入自己的工作区数据库宿主。继续使用 `novel-helper/.anh-fsdb/tracking.db`，没有 Lite 私有格式。

## 实现

- Code 所属 `compat-core/sqliteMaintenance.ts` 执行真实 `PRAGMA integrity_check`、全部追踪数据读取/逻辑校验、`VACUUM`、`ANALYZE`、再次物理检查和原行核对。Code 原 SQLiteBackend 也调用同一实现。
- `portableDatabaseCommands.ts` 共用原 `AndreaNovelHelper.database.optimize` 命令及生命周期、忙碌互斥、确认和进度。Lite 现在接入六个原数据库管理命令；Code 原优化入口也切到共享控制器。
- Code 原生宿主用 `node:sqlite` 直接读取原文件，不通过初始化后端制造空数据库。确认后再次核对工程、未保存设置/数据库、设置原文和完整逻辑快照。
- Web 使用既有 SQL.js，原数据库的未知 schema 一并保留；拒绝活动 WAL/journal，发布前核对原始二进制、工程和设置。没有另建简化数据库再导出。
- Android 用真实 Capacitor `NativeTracking.optimize` 和系统 SQLite。先以一致快照核对原行，随后执行原生 VACUUM/ANALYZE、物理检查、原行核对和 checkpoint；缺失文件不创建、错误路径拒绝。TypeScript 调用前同样校验全部逻辑数据。
- 优化不切换后端或修改 JSONC 设置。原 UUID、历史、汇总、元数据未知字段、索引扩展、未知 SQL 表和附加列均应保留。

## 已取得的运行证据

- 初轮五文件 55 项针对性测试通过，涵盖原 Code SQLite 文件实际空间回收、统计创建、未知 BLOB 表/列、原 Code 后端重读，以及过期快照/设置/工作区/脏缓冲和发布前外部修改保护。见 `.sqlite-optimize-focused.log`。
- 增加 Android 路由测试，核对传入系统插件的是原 Code 查询及快照、逻辑损坏拒绝派发。初轮在系统负载下超过 20 秒；单项以 60 秒上限重验通过，见 `.sqlite-optimize-native-routing-recheck.log`。不把初轮超时计作通过。
- 当前 Capacitor UI 构建与 sync 通过；固定 Gradle 8.11.1/JDK21 的 APK 和测试 APK 构建成功，见 `.sqlite-optimize-capacitor-ui.log`、`.sqlite-optimize-android-assemble.log`。
- 隔离 Android16/API36.1 模拟器真实 **6 项 instrumentation 通过**，67.313 秒：系统 SQLite 空闲页回收、ANALYZE 统计、完整性、未知二进制表和附加列、原数据一致、过期拒绝和缺失/非法路径；原 bridge、JGit 与 FileObserver 同时回归。见 `.sqlite-optimize-android-instrumentation.log`。
- 原有 Code→Android→Code 往返测试新增实际原生优化步骤；拉回后 Code 原 SQLiteBackend 再次验证 UUID/路径/写作历史/两级汇总/未知数据通过。见 `.sqlite-optimize-android-code-roundtrip.log`。合成产物在任务根 `.android-validation/sqlite-optimized-roundtrip`，模拟器完成后关闭。
- 实际浏览器 OPFS/SQL.js 运行原命令：JSON 提示、取消、JSON→SQLite、真实优化确认/进度/成功通知以及优化后两种格式全量比较通过。UUID/历史/汇总/扩展字段/JSONC/中文 CRLF 正文保留。截图 `.sqlite-optimize-browser-final.jpg`。最初临时 Vite 宿主缺少 CJS 预打包和 Quasar 组件注册，已修正并重新运行；历史错误保留在 `.sqlite-optimize-browser-console.json`，不能称整个会话零错误。最终组件宿主运行无新增警告。临时服务9017已停止，配置移除。

完整最终测试/类型/lint/生产构建和 Worker 结果在完成后追加。第一次全量 104 文件通过、1 文件失败，源于既有角色查询键冷加载选择器的一秒等待；相关测试增加有限等待和错误回收。随后发现既有写入暂停测试在等待失败后未释放 gate，现改为 finally 释放，不让后续测试无限等待。失败/中止日志保留，不算通过。

## 最终回归

最终完整 Lite 回归 **105 文件 / 1087 项通过**，586.56 秒，见 `.sqlite-optimize-final-full-tests.log`；修正后的完整工作区和优化重点 **2 文件 / 171 项通过**，见 `.sqlite-optimize-tests-final-focused.log`。最终完整回归不再有悬挂断言或未释放 gate；预期的保存保护错误仍保留原日志。Code 完整编译通过（`.sqlite-optimize-code-compile.log`），本批 Code scoped lint 零 error、四条既有 curly warning（`.sqlite-optimize-code-lint.log`）。

最终 Lite 完整类型和本批源码/测试/夹具 ESLint 都通过，见 `.sqlite-optimize-verified-types.log`、`.sqlite-optimize-verified-lint.log`。最终 Capacitor 生产前端及 sync、固定 Gradle8.11.1/JDK21 的 APK/测试包/Android Lint 全部通过，见 `.sqlite-optimize-verified-capacitor.log`、`.sqlite-optimize-verified-android.log`；Android Lint **0 errors / 15 既有 warnings**，没有新增屏蔽。最终 APK 包含原生实测之后补齐的 TS 逻辑校验；该保护经单元和完整回归验证，最终重打包后未再次安装运行 instrumentation。

最终 SPA 生产构建明确 `Build succeeded`（`.sqlite-optimize-verified-production.log`）。三个实际生产 Worker 检查全部通过：原脚本01–07、emitted QuickJS WASM、模块状态/注册/文档保存和异步资源事务与 native Node 输出及原字节一致；角色 Worker 的 NFC/扩展查询键/正则/过滤器重建，以及长文计数 Worker 的未保存缓冲/完整汉字/ASCII词/标点/空文本均通过。见 `.sqlite-optimize-verified-script-worker.log`、`.sqlite-optimize-verified-role-worker.log`、`.sqlite-optimize-verified-count-worker.log`。既有 Node externalize、浏览器数据和 chunk 提示保留。

可审阅的调试包：`src-capacitor/android/app/build/outputs/apk/debug/app-debug.apk`，**23,325,631 字节**，SHA256 `a410d334db5574402395e9cc67813b1a952b19fbf1aa21d9a267cf811162f763`。本批相关 tracked 文件 `git diff --check` 通过；最初失败/中止检查保留原日志，最终通过结果以 `verified` 和 `final-full-tests` 记录为准。任务专用服务和模拟器已停止，无提交或部署，原持续目标保持 active。

## 边界

原生 SQLite 多条维护语句不能封装在同一外层事务，VACUUM 自带事务；外部程序仍可能在语句之间写入，最终比较会拒绝报成功，但不宣称已发生的物理维护可整体回滚。Web 文件 API 也不提供跨程序 compare-and-swap 或掉电原子发布。

跨格式迁移仍只传输原 ANH 逻辑模型，不转译任意自定义 SQL schema。Code 运行中切换后端还需协调 tracker 的待写队列、JSON 定时保存、路径修复和统计时钟，不能只替换对象；这一生命周期移植尚未完成。此批的原生优化没有冒充其完成。

原生测试基于隔离模拟器、本地 Git remote 和合成工作区，没有新增物理手机输入法或公网 Git 凭据验收。独立扩展分发及其他未完成的 Node/vscode/MCP/Typst 能力仍在原目标范围内。本批不提交或部署，持续目标保持 active。
